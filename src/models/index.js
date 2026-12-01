import User from './User.js';
import Zone from './Zone.js';
import Vehicle from './Vehicle.js';
import Reservation from './Reservation.js';
import Payment from './Payment.js';
import ParkingAdmin from './ParkingAdmin.js';
import Slot from './Slot.js';
import CapacityLog from './CapacityLog.js';
import KeyCustody from './KeyCustody.js';

// Relaciones. El borrado en cascada se aplica en la propia base de datos:
//  - Borrar un usuario borra sus vehículos, reservas, pagos y asignaciones de parqueadero.
//  - Borrar un vehículo NO borra el historial: la reserva queda con vehicleId = NULL
//    (la placa se conserva en Reservation.vehiclePlate).
//  - Una zona con reservas o slots no se puede borrar (RESTRICT).
User.hasMany(Vehicle, { foreignKey: { name: 'userId', allowNull: false }, onDelete: 'CASCADE' });
Vehicle.belongsTo(User, { foreignKey: { name: 'userId', allowNull: false } });

User.hasMany(Reservation, { foreignKey: { name: 'userId', allowNull: false }, onDelete: 'CASCADE' });
Reservation.belongsTo(User, { foreignKey: { name: 'userId', allowNull: false } });

Zone.hasMany(Reservation, { foreignKey: { name: 'zoneId', allowNull: false }, onDelete: 'RESTRICT' });
Reservation.belongsTo(Zone, { foreignKey: { name: 'zoneId', allowNull: false } });

Vehicle.hasMany(Reservation, { foreignKey: { name: 'vehicleId', allowNull: true }, onDelete: 'SET NULL' });
Reservation.belongsTo(Vehicle, { foreignKey: { name: 'vehicleId', allowNull: true } });

Reservation.hasMany(Payment, { foreignKey: { name: 'reservationId', allowNull: false }, onDelete: 'CASCADE' });
Payment.belongsTo(Reservation, { foreignKey: { name: 'reservationId', allowNull: false } });

User.hasMany(Payment, { foreignKey: { name: 'userId', allowNull: false }, onDelete: 'CASCADE' });
Payment.belongsTo(User, { foreignKey: { name: 'userId', allowNull: false } });

User.hasMany(ParkingAdmin, { foreignKey: { name: 'userId', allowNull: false }, onDelete: 'CASCADE' });
ParkingAdmin.belongsTo(User, { foreignKey: { name: 'userId', allowNull: false } });

Zone.hasMany(ParkingAdmin, { foreignKey: { name: 'zoneId', allowNull: false }, onDelete: 'CASCADE' });
ParkingAdmin.belongsTo(Zone, { foreignKey: { name: 'zoneId', allowNull: false } });

Zone.hasMany(Slot, { foreignKey: { name: 'zoneId', allowNull: false }, onDelete: 'RESTRICT' });
Slot.belongsTo(Zone, { foreignKey: { name: 'zoneId', allowNull: false } });

Reservation.hasOne(Slot, { foreignKey: { name: 'reservationId', allowNull: true }, onDelete: 'SET NULL' });
Slot.belongsTo(Reservation, { foreignKey: { name: 'reservationId', allowNull: true } });

Zone.hasMany(CapacityLog, { foreignKey: { name: 'zoneId', allowNull: false }, onDelete: 'CASCADE' });
CapacityLog.belongsTo(Zone, { foreignKey: { name: 'zoneId', allowNull: false } });

User.hasMany(CapacityLog, { foreignKey: { name: 'userId', allowNull: true }, onDelete: 'SET NULL' });
CapacityLog.belongsTo(User, { foreignKey: { name: 'userId', allowNull: true } });

Zone.hasMany(KeyCustody, { foreignKey: { name: 'zoneId', allowNull: false }, onDelete: 'CASCADE' });
KeyCustody.belongsTo(Zone, { foreignKey: { name: 'zoneId', allowNull: false } });

Reservation.hasOne(KeyCustody, { foreignKey: { name: 'reservationId', allowNull: true }, onDelete: 'CASCADE' });
KeyCustody.belongsTo(Reservation, { foreignKey: { name: 'reservationId', allowNull: true } });

Slot.hasMany(KeyCustody, { foreignKey: { name: 'slotId', allowNull: true }, onDelete: 'SET NULL' });
KeyCustody.belongsTo(Slot, { foreignKey: { name: 'slotId', allowNull: true } });

User.hasMany(KeyCustody, { as: 'receivedKeys', foreignKey: { name: 'receivedById', allowNull: true }, onDelete: 'SET NULL' });
KeyCustody.belongsTo(User, { as: 'receivedBy', foreignKey: { name: 'receivedById', allowNull: true } });

User.hasMany(KeyCustody, { as: 'returnedKeys', foreignKey: { name: 'returnedById', allowNull: true }, onDelete: 'SET NULL' });
KeyCustody.belongsTo(User, { as: 'returnedBy', foreignKey: { name: 'returnedById', allowNull: true } });

User.belongsToMany(Zone, {
  through: ParkingAdmin,
  as: 'managedZones',
  foreignKey: 'userId',
  otherKey: 'zoneId',
});
Zone.belongsToMany(User, {
  through: ParkingAdmin,
  as: 'administrators',
  foreignKey: 'zoneId',
  otherKey: 'userId',
});

export { User, Zone, Vehicle, Reservation, Payment, ParkingAdmin, Slot, CapacityLog, KeyCustody };
