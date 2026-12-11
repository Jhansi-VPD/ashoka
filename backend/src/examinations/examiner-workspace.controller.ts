import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Optional,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, UserRole } from '@prisma/client';
import { IsArray, IsBoolean, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { NotificationDispatchService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';

/*
 * Examiner Workspace & Reports (Examiner Workflow Enhancement).
 *
 * There is no EXAMINER role: an examiner is a FACULTY user (user.facultyId)
 * plus assignment rows (EvaluationBatch, InvigilationDuty, PracticalSession,
 * QuestionPaper setter, ExamFacultyAuthorization, revaluation assignments).
 * This controller only aggregates those existing records — it creates no
 * assignments and invents no policy. FACULTY callers are always forced to
 * their own facultyId; EXAMINATION/SUPER_ADMIN may select any examiner.
 * Remuneration figures are claim states from the existing P5-05 workflow;
 * APPROVED there means cleared for payment outside this system, never proof
 * of payment, and this controller performs no payment action.
 */

class UpsertExpertiseDto {
  @IsString() facultyId!: string;
  @IsString() subjectId!: string;
  @IsOptional() @IsString() level?: string;
  @IsOptional() @IsArray() areas?: string[];
  @IsOptional() @IsBoolean() isPreferred?: boolean;
}

class UpsertAvailabilityDto {
  @IsString() examId!: string;
  @IsString() date!: string;
  @IsString() shift!: string;
  @IsOptional() @IsBoolean() available?: boolean;
  @IsOptional() @IsString() notes?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function countBy<T extends string>(values: T[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}

@Injectable()
@Controller()
@ApiTags('Examiner Workspace')
@ApiBearerAuth()
export class ExaminerWorkspaceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly dispatcher?: NotificationDispatchService,
  ) {}

  private isStaff(user: AuthUser): boolean {
    return user.role === UserRole.EXAMINATION || user.role === UserRole.SUPER_ADMIN;
  }

  private resolveFacultyId(user: AuthUser, queryFacultyId?: string): string | null {
    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new ForbiddenException('Faculty profile is not linked to this account');
      return user.facultyId;
    }
    if (this.isStaff(user)) return queryFacultyId ?? null;
    throw new ForbiddenException('You do not have access to the examiner workspace');
  }

  private async dispatchQuietly(notificationId: string | undefined | null): Promise<void> {
    if (!notificationId || !this.dispatcher) return;
    try {
      await this.dispatcher.dispatch(notificationId);
    } catch {
      // Notification delivery never fails the primary operation.
    }
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('faculty/examiner-workspace')
  async getWorkspace(@CurrentUser() user: AuthUser, @Query('facultyId') facultyId?: string) {
    const resolved = this.resolveFacultyId(user, facultyId);
    const today = new Date().toISOString().slice(0, 10);
    if (!resolved) return this.allExaminersSummary(today);

    const fid = resolved;
    const faculty = await this.prisma.faculty.findUnique({
      where: { id: fid },
      select: {
        id: true, name: true, facultyCode: true, designation: true, departmentId: true,
        isExternalExaminer: true, externalInstitution: true, status: true,
      },
    });
    if (!faculty) throw new NotFoundException('Faculty not found');

    const [
      batches, duties, practicalSessions, papers, authorizations, allocations,
      revaluations, claims, practicalRecords, labQueue, expertise, availability,
      directNotifs, roleNotifs,
    ] = await Promise.all([
      this.prisma.evaluationBatch.findMany({
        where: { facultyId: fid },
        include: {
          exam: { select: { id: true, name: true, examinationCode: true, status: true } },
          subject: { select: { id: true, code: true, name: true } },
          scripts: { select: { id: true, status: true, totalMarks: true } },
        },
        orderBy: { deadline: 'asc' },
      }),
      this.prisma.invigilationDuty.findMany({
        where: { facultyId: fid },
        include: {
          exam: { select: { id: true, name: true, examinationCode: true, status: true } },
          subject: { select: { id: true, code: true, name: true } },
          room: { select: { id: true, roomNumber: true } },
        },
        orderBy: { date: 'asc' },
      }),
      this.prisma.practicalSession.findMany({
        where: { OR: [{ examinerFacultyId: fid }, { externalExaminerFacultyId: fid }] },
        include: {
          exam: { select: { id: true, name: true, examinationCode: true, status: true } },
          subject: { select: { id: true, code: true, name: true } },
          room: { select: { id: true, roomNumber: true } },
        },
        orderBy: { date: 'asc' },
      }),
      this.prisma.questionPaper.findMany({
        where: { OR: [{ setterFacultyId: fid }, { createdById: user.id }] },
        include: {
          exam: { select: { id: true, name: true, examinationCode: true, status: true } },
          subject: { select: { id: true, code: true, name: true } },
          versions: {
            orderBy: { versionNumber: 'desc' as const },
            take: 1,
            select: { id: true, versionNumber: true, status: true, submittedAt: true, blueprint: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.examFacultyAuthorization.findMany({
        where: { facultyId: fid },
        include: {
          exam: { select: { id: true, name: true, examinationCode: true, status: true } },
          subject: { select: { id: true, code: true, name: true } },
        },
      }),
      this.prisma.facultyAllocation.findMany({
        where: { facultyId: fid, status: 'Active' },
        include: { subject: { select: { id: true, code: true, name: true } } },
      }),
      this.prisma.revaluationRequest.findMany({
        where: { assignedFacultyId: fid },
        select: { id: true, status: true, examId: true, subjectId: true, revaluationDeadline: true, requestedAt: true },
      }),
      this.prisma.examinerRemunerationClaim.findMany({
        where: { facultyId: fid },
        select: { id: true, status: true, amountPaise: true, dutyType: true, claimReference: true, examId: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.practicalEvaluationRecord.findMany({
        where: { examinerFacultyId: fid },
        select: { id: true, examId: true, subjectId: true, practicalSessionId: true, status: true },
      }),
      this.prisma.labRecordSubmission.findMany({
        where: { status: 'SUBMITTED' },
        select: { id: true, examId: true, subjectId: true, studentId: true, fileName: true, submittedAt: true },
        orderBy: { submittedAt: 'asc' },
        take: 100,
      }),
      this.prisma.facultySubjectExpertise.findMany({
        where: { facultyId: fid },
        include: { subject: { select: { id: true, code: true, name: true } } },
      }),
      this.prisma.examinerAvailability.findMany({
        where: { facultyId: fid },
        orderBy: { date: 'asc' },
        take: 50,
      }),
      this.prisma.notification.findMany({
        where: { targetFacultyIds: { has: fid } },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, title: true, message: true, type: true, targetExamId: true, createdAt: true },
      }),
      this.prisma.notification.findMany({
        where: { targetRoles: { has: UserRole.FACULTY } },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, title: true, message: true, type: true, targetExamId: true, targetFacultyIds: true, createdAt: true },
      }),
    ]);

    const allocatedSubjectIds = new Set(allocations.map((a) => a.subjectId));
    const labReviewQueue = labQueue.filter((r) => allocatedSubjectIds.has(r.subjectId));

    const batchRows = batches.map((b) => {
      const evaluated = b.scripts.filter((s) => s.status !== 'PENDING' && s.totalMarks !== null).length;
      const overdue = b.status !== 'COMPLETED' && b.deadline < today;
      return {
        id: b.id, exam: b.exam, subject: b.subject, role: b.role,
        scriptCount: b.scriptCount, totalScripts: b.scripts.length || b.scriptCount,
        evaluatedCount: evaluated, pendingCount: Math.max(0, (b.scripts.length || b.scriptCount) - evaluated),
        deadline: b.deadline, status: overdue ? 'OVERDUE' : b.status, conflictFlagged: b.conflictFlagged,
      };
    });

    const dutyRows = duties.map((d) => ({
      id: d.id, exam: d.exam, subject: d.subject, room: d.room,
      date: d.date, shift: d.shift, role: d.role, status: d.status,
      upcoming: d.date >= today && (d.status === 'ASSIGNED' || d.status === 'ACCEPTED'),
    }));

    const practicalRows = practicalSessions.map((s) => ({
      id: s.id, examId: s.examId, exam: s.exam, subject: s.subject, room: s.room,
      date: s.date, shift: s.shift, startTime: s.startTime, endTime: s.endTime,
      submissionDeadline: s.submissionDeadline, status: s.status,
      asExternalExaminer: s.externalExaminerFacultyId === fid && s.examinerFacultyId !== fid,
    }));

    // Dedupe assigned examinations/subjects across every assignment source.
    const examMap = new Map<string, { exam: unknown; roles: Set<string> }>();
    const subjectMap = new Map<string, { subject: unknown; roles: Set<string> }>();
    const noteExam = (exam: { id: string } | null | undefined, role: string) => {
      if (!exam) return;
      const cur = examMap.get(exam.id) ?? { exam, roles: new Set<string>() };
      cur.roles.add(role);
      examMap.set(exam.id, cur);
    };
    const noteSubject = (subject: { id: string } | null | undefined, role: string) => {
      if (!subject) return;
      const cur = subjectMap.get(subject.id) ?? { subject, roles: new Set<string>() };
      cur.roles.add(role);
      subjectMap.set(subject.id, cur);
    };
    for (const b of batches) { noteExam(b.exam, `EVALUATION_${b.role}`); noteSubject(b.subject, `EVALUATION_${b.role}`); }
    for (const d of duties) { noteExam(d.exam, 'INVIGILATION'); noteSubject(d.subject, 'INVIGILATION'); }
    for (const s of practicalSessions) { noteExam(s.exam, 'PRACTICAL_EXAMINER'); noteSubject(s.subject, 'PRACTICAL_EXAMINER'); }
    for (const p of papers) { noteExam(p.exam, 'QUESTION_SETTER'); noteSubject(p.subject, 'QUESTION_SETTER'); }
    for (const a of authorizations) { noteExam(a.exam, 'MARKS_ENTRY'); noteSubject(a.subject, 'MARKS_ENTRY'); }
    for (const a of allocations) noteSubject(a.subject, 'TEACHING_ALLOCATION');

    const pendingTasks: Array<Record<string, unknown>> = [];
    for (const b of batchRows) {
      if (b.status !== 'COMPLETED') {
        pendingTasks.push({
          kind: 'EVALUATION', title: `Evaluate ${b.subject?.code ?? 'scripts'}`,
          detail: `${b.evaluatedCount}/${b.totalScripts} scripts evaluated`, deadline: b.deadline,
          examId: b.exam?.id ?? null, refId: b.id, overdue: b.status === 'OVERDUE',
        });
      }
    }
    for (const p of papers) {
      const latest = p.versions[0];
      if (!latest || latest.status === 'DRAFT' || latest.status === 'REVISION_REQUIRED') {
        pendingTasks.push({
          kind: 'QUESTION_PAPER', title: `Question paper ${p.subject?.code ?? ''} ${latest?.status ?? 'NEW'}`,
          detail: 'Set/submit the question paper version', deadline: null,
          examId: p.examId, refId: p.id, overdue: false,
        });
      }
    }
    for (const d of dutyRows) {
      if (d.status === 'ASSIGNED') {
        pendingTasks.push({
          kind: 'INVIGILATION_RESPONSE', title: 'Respond to invigilation duty',
          detail: `${d.date} ${d.shift}`, deadline: d.date, examId: d.exam?.id ?? null, refId: d.id, overdue: d.date < today,
        });
      }
    }
    for (const r of revaluations) {
      if (r.status === 'Assigned') {
        pendingTasks.push({
          kind: 'REVALUATION', title: 'Submit revaluation review',
          detail: 'Blind revaluation assignment', deadline: r.revaluationDeadline ?? null,
          examId: r.examId, refId: r.id, overdue: Boolean(r.revaluationDeadline && r.revaluationDeadline < today),
        });
      }
    }
    const practicalDrafts = practicalRecords.filter((r) => r.status === 'DRAFT').length;
    if (practicalDrafts > 0) {
      pendingTasks.push({
        kind: 'PRACTICAL_MARKS', title: 'Submit practical/viva marks',
        detail: `${practicalDrafts} draft record(s) awaiting submission`, deadline: null,
        examId: null, refId: null, overdue: false,
      });
    }
    if (labReviewQueue.length > 0) {
      pendingTasks.push({
        kind: 'LAB_REVIEW', title: 'Review lab records',
        detail: `${labReviewQueue.length} submitted record(s) in allocated subjects`, deadline: null,
        examId: null, refId: null, overdue: false,
      });
    }

    const upcomingSchedule = [
      ...dutyRows.filter((d) => d.upcoming).map((d) => ({
        kind: 'INVIGILATION' as const, date: d.date, shift: d.shift,
        title: `Invigilation — ${d.exam?.name ?? ''} (${d.room?.roomNumber ?? ''})`,
        examId: d.exam?.id ?? null, refId: d.id,
      })),
      ...practicalRows
        .filter((s) => s.date >= today && s.status !== 'CANCELLED' && s.status !== 'COMPLETED')
        .map((s) => ({
          kind: 'PRACTICAL' as const, date: s.date, shift: s.shift,
          title: `Practical — ${s.subject?.code ?? ''} (${s.room?.roomNumber ?? ''})`,
          examId: s.examId, refId: s.id,
        })),
    ].sort((a, b) => `${a.date} ${a.shift}`.localeCompare(`${b.date} ${b.shift}`));

    const deadlines = [
      ...batchRows.filter((b) => b.status !== 'COMPLETED').map((b) => ({
        kind: 'EVALUATION' as const, label: `Evaluation deadline — ${b.subject?.code ?? ''}`,
        date: b.deadline, refId: b.id,
      })),
      ...practicalRows.filter((s) => s.submissionDeadline).map((s) => ({
        kind: 'PRACTICAL' as const, label: `Practical submission deadline — ${s.subject?.code ?? ''}`,
        date: s.submissionDeadline as string, refId: s.id,
      })),
      ...revaluations.filter((r) => r.status === 'Assigned' && r.revaluationDeadline).map((r) => ({
        kind: 'REVALUATION' as const, label: 'Revaluation deadline', date: r.revaluationDeadline as string, refId: r.id,
      })),
    ].sort((a, b) => a.date.localeCompare(b.date));

    const notifMap = new Map<string, unknown>();
    for (const n of directNotifs) notifMap.set(n.id, n);
    for (const n of roleNotifs) {
      if (n.targetFacultyIds.length === 0 || n.targetFacultyIds.includes(fid)) {
        if (!notifMap.has(n.id)) notifMap.set(n.id, n);
      }
    }
    const notifications = [...notifMap.values()]
      .sort((a, b) => String((b as { createdAt: Date }).createdAt).localeCompare(String((a as { createdAt: Date }).createdAt)))
      .slice(0, 10);

    const scriptsAssigned = batchRows.reduce((sum, b) => sum + b.totalScripts, 0);
    const scriptsEvaluated = batchRows.reduce((sum, b) => sum + b.evaluatedCount, 0);
    const claimByStatus = countBy(claims.map((c) => c.status as string));

    return {
      mode: 'EXAMINER',
      generatedAt: new Date().toISOString(),
      faculty,
      kpis: {
        pendingScripts: batchRows.reduce((sum, b) => sum + b.pendingCount, 0),
        overdueBatches: batchRows.filter((b) => b.status === 'OVERDUE').length,
        pendingEvaluationBatches: batchRows.filter((b) => b.status !== 'COMPLETED').length,
        upcomingDuties: dutyRows.filter((d) => d.upcoming).length,
        awaitingDutyResponse: dutyRows.filter((d) => d.status === 'ASSIGNED').length,
        pendingQuestionPapers: pendingTasks.filter((t) => t.kind === 'QUESTION_PAPER').length,
        upcomingPracticalSessions: practicalRows.filter((s) => s.date >= today && s.status !== 'CANCELLED' && s.status !== 'COMPLETED').length,
        pendingPracticalMarkDrafts: practicalDrafts,
        labRecordsAwaitingReview: labReviewQueue.length,
        pendingRevaluations: revaluations.filter((r) => r.status === 'Assigned').length,
        remunerationClaimsPending: (claimByStatus['SUBMITTED'] ?? 0) + (claimByStatus['UNDER_REVIEW'] ?? 0),
      },
      assignedExaminations: [...examMap.values()].map((v) => ({ ...(v.exam as object), roles: [...v.roles] })),
      assignedSubjects: [...subjectMap.values()].map((v) => ({ ...(v.subject as object), roles: [...v.roles] })),
      pendingTasks,
      upcomingSchedule,
      deadlines,
      workload: {
        evaluationBatches: batchRows.length,
        scriptsAssigned,
        scriptsEvaluated,
        scriptsPending: Math.max(0, scriptsAssigned - scriptsEvaluated),
        invigilationDutiesByStatus: countBy(duties.map((d) => d.status)),
        practicalSessionsByStatus: countBy(practicalSessions.map((s) => s.status as string)),
        practicalEvaluationRecordsByStatus: countBy(practicalRecords.map((r) => r.status)),
        questionPapersByStatus: countBy(papers.map((p) => p.status as string)),
        examAuthorizations: authorizations.length,
        teachingAllocations: allocations.length,
        revaluationsAssigned: revaluations.length,
        remunerationClaimsByStatus: claimByStatus,
      },
      evaluationBatches: batchRows,
      invigilationDuties: dutyRows,
      practicalSessions: practicalRows,
      questionPapers: papers,
      examAuthorizations: authorizations,
      revaluations,
      labReviewQueue,
      remunerationClaims: claims,
      expertise,
      availability,
      notifications,
    };
  }

  private async allExaminersSummary(today: string) {
    const [facultyList, batches, duties, sessions, papers, claims] = await Promise.all([
      this.prisma.faculty.findMany({
        where: { status: 'Active' },
        select: { id: true, name: true, facultyCode: true, designation: true, isExternalExaminer: true, externalInstitution: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.evaluationBatch.findMany({
        select: { facultyId: true, status: true, deadline: true, scripts: { select: { status: true, totalMarks: true } } },
      }),
      this.prisma.invigilationDuty.findMany({
        select: { facultyId: true, status: true, date: true },
      }),
      this.prisma.practicalSession.findMany({
        select: { examinerFacultyId: true, externalExaminerFacultyId: true, status: true, date: true },
      }),
      this.prisma.questionPaper.findMany({
        select: { setterFacultyId: true, status: true },
      }),
      this.prisma.examinerRemunerationClaim.findMany({
        select: { facultyId: true, status: true },
      }),
    ]);

    const byFaculty = new Map<string, {
      facultyId: string; pendingScripts: number; overdueBatches: number;
      upcomingDuties: number; practicalSessions: number; questionPapers: number;
      remunerationClaimsByStatus: Record<string, number>;
    }>();
    const row = (fid: string) => {
      const cur = byFaculty.get(fid) ?? {
        facultyId: fid, pendingScripts: 0, overdueBatches: 0, upcomingDuties: 0,
        practicalSessions: 0, questionPapers: 0, remunerationClaimsByStatus: {},
      };
      byFaculty.set(fid, cur);
      return cur;
    };
    for (const b of batches) {
      const r = row(b.facultyId);
      const evaluated = b.scripts.filter((s) => s.status !== 'PENDING' && s.totalMarks !== null).length;
      r.pendingScripts += Math.max(0, b.scripts.length - evaluated);
      if (b.status !== 'COMPLETED' && b.deadline < today) r.overdueBatches += 1;
    }
    for (const d of duties) {
      if (d.date >= today && (d.status === 'ASSIGNED' || d.status === 'ACCEPTED')) row(d.facultyId).upcomingDuties += 1;
    }
    for (const s of sessions) {
      if (s.examinerFacultyId) row(s.examinerFacultyId).practicalSessions += 1;
      if (s.externalExaminerFacultyId && s.externalExaminerFacultyId !== s.examinerFacultyId) {
        row(s.externalExaminerFacultyId).practicalSessions += 1;
      }
    }
    for (const p of papers) {
      if (p.setterFacultyId) row(p.setterFacultyId).questionPapers += 1;
    }
    for (const c of claims) {
      const r = row(c.facultyId);
      r.remunerationClaimsByStatus[c.status] = (r.remunerationClaimsByStatus[c.status] ?? 0) + 1;
    }

    const examiners = facultyList.map((f) => ({
      faculty: f,
      ...(byFaculty.get(f.id) ?? {
        facultyId: f.id, pendingScripts: 0, overdueBatches: 0, upcomingDuties: 0,
        practicalSessions: 0, questionPapers: 0, remunerationClaimsByStatus: {},
      }),
    }));

    return {
      mode: 'ALL_EXAMINERS',
      generatedAt: new Date().toISOString(),
      examiners,
      totals: {
        examinersWithAssignments: examiners.filter((e) => (byFaculty.get(e.faculty.id)?.pendingScripts ?? 0) > 0
          || (byFaculty.get(e.faculty.id)?.upcomingDuties ?? 0) > 0
          || (byFaculty.get(e.faculty.id)?.practicalSessions ?? 0) > 0
          || (byFaculty.get(e.faculty.id)?.questionPapers ?? 0) > 0).length,
        pendingScripts: examiners.reduce((s, e) => s + e.pendingScripts, 0),
        overdueBatches: examiners.reduce((s, e) => s + e.overdueBatches, 0),
        upcomingDuties: examiners.reduce((s, e) => s + e.upcomingDuties, 0),
      },
    };
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:examId/examiner-reports')
  async examinerReports(@CurrentUser() user: AuthUser, @Param('examId') examId: string) {
    const exam = await this.prisma.examination.findUnique({
      where: { id: examId },
      select: { id: true, name: true, examinationCode: true, status: true },
    });
    if (!exam) throw new NotFoundException('Examination not found in this scope');
    const today = new Date().toISOString().slice(0, 10);

    const [batches, duties, sessions, papers, authorizations, claims, packets, practicalRecords, pendingMarks, labPending] =
      await Promise.all([
        this.prisma.evaluationBatch.findMany({
          where: { examId },
          include: {
            faculty: { select: { id: true, name: true, facultyCode: true, isExternalExaminer: true } },
            subject: { select: { id: true, code: true, name: true } },
            scripts: { select: { status: true, totalMarks: true } },
          },
          orderBy: { deadline: 'asc' },
        }),
        this.prisma.invigilationDuty.findMany({
          where: { examId },
          include: {
            faculty: { select: { id: true, name: true, facultyCode: true } },
            subject: { select: { id: true, code: true, name: true } },
            room: { select: { id: true, roomNumber: true } },
          },
          orderBy: { date: 'asc' },
        }),
        this.prisma.practicalSession.findMany({
          where: { examId },
          include: {
            examinerFaculty: { select: { id: true, name: true, facultyCode: true } },
            externalExaminerFaculty: { select: { id: true, name: true, facultyCode: true } },
            subject: { select: { id: true, code: true, name: true } },
          },
          orderBy: { date: 'asc' },
        }),
        this.prisma.questionPaper.findMany({
          where: { examId },
          include: {
            setterFaculty: { select: { id: true, name: true, facultyCode: true } },
            subject: { select: { id: true, code: true, name: true } },
            versions: {
              orderBy: { versionNumber: 'desc' as const },
              take: 1,
              select: { id: true, versionNumber: true, status: true, submittedAt: true },
            },
          },
        }),
        this.prisma.examFacultyAuthorization.findMany({
          where: { examId },
          include: {
            faculty: { select: { id: true, name: true, facultyCode: true } },
            subject: { select: { id: true, code: true, name: true } },
          },
        }),
        this.prisma.examinerRemunerationClaim.findMany({
          where: { examId },
          include: { faculty: { select: { id: true, name: true, facultyCode: true } } },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.scriptPacket.findMany({
          where: { examId },
          include: { batch: { select: { id: true, facultyId: true, subjectId: true } } },
          orderBy: { createdAt: 'asc' },
        }),
        this.prisma.practicalEvaluationRecord.findMany({
          where: { examId },
          select: { id: true, subjectId: true, examinerFacultyId: true, status: true, attendanceStatus: true },
        }),
        this.prisma.marksRecord.findMany({
          where: { examId, status: { in: ['DRAFT', 'SUBMITTED'] } },
          select: { enteredByFacultyId: true, status: true },
        }),
        this.prisma.labRecordSubmission.count({ where: { examId, status: 'SUBMITTED' } }),
      ]);

    const evaluationProgress = batches.map((b) => {
      const evaluated = b.scripts.filter((s) => s.status !== 'PENDING' && s.totalMarks !== null).length;
      const total = b.scripts.length || b.scriptCount;
      return {
        batchId: b.id, faculty: b.faculty, subject: b.subject, role: b.role,
        scriptCount: b.scriptCount, totalScripts: total, evaluatedCount: evaluated,
        pendingCount: Math.max(0, total - evaluated),
        deadline: b.deadline, status: b.status !== 'COMPLETED' && b.deadline < today ? 'OVERDUE' : b.status,
        conflictFlagged: b.conflictFlagged,
      };
    });

    const subjectMap = new Map<string, { subjectId: string; code: string; name: string; evaluators: Array<{ id: string; name: string; role: string }>; setters: Array<{ id: string; name: string }>; authorizedForMarks: Array<{ id: string; name: string }> }>();
    const subjectRow = (subject: { id: string; code: string; name: string }) => {
      const cur = subjectMap.get(subject.id) ?? {
        subjectId: subject.id, code: subject.code, name: subject.name,
        evaluators: [], setters: [], authorizedForMarks: [],
      };
      subjectMap.set(subject.id, cur);
      return cur;
    };
    for (const b of batches) subjectRow(b.subject).evaluators.push({ id: b.faculty.id, name: b.faculty.name, role: b.role });
    for (const p of papers) if (p.setterFaculty) subjectRow(p.subject).setters.push({ id: p.setterFaculty.id, name: p.setterFaculty.name });
    for (const a of authorizations) subjectRow(a.subject).authorizedForMarks.push({ id: a.faculty.id, name: a.faculty.name });

    const pendingMarksByFaculty = new Map<string, { facultyId: string | null; draft: number; submitted: number }>();
    for (const m of pendingMarks) {
      const key = m.enteredByFacultyId ?? '__unattributed__';
      const cur = pendingMarksByFaculty.get(key) ?? { facultyId: m.enteredByFacultyId ?? null, draft: 0, submitted: 0 };
      if (m.status === 'DRAFT') cur.draft += 1; else cur.submitted += 1;
      pendingMarksByFaculty.set(key, cur);
    }

    const claimAmountsByStatus: Record<string, { count: number; amountPaise: number }> = {};
    for (const c of claims) {
      const cur = claimAmountsByStatus[c.status] ?? { count: 0, amountPaise: 0 };
      cur.count += 1;
      cur.amountPaise += c.amountPaise;
      claimAmountsByStatus[c.status] = cur;
    }

    return {
      exam,
      generatedAt: new Date().toISOString(),
      note: 'Remuneration APPROVED means cleared for payment outside this system; it is not proof of payment.',
      examinerWorkload: {
        evaluationProgress,
        invigilationDuties: duties.map((d) => ({
          id: d.id, faculty: d.faculty, subject: d.subject, room: d.room,
          date: d.date, shift: d.shift, role: d.role, status: d.status,
          upcoming: d.date >= today,
        })),
        questionPapers: papers.map((p) => ({
          id: p.id, subject: p.subject, setterFaculty: p.setterFaculty, status: p.status,
          latestVersion: p.versions[0] ?? null,
        })),
        questionPaperStatusCounts: countBy(papers.map((p) => p.status as string)),
        moderationStatusCounts: countBy(papers.map((p) => p.status as string)),
        practicalSessions: sessions.map((s) => ({
          id: s.id, subject: s.subject, examinerFaculty: s.examinerFaculty,
          externalExaminerFaculty: s.externalExaminerFaculty,
          date: s.date, shift: s.shift, status: s.status, submissionDeadline: s.submissionDeadline,
        })),
        practicalEvaluationRecordsByStatus: countBy(practicalRecords.map((r) => r.status)),
        practicalEvaluationAttendance: countBy(practicalRecords.map((r) => r.attendanceStatus)),
        labRecordsAwaitingReview: labPending,
      },
      subjectWiseAllocation: [...subjectMap.values()],
      pendingMarksSubmissions: [...pendingMarksByFaculty.values()],
      scriptPackets: {
        byStatus: countBy(packets.map((p) => p.status)),
        totalScriptsInPackets: packets.reduce((s, p) => s + p.scriptCount, 0),
        packets: packets.map((p) => ({
          id: p.id, packetReference: p.packetReference, batchId: p.batchId,
          facultyId: p.batch.facultyId, scriptCount: p.scriptCount, status: p.status,
          dispatchedAt: p.dispatchedAt, receivedAt: p.receivedAt, returnedAt: p.returnedAt, flagReason: p.flagReason,
        })),
      },
      remunerationClaims: {
        byStatus: claimAmountsByStatus,
        claims: claims.map((c) => ({
          id: c.id, claimReference: c.claimReference, faculty: c.faculty,
          dutyType: c.dutyType, status: c.status, quantity: c.quantity,
          amountPaise: c.amountPaise, calculationBasis: c.calculationBasis,
        })),
      },
    };
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('faculty/me/expertise')
  async myExpertise(@CurrentUser() user: AuthUser, @Query('facultyId') facultyId?: string) {
    const fid = this.resolveFacultyId(user, facultyId);
    if (!fid) throw new BadRequestException('facultyId is required');
    return this.prisma.facultySubjectExpertise.findMany({
      where: { facultyId: fid },
      include: { subject: { select: { id: true, code: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Post('examinations/:examId/faculty-expertise')
  async upsertExpertise(@CurrentUser() user: AuthUser, @Param('examId') examId: string, @Body() dto: UpsertExpertiseDto) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const [faculty, subject] = await Promise.all([
      this.prisma.faculty.findUnique({ where: { id: dto.facultyId }, select: { id: true, name: true } }),
      this.prisma.subject.findUnique({ where: { id: dto.subjectId }, select: { id: true } }),
    ]);
    if (!faculty || !subject) throw new NotFoundException('Faculty or subject not found');
    const row = await this.prisma.facultySubjectExpertise.upsert({
      where: { facultyId_subjectId: { facultyId: dto.facultyId, subjectId: dto.subjectId } },
      create: {
        facultyId: dto.facultyId, subjectId: dto.subjectId,
        level: dto.level ?? null, areas: dto.areas ?? [], isPreferred: dto.isPreferred ?? false,
        verifiedById: user.id, verifiedByName: user.name,
      },
      update: {
        level: dto.level ?? null, areas: dto.areas ?? [], isPreferred: dto.isPreferred ?? false,
        verifiedById: user.id, verifiedByName: user.name,
      },
      include: { subject: { select: { id: true, code: true, name: true } } },
    });
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'UPSERT_FACULTY_EXPERTISE', module: 'Examinations', entityId: dto.facultyId,
      details: `Subject expertise recorded for ${faculty.name} in examination ${examId}`,
    });
    return row;
  }

  @Roles(UserRole.FACULTY)
  @Post('faculty/me/availability')
  async upsertMyAvailability(@CurrentUser() user: AuthUser, @Body() dto: UpsertAvailabilityDto) {
    if (!user.facultyId) throw new ForbiddenException('Faculty profile is not linked to this account');
    if (!DATE_RE.test(dto.date)) throw new BadRequestException('date must be YYYY-MM-DD');
    const exam = await this.prisma.examination.findUnique({ where: { id: dto.examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found');
    const row = await this.prisma.examinerAvailability.upsert({
      where: {
        facultyId_examId_date_shift: {
          facultyId: user.facultyId, examId: dto.examId, date: dto.date, shift: dto.shift,
        },
      },
      create: {
        facultyId: user.facultyId, examId: dto.examId, date: dto.date, shift: dto.shift,
        available: dto.available ?? true, notes: dto.notes ?? null,
        createdById: user.id, createdByName: user.name,
      },
      update: { available: dto.available ?? true, notes: dto.notes ?? null },
    });
    await this.audit.log({
      actorId: user.id, actorName: user.name, role: user.role,
      action: 'UPSERT_EXAMINER_AVAILABILITY', module: 'Examinations', entityId: dto.examId,
      details: `Availability ${row.available ? 'available' : 'unavailable'} declared for ${dto.date} ${dto.shift}`,
    });
    return row;
  }

  @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('examinations/:examId/examiner-availability')
  async listAvailability(
    @CurrentUser() user: AuthUser,
    @Param('examId') examId: string,
    @Query('facultyId') facultyId?: string,
  ) {
    const exam = await this.prisma.examination.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new NotFoundException('Examination not found in this scope');
    const fid = this.resolveFacultyId(user, facultyId);
    const where: Prisma.ExaminerAvailabilityWhereInput = { examId };
    if (fid) where.facultyId = fid;
    return this.prisma.examinerAvailability.findMany({
      where,
      include: { faculty: { select: { id: true, name: true, facultyCode: true, isExternalExaminer: true } } },
      orderBy: [{ date: 'asc' }, { shift: 'asc' }],
    });
  }
}
