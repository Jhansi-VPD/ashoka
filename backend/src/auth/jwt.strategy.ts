import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { JWT_SECRET } from './auth.constants';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from './decorators';

const JWT_USER_CACHE_TTL_MS = 20_000;
const jwtUserCache = new Map<string, { user: AuthUser; expiresAt: number }>();
const inFlightUserLookups = new Map<string, Promise<AuthUser>>();

/** Evicts one user (or all users) from the short-TTL JWT auth lookup cache. */
export function invalidateJwtUserCache(userId?: string): void {
  if (userId) {
    jwtUserCache.delete(userId);
    inFlightUserLookups.delete(userId);
  } else {
    jwtUserCache.clear();
    inFlightUserLookups.clear();
  }
}

function cookieOrBearerExtractor(req: Request): string | null {
  if (req?.cookies?.access_token) {
    return req.cookies.access_token;
  }
  return ExtractJwt.fromAuthHeaderAsBearerToken()(req);
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: cookieOrBearerExtractor,
      ignoreExpiration: false,
      secretOrKey: JWT_SECRET,
      passReqToCallback: true,
    });
  }

  private async loadAndCacheUser(userId: string): Promise<AuthUser> {
    const pending = inFlightUserLookups.get(userId);
    if (pending) return pending;

    const lookup = (async (): Promise<AuthUser> => {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        relationLoadStrategy: 'join',
        include: {
          student: { select: { id: true } },
          faculty: { select: { id: true, isDepartmentHead: true, departmentId: true } },
        },
      });
      if (!user || !user.active) {
        jwtUserCache.delete(userId);
        throw new UnauthorizedException('User account is inactive or does not exist');
      }
      const authUser: AuthUser = {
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
      };
      jwtUserCache.set(userId, { user: authUser, expiresAt: Date.now() + JWT_USER_CACHE_TTL_MS });
      return authUser;
    })().finally(() => {
      inFlightUserLookups.delete(userId);
    });

    inFlightUserLookups.set(userId, lookup);
    return lookup;
  }

  async validate(req: Request, payload: { sub: string }): Promise<AuthUser> {
    const bypassCache = Boolean(req?.originalUrl?.includes('/auth/me'));
    if (!bypassCache) {
      const cached = jwtUserCache.get(payload.sub);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.user;
      }
    }
    return this.loadAndCacheUser(payload.sub);
  }
}
