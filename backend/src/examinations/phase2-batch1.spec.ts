import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExamStatus, ExamTimetableVersionStatus, UserRole } from '@prisma/client';
import { AdminController } from '../admin/admin.module';
import { AuthUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { CurriculumController } from '../curriculum/curriculum.module';
import { ExamPlanningService } from './exam-planning.service';
import { ExaminationsController } from './examinations.module';

function mockExecContext(user: AuthUser, handler: Function, controllerClass: Function): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => handler,
    getClass: () => controllerClass,
  } as unknown as ExecutionContext;
}

describe('Phase 2 Batch 1 Verification (P1-04, P1-03, P1-01)', () => {
  const reflector = new Reflector();
  const guard = new RolesGuard(reflector);

  const studentUser: AuthUser = { id: 'u-stu', email: 'stu@ashoka.edu', role: UserRole.STUDENT, name: 'Student', permissions: [] };
  const facultyUser: AuthUser = { id: 'u-fac', email: 'fac@ashoka.edu', role: UserRole.FACULTY, name: 'Faculty', permissions: [] };
  const examUser: AuthUser = { id: 'u-exam', email: 'exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'Controller', permissions: [] };
  const adminUser: AuthUser = { id: 'u-admin', email: 'admin@ashoka.edu', role: UserRole.SUPER_ADMIN, name: 'Admin', permissions: [] };

  it('P1-04: enforces @Roles on shifts, exam-rooms, curriculum/structures, and examinations', () => {
    expect(() => guard.canActivate(mockExecContext(studentUser, ExaminationsController.prototype.listShifts, ExaminationsController))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(mockExecContext(studentUser, ExaminationsController.prototype.listRooms, ExaminationsController))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(mockExecContext(studentUser, CurriculumController.prototype.listStructures, CurriculumController))).toThrow(ForbiddenException);

    expect(guard.canActivate(mockExecContext(examUser, ExaminationsController.prototype.listShifts, ExaminationsController))).toBe(true);
    expect(guard.canActivate(mockExecContext(facultyUser, ExaminationsController.prototype.listRooms, ExaminationsController))).toBe(true);
    expect(guard.canActivate(mockExecContext(adminUser, CurriculumController.prototype.listStructures, CurriculumController))).toBe(true);
    expect(guard.canActivate(mockExecContext(studentUser, ExaminationsController.prototype.listExams, ExaminationsController))).toBe(true);
  });

  it('P1-04: scopes verifyHallTicket and revokeHallTicket to examId and validates shift times', async () => {
    const prisma: any = {
      hallTicket: {
        findFirst: jest.fn(async ({ where }: any) => (where.id === 'tk-1' && where.examId === 'exam-1' ? { id: 'tk-1', examId: 'exam-1' } : null)),
        update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data, ticketNumber: 'HT-1' })),
      },
    };
    const ctrl = new ExaminationsController(prisma, { log: jest.fn() } as any, {} as any, {} as any, {} as any, {} as any);

    await expect(ctrl.verifyHallTicket(examUser, 'exam-2', 'tk-1')).rejects.toThrow(NotFoundException);
    await expect(ctrl.revokeHallTicket(examUser, 'exam-2', 'tk-1', { reason: 'Hold' })).rejects.toThrow(NotFoundException);
    expect(() =>
      ctrl.createShift({
        shiftCode: 'EV',
        label: 'Invalid',
        startTime: '14:00',
        endTime: '12:00',
        reportingTime: '13:30',
      })
    ).toThrow(BadRequestException);
  });

  it('P1-04 & P1-01: blocks invalid ExamStatus lifecycle jumps via updateExamination', async () => {
    const prisma: any = {
      examination: {
        findUnique: jest.fn(async () => ({
          id: 'exam-1',
          examStart: '2026-12-10',
          examEnd: '2026-12-20',
          status: ExamStatus.DRAFT,
          calendarEvent: null,
          outsideCalendarOverride: false,
          overrideJustification: null,
        })),
      },
    };
    const svc = new ExamPlanningService(prisma, { log: jest.fn() } as any, {} as any);
    await expect(svc.updateExamination(examUser, 'exam-1', { status: ExamStatus.RESULTS_PUBLISHED })).rejects.toThrow(BadRequestException);
  });

  it('P1-03: allows EXAMINATION to read /examinations/settings and validates keys in PUT /admin/settings/:key', async () => {
    expect(guard.canActivate(mockExecContext(examUser, ExaminationsController.prototype.getExamSettings, ExaminationsController))).toBe(true);
    expect(() => guard.canActivate(mockExecContext(studentUser, ExaminationsController.prototype.getExamSettings, ExaminationsController))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(mockExecContext(facultyUser, ExaminationsController.prototype.getExamSettings, ExaminationsController))).toThrow(ForbiddenException);

    const prisma: any = {
      institutionSetting: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.key === 'attendance.minAttendancePct') return { value: 80 };
          if (where.key === 'fees.revaluationFeePaise') return { value: 200000 };
          return null;
        }),
        upsert: jest.fn(async ({ where, create }: any) => ({ key: where.key, value: create.value })),
      },
      attendanceRule: { updateMany: jest.fn() },
    };
    const examCtrl = new ExaminationsController(prisma, {} as any, {} as any, {} as any, {} as any, {} as any);
    const settings = await examCtrl.getExamSettings();
    expect(settings.minAttendancePct).toBe(80);
    expect(settings.revaluationFeePaise).toBe(200000);

    const adminCtrl = new AdminController(prisma, { log: jest.fn() } as any);
    await expect(adminCtrl.updateSetting(adminUser, 'unknown.arbitrary.key', 123)).rejects.toThrow(BadRequestException);
    await expect(adminCtrl.updateSetting(adminUser, 'attendance.minAttendancePct', 150)).rejects.toThrow(BadRequestException);
    const saved = await adminCtrl.updateSetting(adminUser, 'attendance.minAttendancePct', 80);
    expect(saved.value).toBe(80);
  });

  it('P1-01: restricts legacy timetable approve to SUPER_ADMIN, guards published versions, and computes capacity warnings', async () => {
    expect(() => guard.canActivate(mockExecContext(examUser, ExaminationsController.prototype.approveTimetable, ExaminationsController))).toThrow(ForbiddenException);
    expect(guard.canActivate(mockExecContext(adminUser, ExaminationsController.prototype.approveTimetable, ExaminationsController))).toBe(true);

    const prisma: any = {
      examinationTimetableVersion: {
        findFirst: jest.fn(async () => ({ id: 'ver-1', versionNumber: 1, status: ExamTimetableVersionStatus.PUBLISHED })),
        findUnique: jest.fn(async () => ({
          id: 'ver-1',
          examinationId: 'exam-1',
          status: ExamTimetableVersionStatus.DRAFT,
          examination: {
            subjects: [{ id: 'es-1', subjectId: 'sub-1', subject: { id: 'sub-1', code: 'CS301' } }],
            calendarEvent: null,
            examStart: '2026-12-10',
            examEnd: '2026-12-20',
            branchId: 'br-1',
            semesterId: 'sem-1',
            academicYearId: 'ay-1',
            registrations: [],
          },
          sessions: [
            {
              subjectId: 'sub-1',
              subject: { code: 'CS301' },
              examinationDate: '2026-12-10',
              startTime: '09:30',
              endTime: '12:30',
            },
          ],
        })),
      },
      academicCalendarEvent: { findMany: jest.fn(async () => []) },
      student: {
        findMany: jest.fn(async () => [
          { id: 's1', subjectEnrolments: [{ subjectId: 'sub-1' }] },
          { id: 's2', subjectEnrolments: [{ subjectId: 'sub-1' }] },
          { id: 's3', subjectEnrolments: [{ subjectId: 'sub-1' }] },
        ]),
      },
      examRoom: {
        findMany: jest.fn(async () => [{ id: 'rm-1', capacity: 2, unavailableSeats: [], status: 'Available' }]),
      },
    };
    const examCtrl = new ExaminationsController(prisma, {} as any, {} as any, {} as any, {} as any, {} as any);
    await expect(examCtrl.generateTimetable('exam-1')).rejects.toThrow(ConflictException);

    const svc = new ExamPlanningService(prisma, { log: jest.fn() } as any, {} as any);
    await expect(
      svc.saveVersionSessions(examUser, 'ver-1', [
        {
          subjectId: 'sub-1',
          examinationDate: '2026-12-10',
          startTime: '12:30',
          endTime: '09:30',
          reportingTime: '09:00',
          durationMinutes: 180,
          sessionName: 'Morning',
        },
      ])
    ).rejects.toThrow(BadRequestException);

    const validation = await svc.validateTimetableVersion('ver-1');
    expect(validation.capacityWarnings).toHaveLength(1);
    expect(validation.capacityWarnings[0].requiredCandidates).toBe(3);
    expect(validation.capacityWarnings[0].usableCapacity).toBe(2);
  });
});
