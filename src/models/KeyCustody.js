import { DataTypes } from 'sequelize';
import sequelize from '../db/connection.js';

// Estados de custodia de llaves:
//  - keeps_keys: el ciudadano conserva sus llaves
//  - pending_handover: el ciudadano indicó al reservar que dejará las llaves ("Por entregar")
//  - handed_over: el administrador confirmó haber recibido las llaves ("En custodia")
//  - returned: el administrador confirmó haberlas devuelto ("Devueltas")
export const KEY_CUSTODY_STATUSES = [
  'keeps_keys',
  'pending_handover',
  'handed_over',
  'returned',
];

const KeyCustody = sequelize.define('KeyCustody', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },
  zoneId: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  reservationId: {
    type: DataTypes.INTEGER,
    allowNull: true,
    unique: true,
  },
  slotId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  vehiclePlate: {
    type: DataTypes.STRING(10),
    allowNull: false,
  },
  customerName: {
    type: DataTypes.STRING(80),
    allowNull: true,
  },
  status: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'keeps_keys',
    validate: { isIn: [KEY_CUSTODY_STATUSES] },
  },
  receivedById: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  receivedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  returnedById: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  returnedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  notes: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
}, {
  timestamps: true,
});

export default KeyCustody;
