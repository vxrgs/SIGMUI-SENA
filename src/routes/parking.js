import { Router } from "express";
import { Op } from "sequelize";
import sequelize from "../db/connection.js";
import { User, Reservation, Payment, Slot, CapacityLog, KeyCustody } from "../models/index.js";
import { SLOT_STATUSES } from "../models/Slot.js";
import { requireParkingAdmin, requireZoneAccess, getManagedZones } from "../middleware/auth.js";
import { getCapacityBreakdown, syncZoneCapacity } from "../utils/capacity.js";
import { HttpError } from "../utils/httpError.js";

// Endpoints operativos del Administrador de parqueadero (y del Administrador global).
// Cada endpoint por parqueadero pasa por `requireZoneAccess` para rechazar con 403
// cualquier parqueadero que el usuario no administre.
const router = Router();
router.use(requireParkingAdmin);

const LABEL_RE = /^[A-Z0-9][A-Z0-9-]{0,14}$/;
const PLATE_RE = /^[A-Z0-9-]{3,10}$/;

const normalizeLabel = (v) => String(v || "").trim().toUpperCase();
const normalizePlate = (v) => {
  const clean = String(v || "").trim().toUpperCase().replace(/\s+/g, "");
  return clean || null;
};

const serializeZone = (z) => ({
  id: z.id,
  name: z.name,
  shortName: z.shortName,
  address: z.address,
  price: z.price,
  schedule: z.schedule,
  availableSpots: z.availableSpots,
  totalSpots: z.totalSpots,
  occupiedSpots: Math.max(0, z.totalSpots - z.availableSpots),
});

const serializeSlot = (slot, keyInfo) => ({
  id: slot.id,
  zoneId: slot.zoneId,
  label: slot.label,
  status: slot.status,
  vehiclePlate: slot.vehiclePlate,
  reservationId: slot.reservationId,
  reservationCode: slot.Reservation ? slot.Reservation.code : null,
  reservationUser: slot.Reservation?.User?.name || null,
  reservationEndsAt: slot.Reservation?.endsAt || null,
  occupiedAt: slot.occupiedAt,
  keyCustodyId: keyInfo?.id || null,
  keyCustodyStatus: keyInfo?.status || null,
});

const serializeKey = (k) => ({
  id: k.id,
  zoneId: k.zoneId,
  reservationId: k.reservationId,
  reservationCode: k.Reservation ? k.Reservation.code : null,
  slotId: k.slotId,
  slotLabel: k.Slot?.label || null,
  vehiclePlate: k.vehiclePlate,
  customerName: k.customerName || k.Reservation?.User?.name || "Visitante",
  status: k.status,
  receivedBy: k.receivedBy?.name || null,
  receivedAt: k.receivedAt,
  returnedBy: k.returnedBy?.name || null,
  returnedAt: k.returnedAt,
  notes: k.notes,
  createdAt: k.createdAt,
});

// Bloquea la salida o liberación de un vehículo si sus llaves siguen en custodia ("handed_over").
async function assertKeysNotInCustody(zoneId, slot, transaction) {
  const orMatchers = [{ slotId: slot.id }];
  if (slot.reservationId) orMatchers.push({ reservationId: slot.reservationId });
  if (slot.vehiclePlate) orMatchers.push({ vehiclePlate: slot.vehiclePlate });

  const held = await KeyCustody.findOne({
    where: {
      zoneId,
      status: "handed_over",
      [Op.or]: orMatchers,
    },
    transaction,
  });

  if (held) {
    throw new HttpError(
      409,
      `No puedes finalizar la salida de ${held.vehiclePlate} mientras sus llaves estén en custodia. Confirma primero la devolución.`
    );
  }
}

const serializeLog = (log) => ({
  id: log.id,
  movement: log.movement,
  slotLabel: log.slotLabel,
  vehiclePlate: log.vehiclePlate,
  occupiedAfter: log.occupiedAfter,
  totalAfter: log.totalAfter,
  registeredBy: log.User?.name || "Sistema",
  createdAt: log.createdAt,
});

// Lista de parqueaderos que el usuario autenticado puede administrar
router.get("/my-zones", async (req, res) => {
  const zones = await getManagedZones(req.user);
  res.json({
    success: true,
    zones: zones.map(serializeZone),
  });
});

// Resumen de un parqueadero asignado
router.get("/:zoneId", requireZoneAccess(), async (req, res) => {
  const breakdown = await getCapacityBreakdown(req.zone.id);
  res.json({
    success: true,
    zone: serializeZone(req.zone),
    breakdown,
  });
});

