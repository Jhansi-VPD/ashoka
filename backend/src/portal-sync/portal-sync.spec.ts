import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuthUser } from '../auth/decorators';
import { PortalSyncService } from './portal-sync.module';

function createPortalSyncPrismaMock() {
  let seq = 1;
  const nextUuid = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  const db = {
    portalWorkspaceStates: [] as Array<Record<string, any>>,
    departments: [] as Array<Record<string, any>>,
    academicYears: [] as Array<Record<string, any>>,
    courses: [] as Array<Record<string, any>>,
    branches: [] as Array<Record<string, any>>,
    semesters: [] as Array<Record<string, any>>,
    batches: [] as Array<Record<string, any>>,
    subjects: [] as Array<Record<string, any>>,
    users: [] as Array<Record<string, any>>,
    students: [] as Array<Record<string, any>>,
    faculty: [] as Array<Record<string, any>>,
    attendanceSessions: [] as Array<Record<string, any>>,
    attendanceRecords: [] as Array<Record<string, any>>,
    examinations: [] as Array<Record<string, any>>,
    marksRecords: [] as Array<Record<string, any>>,
    feeStructures: [] as Array<Record<string, any>>,
    studentFeeRecords: [] as Array<Record<string, any>>,
    paymentTransactions: [] as Array<Record<string, any>>,
    examRegistrations: [] as Array<Record<string, any>>,
    notifications: [] as Array<Record<string, any>>,
    auditLogs: [] as Array<Record<string, any>>,
  };

  return {
    db,
    prisma: {
      portalWorkspaceState: {
        findUnique: async ({ where }: any) => db.portalWorkspaceStates.find((x) => x.key === where.key) ?? null,
        upsert: async ({ where, update, create }: any) => {
          const hit = db.portalWorkspaceStates.find((x) => x.key === where.key);
          if (hit) {
            hit.stateJson = update.stateJson;
            hit.updatedBy = update.updatedBy;
            hit.version = (hit.version ?? 1) + 1;
            hit.updatedAt = new Date();
            return hit;
          }
          const created = { id: nextUuid(), ...create, updatedAt: new Date() };
          db.portalWorkspaceStates.push(created);
          return created;
        },
      },
      department: {
        findFirst: async ({ where }: any) =>
          db.departments.find((d) =>
            (where.OR ?? [where]).some((c: any) => (c.id && d.id === c.id) || (c.code && d.code === c.code))
          ) ?? null,
        update: async ({ where, data }: any) => {
          const row = db.departments.find((d) => d.id === where.id)!;
          Object.assign(row, data);
          return row;
        },
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.departments.push(row);
          return row;
        },
      },
      academicYear: {
        findFirst: async ({ where }: any) =>
          db.academicYears.find((a) =>
            (where.OR ?? [where]).some((c: any) => (c.id && a.id === c.id) || (c.label && a.label === c.label))
          ) ?? null,
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.academicYears.push(row);
          return row;
        },
      },
      course: {
        findFirst: async ({ where }: any) =>
          db.courses.find((c) =>
            (where.OR ?? [where]).some((x: any) => (x.id && c.id === x.id) || (x.code && c.code === x.code))
          ) ?? null,
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.courses.push(row);
          return row;
        },
      },
      branch: {
        findFirst: async ({ where }: any) =>
          db.branches.find((b) =>
            (where.OR ?? [where]).some((x: any) => (x.id && b.id === x.id) || (x.code && b.code === x.code))
          ) ?? null,
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.branches.push(row);
          return row;
        },
      },
      semester: {
        findFirst: async ({ where }: any) =>
          db.semesters.find((s) =>
            (where.OR ?? [where]).some((x: any) => (x.id && s.id === x.id) || (x.number && s.number === x.number))
          ) ?? null,
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.semesters.push(row);
          return row;
        },
      },
      batch: {
        findFirst: async ({ where }: any) =>
          db.batches.find((b) =>
            (where.OR ?? [where]).some(
              (x: any) =>
                (x.id && b.id === x.id) ||
                (x.name &&
                  b.name === x.name &&
                  b.branchId === x.branchId &&
                  b.semesterId === x.semesterId &&
                  b.academicYearId === x.academicYearId)
            )
          ) ?? null,
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.batches.push(row);
          return row;
        },
      },
      subject: {
        findFirst: async ({ where }: any) =>
          db.subjects.find((s) =>
            (where.OR ?? [where]).some((x: any) => (x.id && s.id === x.id) || (x.code && s.code === x.code))
          ) ?? null,
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.subjects.push(row);
          return row;
        },
      },
      user: {
        findUnique: async ({ where }: any) => db.users.find((u) => u.email === where.email) ?? null,
        update: async ({ where, data }: any) => {
          const row = db.users.find((u) => u.id === where.id)!;
          Object.assign(row, data);
          return row;
        },
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.users.push(row);
          return row;
        },
      },
      student: {
        findMany: async () => db.students,
        findFirst: async ({ where }: any) =>
          db.students.find((s) =>
            (where.OR ?? []).some(
              (cond: any) =>
                (cond.rollNumber && s.rollNumber === cond.rollNumber) ||
                (cond.institutionalEmail && s.institutionalEmail === cond.institutionalEmail)
            )
          ) ?? null,
        update: async ({ where, data }: any) => {
          const row = db.students.find((s) => s.id === where.id)!;
          Object.assign(row, data);
          return row;
        },
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid(), updatedAt: new Date() };
          db.students.push(row);
          return row;
        },
      },
      faculty: {
        findMany: async () => db.faculty,
        findFirst: async ({ where }: any) =>
          db.faculty.find((f) =>
            (where.OR ?? []).some(
              (cond: any) =>
                (cond.facultyCode && f.facultyCode === cond.facultyCode) ||
                (cond.institutionalEmail && f.institutionalEmail === cond.institutionalEmail)
            )
          ) ?? null,
        update: async ({ where, data }: any) => {
          const row = db.faculty.find((f) => f.id === where.id)!;
          Object.assign(row, data);
          return row;
        },
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.faculty.push(row);
          return row;
        },
      },
      attendanceSession: {
        findUnique: async ({ where }: any) => {
          const k = where.subjectId_batchId_date_period;
          return (
            db.attendanceSessions.find(
              (s) => s.subjectId === k.subjectId && s.batchId === k.batchId && s.date === k.date && s.period === k.period
            ) ?? null
          );
        },
        update: async ({ where, data }: any) => {
          const row = db.attendanceSessions.find((s) => s.id === where.id)!;
          Object.assign(row, data);
          return row;
        },
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.attendanceSessions.push(row);
          return row;
        },
      },
      attendanceRecord: {
        upsert: async ({ where, update, create }: any) => {
          const k = where.sessionId_studentId;
          const hit = db.attendanceRecords.find((r) => r.sessionId === k.sessionId && r.studentId === k.studentId);
          if (hit) {
            Object.assign(hit, update);
            return hit;
          }
          const row = { id: nextUuid(), ...create };
          db.attendanceRecords.push(row);
          return row;
        },
      },
      examination: {
        findMany: async () => db.examinations,
        findFirst: async ({ where }: any) =>
          db.examinations.find((e) => (where.OR ?? []).some((c: any) => (c.id && e.id === c.id) || (c.name && e.name === c.name))) ??
          null,
        update: async ({ where, data }: any) => {
          const row = db.examinations.find((e) => e.id === where.id)!;
          Object.assign(row, data);
          return row;
        },
        create: async ({ data }: any) => {
          const row = { ...data, id: data.id || nextUuid() };
          db.examinations.push(row);
          return row;
        },
      },
      marksRecord: {
        upsert: async ({ where, update, create }: any) => {
          const k = where.examId_studentId_subjectId;
          const hit = db.marksRecords.find((m) => m.examId === k.examId && m.studentId === k.studentId && m.subjectId === k.subjectId);
          if (hit) {
            Object.assign(hit, update);
            return hit;
          }
          const row = { id: nextUuid(), ...create };
          db.marksRecords.push(row);
          return row;
        },
      },
      feeStructure: {
        upsert: async ({ where, update, create }: any) => {
          const hit = db.feeStructures.find((f) => f.id === where.id);
          if (hit) {
            Object.assign(hit, update);
            return hit;
          }
          const row = { ...create };
          db.feeStructures.push(row);
          return row;
        },
      },
      studentFeeRecord: {
        findMany: async () => db.studentFeeRecords,
        upsert: async ({ where, update, create }: any) => {
          const hit = db.studentFeeRecords.find((f) => f.id === where.id);
          if (hit) {
            Object.assign(hit, update);
            return hit;
          }
          const row = { ...create };
          db.studentFeeRecords.push(row);
          return row;
        },
      },
      paymentTransaction: {
        upsert: async ({ where, update, create }: any) => {
          const hit = db.paymentTransactions.find((t) => t.gatewayTxId === where.gatewayTxId);
          if (hit) {
            Object.assign(hit, update);
            return hit;
          }
          const row = { ...create };
          db.paymentTransactions.push(row);
          return row;
        },
      },
      examRegistration: {
        findMany: async () => db.examRegistrations,
      },
      notification: {
        findMany: async () => db.notifications,
        upsert: async ({ where, update, create }: any) => {
          const hit = db.notifications.find((n) => n.id === where.id);
          if (hit) {
            Object.assign(hit, update);
            return hit;
          }
          const row = { ...create, createdAt: new Date() };
          db.notifications.push(row);
          return row;
        },
      },
      auditLog: {
        create: async ({ data }: any) => {
          const row = { id: nextUuid(), ...data, timestamp: new Date() };
          db.auditLogs.push(row);
          return row;
        },
      },
    },
  };
}

