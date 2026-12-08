import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { JWT_SECRET } from './auth.constants';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from './decorators';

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
    });
  }

  async validate(payload: { sub: string }): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        student: { select: { id: true } },
        faculty: { select: { id: true, isDepartmentHead: true, departmentId: true } },
      },
    });
    if (!user || !user.active) {
      throw new UnauthorizedException('User account is inactive or does not exist');
    }
    return {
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
  }
}
