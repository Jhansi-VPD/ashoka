import { Body, Controller, Get, Injectable, Module, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AttendanceStatus,
  EligibilityStatus,
  ExamRegistrationStatus,
  ExamStatus,
  ExamType,
  FeeCategory,
  FeeDueStatus,
  NotificationType,
  Prisma,
  SessionStatus,
  StudentRequestType,
  StudentStatus,
  TransactionStatus,
  UserRole,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { IsInt, IsObject, IsOptional } from 'class-validator';
import { createHash } from 'crypto';
import { AuthUser, CurrentUser } from '../auth/decorators';
import { invalidateJwtUserCache } from '../auth/jwt.strategy';
import { encryptSensitive, maskAadhaar } from '../common/crypto.util';
import { invalidateSharedCache } from '../common/ttl-cache';
import { PrismaService } from '../prisma/prisma.service';

class SyncPortalStateDto {
  @IsObject()
  state!: Record<string, any>;

  @IsOptional()
  @IsInt()
  baseVersion?: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toStableUuid(rawId: string | undefined | null): string {
  const clean = String(rawId || 'default').trim();
  if (UUID_RE.test(clean)) return clean.toLowerCase();
  const hex = createHash('sha256').update(`ashoka-cms:${clean}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function mapFrontendRoleToEnum(role?: string): UserRole {
  const r = String(role || '').toLowerCase();
  if (r === 'student') return UserRole.STUDENT;
  if (r === 'faculty') return UserRole.FACULTY;
  if (r === 'exam') return UserRole.EXAMINATION;
  if (r === 'accounts') return UserRole.ACCOUNTS;
  return UserRole.SUPER_ADMIN;
}

function mapStudentStatusToEnum(status?: string): StudentStatus {
  const s = String(status || '').toLowerCase();
  if (s === 'passed out' || s === 'passed_out') return StudentStatus.PASSED_OUT;
  if (s === 'discontinued') return StudentStatus.DISCONTINUED;
  if (s === 'transferred') return StudentStatus.TRANSFERRED;
  if (s === 'suspended') return StudentStatus.SUSPENDED;
  return StudentStatus.ACTIVE;
}

function mapExamTypeToEnum(t?: string): ExamType {
  const v = String(t || '').toLowerCase();
  if (v === 'supplementary') return ExamType.SUPPLEMENTARY;
  if (v === 'internal') return ExamType.INTERNAL;
  return ExamType.REGULAR;
}

function mapExamStatusToEnum(s?: string): ExamStatus {
  const v = String(s || '').toLowerCase();
  if (v.includes('open')) return ExamStatus.REGISTRATION_OPEN;
  if (v.includes('closed')) return ExamStatus.REGISTRATION_CLOSED;
  if (v.includes('eligibility')) return ExamStatus.ELIGIBILITY_EVALUATED;
  if (v.includes('timetable') || v.includes('seating')) return ExamStatus.TIMETABLE_SEATING_APPROVED;
  if (v === 'completed') return ExamStatus.COMPLETED;
  if (v.includes('published')) return ExamStatus.RESULTS_PUBLISHED;
  return ExamStatus.DRAFT;
}

function mapFeeCategoryToEnum(c?: string): FeeCategory {
  const v = String(c || '').toLowerCase();
  if (v.includes('exam')) return FeeCategory.EXAMINATION_FEE;
  if (v.includes('condonation')) return FeeCategory.CONDONATION_FEE;
  if (v.includes('reval')) return FeeCategory.REVALUATION_FEE;
  return FeeCategory.SEMESTER_FEE;
}

function mapFeeDueStatusToEnum(s?: string): FeeDueStatus {
  const v = String(s || '').toLowerCase();
  if (v === 'paid') return FeeDueStatus.PAID;
  if (v === 'partial') return FeeDueStatus.PARTIAL;
  return FeeDueStatus.UNPAID;
}

function mapTxStatusToEnum(s?: string): TransactionStatus {
  const v = String(s || '').toLowerCase();
  if (v === 'successful') return TransactionStatus.SUCCESSFUL;
  if (v === 'pending') return TransactionStatus.PENDING;
  if (v === 'failed') return TransactionStatus.FAILED;
  if (v.includes('reconciliation')) return TransactionStatus.RECONCILIATION_REQUIRED;
  if (v === 'reconciled') return TransactionStatus.RECONCILED;
  if (v.includes('gateway')) return TransactionStatus.GATEWAY_PROCESSING;
  return TransactionStatus.INITIATED;
}

function mapAttendanceStatusToEnum(s?: string): AttendanceStatus {
  const v = String(s || '').toLowerCase();
  if (v === 'absent') return AttendanceStatus.ABSENT;
  if (v === 'late') return AttendanceStatus.LATE;
  if (v.includes('duty') || v === 'od') return AttendanceStatus.ON_DUTY;
  if (v.includes('medical') || v === 'ml') return AttendanceStatus.MEDICAL_LEAVE;
  if (v === 'unmarked') return AttendanceStatus.UNMARKED;
  return AttendanceStatus.PRESENT;
}

function mergeArrayById<T extends { id?: string }>(existing: T[] | undefined, incoming: T[] | undefined): T[] {
  const map = new Map<string, T>();
  for (const item of existing ?? []) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of incoming ?? []) {
    if (item?.id) map.set(item.id, item);
  }
  return Array.from(map.values());
}

@Injectable()
export class PortalSyncService {
  constructor(private readonly prisma: PrismaService) {}

  private sanitizeSnapshotForStorage(state: Record<string, any>): Record<string, any> {
    const clean = { ...state };
    if (Array.isArray(clean.users)) {
      clean.users = clean.users.map((u: Record<string, any>) => ({
        ...u,
        password: '',
      }));
    }
    if (Array.isArray(clean.students)) {
      clean.students = clean.students.map((s: Record<string, any>) => {
        const { aadhaarFull: _, ...rest } = s;
        void _;
        return rest;
      });
    }
    return clean;
  }

  private scopeStateForViewer(state: Record<string, any>, user: AuthUser): Record<string, any> {
    const clean = this.sanitizeSnapshotForStorage(state);
    if (user.role === UserRole.SUPER_ADMIN) {
      return clean;
    }

    // Never expose user account lists or system audit trails via legacy portal snapshot to non-admins.
    if (Array.isArray(clean.users)) {
      clean.users = [];
    }
    if (Array.isArray(clean.auditLogs)) {
      clean.auditLogs = [];
    }

    if (user.role === UserRole.FACULTY) {
      const allocs = Array.isArray(clean.facultyAllocations)
        ? clean.facultyAllocations.filter((a: any) => user.facultyId && a.facultyId === user.facultyId)
        : [];
      const batchIds = new Set(allocs.map((a: any) => a.batchId).filter(Boolean));
      const subjectIds = new Set(allocs.map((a: any) => a.subjectId).filter(Boolean));
      const allowedStudents = Array.isArray(clean.students)
        ? clean.students
            .filter((s: any) => batchIds.has(s.batchId))
            .map((s: any) => ({
              ...s,
              aadhaarMasked: 'XXXX-XXXX-XXXX',
              emergencyContactName: undefined,
              emergencyContactNumber: undefined,
              address: undefined,
            }))
        : [];
      const stuIdSet = new Set(allowedStudents.map((s: any) => s.id));
      clean.students = allowedStudents;
      clean.facultyAllocations = allocs;
      if (Array.isArray(clean.assignments)) {
        clean.assignments = clean.assignments.filter(
          (a: any) => (user.facultyId && a.facultyId === user.facultyId) || (batchIds.has(a.batchId) && subjectIds.has(a.subjectId))
        );
      }
      if (Array.isArray(clean.assignmentSubmissions)) {
        clean.assignmentSubmissions = clean.assignmentSubmissions.filter((sub: any) => stuIdSet.has(sub.studentId));
      }
      if (Array.isArray(clean.attendanceSessions)) {
        clean.attendanceSessions = clean.attendanceSessions.filter(
          (sess: any) => (user.facultyId && sess.facultyId === user.facultyId) || (batchIds.has(sess.batchId) && subjectIds.has(sess.subjectId))
        );
      }
      if (Array.isArray(clean.attendanceCorrections)) {
        clean.attendanceCorrections = clean.attendanceCorrections.filter((c: any) => stuIdSet.has(c.studentId));
      }
      if (Array.isArray(clean.documentSubmissions)) {
        clean.documentSubmissions = clean.documentSubmissions.filter((d: any) => stuIdSet.has(d.studentId));
      }
      for (const hiddenKey of ['studentFeeRecords', 'transactions', 'receipts', 'paymentOrders', 'feeStructures']) {
        if (Array.isArray(clean[hiddenKey])) clean[hiddenKey] = [];
      }
      return clean;
    }

    if (user.role === UserRole.EXAMINATION) {
      for (const hiddenKey of ['transactions', 'receipts', 'paymentOrders']) {
        if (Array.isArray(clean[hiddenKey])) clean[hiddenKey] = [];
      }
      if (Array.isArray(clean.students)) {
        clean.students = clean.students.map((s: any) => ({
          ...s,
          mobile: 'MASKED',
          personalEmail: undefined,
          address: undefined,
          aadhaarMasked: 'XXXX-XXXX-XXXX',
          emergencyContactName: undefined,
          emergencyContactNumber: undefined,
        }));
      }
      return clean;
    }

    if (user.role === UserRole.ACCOUNTS) {
      for (const hiddenKey of ['marksRecords', 'seatingPlans', 'hallTickets', 'assignments', 'assignmentSubmissions']) {
        if (Array.isArray(clean[hiddenKey])) clean[hiddenKey] = [];
      }
      return clean;
    }

    if (user.role !== UserRole.STUDENT) {
      return clean;
    }

    const stuId = user.studentId;
    const stuMatches = (sId?: string) =>
      Boolean(stuId && sId === stuId) ||
      Boolean(clean.students?.some((s: any) => s.id === sId && s.institutionalEmail?.toLowerCase() === user.email.toLowerCase()));
    if (Array.isArray(clean.students)) {
      // Strictly strip other students from legacy snapshot so no cross-student directory info is exposed.
      clean.students = clean.students.filter((s: any) => stuMatches(s.id));
    }
    if (Array.isArray(clean.faculty)) {
      clean.faculty = clean.faculty.map((f: any) => ({
        id: f.id,
        name: f.name,
        departmentId: f.departmentId,
        designation: f.designation,
      }));
    }
    const filterOwn = <T extends { studentId?: string }>(rows: unknown) =>
      Array.isArray(rows) ? (rows as T[]).filter((r) => stuMatches(r.studentId)) : rows;
    if (Array.isArray(clean.studentFeeRecords)) {
      clean.studentFeeRecords = filterOwn(clean.studentFeeRecords);
    }
    if (Array.isArray(clean.transactions)) {
      clean.transactions = filterOwn(clean.transactions);
    }
    if (Array.isArray(clean.receipts)) {
      clean.receipts = filterOwn(clean.receipts);
    }
    if (Array.isArray(clean.paymentOrders)) {
      clean.paymentOrders = filterOwn(clean.paymentOrders);
    }
    if (Array.isArray(clean.examRegistrations)) {
      clean.examRegistrations = filterOwn(clean.examRegistrations);
    }
    if (Array.isArray(clean.eligibilityRecords)) {
      clean.eligibilityRecords = filterOwn(clean.eligibilityRecords);
    }
    if (Array.isArray(clean.hallTickets)) {
      clean.hallTickets = filterOwn(clean.hallTickets);
    }
    if (Array.isArray(clean.studentRequests)) {
      clean.studentRequests = filterOwn(clean.studentRequests);
    }
    if (Array.isArray(clean.electiveChangeRequests)) {
      clean.electiveChangeRequests = filterOwn(clean.electiveChangeRequests);
    }
    if (Array.isArray(clean.documentSubmissions)) {
      clean.documentSubmissions = filterOwn(clean.documentSubmissions);
    }
    if (Array.isArray(clean.assignmentSubmissions)) {
      clean.assignmentSubmissions = filterOwn(clean.assignmentSubmissions);
    }
    if (Array.isArray(clean.attendanceCorrections)) {
      clean.attendanceCorrections = filterOwn(clean.attendanceCorrections);
    }
    if (Array.isArray(clean.revaluationRequests)) {
      clean.revaluationRequests = filterOwn(clean.revaluationRequests);
    }
    if (Array.isArray(clean.attendanceSessions)) {
      clean.attendanceSessions = clean.attendanceSessions.map((sess: any) => ({
        ...sess,
        records: Array.isArray(sess.records)
          ? sess.records.filter((rec: any) => stuMatches(rec.studentId))
          : [],
      }));
    }
    if (Array.isArray(clean.marksRecords)) {
      clean.marksRecords = clean.marksRecords.filter((m: any) => stuMatches(m.studentId) && m.status === 'Published');
    }
    return clean;
  }

  async getPortalState(user: AuthUser) {
    const snapshot = await this.prisma.portalWorkspaceState.findUnique({ where: { key: 'default' } });
    const notifications = await this.prisma.notification.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });

    if (!snapshot) {
      const [studentsCount, facultyCount, examinationsCount, feeRecordsCount, examRegistrationsCount] =
        await Promise.all([
          this.prisma.student.count(),
          this.prisma.faculty.count(),
          this.prisma.examination.count(),
          this.prisma.studentFeeRecord.count(),
          this.prisma.examRegistration.count(),
        ]);
      return {
        initialized: false,
        version: 0,
        updatedAt: null,
        state: null,
        dbSummary: {
          studentsCount,
          facultyCount,
          examinationsCount,
          notificationsCount: notifications.length,
          feeRecordsCount,
          examRegistrationsCount,
        },
      };
    }

    const baseState = snapshot.stateJson as Record<string, any>;
    const readStates = (this.prisma as any).notificationReadState?.findMany
      ? await this.prisma.notificationReadState.findMany({
          where: { notificationId: { in: notifications.map((n) => n.id) } },
          select: { notificationId: true, userId: true },
        })
      : [];
    const readByNotifId = new Map<string, string[]>();
    for (const rs of readStates) {
      const list = readByNotifId.get(rs.notificationId) ?? [];
      list.push(rs.userId);
      readByNotifId.set(rs.notificationId, list);
    }
    // Overlay backend notifications so backend-triggered notices always appear in dashboards
    const existingNotifIds = new Set<string>();
    for (const n of baseState.notifications ?? []) {
      if (n?.id) {
        existingNotifIds.add(n.id);
        existingNotifIds.add(toStableUuid(n.id));
      }
    }
    const backendNotifs = notifications
      .filter((n) => !existingNotifIds.has(n.id))
      .map((n) => ({
        id: n.id,
        title: n.title,
        message: n.message,
        type: n.type === 'FEE' ? 'Fee' : n.type === 'ATTENDANCE' ? 'Attendance' : n.type === 'GENERAL' ? 'General' : 'Exam',
        targetRoles: n.targetRoles.map((r) =>
          r === UserRole.STUDENT ? 'student' : r === UserRole.FACULTY ? 'faculty' : r === UserRole.ACCOUNTS ? 'accounts' : r === UserRole.EXAMINATION ? 'exam' : 'admin'
        ),
        targetStudentId: n.targetStudentId ?? undefined,
        targetFacultyIds: n.targetFacultyIds,
        targetExamId: n.targetExamId ?? undefined,
        createdBy: n.createdBy,
        createdAt: n.createdAt.toISOString().slice(0, 16).replace('T', ' '),
        readBy: readByNotifId.get(n.id) ?? [],
        readByUserIds: readByNotifId.get(n.id) ?? [],
      }));

    const merged = {
      ...baseState,
      notifications: [...backendNotifs, ...(baseState.notifications ?? [])],
    };

    return {
      initialized: true,
      version: snapshot.version,
      updatedBy: snapshot.updatedBy,
      updatedAt: snapshot.updatedAt,
      state: this.scopeStateForViewer(merged, user),
    };
  }

  async syncPortalState(user: AuthUser, dto: SyncPortalStateDto) {
    const incoming = dto.state ?? {};
    const existingRow = await this.prisma.portalWorkspaceState.findUnique({ where: { key: 'default' } });
    const existingState = (existingRow?.stateJson as Record<string, any> | undefined) ?? {};
    const isAdmin = user.role === UserRole.SUPER_ADMIN;
    const isExam = user.role === UserRole.EXAMINATION;
    const isFaculty = user.role === UserRole.FACULTY;
    const isAccounts = user.role === UserRole.ACCOUNTS;
    const isStudent = user.role === UserRole.STUDENT;

    // 1) Merge cleanly respecting role boundaries so non-admin edits never clobber other portals
    let merged: Record<string, any>;
    if (isAdmin) {
      merged = {
        ...existingState,
        ...incoming,
        students: mergeArrayById(existingState.students, incoming.students),
        faculty: mergeArrayById(existingState.faculty, incoming.faculty),
        examinations: mergeArrayById(existingState.examinations, incoming.examinations),
        examRegistrations: mergeArrayById(existingState.examRegistrations, incoming.examRegistrations),
        attendanceSessions: mergeArrayById(existingState.attendanceSessions, incoming.attendanceSessions),
        transactions: mergeArrayById(existingState.transactions, incoming.transactions),
        receipts: mergeArrayById(existingState.receipts, incoming.receipts),
        notifications: mergeArrayById(existingState.notifications, incoming.notifications),
        auditLogs: mergeArrayById(existingState.auditLogs, incoming.auditLogs),
      };
    } else if (isFaculty) {
      merged = {
        ...existingState,
        attendanceSessions: incoming.attendanceSessions ?? existingState.attendanceSessions ?? [],
        attendanceCorrections: incoming.attendanceCorrections ?? existingState.attendanceCorrections ?? [],
        documentRequests: incoming.documentRequests ?? existingState.documentRequests ?? [],
        documentSubmissions: incoming.documentSubmissions ?? existingState.documentSubmissions ?? [],
        assignments: incoming.assignments ?? existingState.assignments ?? [],
        assignmentRecipients: incoming.assignmentRecipients ?? existingState.assignmentRecipients ?? [],
        assignmentSubmissions: incoming.assignmentSubmissions ?? existingState.assignmentSubmissions ?? [],
        assignmentEvaluations: incoming.assignmentEvaluations ?? existingState.assignmentEvaluations ?? [],
        internalAssessmentEntries: incoming.internalAssessmentEntries ?? existingState.internalAssessmentEntries ?? [],
        internalAssessmentResults: incoming.internalAssessmentResults ?? existingState.internalAssessmentResults ?? [],
        notifications: mergeArrayById(existingState.notifications, incoming.notifications),
        auditLogs: mergeArrayById(existingState.auditLogs, incoming.auditLogs),
      };
    } else if (isExam) {
      merged = {
        ...existingState,
        examinations: incoming.examinations ?? existingState.examinations ?? [],
        eligibilityRecords: incoming.eligibilityRecords ?? existingState.eligibilityRecords ?? [],
        timetableSlots: incoming.timetableSlots ?? existingState.timetableSlots ?? [],
        seatingPlans: incoming.seatingPlans ?? existingState.seatingPlans ?? [],
        seatingAllocations: incoming.seatingAllocations ?? existingState.seatingAllocations ?? [],
        hallTickets: incoming.hallTickets ?? existingState.hallTickets ?? [],
        examDayAttendance: incoming.examDayAttendance ?? existingState.examDayAttendance ?? [],
        marksRecords: incoming.marksRecords ?? existingState.marksRecords ?? [],
        revaluationRequests: incoming.revaluationRequests ?? existingState.revaluationRequests ?? [],
        electiveChangeRequests: incoming.electiveChangeRequests ?? existingState.electiveChangeRequests ?? [],
        studentRequests: incoming.studentRequests ?? existingState.studentRequests ?? [],
        notifications: mergeArrayById(existingState.notifications, incoming.notifications),
        auditLogs: mergeArrayById(existingState.auditLogs, incoming.auditLogs),
      };
    } else if (isAccounts) {
      merged = {
        ...existingState,
        feeStructures: incoming.feeStructures ?? existingState.feeStructures ?? [],
        studentFeeRecords: incoming.studentFeeRecords ?? existingState.studentFeeRecords ?? [],
        transactions: incoming.transactions ?? existingState.transactions ?? [],
        receipts: incoming.receipts ?? existingState.receipts ?? [],
        paymentOrders: incoming.paymentOrders ?? existingState.paymentOrders ?? [],
        examRegistrations: incoming.examRegistrations ?? existingState.examRegistrations ?? [],
        notifications: mergeArrayById(existingState.notifications, incoming.notifications),
        auditLogs: mergeArrayById(existingState.auditLogs, incoming.auditLogs),
      };
    } else if (isStudent) {
      // Strictly scope Student updates to their own profile contacts, registrations, fee payments, requests, submissions
      const ownStuId = user.studentId;
      const incomingOwnStu = (incoming.students ?? []).find(
        (s: any) => s.id === ownStuId || s.institutionalEmail?.toLowerCase() === user.email.toLowerCase()
      );
      const effectiveStuId = incomingOwnStu?.id ?? ownStuId;
      const updatedStudents = (existingState.students ?? []).map((s: any) =>
        s.id === effectiveStuId && incomingOwnStu
          ? {
              ...s,
              mobile: incomingOwnStu.mobile ?? s.mobile,
              personalEmail: incomingOwnStu.personalEmail ?? s.personalEmail,
              address: incomingOwnStu.address ?? s.address,
              emergencyContactName: incomingOwnStu.emergencyContactName ?? s.emergencyContactName,
              emergencyContactRelation: incomingOwnStu.emergencyContactRelation ?? s.emergencyContactRelation,
              emergencyContactNumber: incomingOwnStu.emergencyContactNumber ?? s.emergencyContactNumber,
            }
          : s
      );
      const mergeOwn = <T extends { id?: string; studentId?: string }>(ex: T[] = [], inc: T[] = []) => {
        const map = new Map<string, T>();
        for (const r of ex) if (r.id) map.set(r.id, r);
        for (const r of inc) {
          if (r.id && effectiveStuId && (r.studentId === effectiveStuId || (ownStuId && r.studentId === ownStuId))) {
            map.set(r.id, r);
          }
        }
        return Array.from(map.values());
      };
      const incomingNotifsById = new Map<string, any>();
      for (const n of incoming.notifications ?? []) if (n?.id) incomingNotifsById.set(n.id, n);
      const updatedNotifications = (existingState.notifications ?? []).map((n: any) => {
        const inc = incomingNotifsById.get(n.id);
        if (!inc || !Array.isArray(inc.readByUserIds)) return n;
        const mergedReads = Array.from(new Set([...(n.readByUserIds ?? []), ...inc.readByUserIds]));
        return { ...n, readByUserIds: mergedReads };
      });
      // Student updates via portal/state cannot write financial or examination records.
      merged = {
        ...existingState,
        students: updatedStudents,
        studentRequests: mergeOwn(existingState.studentRequests, incoming.studentRequests),
        electiveChangeRequests: mergeOwn(existingState.electiveChangeRequests, incoming.electiveChangeRequests),
        documentSubmissions: mergeOwn(existingState.documentSubmissions, incoming.documentSubmissions),
        assignmentSubmissions: mergeOwn(existingState.assignmentSubmissions, incoming.assignmentSubmissions),
        notifications: updatedNotifications,
      };
    } else {
      merged = existingState;
    }

    // Preserve users & core structure on admin update with cleaned passwords
    const rawUsersFromIncoming = isAdmin ? (incoming.users ?? []) : [];
    const safeMerged = this.sanitizeSnapshotForStorage(merged);

    // 2) Persist normalized relational rows into Supabase PostgreSQL tables cleanly
    const relationalSummary = await this.persistRelationalRecords(
      user,
      { ...merged, users: rawUsersFromIncoming.length ? rawUsersFromIncoming : merged.users },
      { isAdmin, isExam, isFaculty, isAccounts, isStudent }
    );

    // 3) Save consolidated shared portal snapshot
    const saved = await this.prisma.portalWorkspaceState.upsert({
      where: { key: 'default' },
      update: {
        stateJson: safeMerged as Prisma.InputJsonValue,
        version: { increment: 1 },
        updatedBy: user.name,
      },
      create: {
        key: 'default',
        stateJson: safeMerged as Prisma.InputJsonValue,
        version: 1,
        updatedBy: user.name,
      },
    });

    return {
      ok: true,
      version: saved.version,
      updatedAt: saved.updatedAt,
      relationalSummary,
    };
  }

  private async persistRelationalRecords(
    user: AuthUser,
    state: Record<string, any>,
    perms: { isAdmin: boolean; isExam: boolean; isFaculty: boolean; isAccounts: boolean; isStudent: boolean }
  ) {
    const summary: Record<string, number> = {};
    const idMap = new Map<string, string>();
    const mapId = (raw?: string | null) => {
      if (!raw) return toStableUuid('default');
      return idMap.get(raw) ?? toStableUuid(raw);
    };

    try {
      // Reference entities (sync when Admin saves or ensure defaults map cleanly)
      for (const d of state.departments ?? []) {
        const stableId = toStableUuid(d.id);
        const existing = await this.prisma.department.findFirst({ where: { OR: [{ id: stableId }, { code: d.code }] } });
        if (existing) {
          idMap.set(d.id, existing.id);
          if (perms.isAdmin) {
            await this.prisma.department.update({ where: { id: existing.id }, data: { name: d.name } });
          }
        } else if (perms.isAdmin) {
          const created = await this.prisma.department.create({
            data: { id: stableId, code: d.code, name: d.name },
          });
          idMap.set(d.id, created.id);
        }
      }

      for (const ay of state.academicYears ?? []) {
        const stableId = toStableUuid(ay.id);
        const existing = await this.prisma.academicYear.findFirst({ where: { OR: [{ id: stableId }, { label: ay.label }] } });
        if (existing) {
          idMap.set(ay.id, existing.id);
        } else if (perms.isAdmin) {
          const created = await this.prisma.academicYear.create({
            data: {
              id: stableId,
              label: ay.label,
              isCurrent: Boolean(ay.isCurrent),
            },
          });
          idMap.set(ay.id, created.id);
        }
      }

      for (const c of state.courses ?? []) {
        const stableId = toStableUuid(c.id);
        const existing = await this.prisma.course.findFirst({ where: { OR: [{ id: stableId }, { code: c.code }] } });
        if (existing) {
          idMap.set(c.id, existing.id);
        } else if (perms.isAdmin) {
          const created = await this.prisma.course.create({
            data: { id: stableId, code: c.code, name: c.name, departmentId: mapId(c.departmentId) },
          });
          idMap.set(c.id, created.id);
        }
      }

      for (const b of state.branches ?? []) {
        const stableId = toStableUuid(b.id);
        const existing = await this.prisma.branch.findFirst({ where: { OR: [{ id: stableId }, { code: b.code }] } });
        if (existing) {
          idMap.set(b.id, existing.id);
        } else if (perms.isAdmin) {
          const created = await this.prisma.branch.create({
            data: {
              id: stableId,
              code: b.code,
              name: b.name,
              courseId: mapId(b.courseId),
              departmentId: mapId(b.departmentId),
            },
          });
          idMap.set(b.id, created.id);
        }
      }

      for (const s of state.semesters ?? []) {
        const stableId = toStableUuid(s.id);
        const existing = await this.prisma.semester.findFirst({
          where: { OR: [{ id: stableId }, { number: Number(s.number) }] },
        });
        if (existing) {
          idMap.set(s.id, existing.id);
        } else if (perms.isAdmin) {
          const created = await this.prisma.semester.create({
            data: { id: stableId, number: Number(s.number), label: s.label },
          });
          idMap.set(s.id, created.id);
        }
      }

      for (const bt of state.batches ?? []) {
        const stableId = toStableUuid(bt.id);
        const existing = await this.prisma.batch.findFirst({
          where: {
            OR: [
              { id: stableId },
              {
                name: bt.name,
                branchId: mapId(bt.branchId),
                semesterId: mapId(bt.semesterId),
                academicYearId: mapId(bt.academicYearId),
              },
            ],
          },
        });
        if (existing) {
          idMap.set(bt.id, existing.id);
        } else if (perms.isAdmin) {
          const created = await this.prisma.batch.create({
            data: {
              id: stableId,
              name: bt.name,
              branchId: mapId(bt.branchId),
              semesterId: mapId(bt.semesterId),
              academicYearId: mapId(bt.academicYearId),
            },
          });
          idMap.set(bt.id, created.id);
        }
      }

      for (const sub of state.subjects ?? []) {
        const stableId = toStableUuid(sub.id);
        const existing = await this.prisma.subject.findFirst({ where: { OR: [{ id: stableId }, { code: sub.code }] } });
        if (existing) {
          idMap.set(sub.id, existing.id);
        } else if (perms.isAdmin) {
          const created = await this.prisma.subject.create({
            data: {
              id: stableId,
              code: sub.code,
              name: sub.name,
              credits: Number(sub.credits ?? 3),
              branchId: mapId(sub.branchId),
              semesterId: mapId(sub.semesterId),
              isElective: Boolean(sub.isElective),
              maxMarks: Number(sub.maxMarks ?? 100),
            },
          });
          idMap.set(sub.id, created.id);
        }
      }

      // Users & Student/Faculty Auth Account sync (Admin creates/updates users so newly created accounts can log into Supabase Auth!)
      if (perms.isAdmin) {
        let userCount = 0;
        for (const u of state.users ?? []) {
          if (!u.email) continue;
          const cleanEmail = String(u.email).trim().toLowerCase();
          const existingUser = await this.prisma.user.findUnique({ where: { email: cleanEmail } });
          if (existingUser) {
            idMap.set(u.id, existingUser.id);
            await this.prisma.user.update({
              where: { id: existingUser.id },
              data: {
                name: u.name ?? existingUser.name,
                active: typeof u.active === 'boolean' ? u.active : existingUser.active,
                ...(u.password ? { passwordHash: await bcrypt.hash(u.password, 10) } : {}),
              },
            });
            invalidateJwtUserCache(existingUser.id);
          } else {
            const passwordHash = await bcrypt.hash(u.password || 'Ashoka@123', 10);
            const created = await this.prisma.user.create({
              data: {
                id: toStableUuid(u.id),
                email: cleanEmail,
                passwordHash,
                mustResetPassword: Boolean(u.mustResetPassword),
                name: u.name || cleanEmail.split('@')[0],
                role: mapFrontendRoleToEnum(u.role),
                active: typeof u.active === 'boolean' ? u.active : true,
                permissions: Array.isArray(u.permissions) ? u.permissions : [],
              },
            });
            idMap.set(u.id, created.id);
          }
          userCount++;
        }
        summary.users = userCount;

        // Students sync (creates User link + Student + AcademicEnrolment + SubjectEnrolments!)
        let stuCount = 0;
        for (const s of state.students ?? []) {
          if (!s.rollNumber || !s.institutionalEmail) continue;
          const cleanEmail = String(s.institutionalEmail).trim().toLowerCase();
          let linkedUser = await this.prisma.user.findUnique({ where: { email: cleanEmail } });
          if (!linkedUser) {
            const matchingUiUser = (state.users ?? []).find((u: any) => String(u.email).toLowerCase() === cleanEmail);
            linkedUser = await this.prisma.user.create({
              data: {
                email: cleanEmail,
                passwordHash: await bcrypt.hash(matchingUiUser?.password || 'Ashoka@123', 10),
                mustResetPassword: true,
                name: s.name,
                role: UserRole.STUDENT,
                permissions: ['student.self.view', 'exam.register', 'fee.pay'],
              },
            });
          }

          const existingStu = await this.prisma.student.findFirst({
            where: { OR: [{ rollNumber: s.rollNumber }, { institutionalEmail: cleanEmail }] },
          });
          const payload = {
            name: s.name,
            mobile: String(s.mobile || '9800000000'),
            personalEmail: s.personalEmail ?? null,
            address: String(s.address || 'Campus'),
            emergencyContactName: s.emergencyContactName ?? null,
            emergencyContactRelation: s.emergencyContactRelation ?? null,
            emergencyContactNumber: s.emergencyContactNumber ?? null,
            aadhaarMasked: s.aadhaarMasked || maskAadhaar('000000000000'),
            ...(s.aadhaarFull ? { aadhaarEncrypted: encryptSensitive(String(s.aadhaarFull)) } : {}),
            departmentId: mapId(s.departmentId),
            courseId: mapId(s.courseId),
            branchId: mapId(s.branchId),
            batchId: mapId(s.batchId),
            academicYearId: mapId(s.academicYearId),
            semesterId: mapId(s.semesterId),
            status: mapStudentStatusToEnum(s.status),
            userId: existingStu?.userId ?? linkedUser.id,
          };

          if (existingStu) {
            idMap.set(s.id, existingStu.id);
            await this.prisma.student.update({ where: { id: existingStu.id }, data: payload });
          } else {
            const createdStu = await this.prisma.student.create({
              data: {
                id: toStableUuid(s.id),
                rollNumber: s.rollNumber,
                registrationNumber: s.registrationNumber || s.rollNumber,
                institutionalEmail: cleanEmail,
                ...payload,
              },
            });
            idMap.set(s.id, createdStu.id);
          }
          stuCount++;
        }
        summary.students = stuCount;

        // Faculty sync
        let facCount = 0;
        for (const f of state.faculty ?? []) {
          if (!f.institutionalEmail || !f.facultyCode) continue;
          const cleanEmail = String(f.institutionalEmail).trim().toLowerCase();
          let linkedUser = await this.prisma.user.findUnique({ where: { email: cleanEmail } });
          if (!linkedUser) {
            const matchingUiUser = (state.users ?? []).find((u: any) => String(u.email).toLowerCase() === cleanEmail);
            linkedUser = await this.prisma.user.create({
              data: {
                email: cleanEmail,
                passwordHash: await bcrypt.hash(matchingUiUser?.password || 'Ashoka@123', 10),
                mustResetPassword: true,
                name: f.name,
                role: UserRole.FACULTY,
                permissions: ['faculty.self.view', 'attendance.mark', 'attendance.correction.request'],
              },
            });
          }

          const existingFac = await this.prisma.faculty.findFirst({
            where: { OR: [{ facultyCode: f.facultyCode }, { institutionalEmail: cleanEmail }] },
          });
          if (existingFac) {
            idMap.set(f.id, existingFac.id);
            await this.prisma.faculty.update({
              where: { id: existingFac.id },
              data: {
                name: f.name,
                mobile: String(f.mobile || '9800000000'),
                designation: f.designation || 'Assistant Professor',
                departmentId: mapId(f.departmentId),
                status: f.status || 'Active',
                userId: existingFac.userId ?? linkedUser.id,
              },
            });
          } else {
            const createdFac = await this.prisma.faculty.create({
              data: {
                id: toStableUuid(f.id),
                facultyCode: f.facultyCode,
                name: f.name,
                institutionalEmail: cleanEmail,
                mobile: String(f.mobile || '9800000000'),
                departmentId: mapId(f.departmentId),
                designation: f.designation || 'Assistant Professor',
                status: f.status || 'Active',
                userId: linkedUser.id,
              },
            });
            idMap.set(f.id, createdFac.id);
          }
          facCount++;
        }
        summary.faculty = facCount;
      } else {
        // Pre-populate student & faculty idMap for non-admin syncs
        const [stus, facs] = await Promise.all([
          this.prisma.student.findMany({ select: { id: true, institutionalEmail: true } }),
          this.prisma.faculty.findMany({ select: { id: true, institutionalEmail: true } }),
        ]);
        for (const uiStu of state.students ?? []) {
          const hit = stus.find((x) => x.institutionalEmail.toLowerCase() === String(uiStu.institutionalEmail || '').toLowerCase());
          if (hit) idMap.set(uiStu.id, hit.id);
        }
        for (const uiFac of state.faculty ?? []) {
          const hit = facs.find((x) => x.institutionalEmail.toLowerCase() === String(uiFac.institutionalEmail || '').toLowerCase());
          if (hit) idMap.set(uiFac.id, hit.id);
        }
      }

      // Student own profile updates
      if (perms.isStudent && user.studentId) {
        const own = (state.students ?? []).find(
          (s: any) => s.id === user.studentId || String(s.institutionalEmail || '').toLowerCase() === user.email.toLowerCase()
        );
        if (own) {
          await this.prisma.student.update({
            where: { id: user.studentId },
            data: {
              mobile: own.mobile ?? undefined,
              personalEmail: own.personalEmail ?? undefined,
              address: own.address ?? undefined,
              emergencyContactName: own.emergencyContactName ?? undefined,
              emergencyContactRelation: own.emergencyContactRelation ?? undefined,
              emergencyContactNumber: own.emergencyContactNumber ?? undefined,
            },
          });
          summary.studentProfileUpdated = 1;
        }
      }

      // Attendance Sessions & Records (Faculty / Admin)
      if (perms.isFaculty) {
        let sessCount = 0;
        for (const sess of state.attendanceSessions ?? []) {
          const subId = mapId(sess.subjectId);
          const batId = mapId(sess.batchId);
          const facId = mapId(sess.facultyId);
          const existingSess = await this.prisma.attendanceSession.findUnique({
            where: { subjectId_batchId_date_period: { subjectId: subId, batchId: batId, date: sess.date, period: sess.period } },
          });
          if (existingSess && existingSess.status === SessionStatus.LOCKED) {
            continue;
          }
          const sessionStatus = String(sess.status).toLowerCase() === 'locked' ? SessionStatus.LOCKED : String(sess.status).toLowerCase() === 'submitted' ? SessionStatus.SUBMITTED : SessionStatus.DRAFT;
          const dbSess = existingSess
            ? await this.prisma.attendanceSession.update({ where: { id: existingSess.id }, data: { status: sessionStatus } })
            : await this.prisma.attendanceSession.create({
                data: {
                  id: toStableUuid(sess.id),
                  facultyId: facId,
                  subjectId: subId,
                  batchId: batId,
                  date: sess.date,
                  period: sess.period,
                  periodCount: Number(sess.periodCount ?? 1),
                  status: sessionStatus,
                },
              });
          for (const rec of sess.records ?? []) {
            const stuUuid = mapId(rec.studentId);
            await this.prisma.attendanceRecord.upsert({
              where: { sessionId_studentId: { sessionId: dbSess.id, studentId: stuUuid } },
              update: { status: mapAttendanceStatusToEnum(rec.status), markedBy: user.name },
              create: { sessionId: dbSess.id, studentId: stuUuid, status: mapAttendanceStatusToEnum(rec.status), markedBy: user.name },
            });
          }
          sessCount++;
        }
        summary.attendanceSessions = sessCount;
      }

      // Examinations & Eligibility & Hall Tickets & Marks (Exam / Admin)
      if (perms.isExam) {
        let exCount = 0;
        for (const ex of state.examinations ?? []) {
          const exUuid = mapId(ex.id);
          const existingEx = await this.prisma.examination.findFirst({ where: { OR: [{ id: exUuid }, { name: ex.name }] } });
          if (existingEx) {
            idMap.set(ex.id, existingEx.id);
            await this.prisma.examination.update({
              where: { id: existingEx.id },
              data: {
                status: mapExamStatusToEnum(ex.status),
                regStart: ex.regStart,
                regEnd: ex.regEnd,
                examStart: ex.examStart,
                examEnd: ex.examEnd,
              },
            });
          } else {
            const createdEx = await this.prisma.examination.create({
              data: {
                id: exUuid,
                name: ex.name,
                type: mapExamTypeToEnum(ex.type),
                academicYearId: mapId(ex.academicYearId),
                semesterId: mapId(ex.semesterId),
                courseId: mapId(ex.courseId),
                branchId: mapId(ex.branchId),
                regStart: ex.regStart,
                regEnd: ex.regEnd,
                examStart: ex.examStart,
                examEnd: ex.examEnd,
                shifts: Array.isArray(ex.shifts) ? ex.shifts : ['Morning (09:30 - 12:30)'],
                minAttendancePct: Number(ex.minAttendancePct ?? 75),
                examFeePaise: Math.round(Number(ex.examFeeAmount ?? 0) * 100),
                status: mapExamStatusToEnum(ex.status),
                createdBy: user.name,
              },
            });
            idMap.set(ex.id, createdEx.id);
          }
          exCount++;
        }
        summary.examinations = exCount;
      }

      // Fee Structures, Dues, Transactions, Receipts (Accounts / Admin / Student-scoped)
      if (perms.isAccounts) {
        for (const fs of state.feeStructures ?? []) {
          const fsUuid = mapId(fs.id);
          await this.prisma.feeStructure.upsert({
            where: { id: fsUuid },
            update: {
              name: fs.name,
              amountPaise: Math.round(Number(fs.amount ?? 0) * 100),
              dueDate: fs.dueDate,
            },
            create: {
              id: fsUuid,
              name: fs.name,
              category: mapFeeCategoryToEnum(fs.category),
              academicYearId: mapId(fs.academicYearId),
              courseId: mapId(fs.courseId),
              branchId: mapId(fs.branchId),
              semesterId: mapId(fs.semesterId),
              amountPaise: Math.round(Number(fs.amount ?? 0) * 100),
              dueDate: fs.dueDate,
              description: fs.description ?? '',
            },
          });
        }
      }

      // Verified payments & fee settlement status are owned exclusively by FeesModule gateway/reconciliation APIs.
      // Legacy portal-sync never writes or overwrites StudentFeeRecord paid amounts or PaymentTransaction status.

      // Sync latest notifications (non-students) and audit entries
      if (!perms.isStudent && Array.isArray(state.notifications)) {
        for (const n of state.notifications.slice(0, 15)) {
          const nId = toStableUuid(n.id);
          await this.prisma.notification.upsert({
            where: { id: nId },
            update: { title: n.title, message: n.message },
            create: {
              id: nId,
              title: n.title,
              message: n.message,
              type: NotificationType.GENERAL,
              targetRoles: (n.targetRoles ?? ['student']).map((r: string) => mapFrontendRoleToEnum(r)),
              targetStudentId: n.targetStudentId ? mapId(n.targetStudentId) : null,
              createdBy: n.createdBy || user.name,
            },
          });
        }
      }

      if (Array.isArray(state.auditLogs) && state.auditLogs.length > 0) {
        const latest = state.auditLogs[0];
        if (latest?.action) {
          await this.prisma.auditLog.create({
            data: {
              actorId: user.id,
              actorName: user.name,
              role: user.role,
              action: `PORTAL_SYNC_${String(latest.action).slice(0, 40)}`,
              module: String(latest.module || 'PortalSync'),
              details: String(latest.details || 'Portal state synced to Supabase'),
            },
          });
        }
      }
    } catch (err) {
      summary.warning = 1;
      console.warn('Portal relational sync partial notice:', (err as Error).message);
    }

    if (Object.keys(summary).length > 0) {
      invalidateSharedCache();
    }
    return summary;
  }
}

@ApiTags('Portal Sync')
@ApiBearerAuth()
@Controller('portal')
export class PortalSyncController {
  constructor(private readonly sync: PortalSyncService) {}

  @Get('state')
  getState(@CurrentUser() user: AuthUser) {
    return this.sync.getPortalState(user);
  }

  @Put('state')
  syncState(@CurrentUser() user: AuthUser, @Body() dto: SyncPortalStateDto) {
    return this.sync.syncPortalState(user, dto);
  }
}

@Module({
  controllers: [PortalSyncController],
  providers: [PortalSyncService],
})
export class PortalSyncModule {}
