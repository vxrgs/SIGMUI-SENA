import { DataTypes } from 'sequelize';
import sequelize from '../db/connection.js';

export const SLOT_STATUSES = ['free', 'occupied', 'reserved', 'disabled'];

// Cupo individual dentro de un parqueadero (Zone).
// Es la fuente única de verdad para `totalSpots` y `availableSpots` de la zona.
const Slot = sequelize.define('Slot', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },
  zoneId: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  label: {
    type: DataTypes.STRING(20),
    allowNull: false,
  },
  status: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'free',
    validate: { isIn: [SLOT_STATUSES] },
  },
  vehiclePlate: {
    type: DataTypes.STRING(10),
    allowNull: true,
  },
  reservationId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  occupiedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
}, {
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['zoneId', 'label'],
    },
  ],
});

export default Slot;
