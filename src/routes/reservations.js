import { Router } from "express";
import { Op } from "sequelize";
import crypto from "crypto";
import sequelize from "../db/connection.js";
import { Zone, Vehicle, Reservation, Payment, Slot, KeyCustody } from "../models/index.js";
import { syncZoneCapacity } from "../utils/capacity.js";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../utils/httpError.js";

// Reservas y pagos del usuario en sesión.
// requireAuth se aplica por ruta (no con router.use) porque este router se monta en /api
// y no debe bloquear las rutas públicas de /api (registro, zonas).
const router = Router();

const HOUR_MS = 60 * 60 * 1000;
const PAYMENT_METHODS = ["card", "pse"];
const BOOKING_KEY_CHOICES = new Set(["keeps_keys", "pending_handover", "handed_over"]);

function serialize(reservation, zoneName, keyCustodyStatus) {
  const expired = reservation.endsAt <= new Date();
  const keyCustody = keyCustodyStatus ?? reservation.KeyCustody?.status ?? "keeps_keys";
  return {
    id: reservation.id,
    code: reservation.code,
    zoneId: reservation.zoneId,
    zone: zoneName ?? reservation.Zone?.name ?? "—",
    vehicle: reservation.vehiclePlate,
    startsAt: reservation.startsAt,
    endsAt: reservation.endsAt,
    hours: reservation.hours,
    amount: reservation.amount,
    status: reservation.status,
    keyCustody,
    expired,
    canCancel: reservation.status !== "cancelada" && !expired && keyCustody !== "handed_over",
  };
}

// Historial del usuario
router.get("/reservations", requireAuth, async (req, res) => {
  const reservations = await Reservation.findAll({
    where: { userId: req.user.id },
    include: [
      { model: Zone, attributes: ["name"] },
      { model: KeyCustody, attributes: ["status"] },
    ],
    order: [["createdAt", "DESC"]],
  });
  res.json({ success: true, reservations: reservations.map((r) => serialize(r)) });
});

