import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import request from 'supertest';

jest.setTimeout(20000);

// Mock Redis (ioredis) to prevent connection errors during test imports
jest.mock('ioredis', () => {
  return jest.fn().mockImplementation(() => {
    return {
      on: jest.fn(),
      info: jest.fn(),
      quit: (jest.fn() as any).mockResolvedValue('OK'),
    };
  });
});

// Mock BullMQ to prevent connection attempts
jest.mock('bullmq', () => {
  return {
    Queue: jest.fn().mockImplementation(() => {
      return {
        add: (jest.fn() as any).mockResolvedValue({ id: 'job-id' }),
        on: jest.fn(),
      };
    }),
    Worker: jest.fn().mockImplementation(() => {
      return {
        on: jest.fn(),
      };
    }),
  };
});

import { app } from '../app';
import { authService } from '../services/auth.service';

// Mock the AuthService module
jest.mock('../services/auth.service');

describe('Authentication Route Integration Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('POST /api/v1/auth/login', () => {
    it('should authenticate successfully with valid inputs', async () => {
      const mockSession = {
        user: {
          id: 'user-uuid-101',
          email: 'test@smartdrive.ai',
          role: 'DRIVER',
        },
        accessToken: 'mock-access-token-jwt-key',
        refreshToken: 'mock-refresh-token-jwt-key',
      };
      (authService.login as any).mockResolvedValue(mockSession);

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'test@smartdrive.ai', password: 'SmartDrive2026!' });

      expect(res.statusCode).toBe(200);
      expect(res.body.status).toBe('success');
      expect(res.body.data.accessToken).toBe('mock-access-token-jwt-key');
      expect(authService.login).toHaveBeenCalledWith({
        email: 'test@smartdrive.ai',
        password: 'SmartDrive2026!',
      });
    });

    it('should fail with HTTP 400 when empty password is supplied', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'test@smartdrive.ai', password: '' });

      expect(res.statusCode).toBe(400);
      expect(res.body.status).toBe('error');
      expect(res.body.errors[0].path).toBe('body.password');
    });
  });
});
