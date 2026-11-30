import { DataTypes } from 'sequelize';
import sequelize from '../db/connection.js';

// Relación usuario <-> parqueadero (Zone).
// Permite que un Administrador de parqueadero gestione uno o varios parqueaderos
// y que un parqueadero pueda tener más de un administrador asignado.
const ParkingAdmin = sequelize.define('ParkingAdmin', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },
  userId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  zoneId: {
    type: DataTypes.STRING,
    allowNull: false,
  },
}, {
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['userId', 'zoneId'],
    },
  ],
});

export default ParkingAdmin;
