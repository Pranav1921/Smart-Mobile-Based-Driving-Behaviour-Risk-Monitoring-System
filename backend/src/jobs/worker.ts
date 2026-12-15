import { Worker, Job } from 'bullmq';
import { redisConnection } from './queue';
import { aiService } from '../ai/ai.service';
import { reportService } from '../services/report.service';
import { logger } from '../config/logger';
import fs from 'fs';
import path from 'path';

// AI Trip Evaluation Background Worker
const aiWorker = new Worker(
  'ai-evaluation',
  async (job: Job) => {
    logger.info(`Starting BullMQ AI evaluation job: ${job.id}`);
    const { tripId } = job.data;
    try {
      const evaluation = await aiService.evaluateTripSafety(tripId);
      logger.info(
        `AI safety evaluation completed for trip ${tripId}. Score: ${evaluation.safetyScore}`
      );
      return evaluation;
    } catch (error) {
      logger.error(`AI safety evaluation failed for trip ${tripId}:`, error);
      throw error;
    }
  },
  { connection: redisConnection }
);

// Report Generation Background Worker
const reportWorker = new Worker(
  'report-generation',
  async (job: Job) => {
    logger.info(`Starting BullMQ report generation job: ${job.id}`);
    const { organizationId, format, startDate, endDate } = job.data;
    try {
      const reportFormat = (format || 'pdf').toUpperCase() as 'PDF' | 'EXCEL' | 'CSV';
      const buffer = await reportService.generateFleetReport(
        organizationId,
        reportFormat,
        new Date(startDate),
        new Date(endDate)
      );

      const ext = reportFormat === 'EXCEL' ? 'xlsx' : (reportFormat === 'CSV' ? 'csv' : 'pdf');
      const fileName = `fleet-report-${Date.now()}.${ext}`;
      const uploadDir = process.env.LOCAL_STORAGE_DIR || './uploads';
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      const filePath = path.join(uploadDir, fileName);
      fs.writeFileSync(filePath, buffer);
      return { fileName, filePath, format };
    } catch (error) {
      logger.error(`Report generation failed for job ${job.id}:`, error);
      throw error;
    }
  },
  { connection: redisConnection }
);

// Emergency Notification Dispatch Background Worker
const notificationWorker = new Worker(
  'notification-dispatch',
  async (job: Job) => {
    logger.info(`Starting emergency notification dispatch job: ${job.id}`);
    const { crashId, driverId, emergencyContacts } = job.data;
    try {
      logger.info(
        `Simulating SMS/Email dispatch for crash ${crashId} of driver ${driverId}`
      );
      return { status: 'DISPATCHED', contactsAlerted: emergencyContacts?.length || 0 };
    } catch (error) {
      logger.error(`Notification dispatch failed for job ${job.id}:`, error);
      throw error;
    }
  },
  { connection: redisConnection }
);

// Listeners
aiWorker.on('failed', (job, err) => {
  logger.error(`AI Evaluation job failed: ${job?.id}`, err);
});
aiWorker.on('error', () => {});

reportWorker.on('failed', (job, err) => {
  logger.error(`Report Generation job failed: ${job?.id}`, err);
});
reportWorker.on('error', () => {});

notificationWorker.on('failed', (job, err) => {
  logger.error(`Notification Dispatch job failed: ${job?.id}`, err);
});
notificationWorker.on('error', () => {});

logger.info('BullMQ background workers initialized.');

export { aiWorker, reportWorker, notificationWorker };
