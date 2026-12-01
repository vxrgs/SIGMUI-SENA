import { Zone, Slot } from "../models/index.js";

// Calcula el desglose de aforo a partir de los slots de una sede (fuente única de verdad).
// Los slots `disabled` quedan excluidos de `availableSpots` y de `operational`.
export async function getCapacityBreakdown(zoneId, transaction) {
  const slots = await Slot.findAll({
    where: { zoneId },
    attributes: ["status"],
    transaction,
  });

  const counts = { free: 0, occupied: 0, reserved: 0, disabled: 0 };
  for (const s of slots) {
    if (s.status in counts) counts[s.status] += 1;
  }

  const total = counts.free + counts.occupied + counts.reserved + counts.disabled;
  const operational = counts.free + counts.occupied + counts.reserved;
  const inUse = counts.occupied + counts.reserved;
  const occupancyPct = operational > 0 ? Math.round((inUse / operational) * 100) : 0;

  return {
    ...counts,
    total,
    operational,
    inUse,
    available: counts.free,
    occupancyPct,
  };
}

// Sincroniza `Zone.totalSpots` y `Zone.availableSpots` a partir de la tabla `Slots`
// dentro de la misma transacción. Así `/zonas` siempre refleja el estado real.
export async function syncZoneCapacity(zoneId, transaction) {
  const breakdown = await getCapacityBreakdown(zoneId, transaction);
  await Zone.update(
    {
      totalSpots: breakdown.total,
      availableSpots: breakdown.free,
    },
    { where: { id: zoneId }, transaction }
  );
  return breakdown;
}
