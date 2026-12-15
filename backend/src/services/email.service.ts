import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import { logger } from '../config/logger';

interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
}

export class EmailService {
  private getTransporter() {
    dotenv.config();
    const host = process.env.SMTP_HOST || 'smtp.gmail.com';
    const port = Number(process.env.SMTP_PORT) || 465;
    const user = (process.env.SMTP_USER || '').trim();
    const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');

    if (!user || !pass) {
      return null;
    }

    return nodemailer.createTransport({
      host,
      port,
      secure: port === 465, // true for 465, false for 587
      auth: {
        user,
        pass,
      },
      tls: {
        rejectUnauthorized: false, // Prevents certificate handshake errors
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
    });
  }

  /**
   * Dispatches real email using Nodemailer with automated fallback & error resilience
   */
  async sendMail(options: SendEmailOptions): Promise<boolean> {
    dotenv.config();
    const transporter = this.getTransporter();
    const fromAddress =
      process.env.EMAIL_FROM ||
      (process.env.SMTP_USER
        ? `SmartDrive System <${process.env.SMTP_USER}>`
        : 'SmartDrive System <noreply@smartdrive.ai>');

    if (!transporter) {
      logger.warn(
        `[EMAIL SERVICE] SMTP_USER or SMTP_PASS not set in .env. Email dispatch simulated for ${options.to}`
      );
      logger.info(
        `[SIMULATED EMAIL TO ${options.to}] Subject: ${options.subject}`
      );
      return false;
    }

    try {
      logger.info(
        `[EMAIL SERVICE] Sending email to ${options.to} via SMTP (${process.env.SMTP_HOST || 'smtp.gmail.com'})...`
      );

      const info = await transporter.sendMail({
        from: fromAddress,
        to: options.to,
        subject: options.subject,
        html: options.html,
      });

      logger.info(
        `[EMAIL SERVICE] SUCCESS! Real email dispatched to ${options.to}. MessageId: ${info.messageId}`
      );
      return true;
    } catch (error: any) {
      logger.error(
        `[EMAIL SERVICE] SMTP Error sending to ${options.to}: ${error.message || error}`
      );
      return false;
    }
  }

  /**
   * Dispatches the official onboarding credential email to any approved driver
   */
  async sendDriverApprovalEmail(params: {
    toEmail: string;
    driverName: string;
    driverCode: string;
    tempPassword: string;
    zone: string;
  }): Promise<boolean> {
    const { toEmail, driverName, driverCode, tempPassword, zone } = params;

    const subject = `🎉 SmartDrive Application Approved - Your Driver ID: ${driverCode}`;

    const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0f172a; margin: 0; padding: 20px; color: #f8fafc; }
        .container { max-width: 580px; margin: 0 auto; background-color: #1e293b; border-radius: 20px; border: 1px solid #334155; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5); }
        .header { background: linear-gradient(135deg, #0f172a, #1e293b); padding: 30px; text-align: center; border-bottom: 2px solid #10b981; }
        .header h1 { margin: 0; color: #10b981; font-size: 24px; font-weight: 900; letter-spacing: 1px; }
        .header p { margin: 5px 0 0 0; color: #94a3b8; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; }
        .content { padding: 30px; }
        .badge { display: inline-block; background-color: rgba(16,185,129,0.15); color: #10b981; padding: 4px 12px; border-radius: 9999px; font-size: 11px; font-weight: bold; border: 1px solid rgba(16,185,129,0.3); text-transform: uppercase; margin-bottom: 15px; }
        .greeting { font-size: 18px; font-weight: bold; margin-bottom: 12px; color: #ffffff; }
        .desc { font-size: 14px; line-height: 1.6; color: #cbd5e1; margin-bottom: 25px; }
        .card { background-color: #0f172a; border-radius: 14px; border: 1px solid #334155; padding: 20px; margin-bottom: 25px; }
        .label { color: #94a3b8; font-size: 11px; font-weight: bold; text-transform: uppercase; }
        .highlight-id { color: #10b981; font-size: 20px; font-family: monospace; font-weight: 900; margin-top: 4px; }
        .highlight-pw { color: #f59e0b; font-size: 20px; font-family: monospace; font-weight: 900; margin-top: 4px; }
        .instructions { background-color: rgba(245,158,11,0.08); border-left: 4px solid #f59e0b; padding: 12px 16px; border-radius: 8px; font-size: 13px; color: #fde68a; line-height: 1.5; margin-bottom: 25px; }
        .footer { background-color: #0b1120; padding: 20px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #1e293b; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>SMARTDRIVE SYSTEM</h1>
          <p>Smart Mobile Driving Behaviour & Risk Monitoring</p>
        </div>
        <div class="content">
          <div class="badge">Application Approved</div>
          <div class="greeting">Hello ${driverName},</div>
          <div class="desc">
            Your onboarding application for <strong>${zone}</strong> has been officially verified and approved by the Regional Transport Command Center.
          </div>

          <div class="card">
            <div style="margin-bottom: 15px;">
              <div class="label">Official Driver ID (Issued)</div>
              <div class="highlight-id">${driverCode}</div>
            </div>
            <div>
              <div class="label">Default Access Password</div>
              <div class="highlight-pw">${tempPassword}</div>
            </div>
          </div>

          <div class="instructions">
            <strong>Important Security Notice:</strong><br>
            Please sign in to the SmartDrive Mobile App using either your <strong>Driver ID</strong> (<code>${driverCode}</code>) or registered email. You will be prompted to choose your permanent password immediately upon first sign-in.
          </div>

          <p style="font-size: 13px; color: #94a3b8; margin: 0;">
            Safe travels on the road,<br>
            <strong style="color: #cbd5e1;">Regional Transport Authority & Fleet Command</strong>
          </p>
        </div>
        <div class="footer">
          &copy; 2026 SmartDrive System. All rights reserved. This is an automated notification.
        </div>
      </div>
    </body>
    </html>
    `;

    return this.sendMail({
      to: toEmail,
      subject,
      html,
    });
  }

  /**
   * Dispatches Email Verification / OTP Code
   */
  async sendEmailVerification(params: {
    toEmail: string;
    name: string;
    verificationCode: string;
  }): Promise<boolean> {
    const { toEmail, name, verificationCode } = params;
    const subject = `🔐 SmartDrive - Email Verification Code: ${verificationCode}`;

    const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #0f172a; margin: 0; padding: 20px; color: #f8fafc; }
        .container { max-width: 540px; margin: 0 auto; background-color: #1e293b; border-radius: 16px; border: 1px solid #334155; overflow: hidden; }
        .header { background: #0f172a; padding: 24px; text-align: center; border-bottom: 2px solid #3b82f6; }
        .header h1 { margin: 0; color: #3b82f6; font-size: 22px; font-weight: 800; }
        .content { padding: 28px; }
        .otp-box { background: #0f172a; border: 1px solid #334155; border-radius: 12px; padding: 20px; text-align: center; margin: 24px 0; }
        .otp-code { font-size: 32px; font-weight: 900; letter-spacing: 6px; color: #38bdf8; font-family: monospace; }
        .footer { background: #0b1120; padding: 16px; text-align: center; font-size: 11px; color: #64748b; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>SMARTDRIVE SECURITY</h1>
        </div>
        <div class="content">
          <h2>Verify Your Email</h2>
          <p>Hello ${name},</p>
          <p>Use the following 6-digit verification code to complete your registration or password action:</p>
          <div class="otp-box">
            <div class="otp-code">${verificationCode}</div>
          </div>
          <p style="font-size: 12px; color: #94a3b8;">This code will expire in 10 minutes. If you did not request this, please ignore this email.</p>
        </div>
        <div class="footer">
          &copy; 2026 SmartDrive System. Automated Security Dispatch.
        </div>
      </div>
    </body>
    </html>
    `;

    return this.sendMail({
      to: toEmail,
      subject,
      html,
    });
  }
}

export const emailService = new EmailService();