describe('PortalSyncService cross-portal DB persistence & scoping', () => {
  const adminUser: AuthUser = {
    id: 'admin-1',
    email: 'admin@ashoka.edu',
    name: 'Vikram Desai',
    role: UserRole.COLLEGE_ADMIN,
    permissions: ['*'],
  };

  it('persists new users (hashed for login), students, faculty, notifications without leaking secrets in snapshot', async () => {
    const mock = createPortalSyncPrismaMock();
    const service = new PortalSyncService(mock.prisma as any);

    const res = await service.syncPortalState(adminUser, {
      state: {
        departments: [{ id: 'dept-1', code: 'CSE', name: 'Computer Science' }],
        academicYears: [{ id: 'ay-1', label: '2026-2027', isCurrent: true }],
        courses: [{ id: 'crs-1', code: 'BTECH', name: 'B.Tech', departmentId: 'dept-1' }],
        branches: [{ id: 'br-1', code: 'CSE', name: 'CSE', courseId: 'crs-1', departmentId: 'dept-1' }],
        semesters: [{ id: 'sem-3', number: 3, label: 'Semester 3' }],
        batches: [{ id: 'bat-1', name: 'CSE-A', branchId: 'br-1', semesterId: 'sem-3', academicYearId: 'ay-1' }],
        subjects: [{ id: 'sub-1', code: 'CS301', name: 'Algorithms', credits: 4, branchId: 'br-1', semesterId: 'sem-3' }],
        users: [
          { id: 'u-fac', email: 'anil@ashoka.edu', password: 'Password1!', name: 'Prof. Anil', role: 'faculty', active: true },
        ],
        faculty: [
          { id: 'fac-1', facultyCode: 'FAC-99', name: 'Prof. Anil', institutionalEmail: 'anil@ashoka.edu', departmentId: 'dept-1' },
        ],
        students: [
          {
            id: 'stu-1',
            rollNumber: '24CSE001',
            name: 'Aarav Sharma',
            institutionalEmail: 'student@ashoka.edu',
            mobile: '9876543210',
            aadhaarMasked: 'XXXX-XXXX-4321',
            aadhaarFull: '123456784321',
            departmentId: 'dept-1',
            courseId: 'crs-1',
            branchId: 'br-1',
            batchId: 'bat-1',
            academicYearId: 'ay-1',
            semesterId: 'sem-3',
          },
          {
            id: 'stu-2',
            rollNumber: '24CSE002',
            name: 'Priya Nair',
            institutionalEmail: 'priya@ashoka.edu',
            mobile: '9111111111',
            aadhaarMasked: 'XXXX-XXXX-9999',
            departmentId: 'dept-1',
            courseId: 'crs-1',
            branchId: 'br-1',
            batchId: 'bat-1',
            academicYearId: 'ay-1',
            semesterId: 'sem-3',
          },
        ],
        notifications: [
          { id: 'n-101', title: 'Exam Open', message: 'Register now', targetRoles: ['student', 'faculty'] },
        ],
        auditLogs: [{ id: 'al-1', action: 'CREATE_FACULTY', module: 'Users', details: 'Created Prof. Anil' }],
      },
    });

    expect(res.ok).toBe(true);
    expect(mock.db.faculty).toHaveLength(1);
    expect(mock.db.students).toHaveLength(2);
    expect(mock.db.notifications).toHaveLength(1);

    // Newly created faculty User must have a valid bcrypt passwordHash for /auth/login
    const anilUser = mock.db.users.find((u) => u.email === 'anil@ashoka.edu');
    expect(anilUser).toBeDefined();
    expect(await bcrypt.compare('Password1!', anilUser!.passwordHash)).toBe(true);

    // PortalWorkspaceState snapshot must strip plaintext passwords and aadhaarFull
    const stored = mock.db.portalWorkspaceStates[0].stateJson;
    expect(stored.users[0].password).toBe('');
    expect(stored.students[0].aadhaarFull).toBeUndefined();

    // Non-admin read must deduplicate notification mapped via toStableUuid
    const studentAuth: AuthUser = {
      id: 'u-stu-1',
      email: 'student@ashoka.edu',
      name: 'Aarav Sharma',
      role: UserRole.STUDENT,
      permissions: ['student.self.view'],
      studentId: mock.db.students[0].id,
    };
    const loadedForStudent = await service.getPortalState(studentAuth);
    expect(loadedForStudent.state!.notifications).toHaveLength(1);
    // Other student's PII masked; own student's mobile visible
    const selfRow = loadedForStudent.state!.students.find((s: any) => s.rollNumber === '24CSE001');
    const otherRow = loadedForStudent.state!.students.find((s: any) => s.rollNumber === '24CSE002');
    expect(selfRow.mobile).toBe('9876543210');
    expect(otherRow.mobile).toBe('MASKED');
    expect(otherRow.aadhaarMasked).toBe('XXXX-XXXX-XXXX');
  });

  it('scopes Student syncPortalState strictly to own records and prevents broadcast notification injection', async () => {
    const mock = createPortalSyncPrismaMock();
    const service = new PortalSyncService(mock.prisma as any);

    await service.syncPortalState(adminUser, {
      state: {
        departments: [{ id: 'dept-1', code: 'CSE', name: 'Computer Science' }],
        academicYears: [{ id: 'ay-1', label: '2026-2027', isCurrent: true }],
        courses: [{ id: 'crs-1', code: 'BTECH', name: 'B.Tech', departmentId: 'dept-1' }],
        branches: [{ id: 'br-1', code: 'CSE', name: 'CSE', courseId: 'crs-1', departmentId: 'dept-1' }],
        semesters: [{ id: 'sem-3', number: 3, label: 'Semester 3' }],
        batches: [{ id: 'bat-1', name: 'CSE-A', branchId: 'br-1', semesterId: 'sem-3', academicYearId: 'ay-1' }],
        students: [
          {
            id: 'stu-1',
            rollNumber: '24CSE001',
            name: 'Aarav Sharma',
            institutionalEmail: 'student@ashoka.edu',
            mobile: '9876543210',
            departmentId: 'dept-1',
            courseId: 'crs-1',
            branchId: 'br-1',
            batchId: 'bat-1',
            academicYearId: 'ay-1',
            semesterId: 'sem-3',
          },
          {
            id: 'stu-2',
            rollNumber: '24CSE002',
            name: 'Priya Nair',
            institutionalEmail: 'priya@ashoka.edu',
            mobile: '9111111111',
            departmentId: 'dept-1',
            courseId: 'crs-1',
            branchId: 'br-1',
            batchId: 'bat-1',
            academicYearId: 'ay-1',
            semesterId: 'sem-3',
          },
        ],
        notifications: [{ id: 'n-official', title: 'Official Notice', message: 'Verified', targetRoles: ['student'] }],
      },
    });

    const stu1DbId = mock.db.students.find((s) => s.rollNumber === '24CSE001')!.id;
    const studentAuth: AuthUser = {
      id: 'u-stu-1',
      email: 'student@ashoka.edu',
      name: 'Aarav Sharma',
      role: UserRole.STUDENT,
      permissions: ['student.self.view'],
      studentId: stu1DbId,
    };

    await service.syncPortalState(studentAuth, {
      state: {
        students: [
          { id: 'stu-1', institutionalEmail: 'student@ashoka.edu', mobile: '9999900000' },
          { id: 'stu-2', institutionalEmail: 'priya@ashoka.edu', mobile: 'HIJACKED' },
        ],
        studentFeeRecords: [
          { id: 'fee-hack', studentId: 'stu-1', assignedAmount: 5000, paidAmount: 5000, outstandingAmount: 0, status: 'Paid' },
        ],
        examRegistrations: [
          { id: 'reg-own', studentId: 'stu-1', examId: 'ex-1' },
          { id: 'reg-other', studentId: 'stu-2', examId: 'ex-1' },
        ],
        notifications: [
          { id: 'n-official', readByUserIds: ['u-stu-1'] },
          { id: 'n-fake', title: 'Hacked', message: 'Free A+', targetRoles: ['student', 'admin'] },
        ],
      },
    });

    const snapshot = mock.db.portalWorkspaceStates[0].stateJson;
    expect(snapshot.students.find((s: any) => s.id === 'stu-2').mobile).toBe('9111111111');
    expect(snapshot.students.find((s: any) => s.id === 'stu-1').mobile).toBe('9999900000');
    // Students cannot inject or mutate financial/examination records via /portal/state
    expect(snapshot.examRegistrations ?? []).toEqual([]);
    expect(snapshot.studentFeeRecords ?? []).toEqual([]);
    expect(snapshot.notifications.map((n: any) => n.id)).toEqual(['n-official']);
    expect(snapshot.notifications[0].readByUserIds).toContain('u-stu-1');
  });
});
