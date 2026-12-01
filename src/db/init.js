import mysql from "mysql2/promise";
import sequelize, { usingMysql } from "./connection.js";
import { User, Zone, ParkingAdmin, Slot } from "../models/index.js";
import { hashPassword } from "../utils/password.js";

const ZONES = [
  { id: 'centro-a', name: 'Zona Centro A', shortName: 'Centro A', address: 'Calle 15 #8-20, Centro', price: 2500, availableSpots: 14, totalSpots: 20, schedule: '6:00 AM — 10:00 PM', positionTop: '22%', positionLeft: '18%' },
  { id: 'norte-b', name: 'Zona Norte B', shortName: 'Norte B', address: 'Carrera 10 #24-45, Norte', price: 3000, availableSpots: 3, totalSpots: 20, schedule: '7:00 AM — 9:00 PM', positionTop: '18%', positionLeft: '58%' },
  { id: 'sur-c', name: 'Zona Sur C', shortName: 'Sur C', address: 'Calle 80 #12-10, Sur', price: 2000, availableSpots: 12, totalSpots: 20, schedule: '24 Horas', positionTop: '55%', positionLeft: '30%' },
  { id: 'occidental-d', name: 'Zona Occidental D', shortName: 'Occ. D', address: 'Av. Américas #45-00', price: 2800, availableSpots: 0, totalSpots: 20, schedule: '6:00 AM — 11:00 PM', positionTop: '52%', positionLeft: '68%' }
];

const DEMO_USERS = [
  { email: 'usuario@ejemplo.com', password: 'password123', name: 'Thom Vargas', role: 'Ciudadano' },
  { email: 'admin@ejemplo.com', password: 'admin123', name: 'Administrador SIGMUI', role: 'Administrador' },
  { email: 'parqueadero@ejemplo.com', password: 'parking123', name: 'Carlos Mejía', role: 'Administrador de parqueadero' }
];

async function ensureUser({ email, password, name, role }) {
  const exists = await User.findOne({ where: { email } });
  if (exists) return { user: exists, created: false };
  const user = await User.create({ email, name, role, password: await hashPassword(password) });
  return { user, created: true };
}

async function seedZoneSlots(zone) {
  const existing = await Slot.count({ where: { zoneId: zone.id } });
  if (existing > 0) return;

  const total = Math.max(0, Number(zone.totalSpots) || 0);
  const freeTarget = Math.min(total, Math.max(0, Number(zone.availableSpots) || 0));
  const occupiedTarget = total - freeTarget;

  const rows = [];
  for (let i = 1; i <= total; i++) {
    const isOccupied = i <= occupiedTarget;
    rows.push({
      zoneId: zone.id,
      label: `A-${String(i).padStart(2, '0')}`,
      status: isOccupied ? 'occupied' : 'free',
      occupiedAt: isOccupied ? new Date() : null,
    });
  }
  if (rows.length > 0) {
    await Slot.bulkCreate(rows);
  }
}

async function seed() {
  if ((await Zone.count()) === 0) {
    await Zone.bulkCreate(ZONES);
  }

  // Asegura que cada parqueadero tenga sus slots iniciales (sin duplicar si ya existen)
  const allZones = await Zone.findAll();
  for (const z of allZones) {
    await seedZoneSlots(z);
  }

  // Cuentas de demostración: solo fuera de producción
  if (process.env.NODE_ENV !== 'production') {
    for (const demo of DEMO_USERS) {
      const { user, created } = await ensureUser(demo);
      if (demo.email === 'parqueadero@ejemplo.com' && created) {
        const defaultZone = await Zone.findByPk('centro-a');
        if (defaultZone) {
          await ParkingAdmin.findOrCreate({ where: { userId: user.id, zoneId: defaultZone.id } });
        }
      }
    }
  }

  // En producción el primer administrador se crea desde variables de entorno
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    await ensureUser({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
      name: process.env.ADMIN_NAME || 'Administrador',
      role: 'Administrador'
    });
  }
}

// Conecta, valida y sincroniza el esquema. Lanza error si no se puede conectar.
//   DB_SYNC=safe  (por defecto) crea las tablas que falten, sin tocar las existentes
//   DB_SYNC=alter ajusta las tablas existentes a los modelos (útil en desarrollo)
async function ensureMysqlDatabase() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
  });
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${process.env.DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await conn.end();
  }
}

export async function initDatabase() {
  if (usingMysql) await ensureMysqlDatabase();
  await sequelize.authenticate();

  const mode = (process.env.DB_SYNC || 'safe').toLowerCase();
  if (mode === 'alter') {
    await sequelize.sync({ alter: true });
  } else {
    await sequelize.sync();
  }

  await seed();

  console.log(
    usingMysql
      ? `Base de datos MySQL conectada (${process.env.DB_HOST}/${process.env.DB_NAME}), sync: ${mode}.`
      : `Base de datos SQLite local lista (${sequelize.options.storage}), sync: ${mode}.`
  );
}