// Dashboard completo de un parqueadero (Pantalla 1: Resumen del parqueadero)
router.get("/:zoneId/dashboard", requireZoneAccess(), async (req, res) => {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [breakdown, todayReservations, activeKeys, returnedToday, todayLogs, recentLogs] =
    await Promise.all([
      getCapacityBreakdown(req.zone.id),
      Reservation.findAll({
        where: {
          zoneId: req.zone.id,
          status: { [Op.ne]: "cancelada" },
          createdAt: { [Op.gte]: startOfToday },
        },
        include: [{ model: Payment, attributes: ["amount", "status"] }],
      }),
      KeyCustody.findAll({
        where: {
          zoneId: req.zone.id,
          status: { [Op.in]: ["pending_handover", "handed_over"] },
        },
        include: keyIncludes,
        order: [["updatedAt", "DESC"]],
        limit: 8,
      }),
      KeyCustody.count({
        where: {
          zoneId: req.zone.id,
          status: "returned",
          returnedAt: { [Op.gte]: startOfToday },
        },
      }),
      CapacityLog.findAll({
        where: {
          zoneId: req.zone.id,
          createdAt: { [Op.gte]: startOfToday },
        },
        attributes: ["movement", "occupiedAfter", "createdAt"],
        order: [["createdAt", "ASC"]],
      }),
      CapacityLog.findAll({
        where: { zoneId: req.zone.id },
        include: [{ model: User, attributes: ["name"] }],
        order: [["createdAt", "DESC"]],
        limit: 8,
      }),
    ]);

  let revenueToday = 0;
  for (const r of todayReservations) {
    if (Array.isArray(r.Payments) && r.Payments.length > 0) {
      for (const p of r.Payments) {
        revenueToday += Number(p.amount) || 0;
      }
    } else {
      revenueToday += Number(r.amount) || 0;
    }
  }

  let handedOver = 0;
  let pendingHandover = 0;
  for (const k of activeKeys) {
    if (k.status === "handed_over") handedOver += 1;
    else if (k.status === "pending_handover") pendingHandover += 1;
  }

  // Ocupación por hora (6 AM a 6 PM) para la gráfica de barras
  const currentHour = new Date().getHours();
  const hourly = [];
  for (let h = 6; h <= 18; h++) {
    const label = h === 12 ? "12 PM" : h < 12 ? `${h} AM` : `${h - 12} PM`;
    const logsInHour = todayLogs.filter((l) => new Date(l.createdAt).getHours() === h);
    const maxOccupied =
      logsInHour.length > 0
        ? Math.max(...logsInHour.map((l) => Number(l.occupiedAfter) || 0))
        : h === currentHour
          ? breakdown.inUse
          : 0;
    hourly.push({ hour: h, label, count: maxOccupied, isCurrent: h === currentHour });
  }

  res.json({
    success: true,
    zone: serializeZone(req.zone),
    breakdown,
    revenueToday,
    reservationsToday: todayReservations.length,
    keys: {
      handedOver,
      pendingHandover,
      returnedToday,
      pendingList: activeKeys.slice(0, 5).map(serializeKey),
    },
    hourly,
    recentActivity: recentLogs.map(serializeLog),
  });
});

// ==========================================
// ISSUE #4: CONTROL DE AFORO
// ==========================================

router.get("/:zoneId/capacity", requireZoneAccess(), async (req, res) => {
  const [breakdown, history] = await Promise.all([
    getCapacityBreakdown(req.zone.id),
    CapacityLog.findAll({
      where: { zoneId: req.zone.id },
      include: [{ model: User, attributes: ["name"] }],
      order: [["createdAt", "DESC"]],
      limit: 20,
    }),
  ]);

  res.json({
    success: true,
    zone: serializeZone(req.zone),
    breakdown,
    history: history.map(serializeLog),
  });
});

