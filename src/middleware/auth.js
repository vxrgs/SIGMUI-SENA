import jwt from "jsonwebtoken";
import { User, Zone, ParkingAdmin } from "../models/index.js";

export const SESSION_COOKIE = "sigmui_session";
export const ROLE_ADMIN = "Administrador";
export const ROLE_PARKING_ADMIN = "Administrador de parqueadero";
export const ROLE_CITIZEN = "Ciudadano";

const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000; // 8 horas

// El secreto se lee de forma perezosa para que dotenv ya haya cargado el .env.
// En producción es obligatorio: sin él cualquiera podría falsificar sesiones.
let warnedDevSecret = false;
const getSecret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET es obligatorio en producción. Defínelo en el .env.");
  }
  if (!warnedDevSecret) {
    console.warn("⚠️  JWT_SECRET no definido: usando una clave de desarrollo.");
    warnedDevSecret = true;
  }
  return "sigmui-dev-secret";
};

// Verifica al arrancar que la configuración de sesión es válida
export const assertAuthConfig = () => getSecret();

// Crea la cookie de sesión. Solo guarda el id: nombre, rol y estado se leen de la BD
// en cada petición, así un cambio de rol o una desactivación aplican de inmediato.
export function issueSession(res, user) {
  const token = jwt.sign({ id: user.id }, getSecret(), { expiresIn: "8h" });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MAX_AGE_MS,
  });
}

export function clearSession(res) {
  res.clearCookie(SESSION_COOKIE);
}

// Lee la sesión y expone `req.user` y `res.locals.user` a las vistas Pug
export async function loadUser(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  req.user = null;

  if (token) {
    try {
      const { id } = jwt.verify(token, getSecret());
      const dbUser = await User.findByPk(id);

      if (dbUser && dbUser.active) {
        req.user = {
          id: dbUser.id,
          name: dbUser.name,
          email: dbUser.email,
          role: dbUser.role,
          isAdmin: dbUser.role === ROLE_ADMIN,
          isParkingAdmin: dbUser.role === ROLE_PARKING_ADMIN,
          avatarUrl: "/img/default-avatar.png",
        };
      } else {
        clearSession(res);
      }
    } catch (error) {
      // Token inválido o expirado
      if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
        clearSession(res);
      } else {
        return next(error);
      }
    }
  }

  res.locals.user = req.user;
  next();
}

const isApi = (req) => req.originalUrl.startsWith("/api/");

// Redirige al login (o responde 401 en la API) si no hay sesión activa
export function requireAuth(req, res, next) {
  if (!req.user) {
    return isApi(req)
      ? res.status(401).json({ success: false, message: "No autenticado." })
      : res.redirect("/auth/login");
  }
  next();
}

// Solo deja pasar a administradores (vistas y APIs de administración)
export function requireAdmin(req, res, next) {
  if (!req.user) return requireAuth(req, res, next);

  if (!req.user.isAdmin) {
    if (isApi(req)) {
      return res.status(403).json({ success: false, message: "Acceso restringido a administradores." });
    }
    return res.status(403).render("pages/errors/forbiddenView", {
      title: "Acceso restringido",
      currentRoute: "",
    });
  }

  next();
}


// Deja pasar al Administrador de parqueadero y también al Administrador global,
// que puede hacer todo lo que hace un administrador de parqueadero.
export function requireParkingAdmin(req, res, next) {
  if (!req.user) return requireAuth(req, res, next);

  if (!req.user.isAdmin && !req.user.isParkingAdmin) {
    if (isApi(req)) {
      return res.status(403).json({ success: false, message: "Acceso restringido a administradores de parqueadero." });
    }
    return res.status(403).render("pages/errors/forbiddenView", {
      title: "Acceso restringido",
      currentRoute: "",
    });
  }

  next();
}

// Devuelve los parqueaderos (Zone) que puede gestionar un usuario.
// - Administrador global: todos los parqueaderos.
// - Administrador de parqueadero: únicamente los asignados en ParkingAdmin.
// - Ciudadano u otro: lista vacía.
export async function getManagedZones(user) {
  if (!user) return [];
  if (user.isAdmin) {
    return Zone.findAll({ order: [["name", "ASC"]] });
  }
  if (!user.isParkingAdmin) return [];

  const links = await ParkingAdmin.findAll({
    where: { userId: user.id },
    attributes: ["zoneId"],
  });
  const zoneIds = links.map((l) => l.zoneId);
  if (zoneIds.length === 0) return [];

  return Zone.findAll({
    where: { id: zoneIds },
    order: [["name", "ASC"]],
  });
}

// Verifica si un usuario tiene permiso sobre un parqueadero concreto.
export async function hasZoneAccess(user, zoneId) {
  if (!user || !zoneId) return false;
  if (user.isAdmin) return true;
  if (!user.isParkingAdmin) return false;

  const link = await ParkingAdmin.findOne({
    where: { userId: user.id, zoneId: String(zoneId) },
    attributes: ["id"],
  });
  return Boolean(link);
}

// Valida que el usuario sea administrador (global o de parqueadero), que el parqueadero
// exista (404) y que esté asignado al usuario (403 si no le corresponde).
// Adjunta `req.zone` para evitar volver a consultarla en el controlador.
export function requireZoneAccess(resolveZoneId) {
  return async (req, res, next) => {
    if (!req.user) return requireAuth(req, res, next);

    if (!req.user.isAdmin && !req.user.isParkingAdmin) {
      if (isApi(req)) {
        return res.status(403).json({ success: false, message: "Acceso restringido a administradores de parqueadero." });
      }
      return res.status(403).render("pages/errors/forbiddenView", {
        title: "Acceso restringido",
        currentRoute: "",
      });
    }

    try {
      const rawId = resolveZoneId
        ? resolveZoneId(req)
        : (req.params?.zoneId ?? req.body?.zoneId ?? req.query?.zoneId);
      const zoneId = String(rawId || "").trim();

      const zone = zoneId ? await Zone.findByPk(zoneId) : null;
      if (!zone) {
        return isApi(req)
          ? res.status(404).json({ success: false, message: "Parqueadero no encontrado." })
          : res.status(404).send("Parqueadero no encontrado.");
      }

      if (!(await hasZoneAccess(req.user, zone.id))) {
        if (isApi(req)) {
          return res.status(403).json({ success: false, message: "No tienes permisos sobre este parqueadero." });
        }
        return res.status(403).render("pages/errors/forbiddenView", {
          title: "Acceso restringido",
          currentRoute: "",
        });
      }

      req.zone = zone;
      next();
    } catch (error) {
      next(error);
    }
  };
}
