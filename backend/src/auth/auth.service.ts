import {
  BadRequestException,
  HttpStatus,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { REFRESH_TOKEN_MAX_AGE_MS } from './auth.constants';
import { invalidateJwtUserCache } from './jwt.strategy';
import { AuditService } from '../common/audit.module';
import { PrismaService } from '../prisma/prisma.service';

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly loginAttempts = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly audit: AuditService
  ) {}

  private hashToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }

  private async issueRefreshToken(userId: string, meta?: { userAgent?: string; ipAddress?: string }): Promise<string> {
    const raw = randomBytes(48).toString('hex');
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: this.hashToken(raw),
        userAgent: meta?.userAgent,
        ipAddress: meta?.ipAddress,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_MAX_AGE_MS),
      },
    });
    return raw;
  }

  private assertLoginAllowed(key: string): number[] {
    const now = Date.now();
    const attempts = (this.loginAttempts.get(key) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
    if (attempts.length >= MAX_LOGIN_ATTEMPTS) {
      throw new HttpException(
        'Too many failed login attempts. Try again in 15 minutes.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
    return attempts;
  }

  async login(email: string, password: string, meta?: { userAgent?: string; ipAddress?: string }) {
    const key = email.trim().toLowerCase();
    const attempts = this.assertLoginAllowed(key);

    const user = await this.prisma.user.findUnique({
      where: { email: key },
      relationLoadStrategy: 'join',
      include: {
        student: { select: { id: true, rollNumber: true } },
        faculty: { select: { id: true, facultyCode: true, isDepartmentHead: true, departmentId: true } },
      },
    });
    if (!user) {
      attempts.push(Date.now());
      this.loginAttempts.set(key, attempts);
      throw new UnauthorizedException('User does not exist');
    }
    if (!user.active) {
      attempts.push(Date.now());
      this.loginAttempts.set(key, attempts);
      throw new UnauthorizedException('Account is inactive. Contact Admin.');
    }
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      attempts.push(Date.now());
      this.loginAttempts.set(key, attempts);
      throw new UnauthorizedException('Invalid password');
    }
    this.loginAttempts.delete(key);
    invalidateJwtUserCache(user.id);

    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      role: user.role,
    });
    const [refreshToken] = await Promise.all([
      this.issueRefreshToken(user.id, meta),
      this.audit.log({
        actorId: user.id,
        actorName: user.name,
        role: user.role,
        action: 'LOGIN',
        module: 'Auth',
        entityId: user.id,
        details: `Authenticated ${user.email}`,
        ipAddress: meta?.ipAddress,
      }),
    ]);

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        mustResetPassword: user.mustResetPassword,
        permissions: user.permissions,
        studentId: user.student?.id ?? null,
        facultyId: user.faculty?.id ?? null,
        isDepartmentHead: user.faculty?.isDepartmentHead ?? false,
        departmentId: user.faculty?.departmentId ?? null,
      },
    };
  }

  async refreshSession(rawToken: string) {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hashToken(rawToken) },
      include: {
        user: {
          include: {
            student: { select: { id: true } },
            faculty: { select: { id: true, isDepartmentHead: true, departmentId: true } },
          },
        },
      },
    });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date() || !stored.user.active) {
      throw new UnauthorizedException('Refresh token is invalid, expired, or revoked');
    }

    // Rotation: the presented token is single-use.
    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });
    invalidateJwtUserCache(stored.user.id);
    const nextRefreshToken = await this.issueRefreshToken(stored.user.id);
    const accessToken = await this.jwtService.signAsync({
      sub: stored.user.id,
      role: stored.user.role,
    });

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      user: {
        id: stored.user.id,
        email: stored.user.email,
        name: stored.user.name,
        role: stored.user.role,
        mustResetPassword: stored.user.mustResetPassword,
        permissions: stored.user.permissions,
        studentId: stored.user.student?.id ?? null,
        facultyId: stored.user.faculty?.id ?? null,
        isDepartmentHead: stored.user.faculty?.isDepartmentHead ?? false,
        departmentId: stored.user.faculty?.departmentId ?? null,
      },
    };
  }

  async revokeRefreshToken(rawToken?: string): Promise<void> {
    if (!rawToken) return;
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.hashToken(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.active) {
      throw new UnauthorizedException('Account not found or inactive');
    }
    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    if (newPassword.trim().length < 6) {
      throw new BadRequestException('New password must be at least 6 characters');
    }
    if (newPassword.trim() === currentPassword) {
      throw new BadRequestException('New password must differ from temporary/current password');
    }
    const passwordHash = await bcrypt.hash(newPassword.trim(), 10);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash, mustResetPassword: false },
    });
    invalidateJwtUserCache(userId);
    // Password changed: invalidate every active refresh session on all devices.
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'PASSWORD_RESET',
      module: 'Auth',
      entityId: user.id,
      details: `${user.email} updated their password`,
    });
    return { ok: true, message: 'Password updated successfully' };
  }

  async listSessions(userId: string) {
    return this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeSessionById(userId: string, sessionId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }
}
