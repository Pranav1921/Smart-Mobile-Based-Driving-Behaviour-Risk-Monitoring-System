export function isDbConnectionError(err: any): boolean {
  if (!err) return false;
  const name = String(err.name || '');
  const msg = String(err.message || '');
  return (
    name === 'PrismaClientInitializationError' ||
    msg.includes("Can't reach database server") ||
    msg.includes('ECONNREFUSED') ||
    msg.includes('Connection refused')
  );
}

export interface MemoryApplication {
  id: string;
  driverId: string;
  userId: string;
  applicationId: string;
  licenseNumber: string;
  status: 'PENDING_APPROVAL' | 'ACTIVE' | 'REJECTED';
  badges: string[];
  createdAt: string;
  driverCode?: string;
  tempPassword?: string;
  password?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  familyRelationship?: string;
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phoneNumber: string;
    zone: string;
    organizationId: string;
  };
}

const memoryApplications: MemoryApplication[] = [
  {
    id: 'mem-app-101',
    driverId: 'mem-app-101',
    userId: 'mem-user-101',
    applicationId: 'REQ-2026-4101',
    licenseNumber: 'KA21 20210008452',
    status: 'PENDING_APPROVAL',
    badges: [
      'application_id:REQ-2026-4101',
      'applied_vehicle:Scooter',
      'applied_vehicle_name:TVS iQube Electric',
      'applied_vehicle_plate:KA-21-EQ-1142',
    ],
    createdAt: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
    emergencyName: 'Raghavendra Bhat',
    emergencyPhone: '+91 94482 11223',
    familyRelationship: 'Father',
    user: {
      id: 'mem-user-101',
      firstName: 'Vikram',
      lastName: 'Bhat',
      email: 'vikram.bhat@smartdrive.ai',
      phoneNumber: '+91 98451 22334',
      zone: 'Karnataka, Dakshina Kannada, Puttur',
      organizationId: 'org-smartdrive-default',
    },
  },
  {
    id: 'mem-app-102',
    driverId: 'mem-app-102',
    userId: 'mem-user-102',
    applicationId: 'REQ-2026-4102',
    licenseNumber: 'KA19 20200019283',
    status: 'PENDING_APPROVAL',
    badges: [
      'application_id:REQ-2026-4102',
      'applied_vehicle:Van',
      'applied_vehicle_name:Tata Ace Gold EV',
      'applied_vehicle_plate:KA-19-EV-7721',
    ],
    createdAt: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
    emergencyName: 'Meenakshi Alva',
    emergencyPhone: '+91 94481 99887',
    familyRelationship: 'Spouse',
    user: {
      id: 'mem-user-102',
      firstName: 'Pradeep',
      lastName: 'Alva',
      email: 'pradeep.alva@smartdrive.ai',
      phoneNumber: '+91 99001 55443',
      zone: 'Karnataka, Dakshina Kannada, Mangaluru',
      organizationId: 'org-smartdrive-default',
    },
  },
];

export function addMemoryApplication(data: {
  name: string;
  email: string;
  phoneNumber?: string;
  zone?: string;
  regionId?: string;
  licenseNumber: string;
  vehicleType?: string;
  vehicleName?: string;
  vehiclePlateNumber?: string;
  vehiclePlate?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  familyRelationship?: string;
}) {
  const parts = (data.name || 'Driver Candidate').trim().split(' ');
  const firstName = parts[0];
  const lastName = parts.slice(1).join(' ') || '';
  const region = (data.zone || data.regionId || 'Karnataka, Dakshina Kannada, Puttur').trim();
  const applicationId = `REQ-2026-${Math.floor(1000 + Math.random() * 9000)}`;
  const id = `mem-app-${Date.now()}`;
  const userId = `mem-user-${Date.now()}`;
  const plate = (data.vehiclePlateNumber || data.vehiclePlate || 'KA-19-PT-2026').toUpperCase();

  const record: MemoryApplication = {
    id,
    driverId: id,
    userId,
    applicationId,
    licenseNumber: (data.licenseNumber || 'KA21 20220001234').toUpperCase(),
    status: 'PENDING_APPROVAL',
    badges: [
      `application_id:${applicationId}`,
      `applied_vehicle:${data.vehicleType || 'Scooter'}`,
      `applied_vehicle_name:${data.vehicleName || 'Tata Ace Gold EV'}`,
      `applied_vehicle_plate:${plate}`,
    ],
    createdAt: new Date().toISOString(),
    emergencyName: data.emergencyName || data.emergencyContactName,
    emergencyPhone: data.emergencyPhone || data.emergencyContactPhone,
    familyRelationship: data.familyRelationship,
    user: {
      id: userId,
      firstName,
      lastName,
      email: data.email,
      phoneNumber: data.phoneNumber || '+91 98000 00000',
      zone: region,
      organizationId: 'org-smartdrive-default',
    },
  };

  memoryApplications.unshift(record);
  return {
    applicationId,
    trackingId: applicationId,
    driverId: id,
    status: 'PENDING_APPROVAL',
    email: data.email,
    zone: region,
  };
}

