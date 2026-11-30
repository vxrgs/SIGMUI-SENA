import { Router } from "express";
import { Op } from "sequelize";
import sequelize from "../db/connection.js";
import { User, Reservation, Zone, ParkingAdmin } from "../models/index.js";
import { USER_ROLES } from "../models/User.js";
import { requireAdmin, ROLE_PARKING_ADMIN } from "../middleware/auth.js";
import { HttpError } from "../utils/httpError.js";

// Gestión de usuarios (solo administradores)
const router = Router();
router.use(requireAdmin);

const ROLES = USER_ROLES;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const serialize = (user, reservas, zonasAsignadas, currentId) => ({
  id: user.id,
  nombre: user.name,
  correo: user.email,
  rol: user.role,
  fecha: user.createdAt,
  reservas,
  zonasAsignadas,
  estado: user.active ? "activo" : "inactivo",
  esActual: user.id === currentId,
});

async function findTarget(req) {
  const id = Number.parseInt(req.params.id, 10);
  const user = Number.isInteger(id) ? await User.findByPk(id) : null;
  if (!user) throw new HttpError(404, "Usuario no encontrado.");
  return user;
}

async function getZonesByUser(userId) {
  const links = await ParkingAdmin.findAll({
    where: userId ? { userId } : undefined,
    include: [{ model: Zone, attributes: ["id", "name", "shortName"] }],
    order: [["createdAt", "ASC"]],
  });
  const map = new Map();
  for (const link of links) {
    if (!link.Zone) continue;
    if (!map.has(link.userId)) map.set(link.userId, []);
    map.get(link.userId).push({
      id: link.Zone.id,
      name: link.Zone.name,
      shortName: link.Zone.shortName,
    });
  }
  return map;
}

router.get("/", async (req, res) => {
  const [users, counts, zonesByUser] = await Promise.all([
    User.findAll({ order: [["createdAt", "ASC"]] }),
    Reservation.count({ group: ["userId"] }),
    getZonesByUser(),
  ]);
  const byUser = new Map(counts.map((c) => [c.userId, c.count]));

  res.json({
    success: true,
    users: users.map((u) =>
      serialize(u, byUser.get(u.id) || 0, zonesByUser.get(u.id) || [], req.user.id)
    ),
  });
});

router.put("/:id", async (req, res) => {
  const user = await findTarget(req);

  const name = String(req.body.nombre || "").trim();
  const email = String(req.body.correo || "").trim().toLowerCase();
  const role = req.body.rol;
  const active = req.body.estado === "activo";

  if (name.length < 2 || name.length > 80) throw new HttpError(400, "El nombre debe tener entre 2 y 80 caracteres.");
  if (!EMAIL_RE.test(email)) throw new HttpError(400, "Correo electrónico inválido.");
  if (!ROLES.includes(role)) throw new HttpError(400, "Rol no válido.");
  if (!["activo", "inactivo"].includes(req.body.estado)) throw new HttpError(400, "Estado no válido.");

  // Evita que el único administrador se quite el acceso a sí mismo
  if (user.id === req.user.id && (role !== user.role || !active)) {
    throw new HttpError(400, "No puedes cambiar tu propio rol ni desactivar tu propia cuenta.");
  }

  if (await User.findOne({ where: { email, id: { [Op.ne]: user.id } } })) {
    throw new HttpError(409, "Ese correo ya está en uso.");
  }

  await sequelize.transaction(async (transaction) => {
    await user.update({ name, email, role, active }, { transaction });
    // Si dejó de ser Administrador de parqueadero, limpiamos sus asignaciones de sede
    if (role !== ROLE_PARKING_ADMIN) {
      await ParkingAdmin.destroy({ where: { userId: user.id }, transaction });
    }
  });

  const [reservas, zonesByUser] = await Promise.all([
    Reservation.count({ where: { userId: user.id } }),
    getZonesByUser(user.id),
  ]);
  res.json({
    success: true,
    message: "Usuario actualizado.",
    user: serialize(user, reservas, zonesByUser.get(user.id) || [], req.user.id),
  });
});

router.delete("/:id", async (req, res) => {
  const user = await findTarget(req);
  if (user.id === req.user.id) throw new HttpError(400, "No puedes eliminar tu propia cuenta.");

  // Sus vehículos, reservas, pagos y asignaciones de parqueadero se eliminan en cascada
  await user.destroy();
  res.json({ success: true, message: "Usuario eliminado." });
});

export default router;
