import { prisma } from '../database/client';
import { Prisma, VehicleAssignment, DriverScore } from '@prisma/client';

export class DriverRepository {
  async findById(id: string) {
    const trimmed = (id || '').trim();
    if (!trimmed) return null;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);

    if (isUuid) {
      const byUuid = await prisma.driver.findFirst({
        where: {
          OR: [
            { id: trimmed },
            { userId: trimmed },
          ],
        },
        include: {
          user: true,
          vehicleAssignments: {
            where: { unassignedAt: null },
            include: { vehicle: true },
          },
        },
      });
      if (byUuid) return byUuid;
    }

    // Lookup by alternative identifiers (badges, license number, user email, phone, name)
    const cleanName = trimmed.replace(/^DRV-/i, '').replace(/[-_]/g, ' ').trim();
    return prisma.driver.findFirst({
      where: {
        OR: [
          { licenseNumber: { equals: trimmed, mode: 'insensitive' } },
          { badges: { has: `driver_code:${trimmed}` } },
          { badges: { has: `application_id:${trimmed}` } },
          { user: { email: { equals: trimmed, mode: 'insensitive' } } },
          { user: { phoneNumber: trimmed } },
          { user: { firstName: { equals: cleanName, mode: 'insensitive' } } },
          { user: { lastName: { equals: cleanName, mode: 'insensitive' } } },
        ],
      },
      include: {
        user: true,
        vehicleAssignments: {
          where: { unassignedAt: null },
          include: { vehicle: true },
        },
      },
    });
  }

  async findByUserId(userId: string) {
    const trimmed = (userId || '').trim();
    if (!trimmed) return null;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
    if (!isUuid) return this.findById(trimmed);

    return prisma.driver.findUnique({
      where: { userId: trimmed },
      include: {
        user: true,
        vehicleAssignments: {
          where: { unassignedAt: null },
          include: { vehicle: true },
        },
      },
    });
  }

  async create(data: Prisma.DriverCreateInput) {
    return prisma.driver.create({
      data,
      include: { user: true },
    });
  }

  async update(id: string, data: Prisma.DriverUpdateInput) {
    const trimmed = (id || '').trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
    let targetDriverId = trimmed;

    if (!isUuid) {
      const resolved = await this.findById(trimmed);
      if (!resolved) {
        throw new Error(`Cannot update: Operator '${id}' not found in database.`);
      }
      targetDriverId = resolved.id;
    }

    return prisma.driver.update({
      where: { id: targetDriverId },
      data,
      include: { user: true },
    });
  }

  async findMany(params: {
    skip?: number;
    take?: number;
    where?: Prisma.DriverWhereInput;
    orderBy?: Prisma.DriverOrderByWithRelationInput;
  }) {
    return prisma.driver.findMany({
      ...params,
      include: {
        user: true,
        vehicleAssignments: {
          where: { unassignedAt: null },
          include: { vehicle: true },
        },
      },
    });
  }

  async count(where?: Prisma.DriverWhereInput): Promise<number> {
    return prisma.driver.count({ where });
  }

  async assignVehicle(
    driverId: string,
    vehicleId: string
  ): Promise<VehicleAssignment> {
    // End any current active assignment for this driver
    await prisma.vehicleAssignment.updateMany({
      where: { driverId, unassignedAt: null },
      data: { unassignedAt: new Date() },
    });

    // End any current active assignment for this vehicle
    await prisma.vehicleAssignment.updateMany({
      where: { vehicleId, unassignedAt: null },
      data: { unassignedAt: new Date() },
    });

    // Register new vehicle allocation
    return prisma.vehicleAssignment.create({
      data: {
        driverId,
        vehicleId,
      },
    });
  }

  async unassignVehicle(driverId: string): Promise<Prisma.BatchPayload> {
    return prisma.vehicleAssignment.updateMany({
      where: { driverId, unassignedAt: null },
      data: { unassignedAt: new Date() },
    });
  }

  async getScoresTrend(driverId: string, limit = 30): Promise<DriverScore[]> {
    return prisma.driverScore.findMany({
      where: { driverId },
      orderBy: { date: 'desc' },
      take: limit,
    });
  }

  async recordScore(
    driverId: string,
    safetyScore: number,
    riskScore: number,
    date: Date
  ): Promise<DriverScore> {
    return prisma.driverScore.create({
      data: {
        driverId,
        safetyScore,
        riskScore,
        date,
      },
    });
  }

  async delete(id: string) {
    const trimmed = (id || '').trim();
    if (!trimmed) return null;

    // 1. Resolve Driver and User records
    const driver = await this.findById(trimmed);
    let realDriverId: string | null = driver?.id || null;
    let realUserId: string | null = driver?.userId || null;

    // If driver table record not found, check if trimmed id belongs to a User directly
    if (!realUserId) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
      let user = null;
      if (isUuid) {
        user = await prisma.user.findUnique({
          where: { id: trimmed },
          include: { driverProfile: true },
        }).catch(() => null);
      }
      if (!user) {
        const cleanName = trimmed.replace(/^DRV-/i, '').replace(/[-_]/g, ' ').trim();
        user = await prisma.user.findFirst({
          where: {
            OR: [
              { email: { equals: trimmed, mode: 'insensitive' } },
              { phoneNumber: trimmed },
              { firstName: { equals: cleanName, mode: 'insensitive' } },
              { lastName: { equals: cleanName, mode: 'insensitive' } },
            ],
          },
          include: { driverProfile: true },
        }).catch(() => null);
      }

      if (user) {
        realUserId = user.id;
        if (user.driverProfile) {
          realDriverId = user.driverProfile.id;
        }
      }
    }

    if (!realDriverId && !realUserId) {
      return { id: trimmed, status: 'REMOVED_FROM_REGISTRY' };
    }

    // 2. Cascade purge dependent tables in exact foreign key sequence to avoid Postgres constraint violations
    if (realDriverId) {
      // 2a. Vehicle Assignments
      await prisma.vehicleAssignment.deleteMany({ where: { driverId: realDriverId } }).catch(() => {});

      // 2b. Driver Scores
      await prisma.driverScore.deleteMany({ where: { driverId: realDriverId } }).catch(() => {});

      // 2c. Media (must be deleted before crash reports)
      await prisma.media.deleteMany({
        where: {
          OR: [
            { driverId: realDriverId },
            { crashReport: { driverId: realDriverId } },
          ],
        },
      }).catch(() => {});

      // 2d. Crash Reports
      await prisma.crashReport.deleteMany({ where: { driverId: realDriverId } }).catch(() => {});

      // 2e. Event Evidence for events of this driver
      try {
        const events = await prisma.event.findMany({
          where: { driverId: realDriverId },
          select: { id: true },
        });
        const eventIds = events.map((e) => e.id);
        if (eventIds.length > 0) {
          await prisma.eventEvidence.deleteMany({
            where: { eventId: { in: eventIds } },
          }).catch(() => {});
        }
      } catch (_) {}

      // 2f. Events
      await prisma.event.deleteMany({ where: { driverId: realDriverId } }).catch(() => {});

      // 2g. Trip Points
      await prisma.tripPoint.deleteMany({
        where: { trip: { driverId: realDriverId } },
      }).catch(() => {});

      // 2h. Trips
      await prisma.trip.deleteMany({ where: { driverId: realDriverId } }).catch(() => {});

      // 2i. Delete driver record
      await prisma.driver.delete({ where: { id: realDriverId } }).catch(() => null);
    }

    // 3. Delete linked user notifications, audit logs, and user record
    if (realUserId) {
      await prisma.notification.deleteMany({ where: { userId: realUserId } }).catch(() => {});
      await prisma.auditLog.deleteMany({ where: { userId: realUserId } }).catch(() => {});
      await prisma.user.delete({ where: { id: realUserId } }).catch(() => null);
    }

    return driver || { id: realDriverId || trimmed, userId: realUserId, status: 'REMOVED_FROM_REGISTRY' };
  }
}
export const driverRepository = new DriverRepository();