// Registrar ingreso de un vehículo (ocupa un slot libre de forma atómica)
router.post("/:zoneId/capacity/entry", requireZoneAccess(), async (req, res) => {
  const plate = normalizePlate(req.body?.vehiclePlate);
  if (plate && !PLATE_RE.test(plate)) {
    throw new HttpError(400, "La placa debe tener entre 3 y 10 caracteres alfanuméricos.");
  }

  const requestedSlotId = req.body?.slotId ? Number.parseInt(req.body.slotId, 10) : null;
  if (req.body?.slotId && !Number.isInteger(requestedSlotId)) {
    throw new HttpError(400, "Slot inválido.");
  }

  const result = await sequelize.transaction(async (transaction) => {
    const slot = requestedSlotId
      ? await Slot.findOne({
          where: { id: requestedSlotId, zoneId: req.zone.id, status: "free" },
          transaction,
        })
      : await Slot.findOne({
          where: { zoneId: req.zone.id, status: "free" },
          order: [["label", "ASC"]],
          transaction,
        });

    if (!slot) {
      throw new HttpError(
        409,
        requestedSlotId
          ? "El slot seleccionado no está libre."
          : "El parqueadero está lleno: no hay cupos libres."
      );
    }

    const [updated] = await Slot.update(
      { status: "occupied", vehiclePlate: plate, occupiedAt: new Date() },
      { where: { id: slot.id, status: "free" }, transaction }
    );
    if (!updated) throw new HttpError(409, "Ese cupo acaba de ser ocupado. Intenta de nuevo.");

    const breakdown = await syncZoneCapacity(req.zone.id, transaction);
    const log = await CapacityLog.create(
      {
        zoneId: req.zone.id,
        userId: req.user.id,
        slotLabel: slot.label,
        vehiclePlate: plate,
        movement: "entry",
        occupiedAfter: breakdown.inUse,
        totalAfter: breakdown.operational,
      },
      { transaction }
    );

    await slot.reload({ transaction });
    return { slot, breakdown, log };
  });

  res.status(201).json({
    success: true,
    message: `Ingreso registrado en el slot ${result.slot.label}.`,
    slot: serializeSlot(result.slot),
    breakdown: result.breakdown,
    log: { ...serializeLog(result.log), registeredBy: req.user.name },
  });
});

// Registrar salida de un vehículo (libera un slot ocupado de forma atómica)
router.post("/:zoneId/capacity/exit", requireZoneAccess(), async (req, res) => {
  const plate = normalizePlate(req.body?.vehiclePlate);
  const requestedSlotId = req.body?.slotId ? Number.parseInt(req.body.slotId, 10) : null;

  if (plate && !PLATE_RE.test(plate)) {
    throw new HttpError(400, "La placa debe tener entre 3 y 10 caracteres alfanuméricos.");
  }
  if (req.body?.slotId && !Number.isInteger(requestedSlotId)) {
    throw new HttpError(400, "Slot inválido.");
  }

  const result = await sequelize.transaction(async (transaction) => {
    let slot = null;
    if (requestedSlotId) {
      slot = await Slot.findOne({
        where: {
          id: requestedSlotId,
          zoneId: req.zone.id,
          status: { [Op.in]: ["occupied", "reserved"] },
        },
        transaction,
      });
    } else if (plate) {
      slot = await Slot.findOne({
        where: {
          zoneId: req.zone.id,
          vehiclePlate: plate,
          status: { [Op.in]: ["occupied", "reserved"] },
        },
        transaction,
      });
    } else {
      slot = await Slot.findOne({
        where: { zoneId: req.zone.id, status: "occupied" },
        order: [["occupiedAt", "DESC"], ["label", "DESC"]],
        transaction,
      });
    }

    if (!slot) {
      throw new HttpError(
        409,
        plate
          ? `No hay ningún vehículo activo con placa ${plate} en este parqueadero.`
          : "No hay vehículos ocupando cupos en este parqueadero."
      );
    }

    await assertKeysNotInCustody(req.zone.id, slot, transaction);

    const plateBefore = slot.vehiclePlate || plate;
    const [updated] = await Slot.update(
      { status: "free", vehiclePlate: null, reservationId: null, occupiedAt: null },
      { where: { id: slot.id, status: { [Op.in]: ["occupied", "reserved"] } }, transaction }
    );
    if (!updated) throw new HttpError(409, "Ese cupo ya fue liberado.");

    const breakdown = await syncZoneCapacity(req.zone.id, transaction);
    const log = await CapacityLog.create(
      {
        zoneId: req.zone.id,
        userId: req.user.id,
        slotLabel: slot.label,
        vehiclePlate: plateBefore,
        movement: "exit",
        occupiedAfter: breakdown.inUse,
        totalAfter: breakdown.operational,
      },
      { transaction }
    );

    await slot.reload({ transaction });
    return { slot, breakdown, log };
  });

  res.json({
    success: true,
    message: `Salida registrada. El slot ${result.slot.label} quedó libre.`,
    slot: serializeSlot(result.slot),
    breakdown: result.breakdown,
    log: { ...serializeLog(result.log), registeredBy: req.user.name },
  });
});

