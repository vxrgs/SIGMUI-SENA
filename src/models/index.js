import User from './User.js';
import Zone from './Zone.js';
import Vehicle from './Vehicle.js';
import Reservation from './Reservation.js';
import Payment from './Payment.js';
import ParkingAdmin from './ParkingAdmin.js';

// Relaciones. El borrado en cascada se aplica en la propia base de datos:
//  - Borrar un usuario borra sus vehículos, reservas, pagos y asignaciones de parqueadero.
//  - Borrar un vehículo NO borra el historial: la reserva queda con vehicleId = NULL
//    (la placa se conserva en Reservation.vehiclePlate).
//  - Una zona con reservas no se puede borrar (RESTRICT); al borrar una zona sin reservas,
//    sus asignaciones en ParkingAdmin se eliminan en cascada.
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

export { User, Zone, Vehicle, Reservation, Payment, ParkingAdmin };
