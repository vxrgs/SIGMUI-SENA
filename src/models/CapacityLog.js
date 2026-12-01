import { DataTypes } from 'sequelize';
import sequelize from '../db/connection.js';

export const CAPACITY_MOVEMENTS = ['entry', 'exit', 'adjustment'];

// Registro de ingresos, salidas y ajustes de aforo por parqueadero.
const CapacityLog = sequelize.define('CapacityLog', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },
  zoneId: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  userId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  slotLabel: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  vehiclePlate: {
    type: DataTypes.STRING(10),
    allowNull: true,
  },
  movement: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: { isIn: [CAPACITY_MOVEMENTS] },
  },
  occupiedAfter: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  totalAfter: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
}, {
  timestamps: true,
});

export default CapacityLog;