// ==========================================
// ISSUE #5: CONTROL DE SLOTS
// ==========================================

router.get("/:zoneId/slots", requireZoneAccess(), async (req, res) => {
  const [slots, breakdown, activeKeys] = await Promise.all([
    Slot.findAll({
      where: { zoneId: req.zone.id },
      include: [
        {
          model: Reservation,
          attributes: ["id", "endsAt", "status"],
          include: [{ model: User, attributes: ["name"] }],
        },
      ],
      order: [["label", "ASC"]],
    }),
    getCapacityBreakdown(req.zone.id),
    KeyCustody.findAll({
      where: {
        zoneId: req.zone.id,
        status: { [Op.in]: ["pending_handover", "handed_over"] },
      },
      attributes: ["id", "slotId", "reservationId", "vehiclePlate", "status"],
    }),
  ]);

  const bySlot = new Map();
  const byRes = new Map();
  const byPlate = new Map();
  for (const k of activeKeys) {
    if (k.slotId) bySlot.set(k.slotId, k);
    if (k.reservationId) byRes.set(k.reservationId, k);
    if (k.vehiclePlate) byPlate.set(k.vehiclePlate, k);
  }

  res.json({
    success: true,
    zone: serializeZone(req.zone),
    breakdown,
    slots: slots.map((s) => {
      const keyInfo =
        bySlot.get(s.id) ||
        (s.reservationId ? byRes.get(s.reservationId) : null) ||
        (s.vehiclePlate ? byPlate.get(s.vehiclePlate) : null) ||
        null;
      return serializeSlot(s, keyInfo);
    }),
  });
});

// Crear un nuevo slot libre en el parqueadero
router.post("/:zoneId/slots", requireZoneAccess(), async (req, res) => {
  const label = normalizeLabel(req.body?.label);
  if (!LABEL_RE.test(label)) {
    throw new HttpError(400, "Etiqueta inválida. Usa letras, números o guion (ej. A-21).");
  }

  const result = await sequelize.transaction(async (transaction) => {
    const duplicate = await Slot.findOne({
      where: { zoneId: req.zone.id, label },
      transaction,
    });
    if (duplicate) {
      throw new HttpError(409, `Ya existe el slot ${label} en este parqueadero.`);
    }

    const slot = await Slot.create(
      { zoneId: req.zone.id, label, status: "free" },
      { transaction }
    );
    const breakdown = await syncZoneCapacity(req.zone.id, transaction);
    await CapacityLog.create(
      {
        zoneId: req.zone.id,
        userId: req.user.id,
        slotLabel: slot.label,
        movement: "adjustment",
        occupiedAfter: breakdown.inUse,
        totalAfter: breakdown.operational,
      },
      { transaction }
    );
    return { slot, breakdown };
  });

  res.status(201).json({
    success: true,
    message: `Slot ${result.slot.label} creado.`,
    slot: serializeSlot(result.slot),
    breakdown: result.breakdown,
  });
});

