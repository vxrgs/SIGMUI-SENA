import { Router } from "express";
import sequelize from "../db/connection.js";
import { User, Zone, ParkingAdmin } from "../models/index.js";
import { requireAdmin, ROLE_ADMIN, ROLE_CITIZEN, ROLE_PARKING_ADMIN } from "../middleware/auth.js";
import { HttpError } from "../utils/httpError.js";

// Gestión de parqueaderos y sus administradores asignados (solo Administrador global)
const router = Router();
router.use(requireAdmin);

router.get("/", async (req, res) => {
  const [zones, assignments, candidates] = await Promise.all([
    Zone.findAll({ order: [["name", "ASC"]] }),
    ParkingAdmin.findAll({
      include: [{ model: User, attributes: ["id", "name", "email", "role", "active"] }],
      order: [["createdAt", "ASC"]],
    }),
    User.findAll({
      where: { active: true, role: [ROLE_CITIZEN, ROLE_PARKING_ADMIN] },
      attributes: ["id", "name", "email", "role"],
      order: [["name", "ASC"]],
    }),
  ]);

  const adminsByZone = new Map();
  const zonesByUser = new Map();

  for (const link of assignments) {
    if (!link.User) continue;
    const u = {
      id: link.User.id,
      name: link.User.name,
      email: link.User.email,
      role: link.User.role,
      active: link.User.active,
    };
    if (!adminsByZone.has(link.zoneId)) adminsByZone.set(link.zoneId, []);
    adminsByZone.get(link.zoneId).push(u);

    if (!zonesByUser.has(link.userId)) zonesByUser.set(link.userId, []);
    zonesByUser.get(link.userId).push(link.zoneId);
  }

  res.json({
    success: true,
    zones: zones.map((z) => ({
      id: z.id,
      name: z.name,
      shortName: z.shortName,
      address: z.address,
      price: z.price,
      schedule: z.schedule,
      availableSpots: z.availableSpots,
      totalSpots: z.totalSpots,
      occupiedSpots: Math.max(0, z.totalSpots - z.availableSpots),
      administrators: adminsByZone.get(z.id) || [],
    })),
    candidates: candidates.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      managedZoneIds: zonesByUser.get(u.id) || [],
    })),
  });
});

// Asignar un usuario como administrador de un parqueadero.
// Si el usuario tiene rol Ciudadano, se asciende automáticamente a Administrador de parqueadero.
router.post("/:zoneId/admins", async (req, res) => {
  const zoneId = String(req.params.zoneId || "").trim();
  const userId = Number.parseInt(req.body?.userId, 10);

  if (!Number.isInteger(userId)) {
    throw new HttpError(400, "Debes seleccionar un usuario válido.");
  }

  const [zone, user] = await Promise.all([
    Zone.findByPk(zoneId),
    User.findByPk(userId),
  ]);

  if (!zone) throw new HttpError(404, "Parqueadero no encontrado.");
  if (!user) throw new HttpError(404, "Usuario no encontrado.");
  if (!user.active) throw new HttpError(400, "No se puede asignar un usuario inactivo.");
  if (user.role === ROLE_ADMIN) {
    throw new HttpError(400, "Un Administrador global ya tiene acceso a todos los parqueaderos.");
  }

  const result = await sequelize.transaction(async (transaction) => {
    const existing = await ParkingAdmin.findOne({
      where: { userId: user.id, zoneId: zone.id },
      transaction,
    });
    if (existing) {
      throw new HttpError(409, "Este usuario ya administra ese parqueadero.");
    }

    let rolePromoted = false;
    if (user.role !== ROLE_PARKING_ADMIN) {
      await user.update({ role: ROLE_PARKING_ADMIN }, { transaction });
      rolePromoted = true;
    }

    const link = await ParkingAdmin.create(
      { userId: user.id, zoneId: zone.id },
      { transaction }
    );

    return { link, rolePromoted };
  });

  res.status(201).json({
    success: true,
    message: result.rolePromoted
      ? `${user.name} fue asignado a ${zone.name} y ahora tiene rol Administrador de parqueadero.`
      : `${user.name} fue asignado a ${zone.name}.`,
    assignment: {
      id: result.link.id,
      userId: user.id,
      zoneId: zone.id,
      rolePromoted: result.rolePromoted,
    },
  });
});

// Quitar la asignación de un administrador sobre un parqueadero
router.delete("/:zoneId/admins/:userId", async (req, res) => {
  const zoneId = String(req.params.zoneId || "").trim();
  const userId = Number.parseInt(req.params.userId, 10);

  if (!Number.isInteger(userId)) {
    throw new HttpError(400, "Usuario inválido.");
  }

  const deleted = await ParkingAdmin.destroy({
    where: { userId, zoneId },
  });

  if (!deleted) {
    throw new HttpError(404, "Asignación no encontrada.");
  }

  res.json({
    success: true,
    message: "Administrador removido del parqueadero.",
  });
});

export default router;
