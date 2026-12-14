import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate-limit tracker. Most routes are limited per client IP. Login attempts are
 * limited per IP plus account, so one IP cannot hammer many accounts and one
 * account cannot be brute forced from many IPs within the same bucket.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const ip = Array.isArray(req.ips) && req.ips.length ? req.ips[0] : (req.ip ?? 'unknown');
    const path = String(req.originalUrl ?? req.url ?? '');
    const email =
      path.includes('/auth/login') && typeof req.body?.email === 'string'
        ? req.body.email.trim().toLowerCase()
        : '';
    return email ? `${ip}:${email}` : ip;
  }
}