export function getMemoryPendingApplications(zone?: string | null): MemoryApplication[] {
  const pending = memoryApplications.filter((a) => a.status === 'PENDING_APPROVAL');
  if (!zone || zone.trim() === '' || zone.toLowerCase() === 'all') {
    return pending;
  }
  const cleanZone = zone.replace(/(_hq|_hub|_taluk|_zone|_city)/gi, ' ').trim().toLowerCase();
  const tokens = cleanZone.split(/[,_\s]+/).filter((t) => t.length >= 2);
  return pending.filter((a) => {
    const z = (a.user.zone || '').toLowerCase();
    return z.includes(cleanZone) || tokens.some((t) => z.includes(t));
  });
}

export function approveMemoryApplication(driverId: string) {
  const app = memoryApplications.find(
    (a) => a.id === driverId || a.driverId === driverId || a.userId === driverId || a.applicationId === driverId
  );
  if (!app) return null;

  const zoneParts = (app.user.zone || 'PTR').split(',');
  const mainZone = (zoneParts[zoneParts.length - 1] || 'PTR').trim();
  const zoneCode = mainZone.substring(0, 3).toUpperCase().replace(/[^A-Z]/g, 'PTR') || 'PTR';
  const driverCode = `DRV-${zoneCode}-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`;
  const tempPassword = `SmartPass#${Math.floor(1000 + Math.random() * 9000)}`;

  app.status = 'ACTIVE';
  app.driverCode = driverCode;
  app.tempPassword = tempPassword;
  app.password = tempPassword;
  app.badges = [
    ...app.badges.filter((b) => !b.startsWith('driver_code:') && b !== 'must_change_password'),
    `driver_code:${driverCode}`,
    'must_change_password',
    'parivahan_verified',
  ];

  return {
    success: true,
    driverCode,
    tempPassword,
    driver: app,
    message: `Driver approved successfully! Credentials sent to ${app.user.email}`,
  };
}

export function rejectMemoryApplication(driverId: string, reason?: string) {
  const app = memoryApplications.find(
    (a) => a.id === driverId || a.driverId === driverId || a.userId === driverId || a.applicationId === driverId
  );
  if (!app) return null;

  app.status = 'REJECTED';
  app.badges = [...app.badges, `rejection_reason:${reason || 'Documents could not be verified'}`];

  return {
    success: true,
    driver: app,
    message: 'Driver application rejected',
  };
}

export function findMemoryApplication(query: {
  email?: string;
  trackingId?: string;
  licenseNumber?: string;
}): MemoryApplication | null {
  const email = (query.email || '').trim().toLowerCase();
  const trackingId = (query.trackingId || '').trim();
  const licenseNumber = (query.licenseNumber || '').trim().toUpperCase();

  return (
    memoryApplications.find((a) => {
      if (email && a.user.email.toLowerCase() === email) return true;
      if (trackingId && (a.applicationId === trackingId || a.id === trackingId)) return true;
      if (licenseNumber && a.licenseNumber.toUpperCase() === licenseNumber) return true;
      return false;
    }) || null
  );
}