// Reservar y pagar en un solo paso. Todo ocurre en una transacción: si algo falla,
// no queda ni reserva, ni pago, ni cupo descontado.
router.post("/payments", requireAuth, async (req, res) => {
  const hours = Number(req.body.hours);
  const method = req.body.method;
  const rawKeyChoice = req.body.keyCustody ? String(req.body.keyCustody).trim() : "keeps_keys";

  if (!Number.isInteger(hours) || hours < 1 || hours > 24) {
    throw new HttpError(400, "La duración debe ser de 1 a 24 horas.");
  }
  if (!PAYMENT_METHODS.includes(method)) {
    throw new HttpError(400, "Método de pago no válido.");
  }
  if (!BOOKING_KEY_CHOICES.has(rawKeyChoice)) {
    throw new HttpError(400, "Opción de custodia de llaves no válida.");
  }
  // Al reservar, si el usuario decide dejar las llaves queda "pending_handover"
  // hasta que el Administrador de parqueadero confirme la recepción física.
  const initialKeyStatus = rawKeyChoice === "keeps_keys" ? "keeps_keys" : "pending_handover";

  const result = await sequelize.transaction(async (transaction) => {
    const zone = await Zone.findByPk(String(req.body.zoneId || ""), { transaction });
    if (!zone) throw new HttpError(404, "Zona no encontrada.");

    const vehicle = await Vehicle.findOne({
      where: { id: Number(req.body.vehicleId) || 0, userId: req.user.id },
      transaction,
    });
    if (!vehicle) throw new HttpError(400, "Selecciona uno de tus vehículos.");

    const active = await Reservation.findOne({
      where: {
        vehicleId: vehicle.id,
        status: { [Op.in]: ["pendiente", "pagada"] },
        endsAt: { [Op.gt]: new Date() },
      },
      transaction,
    });
    if (active) throw new HttpError(409, `El vehículo ${vehicle.plate} ya tiene una reserva activa.`);

    // Si el parqueadero tiene slots definidos, reclamamos un slot libre atómicamente;
    // si no tiene slots aún, descontamos directamente availableSpots.
    const slotCount = await Slot.count({ where: { zoneId: zone.id }, transaction });
    let claimedSlot = null;

    if (slotCount > 0) {
      const candidate = await Slot.findOne({
        where: { zoneId: zone.id, status: "free" },
        order: [["label", "ASC"]],
        transaction,
      });
      if (!candidate) throw new HttpError(409, "Esta zona ya no tiene cupos disponibles.");

      const [updated] = await Slot.update(
        { status: "reserved", vehiclePlate: vehicle.plate, occupiedAt: new Date() },
        { where: { id: candidate.id, status: "free" }, transaction }
      );
      if (!updated) throw new HttpError(409, "Esta zona ya no tiene cupos disponibles.");
      claimedSlot = candidate;
    } else {
      const [taken] = await Zone.update(
        { availableSpots: sequelize.literal("availableSpots - 1") },
        { where: { id: zone.id, availableSpots: { [Op.gt]: 0 } }, transaction }
      );
      if (!taken) throw new HttpError(409, "Esta zona ya no tiene cupos disponibles.");
    }

    // El monto lo calcula el servidor con la tarifa vigente, nunca el navegador
    const amount = zone.price * hours;
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + hours * HOUR_MS);

    const reservation = await Reservation.create(
      {
        userId: req.user.id,
        zoneId: zone.id,
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        hours,
        amount,
        startsAt,
        endsAt,
        status: "pagada",
      },
      { transaction }
    );

    if (claimedSlot) {
      await Slot.update(
        { reservationId: reservation.id },
        { where: { id: claimedSlot.id }, transaction }
      );
      await syncZoneCapacity(zone.id, transaction);
    }

    const payment = await Payment.create(
      {
        reservationId: reservation.id,
        userId: req.user.id,
        method,
        amount,
        status: "aprobado",
        reference: `PAY-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      },
      { transaction }
    );

    const keyCustody = await KeyCustody.create(
      {
        zoneId: zone.id,
        reservationId: reservation.id,
        slotId: claimedSlot ? claimedSlot.id : null,
        vehiclePlate: vehicle.plate,
        customerName: req.user.name,
        status: initialKeyStatus,
      },
      { transaction }
    );

    return { reservation, payment, zone, keyCustody };
  });

  res.status(201).json({
    success: true,
    message: "Pago aprobado y reserva confirmada.",
    reservation: serialize(result.reservation, result.zone.name, result.keyCustody.status),
    reference: result.payment.reference,
  });
});

// Cancelar una reserva y liberar el cupo
router.post("/reservations/:id/cancel", requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);

  const reservation = await sequelize.transaction(async (transaction) => {
    const found = Number.isInteger(id)
      ? await Reservation.findOne({ where: { id, userId: req.user.id }, transaction })
      : null;
    if (!found) throw new HttpError(404, "Reserva no encontrada.");
    if (found.status === "cancelada") throw new HttpError(409, "Esta reserva ya fue cancelada.");
    if (found.endsAt <= new Date()) throw new HttpError(409, "No puedes cancelar una reserva expirada o ya utilizada.");

    const custody = await KeyCustody.findOne({
      where: { reservationId: found.id },
      transaction,
    });
    if (custody && custody.status === "handed_over") {
      throw new HttpError(
        409,
        "No puedes cancelar esta reserva mientras las llaves estén en custodia del parqueadero. Solicita primero su devolución."
      );
    }
    if (custody && custody.status === "pending_handover") {
      await custody.update({ status: "keeps_keys", slotId: null }, { transaction });
    }

    await found.update({ status: "cancelada" }, { transaction });

    const linkedSlot = await Slot.findOne({
      where: { reservationId: found.id },
      transaction,
    });

    if (linkedSlot) {
      await linkedSlot.update(
        { status: "free", vehiclePlate: null, reservationId: null, occupiedAt: null },
        { transaction }
      );
      await syncZoneCapacity(found.zoneId, transaction);
    } else if ((await Slot.count({ where: { zoneId: found.zoneId }, transaction })) > 0) {
      // Reserva antigua sin slot enlazado: libera un slot reservado u ocupado si existe
      const fallbackSlot = await Slot.findOne({
        where: { zoneId: found.zoneId, status: { [Op.in]: ["reserved", "occupied"] } },
        order: [["label", "DESC"]],
        transaction,
      });
      if (fallbackSlot) {
        await fallbackSlot.update(
          { status: "free", vehiclePlate: null, reservationId: null, occupiedAt: null },
          { transaction }
        );
      }
      await syncZoneCapacity(found.zoneId, transaction);
    } else {
      // Devuelve el cupo sin pasar nunca del total de la zona
      await Zone.update(
        { availableSpots: sequelize.literal("availableSpots + 1") },
        { where: { id: found.zoneId, availableSpots: { [Op.lt]: sequelize.col("totalSpots") } }, transaction }
      );
    }

    return found;
  });

  const zone = await Zone.findByPk(reservation.zoneId);
  res.json({
    success: true,
    message: "Reserva cancelada. El cupo fue liberado.",
    reservation: serialize(reservation, zone?.name),
  });
});

export default router;
