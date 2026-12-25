import { DealerDatabase, RepairCategory, VehicleModel } from '../types/dealer';

export function formatLocalDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return formatLocalDateISO(dt);
}

/**
 * Returns a clean empty database containing only the static Ford vehicle model
 * and repair category reference catalogs required by the UI forms.
 * No dummy customers, vehicles, bookings, technicians, parts, or chats are seeded.
 */
export function createSeedDatabase(): DealerDatabase {
  const vehicleModels: VehicleModel[] = [
    {
      id: 'f150',
      name: 'Ford F-150',
      yearRange: '2021–2026',
      bodyStyle: 'Pickup Truck',
      engineOptions: '3.5L EcoBoost V6 / 5.0L V8',
    },
    {
      id: 'explorer',
      name: 'Ford Explorer',
      yearRange: '2020–2026',
      bodyStyle: '3-Row SUV',
      engineOptions: '2.3L EcoBoost I4 / 3.0L V6',
    },
    {
      id: 'mustang',
      name: 'Ford Mustang',
      yearRange: '2022–2026',
      bodyStyle: 'Coupe / Convertible',
      engineOptions: '2.3L EcoBoost / 5.0L Coyote V8',
    },
    {
      id: 'escape',
      name: 'Ford Escape',
      yearRange: '2020–2026',
      bodyStyle: 'Compact SUV',
      engineOptions: '1.5L EcoBoost / 2.5L Hybrid',
    },
    {
      id: 'bronco',
      name: 'Ford Bronco',
      yearRange: '2021–2026',
      bodyStyle: 'Off-Road SUV',
      engineOptions: '2.3L EcoBoost / 2.7L V6',
    },
  ];

  const repairCategories: RepairCategory[] = [
    {
      id: 'engine_mechanical',
      name: 'Engine & Mechanical',
      description: 'Powertrain, cooling pump, timing belts, oil leaks, misfires.',
    },
    {
      id: 'brakes',
      name: 'Brakes',
      description: 'Pads, rotors, calipers, brake fluid, ABS sensors.',
    },
    {
      id: 'electrical',
      name: 'Electrical',
      description: 'Battery, alternator, starter, wiring harness, modules.',
    },
    {
      id: 'ac_cooling',
      name: 'AC & Cooling',
      description: 'Compressor, condenser, refrigerant charge, radiator, thermostat.',
    },
    {
      id: 'suspension_steering',
      name: 'Suspension & Steering',
      description: 'Struts, shocks, control arms, tie rods, wheel alignment.',
    },
  ];

  return {
    vehicleModels,
    repairCategories,
    customers: [],
    vehicles: [],
    technicians: [],
    parts: [],
    bookings: [],
    bookingAllocations: [],
    warranties: [],
    serviceRecords: [],
    serviceTasks: [],
    serviceParts: [],
    stockMovements: [],
    chatSessions: [],
    chatMessages: [],
  };
}
