import { Router } from 'express';
import { driverController } from '../controllers/driver.controller';
import { authenticate, authorize } from '../middleware/auth.middleware';
import { validateRequest } from '../middleware/validation.middleware';
import {
  updateProfileSchema,
  assignVehicleSchema,
} from '../validators/driver.validator';
import { Role } from '@prisma/client';
import { prisma } from '../database/client';

const router = Router();

// Public or demo discovery of registered/active drivers (unauthenticated)
router.get('/public-list', async (_req, res) => {
  try {
    const dbDrivers = await prisma.driver.findMany({
      include: {
        user: true,
        vehicleAssignments: {
          include: {
            vehicle: true
          }
        }
      },
      take: 50
    });
    const { socketManager } = await import('../sockets/socket.manager');
    const liveMap = socketManager.getLiveDrivers();
    const cleanLive = liveMap.filter((d: any) => {
      const id = String(d.id || d.driverId || '');
      const name = String(d.name || d.driverName || '').toLowerCase();
      return !id.startsWith('DRV-') && !name.includes('ramesh') && !name.includes('karthik') && !name.includes('ganesh') && !name.includes('suresh') && id !== 'agent-x';
    });

    const formatted = dbDrivers
      .map((d: any) => {
        const name = `${d.user?.firstName || ''} ${d.user?.lastName || ''}`.trim() || 'Driver';
        const va = d.vehicleAssignments?.[0]?.vehicle;
        const vehicle = va ? `${va.make} ${va.model}` : 'Vehicle';
        const plate = va?.licensePlate || d.licenseNumber || '---';
        return {
          id: d.id,
          driverId: d.id,
          name,
          vehicle,
          plate,
          licenseNumber: d.licenseNumber,
          status: d.status
        };
      })
      .filter((d: any) => {
        const name = d.name.toLowerCase();
        return !name.includes('ramesh') && !name.includes('karthik') && !name.includes('ganesh') && !name.includes('suresh');
      });

    return res.json({ success: true, data: formatted, live: cleanLive });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message });
  }
});

// Secure remaining routes with authentication middleware
router.use(authenticate);

router.get(
  '/',
  authorize(Role.SUPER_ADMIN, Role.FLEET_ADMIN, Role.FLEET_MANAGER),
  driverController.getList
);

// Regional Safety & Eco-Driving Leaderboard
router.get(
  '/leaderboard',
  authorize(Role.SUPER_ADMIN, Role.FLEET_ADMIN, Role.FLEET_MANAGER, Role.DRIVER),
  driverController.getLeaderboard
);

// Pending driver onboarding applications (Zone-aware)
router.get(
  '/pending',
  authorize(Role.SUPER_ADMIN, Role.FLEET_ADMIN, Role.FLEET_MANAGER),
  driverController.getPendingApplications
);

// Parivahan National Register DL verification
router.post(
  '/verify-license',
  authorize(Role.SUPER_ADMIN, Role.FLEET_ADMIN, Role.FLEET_MANAGER),
  driverController.verifyDrivingLicense
);

// Approve and issue credentials
router.post(
  '/:id/approve',
  authorize(Role.SUPER_ADMIN, Role.FLEET_ADMIN, Role.FLEET_MANAGER),
  driverController.approveApplication
);

// Reject application
router.post(
  '/:id/reject',
  authorize(Role.SUPER_ADMIN, Role.FLEET_ADMIN, Role.FLEET_MANAGER),
  driverController.rejectApplication
);

// Resend credentials and password via email
router.post(
  '/:id/resend-credentials',
  authorize(Role.SUPER_ADMIN, Role.FLEET_ADMIN, Role.FLEET_MANAGER),
  driverController.resendCredentials
);

router.get('/:id', driverController.getProfile);

router.put(
  '/:id',
  validateRequest(updateProfileSchema),
  driverController.updateProfile
);

router.post(
  '/:id/assign',
  authorize(Role.SUPER_ADMIN, Role.FLEET_ADMIN, Role.FLEET_MANAGER),
  validateRequest(assignVehicleSchema),
  driverController.assignVehicle
);

router.post(
  '/:id/unassign',
  authorize(Role.SUPER_ADMIN, Role.FLEET_ADMIN, Role.FLEET_MANAGER),
  driverController.unassignVehicle
);

router.get('/:id/scores-trend', driverController.getScoresTrend);

router.delete(
  '/:id',
  authorize(Role.SUPER_ADMIN, Role.FLEET_ADMIN, Role.FLEET_MANAGER),
  driverController.deleteDriver
);

export default router;