// Cambiar estado de un slot (free / occupied / reserved / disabled)
router.patch("/:zoneId/slots/:slotId", requireZoneAccess(), async (req, res) => {
  const slotId = Number.parseInt(req.params.slotId, 10);
  if (!Number.isInteger(slotId)) throw new HttpError(400, "Slot inválido.");

  const nextStatus = String(req.body?.status || "").trim();
  if (!SLOT_STATUSES.includes(nextStatus)) {
    throw new HttpError(400, "Estado de slot no válido.");
  }

  const plate = normalizePlate(req.body?.vehiclePlate);
  if (plate && !PLATE_RE.test(plate)) {
    throw new HttpError(400, "La placa debe tener entre 3 y 10 caracteres alfanuméricos.");
  }

  const result = await sequelize.transaction(async (transaction) => {
    const slot = await Slot.findOne({
      where: { id: slotId, zoneId: req.zone.id },
      transaction,
    });
    if (!slot) throw new HttpError(404, "Slot no encontrado.");

    const prevStatus = slot.status;
    if (nextStatus === "disabled" && (prevStatus === "occupied" || prevStatus === "reserved")) {
      throw new HttpError(409, "Libera el slot antes de deshabilitarlo.");
    }
    if (nextStatus === "free" && (prevStatus === "occupied" || prevStatus === "reserved")) {
      await assertKeysNotInCustody(req.zone.id, slot, transaction);
    }

    const prevPlate = slot.vehiclePlate;
    const updates = { status: nextStatus };

    if (nextStatus === "free" || nextStatus === "disabled") {
      updates.vehiclePlate = null;
      updates.reservationId = null;
      updates.occupiedAt = null;
    } else {
      updates.vehiclePlate = plate ?? slot.vehiclePlate;
      updates.occupiedAt = slot.occupiedAt || new Date();
    }

    await slot.update(updates, { transaction });
    const breakdown = await syncZoneCapacity(req.zone.id, transaction);

    let movement = "adjustment";
    if ((prevStatus === "free" || prevStatus === "disabled") && (nextStatus === "occupied" || nextStatus === "reserved")) {
      movement = "entry";
    } else if ((prevStatus === "occupied" || prevStatus === "reserved") && nextStatus === "free") {
      movement = "exit";
    }

    await CapacityLog.create(
      {
        zoneId: req.zone.id,
        userId: req.user.id,
        slotLabel: slot.label,
        vehiclePlate: movement === "exit" ? prevPlate : slot.vehiclePlate,
        movement,
        occupiedAfter: breakdown.inUse,
        totalAfter: breakdown.operational,
      },
      { transaction }
    );

    return { slot, breakdown };
  });

  res.json({
    success: true,
    message: `Slot ${result.slot.label} actualizado.`,
    slot: serializeSlot(result.slot),
    breakdown: result.breakdown,
  });
});

// Eliminar un slot (solo si está libre o deshabilitado)
router.delete("/:zoneId/slots/:slotId", requireZoneAccess(), async (req, res) => {
  const slotId = Number.parseInt(req.params.slotId, 10);
  if (!Number.isInteger(slotId)) throw new HttpError(400, "Slot inválido.");

  const result = await sequelize.transaction(async (transaction) => {
    const slot = await Slot.findOne({
      where: { id: slotId, zoneId: req.zone.id },
      transaction,
    });
    if (!slot) throw new HttpError(404, "Slot no encontrado.");
    if (slot.status === "occupied" || slot.status === "reserved") {
      throw new HttpError(409, "No puedes eliminar un slot que está en uso.");
    }

    const label = slot.label;
    await slot.destroy({ transaction });
    const breakdown = await syncZoneCapacity(req.zone.id, transaction);
    await CapacityLog.create(
      {
        zoneId: req.zone.id,
        userId: req.user.id,
        slotLabel: label,
        movement: "adjustment",
        occupiedAfter: breakdown.inUse,
        totalAfter: breakdown.operational,
      },
      { transaction }
    );
    return { label, breakdown };
  });

  res.json({
    success: true,
    message: `Slot ${result.label} eliminado.`,
    breakdown: result.breakdown,
  });
});

// ==========================================
// ISSUE #6: CUSTODIA DE LLAVES
// ==========================================

const keyIncludes = [
  {
    model: Reservation,
    attributes: ["id", "status", "endsAt"],
    include: [{ model: User, attributes: ["name"] }],
  },
  { model: Slot, attributes: ["id", "label"] },
  { model: User, as: "receivedBy", attributes: ["name"] },
  { model: User, as: "returnedBy", attributes: ["name"] },
];

router.get("/:zoneId/keys", requireZoneAccess(), async (req, res) => {
  const items = await KeyCustody.findAll({
    where: {
      zoneId: req.zone.id,
      status: { [Op.in]: ["pending_handover", "handed_over", "returned"] },
    },
    include: keyIncludes,
    order: [["updatedAt", "DESC"]],
  });

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  let pendingHandover = 0;
  let handedOver = 0;
  let returnedToday = 0;
  let returnedTotal = 0;

  for (const item of items) {
    if (item.status === "pending_handover") pendingHandover += 1;
    else if (item.status === "handed_over") handedOver += 1;
    else if (item.status === "returned") {
      returnedTotal += 1;
      if (item.returnedAt && new Date(item.returnedAt) >= startOfToday) {
        returnedToday += 1;
      }
    }
  }

  res.json({
    success: true,
    zone: serializeZone(req.zone),
    counts: {
      active: pendingHandover + handedOver,
      pendingHandover,
      handedOver,
      returnedToday,
      returnedTotal,
    },
    items: items.map(serializeKey),
  });
});