export function findMemoryDriverForLogin(identifier: string): MemoryApplication | null {
  const lower = identifier.trim().toLowerCase();
  return (
    memoryApplications.find((a) => {
      if (a.user.email.toLowerCase() === lower) return true;
      if (a.driverCode && a.driverCode.toLowerCase() === lower) return true;
      if (a.badges.some((b) => b.toLowerCase() === `driver_code:${lower}`)) return true;
      return false;
    }) || null
  );
}

export function updateMemoryDriverPassword(identifier: string, newPassword: string): MemoryApplication | null {
  const app = findMemoryDriverForLogin(identifier);
  if (!app) return null;
  app.password = newPassword;
  app.badges = app.badges.filter((b) => b !== 'must_change_password');
  return app;
}

const seedActiveMockDrivers: any[] = [
  {
    id: 'DRV-SCOOT-01',
    driverId: 'DRV-SCOOT-01',
    userId: 'mem-user-scoot-01',
    licenseNumber: 'KA21 20190004401',
    status: 'ACTIVE',
    safetyScore: 98,
    xp: 1420,
    trips: 42,
    badges: [
      'driver_code:DRV-SCOOT-01',
      'applied_vehicle:Scooter',
      'applied_vehicle_name:Ather 450X Electric',
      'applied_vehicle_plate:KA-19-SC-4401',
      'parivahan_verified',
    ],
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 30).toISOString(),
    user: {
      id: 'mem-user-scoot-01',
      firstName: 'Ananya',
      lastName: 'Rao',
      email: 'ananya.rao@smartdrive.ai',
      phoneNumber: '+91 98450 44011',
      zone: 'Karnataka, Dakshina Kannada, Puttur',
      organizationId: 'org-smartdrive-default',
    },
    vehicleAssignments: [
      {
        vehicle: {
          id: 'veh-scoot-01',
          make: 'Ather',
          model: '450X Electric',
          vehicleType: 'SCOOTER',
          licensePlate: 'KA-19-SC-4401',
        },
      },
    ],
  },
  {
    id: 'DRV-CAB-04',
    driverId: 'DRV-CAB-04',
    userId: 'mem-user-cab-04',
    licenseNumber: 'KA19 20180005541',
    status: 'ACTIVE',
    safetyScore: 92,
    xp: 980,
    trips: 28,
    badges: [
      'driver_code:DRV-CAB-04',
      'applied_vehicle:Car',
      'applied_vehicle_name:Maruti Suzuki Dzire',
      'applied_vehicle_plate:KA-19-CB-5541',
      'parivahan_verified',
    ],
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 20).toISOString(),
    user: {
      id: 'mem-user-cab-04',
      firstName: 'Mohammed',
      lastName: 'Rafiq',
      email: 'mohammed.rafiq@smartdrive.ai',
      phoneNumber: '+91 98450 55412',
      zone: 'Karnataka, Dakshina Kannada, Mangaluru',
      organizationId: 'org-smartdrive-default',
    },
    vehicleAssignments: [
      {
        vehicle: {
          id: 'veh-cab-04',
          make: 'Maruti Suzuki',
          model: 'Dzire',
          vehicleType: 'CAR',
          licensePlate: 'KA-19-CB-5541',
        },
      },
    ],
  },
];

export function getMemoryActiveDrivers(zone?: string | null) {
  const approvedApps = memoryApplications
    .filter((a) => a.status === 'ACTIVE')
    .map((a) => ({
      ...a,
      safetyScore: 100,
      xp: 100,
      trips: 0,
      vehicleAssignments: [],
    }));
  const all = [...approvedApps, ...seedActiveMockDrivers];
  if (!zone || zone.trim() === '' || zone.toLowerCase() === 'all') {
    return { drivers: all, count: all.length };
  }
  const cleanZone = zone.replace(/(_hq|_hub|_taluk|_zone|_city)/gi, ' ').trim().toLowerCase();
  const tokens = cleanZone.split(/[,_\s]+/).filter((t) => t.length >= 2);
  const filtered = all.filter((d) => {
    const z = (d.user?.zone || '').toLowerCase();
    return z.includes(cleanZone) || tokens.some((t) => z.includes(t));
  });
  return { drivers: filtered, count: filtered.length };
}
