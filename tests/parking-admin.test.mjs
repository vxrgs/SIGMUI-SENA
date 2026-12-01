import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { Duplex } from "node:stream";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const tmpDb = path.join(os.tmpdir(), `sigmui-test-${process.pid}-${Date.now()}.sqlite`);

// Isolated SQLite test environment (must be set before importing sequelize)
process.env.DB_HOST = "";
process.env.DB_NAME = "";
process.env.DB_STORAGE = tmpDb;
process.env.NODE_ENV = "development";
process.env.JWT_SECRET = "sigmui-test-secret";

const { initDatabase } = await import("../src/db/init.js");
const sequelize = (await import("../src/db/connection.js")).default;
const { User, Zone, Vehicle, Slot, ParkingAdmin } = await import("../src/models/index.js");
const {
  issueSession,
  loadUser,
  requireAuth,
  requireAdmin,
  requireParkingAdmin,
} = await import("../src/middleware/auth.js");
const { HttpError } = await import("../src/utils/httpError.js");
const adminUsersRouter = (await import("../src/routes/adminUsers.js")).default;
const adminParkingRouter = (await import("../src/routes/adminParking.js")).default;
const parkingRouter = (await import("../src/routes/parking.js")).default;
const reservationsRouter = (await import("../src/routes/reservations.js")).default;

const app = express();
app.use(express.json());
app.use(cookieParser());
app.set("view engine", "pug");
app.set("views", path.join(rootDir, "frontend/src/views"));
app.use(loadUser);

app.get("/api/zones", async (req, res) => res.json(await Zone.findAll()));
app.get("/pagos", requireAuth, async (req, res) => {
  const zone = await Zone.findByPk(String(req.query.zoneId || "centro-a"));
  res.render("pages/pagos/pagosView", { title: "Realizar Pago", currentRoute: "pagos", zone });
});
app.get("/admin/parqueaderos", requireAdmin, (req, res) => {
  res.render("pages/admin/parqueaderosView", {
    title: "Parqueaderos y Administradores",
    currentRoute: "admin-parqueaderos",
  });
});
app.get("/parqueadero/resumen", requireParkingAdmin, (req, res) => {
  res.render("pages/parking/resumenView", {
    title: "Resumen del Parqueadero",
    currentRoute: "parking-resumen",
  });
});
app.get("/parqueadero/aforo", requireParkingAdmin, (req, res) => {
  res.render("pages/parking/aforoView", {
    title: "Control de Aforo",
    currentRoute: "parking-aforo",
  });
});
app.get("/parqueadero/slots", requireParkingAdmin, (req, res) => {
  res.render("pages/parking/slotsView", {
    title: "Gestión de Slots",
    currentRoute: "parking-slots",
  });
});
app.get("/parqueadero/llaves", requireParkingAdmin, (req, res) => {
  res.render("pages/parking/llavesView", {
    title: "Custodia de Llaves",
    currentRoute: "parking-llaves",
  });
});

app.use("/api/admin/users", adminUsersRouter);
app.use("/api/admin/parking", adminParkingRouter);
app.use("/api/parking", parkingRouter);
app.use("/api", reservationsRouter);

app.use((err, req, res, next) => {
  const status = err instanceof HttpError ? err.status : 500;
  res.status(status).json({ success: false, message: err.message });
});

function makeCookieFor(user) {
  let cookieHeader = "";
  issueSession({ cookie(name, val) { cookieHeader = `${name}=${val}`; } }, user);
  return cookieHeader;
}

function invoke(url, { method = "GET", cookie = "", body } = {}) {
  return new Promise((resolve, reject) => {
    const rawBody = body ? Buffer.from(JSON.stringify(body)) : null;
    const sock = new Duplex({ read() {}, write(_c, _e, cb) { cb(); } });
    sock.remoteAddress = "127.0.0.1";
    const req = new http.IncomingMessage(sock);
    req.url = url;
    req.method = method;
    req.headers = {
      ...(cookie ? { cookie } : {}),
      ...(rawBody
        ? { "content-type": "application/json", "content-length": String(rawBody.length) }
        : {}),
    };
    if (rawBody) req.push(rawBody);
    req.push(null);

    const res = new http.ServerResponse(req);
    const chunks = [];
    res.write = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      const text = Buffer.concat(chunks).toString("utf8");
      const ct = String(res.getHeader("content-type") || "");
      let data = text;
      if (ct.includes("application/json")) {
        try { data = JSON.parse(text); } catch {}
      }
      resolve({ status: res.statusCode, data });
      return res;
    };
    app.handle(req, res, (err) => (err ? reject(err) : resolve({ status: 404, data: "Not Found" })));
  });
}

