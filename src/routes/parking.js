import { Router } from "express";
import { requireParkingAdmin, requireZoneAccess, getManagedZones } from "../middleware/auth.js";

// Endpoints operativos del Administrador de parqueadero (y del Administrador global).
// Cada endpoint por parqueadero pasa por `requireZoneAccess` para rechazar con 403
// cualquier parqueadero que el usuario no administre.
const router = Router();
router.use(requireParkingAdmin);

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

router.get("/my-zones", async (req, res) => {
  const zones = await getManagedZones(req.user);
  res.json({
    success: true,
    zones: zones.map(serializeZone),
  });
});

router.get("/:zoneId", requireZoneAccess(), (req, res) => {
  res.json({
    success: true,
    zone: serializeZone(req.zone),
  });
});

export default router;
