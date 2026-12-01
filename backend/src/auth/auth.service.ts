import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../common/audit.module';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly audit: AuditService
  ) {}

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: {
        student: { select: { id: true, rollNumber: true } },
        faculty: { select: { id: true, facultyCode: true } },
      },
    });
    if (!user || !user.active) {
      throw new UnauthorizedException('Invalid credentials or inactive account');
    }
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      role: user.role,
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'LOGIN',
      module: 'Auth',
      entityId: user.id,
      details: `Authenticated ${user.email}`,
    });

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        permissions: user.permissions,
        studentId: user.student?.id ?? null,
        facultyId: user.faculty?.id ?? null,
      },
    };
  }
}