let admin, parkingAdmin, citizen;
let adminCookie, parkingCookie, citizenCookie;

describe("Epic 1 — Parking administrator role, capacity, slots, and key custody", () => {
  before(async () => {
    await initDatabase();
    await sequelize.query("PRAGMA foreign_keys = ON;");
    admin = await User.findOne({ where: { email: "admin@ejemplo.com" } });
    parkingAdmin = await User.findOne({ where: { email: "parqueadero@ejemplo.com" } });
    citizen = await User.findOne({ where: { email: "usuario@ejemplo.com" } });
    adminCookie = makeCookieFor(admin);
    parkingCookie = makeCookieFor(parkingAdmin);
    citizenCookie = makeCookieFor(citizen);
  });

  after(async () => {
    await sequelize.close();
    try { fs.unlinkSync(tmpDb); } catch {}
  });

  it("enforces role permissions across all views and APIs", async () => {
    // Citizen receives 403 on every operational and admin view
    for (const viewUrl of [
      "/parqueadero/resumen",
      "/parqueadero/aforo",
      "/parqueadero/slots",
      "/parqueadero/llaves",
      "/admin/parqueaderos",
    ]) {
      const r = await invoke(viewUrl, { cookie: citizenCookie });
      assert.equal(r.status, 403, `Citizen must get 403 on ${viewUrl}`);
    }
    assert.equal((await invoke("/api/parking/my-zones", { cookie: citizenCookie })).status, 403);
    assert.equal((await invoke("/api/admin/parking", { cookie: citizenCookie })).status, 403);

    // Parking admin accesses all 4 operational views (200) but not global admin view (403)
    for (const viewUrl of [
      "/parqueadero/resumen",
      "/parqueadero/aforo",
      "/parqueadero/slots",
      "/parqueadero/llaves",
    ]) {
      const r = await invoke(viewUrl, { cookie: parkingCookie });
      assert.equal(r.status, 200, `Parking admin must get 200 on ${viewUrl}`);
      assert.match(r.data, /Operación/);
    }
    assert.equal((await invoke("/admin/parqueaderos", { cookie: parkingCookie })).status, 403);

    // Global admin accesses all 5 views (200)
    assert.equal((await invoke("/admin/parqueaderos", { cookie: adminCookie })).status, 200);
    assert.equal((await invoke("/parqueadero/resumen", { cookie: adminCookie })).status, 200);
  });

  it("scopes parking admin access strictly to assigned parking lots", async () => {
    const myZones = await invoke("/api/parking/my-zones", { cookie: parkingCookie });
    assert.equal(myZones.status, 200);
    assert.deepEqual(myZones.data.zones.map((z) => z.id), ["centro-a"]);

    // Own lot -> 200
    for (const ep of ["dashboard", "capacity", "slots", "keys"]) {
      assert.equal((await invoke(`/api/parking/centro-a/${ep}`, { cookie: parkingCookie })).status, 200);
    }
    // Unassigned lot -> 403
    for (const ep of ["dashboard", "capacity", "slots", "keys"]) {
      assert.equal((await invoke(`/api/parking/norte-b/${ep}`, { cookie: parkingCookie })).status, 403);
    }
    // Non-existent lot -> 404
    assert.equal((await invoke("/api/parking/inexistente/dashboard", { cookie: parkingCookie })).status, 404);
    // Global admin -> 200 on every lot
    assert.equal((await invoke("/api/parking/norte-b/dashboard", { cookie: adminCookie })).status, 200);
  });

  it("controls capacity and slots atomically with single source of truth", async () => {
    const ent = await invoke("/api/parking/centro-a/capacity/entry", {
      method: "POST",
      cookie: parkingCookie,
      body: { vehiclePlate: "TST-101" },
    });
    assert.equal(ent.status, 201);
    assert.equal(ent.data.breakdown.free, 13);
    assert.equal((await Zone.findByPk("centro-a")).availableSpots, 13);

    const ext = await invoke("/api/parking/centro-a/capacity/exit", {
      method: "POST",
      cookie: parkingCookie,
      body: { vehiclePlate: "TST-101" },
    });
    assert.equal(ext.status, 200);
    assert.equal(ext.data.breakdown.free, 14);

    // Full lot rejects entry with 409
    assert.equal(
      (await invoke("/api/parking/occidental-d/capacity/entry", {
        method: "POST",
        cookie: adminCookie,
        body: { vehiclePlate: "FUL-999" },
      })).status,
      409
    );

    // Create, disable (excluded from availableSpots), and delete slot
    const created = await invoke("/api/parking/centro-a/slots", {
      method: "POST",
      cookie: parkingCookie,
      body: { label: "Z-01" },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.breakdown.total, 21);
    assert.equal(created.data.breakdown.free, 15);

    const disabled = await invoke(`/api/parking/centro-a/slots/${created.data.slot.id}`, {
      method: "PATCH",
      cookie: parkingCookie,
      body: { status: "disabled" },
    });
    assert.equal(disabled.status, 200);
    assert.equal(disabled.data.breakdown.free, 14);
    assert.equal((await Zone.findByPk("centro-a")).availableSpots, 14);

    assert.equal(
      (await invoke(`/api/parking/centro-a/slots/${created.data.slot.id}`, {
        method: "DELETE",
        cookie: parkingCookie,
      })).status,
      200
    );

    // Zone cannot be deleted while it has slots (RESTRICT)
    await assert.rejects(() => Zone.destroy({ where: { id: "centro-a" } }));
  });

  it("tracks key custody lifecycle and blocks exit/cancel while keys are handed_over", async () => {
    const veh = await Vehicle.create({
      userId: citizen.id,
      plate: "KEY-777",
      brand: "Kia",
      model: "Picanto",
      year: 2024,
    });

    const payRes = await invoke("/api/payments", {
      method: "POST",
      cookie: citizenCookie,
      body: {
        zoneId: "centro-a",
        vehicleId: veh.id,
        hours: 2,
        method: "card",
        keyCustody: "pending_handover",
      },
    });
    assert.equal(payRes.status, 201);
    assert.equal(payRes.data.reservation.keyCustody, "pending_handover");

    const keysList = await invoke("/api/parking/centro-a/keys", { cookie: parkingCookie });
    const keyItem = keysList.data.items.find((k) => k.vehiclePlate === "KEY-777");
    assert.ok(keyItem && keyItem.status === "pending_handover");

    // Confirm receipt
    const rec = await invoke(`/api/parking/centro-a/keys/${keyItem.id}/receive`, {
      method: "POST",
      cookie: parkingCookie,
    });
    assert.equal(rec.status, 200);
    assert.equal(rec.data.item.status, "handed_over");
    assert.equal(rec.data.item.receivedBy, "Carlos Mejía");

    // Blocked while handed_over
    assert.equal(
      (await invoke("/api/parking/centro-a/capacity/exit", {
        method: "POST",
        cookie: parkingCookie,
        body: { slotId: keyItem.slotId },
      })).status,
      409
    );
    assert.equal(
      (await invoke(`/api/parking/centro-a/slots/${keyItem.slotId}`, {
        method: "PATCH",
        cookie: parkingCookie,
        body: { status: "free" },
      })).status,
      409
    );
    assert.equal(
      (await invoke(`/api/reservations/${payRes.data.reservation.id}/cancel`, {
        method: "POST",
        cookie: citizenCookie,
      })).status,
      409
    );

    // Dashboard reflects revenue & held keys
    const dash = await invoke("/api/parking/centro-a/dashboard", { cookie: parkingCookie });
    assert.equal(dash.status, 200);
    assert.equal(dash.data.keys.handedOver, 1);
    assert.equal(dash.data.revenueToday, 5000);

    // Confirm return -> exit now succeeds
    const ret = await invoke(`/api/parking/centro-a/keys/${keyItem.id}/return`, {
      method: "POST",
      cookie: parkingCookie,
    });
    assert.equal(ret.status, 200);
    assert.equal(ret.data.item.status, "returned");
    assert.equal(ret.data.item.returnedBy, "Carlos Mejía");

    assert.equal(
      (await invoke("/api/parking/centro-a/capacity/exit", {
        method: "POST",
        cookie: parkingCookie,
        body: { slotId: keyItem.slotId },
      })).status,
      200
    );
  });

  it("assigns, removes, and cascades parking admin records cleanly", async () => {
    const tempUser = await User.create({
      name: "Andrea Vélez",
      email: "andrea.test@ejemplo.com",
      password: "hashed-password",
      role: "Ciudadano",
    });

    const assign = await invoke("/api/admin/parking/sur-c/admins", {
      method: "POST",
      cookie: adminCookie,
      body: { userId: tempUser.id },
    });
    assert.equal(assign.status, 201);
    assert.equal(assign.data.assignment.rolePromoted, true);

    assert.equal(await ParkingAdmin.count({ where: { userId: tempUser.id } }), 1);

    const delUser = await invoke(`/api/admin/users/${tempUser.id}`, {
      method: "DELETE",
      cookie: adminCookie,
    });
    assert.equal(delUser.status, 200);
    assert.equal(await ParkingAdmin.count({ where: { userId: tempUser.id } }), 0);
  });
});