// Registro directo de llaves recibidas en taquilla (por ejemplo vehículos sin reserva previa)
router.post("/:zoneId/keys", requireZoneAccess(), async (req, res) => {
  const vehiclePlate = normalizePlate(req.body?.vehiclePlate);
  const customerName = String(req.body?.customerName || "").trim().slice(0, 80) || null;
  const notes = String(req.body?.notes || "").trim().slice(0, 255) || null;
  const slotId = req.body?.slotId ? Number.parseInt(req.body.slotId, 10) : null;

  if (!vehiclePlate || !PLATE_RE.test(vehiclePlate)) {
    throw new HttpError(400, "Ingresa una placa válida (3 a 10 caracteres alfanuméricos).");
  }
  if (req.body?.slotId && !Number.isInteger(slotId)) {
    throw new HttpError(400, "Slot inválido.");
  }

  const created = await sequelize.transaction(async (transaction) => {
    const existing = await KeyCustody.findOne({
      where: { zoneId: req.zone.id, vehiclePlate, status: "handed_over" },
      transaction,
    });
    if (existing) {
      throw new HttpError(409, `Las llaves del vehículo ${vehiclePlate} ya están en custodia.`);
    }

    let linkedSlot = null;
    if (slotId) {
      linkedSlot = await Slot.findOne({ where: { id: slotId, zoneId: req.zone.id }, transaction });
      if (!linkedSlot) throw new HttpError(404, "Slot no encontrado en este parqueadero.");
    } else {
      linkedSlot = await Slot.findOne({
        where: { zoneId: req.zone.id, vehiclePlate, status: { [Op.in]: ["occupied", "reserved"] } },
        transaction,
      });
    }

    return KeyCustody.create(
      {
        zoneId: req.zone.id,
        slotId: linkedSlot ? linkedSlot.id : null,
        vehiclePlate,
        customerName,
        status: "handed_over",
        receivedById: req.user.id,
        receivedAt: new Date(),
        notes,
      },
      { transaction }
    );
  });

  const hydrated = await KeyCustody.findByPk(created.id, { include: keyIncludes });
  res.status(201).json({
    success: true,
    message: `Llaves de ${hydrated.vehiclePlate} registradas en custodia.`,
    item: serializeKey(hydrated),
  });
});

// Confirmar recepción física de llaves (Por entregar -> En custodia)
router.post("/:zoneId/keys/:keyId/receive", requireZoneAccess(), async (req, res) => {
  const keyId = Number.parseInt(req.params.keyId, 10);
  if (!Number.isInteger(keyId)) throw new HttpError(400, "Registro inválido.");

  const record = await KeyCustody.findOne({
    where: { id: keyId, zoneId: req.zone.id },
    include: keyIncludes,
  });
  if (!record) throw new HttpError(404, "Registro de llaves no encontrado.");
  if (record.status === "handed_over") {
    throw new HttpError(409, "Estas llaves ya figuran en custodia.");
  }
  if (record.status === "returned") {
    throw new HttpError(409, "Estas llaves ya fueron devueltas.");
  }

  await record.update({
    status: "handed_over",
    receivedById: req.user.id,
    receivedAt: new Date(),
  });
  await record.reload({ include: keyIncludes });

  res.json({
    success: true,
    message: `Recepción confirmada para ${record.vehiclePlate}.`,
    item: serializeKey(record),
  });
});

// Confirmar devolución física de llaves (En custodia -> Devueltas)
router.post("/:zoneId/keys/:keyId/return", requireZoneAccess(), async (req, res) => {
  const keyId = Number.parseInt(req.params.keyId, 10);
  if (!Number.isInteger(keyId)) throw new HttpError(400, "Registro inválido.");

  const record = await KeyCustody.findOne({
    where: { id: keyId, zoneId: req.zone.id },
    include: keyIncludes,
  });
  if (!record) throw new HttpError(404, "Registro de llaves no encontrado.");
  if (record.status !== "handed_over") {
    throw new HttpError(409, "Solo puedes devolver llaves que estén actualmente en custodia.");
  }

  await record.update({
    status: "returned",
    returnedById: req.user.id,
    returnedAt: new Date(),
  });
  await record.reload({ include: keyIncludes });

  res.json({
    success: true,
    message: `Devolución confirmada para ${record.vehiclePlate}. Ya puede finalizar su salida.`,
    item: serializeKey(record),
  });
});

export default router;
