import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AcademicsModule } from './academics/academics.module';
import { AcademicCalendarModule } from './academic-calendar/academic-calendar.module';
import { AdminModule } from './admin/admin.module';
import { AssessmentsModule } from './assessments/assessments.module';
import { AssignmentsModule } from './assignments/assignments.module';
import { AttendanceModule } from './attendance/attendance.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RolesGuard } from './auth/roles.guard';
import { AppThrottlerGuard } from './common/app-throttler.guard';
import { AuditModule } from './common/audit.module';
import { GlobalExceptionFilter } from './common/http-exception.filter';
import { StorageModule } from './common/storage.module';
import { CurriculumModule } from './curriculum/curriculum.module';
import { EvaluationModule } from './evaluation/evaluation.module';
import { ExaminationsModule } from './examinations/examinations.module';
import { FacultyModule } from './faculty/faculty.module';
import { FeesModule } from './fees/fees.module';
import { HealthController } from './health/health.controller';
import { InvigilationModule } from './invigilation/invigilation.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PortalSyncModule } from './portal-sync/portal-sync.module';
import { PrismaModule } from './prisma/prisma.module';
import { QueriesModule } from './queries/queries.module';
import { ReportsModule } from './reports/reports.module';
import { RequestsModule } from './requests/requests.module';
import { ResultsModule } from './results/results.module';
import { StudentsModule } from './students/students.module';
import { TimetablesModule } from './timetables/timetables.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Baseline limit for every route. Sensitive routes set a smaller limit.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 600 }]),
    PrismaModule,
    AuditModule,
    StorageModule,
    AuthModule,
    StudentsModule,
    AcademicsModule,
    AcademicCalendarModule,
    FacultyModule,
    AttendanceModule,
    RequestsModule,
    ExaminationsModule,
    ResultsModule,
    FeesModule,
    NotificationsModule,
    ReportsModule,
    AdminModule,
    TimetablesModule,
    AssignmentsModule,
    CurriculumModule,
    AssessmentsModule,
    EvaluationModule,
    InvigilationModule,
    QueriesModule,
    PortalSyncModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
export class AppModule {}
