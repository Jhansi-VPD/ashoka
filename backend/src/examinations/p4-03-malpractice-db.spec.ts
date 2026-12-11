import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ExamDayStatus, ExamRegistrationStatus, ExamStatus, ExamType, MalpracticeCaseStatus, MarksWorkflowStatus, PrismaClient, StudentStatus, UserRole } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import { AuthUser } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { ResultsController } from '../results/results.module';
import { ExaminationSessionsController } from './examination-sessions.controller';
import { MalpracticeCasesController } from './malpractice-cases.controller';
import { GraceMarksController } from './grace-marks.controller';
import { RemunerationController } from './remuneration.controller';
import { PhotocopiesController } from './photocopies.controller';
import { PracticalsController } from './practicals.controller';
import { QuestionPapersController } from './question-papers.controller';

/**
 * P4-03 database-backed verification. Opt-in only (real DB required):
 *   set P4_03_DB_TEST=1 && jest p4-03-malpractice-db --runInBand
 * Creates a uniquely-coded fixture chain and deletes it afterwards.
 */
const RUN = process.env.P4_03_DB_TEST === '1';
jest.setTimeout(120000);

const examStaff: AuthUser = { id: 'a403db00-0000-4000-8000-000000000001', email: 'p403db-exam@ashoka.edu', role: UserRole.EXAMINATION, name: 'P403 DB Controller', permissions: [] };
const adminUser: AuthUser = { id: 'a403db00-0000-4000-8000-000000000002', email: 'p403db-admin@ashoka.edu', role: UserRole.SUPER_ADMIN, name: 'P403 DB Principal', permissions: [] };
const facultyOfficer: AuthUser = { id: 'a403db00-0000-4000-8000-000000000003', facultyId: '', email: 'p403db-fac@ashoka.edu', role: UserRole.FACULTY, name: 'P403 Officer', permissions: [] };
const accountsUser: AuthUser = { id: 'a403db00-0000-4000-8000-000000000006', email: 'p403db-acc@ashoka.edu', role: UserRole.ACCOUNTS, name: 'P403 DB Accounts', permissions: [] };
const TEST_ACTOR_IDS = [examStaff.id, adminUser.id, facultyOfficer.id, 'a403db00-0000-4000-8000-000000000004', 'a403db00-0000-4000-8000-000000000005', accountsUser.id];

function dbUrlFromEnvFile(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const raw = fs.readFileSync(path.join(__dirname, '..', '..', '.env'), 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*DATABASE_URL\s*=\s*(.*)\s*$/);
    if (m) return m[1].replace(/^"|"$/g, '');
  }
  throw new Error('DATABASE_URL not found');
}

(RUN ? describe : describe.skip)('P4-03 DB-backed malpractice cases', () => {
  let prisma: PrismaClient;
  let ctrl: MalpracticeCasesController;
  let sessionCtrl: ExaminationSessionsController;
  let paperCtrl: QuestionPapersController;
  let practicalCtrl: PracticalsController;
  let photocopyCtrl: PhotocopiesController;
  let graceCtrl: GraceMarksController;
  let remunerationCtrl: RemunerationController;
  let fx: any = {};
  let caseId = '';
  let nullSlotCaseId = '';
  let evidenceId = '';

  const storageFake: any = {
    uploadValidatedBase64: jest.fn(async (i: any) => ({
      storageUri: `malpractice-evidence/dbtest/${i.fileName}`,
      byteLength: 42, contentType: 'application/pdf', ext: 'pdf',
    })),
    getSignedUrl: jest.fn(async (uri: string) => `https://signed.example/${uri}`),
    buildPrivateUri: (...parts: string[]) => parts.join('/'),
    putObject: jest.fn(async () => undefined),
    getLocalObject: jest.fn(async () => null),
  };

  beforeAll(async () => {
    const suff = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    prisma = new PrismaClient({ datasources: { db: { url: dbUrlFromEnvFile() } } });
    await prisma.$connect();

    const dept = await prisma.department.create({ data: { code: `P403${suff}`, name: `P403 Dept ${suff}` } });
    const ay = await prisma.academicYear.create({ data: { label: `P403-${suff}` } });
    const semester = await prisma.semester.create({ data: { number: 100 + (Date.now() % 400), label: `P403 Sem ${suff}` } });
    const course = await prisma.course.create({ data: { code: `P403${suff}C`, name: 'P403 Course', departmentId: dept.id } });
    const branch = await prisma.branch.create({ data: { code: `P403${suff}B`, name: 'P403 Branch', courseId: course.id, departmentId: dept.id } });
    const batch = await prisma.batch.create({ data: { name: `P403 Batch ${suff}`, branchId: branch.id, semesterId: semester.id, academicYearId: ay.id } });
    const subject = await prisma.subject.create({
      data: { code: `P403${suff}S`, name: 'P403 Subject', credits: 4, branchId: branch.id, semesterId: semester.id },
    });
    const student = await prisma.student.create({
      data: {
        rollNumber: `P403${suff}`.slice(0, 20), registrationNumber: `P403REG${suff}`.slice(0, 24),
        name: 'P403 Student', institutionalEmail: `p403-${suff}@ashoka.edu`, mobile: '9999999999',
        address: 'P403 Address', aadhaarMasked: 'XXXX-XXXX-4030', departmentId: dept.id, courseId: course.id,
        branchId: branch.id, batchId: batch.id, academicYearId: ay.id, semesterId: semester.id, status: StudentStatus.ACTIVE,
      },
    });
    const faculty = await prisma.faculty.create({
      data: {
        facultyCode: `P403F${suff}`, name: 'P403 Officer', institutionalEmail: `p403fac-${suff}@ashoka.edu`,
        mobile: '8888888888', departmentId: dept.id, designation: 'Professor',
      },
    });
    facultyOfficer.facultyId = faculty.id;
    await prisma.facultyAllocation.create({
      data: {
        facultyId: faculty.id, subjectId: subject.id, courseId: course.id, branchId: branch.id,
        academicYearId: ay.id, semesterId: semester.id, batchId: batch.id, className: 'P403 Class',
      },
    });

    // AuditLog.actorId is an FK to User — create real actor rows for the test users.
    await prisma.user.createMany({
      skipDuplicates: true,
      data: [
        { id: examStaff.id, email: `p403db-exam-${suff}@ashoka.edu`, passwordHash: 'x', name: examStaff.name, role: UserRole.EXAMINATION },
        { id: adminUser.id, email: `p403db-admin-${suff}@ashoka.edu`, passwordHash: 'x', name: adminUser.name, role: UserRole.SUPER_ADMIN },
        { id: 'a403db00-0000-4000-8000-000000000004', email: `p403db-stu-${suff}@ashoka.edu`, passwordHash: 'x', name: 'P403 Student', role: UserRole.STUDENT },
        { id: facultyOfficer.id, email: `p403db-fac-${suff}@ashoka.edu`, passwordHash: 'x', name: 'P403 Officer', role: UserRole.FACULTY },
        { id: accountsUser.id, email: `p403db-acc-${suff}@ashoka.edu`, passwordHash: 'x', name: accountsUser.name, role: UserRole.ACCOUNTS },
      ],
    });

    const room = await prisma.examRoom.create({ data: { roomNumber: `P403-${suff}`.slice(0, 20), building: 'P403 Block', capacity: 30 } });
    const exam = await prisma.examination.create({
      data: {
        name: `P403 Exam ${suff}`, type: ExamType.REGULAR, academicYearId: ay.id, semesterId: semester.id,
        courseId: course.id, branchId: branch.id, regStart: '2026-12-01', regEnd: '2026-12-05',
        examStart: '2026-12-10', examEnd: '2026-12-12', sessionConfig: { name: 'P403 Session' },
        status: ExamStatus.TIMETABLE_SEATING_APPROVED,
      },
    });
    const exam2 = await prisma.examination.create({
      data: {
        name: `P403 Exam2 ${suff}`, type: ExamType.REGULAR, academicYearId: ay.id, semesterId: semester.id,
        courseId: course.id, branchId: branch.id, regStart: '2026-12-01', regEnd: '2026-12-05',
        examStart: '2026-12-10', examEnd: '2026-12-12', status: ExamStatus.DRAFT,
      },
    });
    await prisma.examinationSubject.create({ data: { examId: exam.id, subjectId: subject.id } });
    await prisma.examinationSubject.create({ data: { examId: exam2.id, subjectId: subject.id } });
    const reg = await prisma.examRegistration.create({
      data: {
        examId: exam.id, studentId: student.id, applicationNo: `P403APP${suff}`.slice(0, 24),
        subjectIds: [subject.id], feePaid: true, status: ExamRegistrationStatus.CONFIRMED,
      },
    });
    await prisma.examRegistration.create({
      data: {
        examId: exam2.id, studentId: student.id, applicationNo: `P403AP2${suff}`.slice(0, 24),
        subjectIds: [subject.id], feePaid: true, status: ExamRegistrationStatus.CONFIRMED,
      },
    });
    const slot = await prisma.examTimetableSlot.create({
      data: { examId: exam.id, subjectId: subject.id, date: '2026-12-10', shift: 'Morning', approved: true, published: true },
    });
    await prisma.seatingAllocation.create({
      data: { examId: exam.id, slotId: slot.id, roomId: room.id, studentId: student.id, seatNumber: 'A2' },
    });
    const attendance = await prisma.examCandidateAttendance.create({
      data: {
        examId: exam.id, slotId: slot.id, roomId: room.id, studentId: student.id, seatNumber: 'A2',
        status: ExamDayStatus.MALPRACTICE, incidentNote: 'DB fixture malpractice', recordedBy: 'P403 DB Controller',
      },
    });
    const mark = await prisma.marksRecord.create({
      data: {
        examId: exam.id, studentId: student.id, subjectId: subject.id, marksObtained: 0, maxMarks: 100,
        grade: 'MP', resultCase: 'WITHHELD', malpracticeFlag: true, withheldFlag: true,
        status: MarksWorkflowStatus.DRAFT, passed: false,
      },
    });

    fx = { dept, ay, semester, course, branch, batch, subject, student, faculty, room, exam, exam2, reg, slot, attendance, mark };
    const audit = new AuditService(prisma as any);
    ctrl = new MalpracticeCasesController(prisma as any, audit, storageFake);
    sessionCtrl = new ExaminationSessionsController(prisma as any, audit);
    paperCtrl = new QuestionPapersController(prisma as any, audit, storageFake);
    practicalCtrl = new PracticalsController(prisma as any, audit, storageFake);
    photocopyCtrl = new PhotocopiesController(prisma as any, audit, storageFake, {
      createAndDispatch: jest.fn(async () => ({ notification: { id: 'db-notif-1' } })),
      dispatch: jest.fn(async () => undefined),
    } as any);
    graceCtrl = new GraceMarksController(prisma as any, audit);
    remunerationCtrl = new RemunerationController(prisma as any, audit);
  });

  afterAll(async () => {
    if (!prisma) return;
    const examIds = [fx.exam?.id, fx.exam2?.id].filter(Boolean);
    await prisma.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [caseId, nullSlotCaseId].filter(Boolean) } }, { actorId: { in: TEST_ACTOR_IDS } }] } }).catch(() => {});
    await prisma.malpracticeCase.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.questionPaper.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.practicalBatch.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.facultyAllocation.deleteMany({ where: { facultyId: fx.faculty?.id } }).catch(() => {});
    await prisma.marksMemo.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { targetExamId: { in: examIds } } }).catch(() => {});
    await prisma.marksRecord.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.examCandidateAttendance.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.seatingAllocation.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.examRegistration.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    const slots = await prisma.examTimetableSlot
      .findMany({ where: { examId: { in: examIds } }, select: { id: true } })
      .catch(() => [] as Array<{ id: string }>);
    const slotIds = slots.map((s) => s.id);
    await prisma.hallAttendanceSubmission.deleteMany({ where: { slotId: { in: slotIds } } }).catch(() => {});
    await prisma.invigilationDuty.deleteMany({ where: { slotId: { in: slotIds } } }).catch(() => {});
    await prisma.evaluationBatch.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.photocopyRequest.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.graceMarkRequest.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.examinerRemunerationClaim.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.labRecordSubmission.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.examTimetableSlot.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.examinationSubject.deleteMany({ where: { examId: { in: examIds } } }).catch(() => {});
    await prisma.examination.deleteMany({ where: { id: { in: examIds } } }).catch(() => {});
    await prisma.student.deleteMany({ where: { id: fx.student?.id } }).catch(() => {});
    await prisma.faculty.deleteMany({ where: { id: fx.faculty?.id } }).catch(() => {});
    await prisma.subject.deleteMany({ where: { id: fx.subject?.id } }).catch(() => {});
    await prisma.batch.deleteMany({ where: { id: fx.batch?.id } }).catch(() => {});
    await prisma.examRoom.deleteMany({ where: { id: fx.room?.id } }).catch(() => {});
    await prisma.branch.deleteMany({ where: { id: fx.branch?.id } }).catch(() => {});
    await prisma.course.deleteMany({ where: { id: fx.course?.id } }).catch(() => {});
    await prisma.department.deleteMany({ where: { id: fx.dept?.id } }).catch(() => {});
    await prisma.semester.deleteMany({ where: { id: fx.semester?.id } }).catch(() => {});
    await prisma.examinationSession.deleteMany({ where: { academicYearId: fx.ay?.id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: TEST_ACTOR_IDS } } }).catch(() => {});
    await prisma.academicYear.deleteMany({ where: { id: fx.ay?.id } }).catch(() => {});
    await prisma.$disconnect();
  });

  it('creates and retrieves a case linked to registration, attendance, room and seat', async () => {
    const created: any = await ctrl.registerCase(examStaff, fx.exam.id, {
      studentId: fx.student.id, slotId: fx.slot.id,
      caseCategory: 'Unauthorized material', description: 'DB-backed incident',
    } as any);
    caseId = created.id;
    expect(created.subjectId).toBe(fx.subject.id);
    expect(created.roomId).toBe(fx.room.id);
    expect(created.seatNumber).toBe('A2');
    expect(created.registrationId).toBe(fx.reg.id);
    expect(created.candidateAttendanceId).toBe(fx.attendance.id);
    expect(created.sessionLabel).toBe('P403 Session');

    const fetched: any = await ctrl.getCase(examStaff, caseId);
    expect(fetched.caseReference).toBe(created.caseReference);
    expect(fetched.history).toHaveLength(1);
    expect(fetched.history[0].action).toBe('REGISTERED');

    // Registration must not have altered the existing marks record.
    const mark = await prisma.marksRecord.findUnique({ where: { id: fx.mark.id } });
    expect(mark?.grade).toBe('MP');
    expect(mark?.status).toBe(MarksWorkflowStatus.DRAFT);
  });

  it('prevents concurrent duplicates for the same slot (exactly one wins)', async () => {
    const results = await Promise.allSettled([
      ctrl.registerCase(examStaff, fx.exam.id, {
        studentId: fx.student.id, slotId: fx.slot.id, caseCategory: 'Dup race', description: 'race',
      } as any),
      ctrl.registerCase(examStaff, fx.exam.id, {
        studentId: fx.student.id, slotId: fx.slot.id, caseCategory: 'Dup race', description: 'race',
      } as any),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    // The original case from the first test is still open, so BOTH racers must lose.
    expect(fulfilled).toHaveLength(0);
    expect(rejected).toHaveLength(2);
    expect((rejected[0] as any).reason).toBeInstanceOf(ConflictException);
    const open = await prisma.malpracticeCase.count({
      where: { examId: fx.exam.id, studentId: fx.student.id, subjectId: fx.subject.id, slotId: fx.slot.id, status: { not: MalpracticeCaseStatus.CLOSED } },
    });
    expect(open).toBe(1);
  });

  it('prevents concurrent duplicates with NULL slotId via the partial unique index', async () => {
    // Runs on exam2 (no prior open cases there) so exactly one racer can win.
    const payload = {
      studentId: fx.student.id, subjectId: fx.subject.id,
      caseCategory: 'Slot-less race', description: 'race null slot',
    } as any;
    const results = await Promise.allSettled([
      ctrl.registerCase(examStaff, fx.exam2.id, payload),
      ctrl.registerCase(examStaff, fx.exam2.id, payload),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled') as any[];
    const rejected = results.filter((r) => r.status === 'rejected') as any[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);
    nullSlotCaseId = fulfilled[0].value.id;
    const openNull = await prisma.malpracticeCase.count({
      where: { examId: fx.exam2.id, studentId: fx.student.id, subjectId: fx.subject.id, slotId: null, status: { not: MalpracticeCaseStatus.CLOSED } },
    });
    expect(openNull).toBe(1);
  });

  it('persists the full workflow: review, investigation, student response, recommendation, decision', async () => {
    await ctrl.transitionCase(examStaff, caseId, { toStatus: MalpracticeCaseStatus.SUBMITTED } as any);
    await ctrl.transitionCase(examStaff, caseId, { toStatus: MalpracticeCaseStatus.UNDER_REVIEW } as any);
    await ctrl.transitionCase(examStaff, caseId, {
      toStatus: MalpracticeCaseStatus.INVESTIGATION, assignedToId: fx.faculty.id,
    } as any);

    const studentAuth: AuthUser = { id: 'a403db00-0000-4000-8000-000000000004', studentId: fx.student.id, email: 's@ashoka.edu', role: UserRole.STUDENT, name: 'P403 Student', permissions: [] };
    await ctrl.recordStudentResponse(studentAuth, caseId, { response: 'I did not use the chit' });

    await ctrl.transitionCase(examStaff, caseId, {
      toStatus: MalpracticeCaseStatus.DECISION_PENDING, recommendation: 'Invigilator statement confirms seizure',
    } as any);

    // Unauthorized decision attempt by examination staff must fail in DB flow too.
    await expect(ctrl.transitionCase(examStaff, caseId, {
      toStatus: MalpracticeCaseStatus.CLOSED, findings: 'F', decision: 'D', penaltyOutcome: 'O',
    } as any)).rejects.toThrow(ForbiddenException);

    const closed: any = await ctrl.transitionCase(adminUser, caseId, {
      toStatus: MalpracticeCaseStatus.CLOSED,
      findings: 'Chit was in student possession during exam',
      decision: 'Malpractice proved',
      penaltyOutcome: 'Authority-recorded outcome (free text)',
    } as any);
    expect(closed.status).toBe(MalpracticeCaseStatus.CLOSED);
    expect(closed.decisionByName).toBe('P403 DB Principal');

    const row = await prisma.malpracticeCase.findUnique({ where: { id: caseId } });
    expect(row?.assignedToId).toBe(fx.faculty.id);
    expect(row?.studentResponse).toContain('did not use');
    expect(row?.recommendation).toContain('Invigilator');
    expect(row?.closedAt).toBeTruthy();

    const historyCount = await prisma.malpracticeCaseHistory.count({ where: { caseId } });
    expect(historyCount).toBeGreaterThanOrEqual(6);
    const auditCount = await prisma.auditLog.count({ where: { entityId: caseId } });
    expect(auditCount).toBeGreaterThanOrEqual(5);
  });

  it('stores evidence in DB and enforces scoped access', async () => {
    // Null-slot case is still open; attach evidence there.
    const ev: any = await ctrl.uploadEvidence(examStaff, nullSlotCaseId, {
      fileName: 'db-evidence.pdf', contentBase64: 'JVBERi0xLjQ=', mimeType: 'application/pdf',
    } as any);
    evidenceId = ev.id;
    const dbRow = await prisma.malpracticeCaseEvidence.findUnique({ where: { id: ev.id } });
    expect(dbRow?.caseId).toBe(nullSlotCaseId);

    const url: any = await ctrl.evidenceAccessUrl(examStaff, nullSlotCaseId, ev.id);
    expect(url.url).toContain('signed.example');

    // Cross-case evidence id must 404; other student must be forbidden.
    await expect(ctrl.evidenceAccessUrl(examStaff, caseId, ev.id)).rejects.toThrow(NotFoundException);
    const otherStudent: AuthUser = { id: 'a403db00-0000-4000-8000-000000000005', studentId: 'someone-else', email: 'o@ashoka.edu', role: UserRole.STUDENT, name: 'Other', permissions: [] };
    await expect(ctrl.evidenceAccessUrl(otherStudent, nullSlotCaseId, ev.id)).rejects.toThrow(ForbiddenException);
  });

  it('blocks result publication while an open case links an APPROVED malpractice mark', async () => {
    // Slot case from test 1 is CLOSED by now; open a fresh slot-less case on the main exam.
    const openCase: any = await ctrl.registerCase(examStaff, fx.exam.id, {
      studentId: fx.student.id, subjectId: fx.subject.id,
      caseCategory: 'Publish guard fixture', description: 'blocks publication',
    } as any);
    expect(openCase.status).toBe(MalpracticeCaseStatus.DRAFT);
    await prisma.marksRecord.update({ where: { id: fx.mark.id }, data: { status: MarksWorkflowStatus.APPROVED } });
    const results = new ResultsController(prisma as any, new AuditService(prisma as any), storageFake, { dispatch: jest.fn(async () => undefined) } as any);
    await expect(results.publishResults(adminUser, fx.exam.id)).rejects.toThrow(/blocked by .*unresolved malpractice/);
    // Mark still APPROVED afterwards (guard throws before any write).
    const mark = await prisma.marksRecord.findUnique({ where: { id: fx.mark.id } });
    expect(mark?.status).toBe(MarksWorkflowStatus.APPROVED);
  });

  it('P4-01: session CRUD, association, delete protection and filtering persist in DB', async () => {
    const created: any = await sessionCtrl.createSession(examStaff, {
      name: 'P403 DB Session', sessionType: 'SEMESTER',
      academicYearId: fx.ay.id, semesterId: fx.semester.id,
      startDate: '2026-07-01', endDate: '2026-12-31',
    } as any);
    expect(created.status).toBe('DRAFT');
    expect(created.academicYear?.label).toBe(fx.ay.label);

    const dup = await Promise.allSettled([
      sessionCtrl.createSession(examStaff, {
        name: 'P403 DB Session', academicYearId: fx.ay.id, semesterId: fx.semester.id,
        startDate: '2026-07-01', endDate: '2026-12-31',
      } as any),
    ]);
    expect(dup[0].status).toBe('rejected');
    expect((dup[0] as any).reason).toBeInstanceOf(ConflictException);

    const filtered: any[] = await sessionCtrl.listSessions(undefined, fx.ay.id, fx.semester.id, undefined, undefined);
    expect(filtered.some((s) => s.id === created.id)).toBe(true);

    const activated: any = await sessionCtrl.activateSession(examStaff, created.id);
    expect(activated.status).toBe('ACTIVE');

    // Associate the DRAFT second exam, prove delete protection, detach, delete.
    await sessionCtrl.associateExamWithSession(examStaff, fx.exam2.id, { sessionId: created.id });
    const detail: any = await sessionCtrl.getSession(created.id);
    expect(detail.examinations.map((e: any) => e.id)).toContain(fx.exam2.id);
    await expect(sessionCtrl.deleteSession(examStaff, created.id)).rejects.toThrow(ConflictException);
    await sessionCtrl.detachExamFromSession(examStaff, fx.exam2.id);
    await expect(sessionCtrl.deleteSession(examStaff, created.id)).resolves.toBeTruthy();
    expect(await prisma.examinationSession.findUnique({ where: { id: created.id } })).toBeNull();

    // Associate the main (in-flight) exam: allowed, and detach is then blocked.
    const main: any = await sessionCtrl.createSession(examStaff, {
      name: 'P403 DB Session Main', academicYearId: fx.ay.id, semesterId: fx.semester.id,
      startDate: '2026-07-01', endDate: '2026-12-31',
    } as any);
    await sessionCtrl.associateExamWithSession(examStaff, fx.exam.id, { sessionId: main.id });
    const examRow = await prisma.examination.findUnique({ where: { id: fx.exam.id }, select: { sessionId: true } });
    expect(examRow?.sessionId).toBe(main.id);
    await expect(sessionCtrl.detachExamFromSession(examStaff, fx.exam.id)).rejects.toThrow(ConflictException);
  });

  it('P5-01: question paper upload, moderation, approval and scoped access persist in DB', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%p403db').toString('base64');
    const paper: any = await paperCtrl.createPaper(facultyOfficer, fx.exam.id, {
      subjectId: fx.subject.id, slotId: fx.slot.id, title: 'P403 DB Paper',
    } as any);
    expect(paper.status).toBe('DRAFT');
    expect(paper.setterFacultyId).toBe(fx.faculty.id);

    const v1: any = await paperCtrl.uploadVersion(facultyOfficer, fx.exam.id, paper.id, {
      fileName: 'db-paper.pdf', contentBase64: pdf, mimeType: 'application/pdf',
    } as any);
    expect(v1.versionNumber).toBe(1);
    expect(v1.storageUri).toBeUndefined();
    expect(v1.checksumSha256).toMatch(/^[0-9a-f]{64}$/);
    const dbVer = await prisma.questionPaperVersion.findUnique({ where: { id: v1.id } });
    expect(dbVer?.storageUri).toContain('db-paper.pdf');

    await paperCtrl.transitionPaper(facultyOfficer, fx.exam.id, paper.id, { toStatus: 'SUBMITTED' } as any);
    await paperCtrl.transitionPaper(examStaff, fx.exam.id, paper.id, { toStatus: 'UNDER_REVIEW' } as any);
    await paperCtrl.transitionPaper(examStaff, fx.exam.id, paper.id, {
      toStatus: 'REVISION_REQUIRED', remarks: 'Clarify Q2',
    } as any);

    const v2: any = await paperCtrl.uploadVersion(facultyOfficer, fx.exam.id, paper.id, {
      fileName: 'db-paper-v2.pdf', contentBase64: pdf, mimeType: 'application/pdf',
    } as any);
    expect(v2.versionNumber).toBe(2);

    await paperCtrl.transitionPaper(facultyOfficer, fx.exam.id, paper.id, { toStatus: 'SUBMITTED' } as any);
    await paperCtrl.transitionPaper(examStaff, fx.exam.id, paper.id, { toStatus: 'UNDER_REVIEW' } as any);
    await expect(paperCtrl.transitionPaper(examStaff, fx.exam.id, paper.id, { toStatus: 'APPROVED' } as any))
      .rejects.toThrow(ForbiddenException);
    const approved: any = await paperCtrl.transitionPaper(adminUser, fx.exam.id, paper.id, { toStatus: 'APPROVED' } as any);
    expect(approved.status).toBe('APPROVED');
    const v2row = await prisma.questionPaperVersion.findUnique({ where: { id: v2.id } });
    expect(v2row?.approvedByName).toBe('P403 DB Principal');
    expect(v2row?.approvedAt).toBeTruthy();

    const historyCount = await prisma.questionPaperHistory.count({ where: { paperId: paper.id } });
    expect(historyCount).toBeGreaterThanOrEqual(7);
    const auditCount = await prisma.auditLog.count({ where: { entityId: paper.id } });
    expect(auditCount).toBeGreaterThanOrEqual(5);

    const access: any = await paperCtrl.versionAccessUrl(facultyOfficer, fx.exam.id, paper.id, v2.id, 'download');
    expect(access.url).toContain('signed.example');
    const stranger: AuthUser = { id: 'a403db00-0000-4000-8000-000000000009', facultyId: 'fac-stranger', email: 'x@ashoka.edu', role: UserRole.FACULTY, name: 'Stranger', permissions: [] };
    await expect(paperCtrl.versionAccessUrl(stranger, fx.exam.id, paper.id, v2.id)).rejects.toThrow(ForbiddenException);
    await expect(paperCtrl.versionAccessUrl(examStaff, fx.exam2.id, paper.id, v2.id)).rejects.toThrow(NotFoundException);
  });

  it('P5-02: practical batch allocation, session conflicts and lab-record flow persist in DB', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%p403lab').toString('base64');
    const batch: any = await practicalCtrl.createBatch(examStaff, fx.exam.id, {
      subjectId: fx.subject.id, name: 'P403 Practical A', maxStudents: 10,
    } as any);
    const batch2: any = await practicalCtrl.createBatch(examStaff, fx.exam.id, {
      subjectId: fx.subject.id, name: 'P403 Practical B', maxStudents: 10,
    } as any);

    const auto: any = await practicalCtrl.autoAllocate(examStaff, fx.exam.id, batch.id);
    expect(auto.allocated).toBeGreaterThanOrEqual(1);
    expect(auto.studentIds).toContain(fx.student.id);

    // Concurrent allocation of the same student to another batch: exactly one wins.
    const race = await Promise.allSettled([
      practicalCtrl.allocateStudents(examStaff, fx.exam.id, batch2.id, { studentIds: [fx.student.id] }),
      practicalCtrl.allocateStudents(examStaff, fx.exam.id, batch2.id, { studentIds: [fx.student.id] }),
    ]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(0); // already allocated in batch A
    const activeAllocs = await prisma.practicalBatchStudent.count({
      where: { examId: fx.exam.id, subjectId: fx.subject.id, studentId: fx.student.id, active: true },
    });
    expect(activeAllocs).toBe(1);

    const session: any = await practicalCtrl.createSession(examStaff, fx.exam.id, {
      batchId: batch.id, roomId: fx.room.id, date: '2026-12-16', shift: 'Morning',
      examinerFacultyId: fx.faculty.id, submissionDeadline: '2027-01-31',
    } as any);
    expect(session.status).toBe('SCHEDULED');
    await expect(practicalCtrl.createSession(examStaff, fx.exam.id, {
      batchId: batch.id, roomId: fx.room.id, date: '2026-12-16', shift: 'Morning',
    } as any)).rejects.toThrow(ConflictException);

    const studentAuth: AuthUser = { id: 'a403db00-0000-4000-8000-000000000004', studentId: fx.student.id, email: 's@ashoka.edu', role: UserRole.STUDENT, name: 'P403 Student', permissions: [] };
    const rec: any = await practicalCtrl.submitLabRecord(studentAuth, fx.exam.id, {
      subjectId: fx.subject.id, practicalBatchId: batch.id, sessionId: session.id,
      fileName: 'lab-record.pdf', contentBase64: pdf, mimeType: 'application/pdf',
    } as any);
    expect(rec.status).toBe('SUBMITTED');
    expect(rec.storageUri).toBeUndefined();
    await expect(practicalCtrl.submitLabRecord(studentAuth, fx.exam.id, {
      subjectId: fx.subject.id, fileName: 'again.pdf', contentBase64: pdf,
    } as any)).rejects.toThrow(ConflictException);

    const reviewed: any = await practicalCtrl.reviewLabRecord(facultyOfficer, fx.exam.id, rec.id, {
      toStatus: 'VERIFIED', remarks: 'Record verified in lab',
    } as any);
    expect(reviewed.status).toBe('VERIFIED');
    const dbRec = await prisma.labRecordSubmission.findUnique({ where: { id: rec.id } });
    expect(dbRec?.reviewedByName).toBe('P403 Officer');
    const hist = await prisma.labRecordHistory.count({ where: { submissionId: rec.id } });
    expect(hist).toBeGreaterThanOrEqual(2);

    const access: any = await practicalCtrl.labRecordAccessUrl(studentAuth, fx.exam.id, rec.id);
    expect(access.url).toContain('signed.example');
    const stranger: AuthUser = { id: 'a403db00-0000-4000-8000-000000000009', facultyId: 'fac-stranger', email: 'x@ashoka.edu', role: UserRole.FACULTY, name: 'Stranger', permissions: [] };
    await expect(practicalCtrl.labRecordAccessUrl(stranger, fx.exam.id, rec.id)).rejects.toThrow(ForbiddenException);
  });

  it('P5-03: photocopy request, scan processing, release-gated student access persist in DB', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%p403scan').toString('base64');
    await prisma.marksRecord.update({ where: { id: fx.mark.id }, data: { status: MarksWorkflowStatus.PUBLISHED } });
    const evalBatch = await prisma.evaluationBatch.create({
      data: {
        examId: fx.exam.id, subjectId: fx.subject.id, facultyId: fx.faculty.id,
        deadline: '2026-12-20', assignedBy: 'P403 DB Controller',
      },
    });
    const script = await prisma.scriptEvaluation.create({
      data: {
        batchId: evalBatch.id, barcode: `P403DB-${fx.student.id.slice(0, 8)}`,
        studentId: fx.student.id, totalMarks: 55, status: 'SUBMITTED',
      },
    });

    const studentAuth: AuthUser = { id: 'a403db00-0000-4000-8000-000000000004', studentId: fx.student.id, email: 's@ashoka.edu', role: UserRole.STUDENT, name: 'P403 Student', permissions: [] };
    const race = await Promise.allSettled([
      photocopyCtrl.createRequest(studentAuth, fx.exam.id, { subjectId: fx.subject.id, scriptEvaluationId: script.id } as any),
      photocopyCtrl.createRequest(studentAuth, fx.exam.id, { subjectId: fx.subject.id, scriptEvaluationId: script.id } as any),
    ]);
    const fulfilled = race.filter((r) => r.status === 'fulfilled') as any[];
    const rejected = race.filter((r) => r.status === 'rejected') as any[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);
    const req = fulfilled[0].value;
    expect(req.requestReference).toMatch(/^PC-\d{4}-/);
    expect(req.scanStorageUri).toBeUndefined();
    const openCount = await prisma.photocopyRequest.count({
      where: { examId: fx.exam.id, studentId: fx.student.id, subjectId: fx.subject.id, status: { not: 'REJECTED' } },
    });
    expect(openCount).toBe(1);

    // Student cannot access the scan before release.
    await expect(photocopyCtrl.scanAccessUrl(studentAuth, fx.exam.id, req.id)).rejects.toThrow(ForbiddenException);

    await photocopyCtrl.transitionRequest(examStaff, fx.exam.id, req.id, { toStatus: 'UNDER_REVIEW' } as any);
    await photocopyCtrl.transitionRequest(examStaff, fx.exam.id, req.id, { toStatus: 'APPROVED' } as any);
    const scanned: any = await photocopyCtrl.uploadScan(examStaff, fx.exam.id, req.id, {
      fileName: 'script-scan.pdf', contentBase64: pdf, mimeType: 'application/pdf',
    } as any);
    expect(scanned.scanChecksumSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(scanned.scanStorageUri).toBeUndefined();
    const dbReq = await prisma.photocopyRequest.findUnique({ where: { id: req.id } });
    expect(dbReq?.scanStorageUri).toBeTruthy();

    await photocopyCtrl.transitionRequest(examStaff, fx.exam.id, req.id, { toStatus: 'READY' } as any);
    await expect(photocopyCtrl.uploadScan(examStaff, fx.exam.id, req.id, {
      fileName: 'replace.pdf', contentBase64: pdf,
    } as any)).rejects.toThrow(ConflictException);

    const released: any = await photocopyCtrl.transitionRequest(examStaff, fx.exam.id, req.id, { toStatus: 'RELEASED' } as any);
    expect(released.status).toBe('RELEASED');
    const access: any = await photocopyCtrl.scanAccessUrl(studentAuth, fx.exam.id, req.id, 'download');
    expect(access.url).toContain('signed.example');
    const otherStudent: AuthUser = { id: 'a403db00-0000-4000-8000-000000000005', studentId: 'someone-else', email: 'o@ashoka.edu', role: UserRole.STUDENT, name: 'Other', permissions: [] };
    await expect(photocopyCtrl.scanAccessUrl(otherStudent, fx.exam.id, req.id)).rejects.toThrow(ForbiddenException);

    const hist = await prisma.photocopyRequestHistory.count({ where: { requestId: req.id } });
    expect(hist).toBeGreaterThanOrEqual(5);
    const audits = await prisma.auditLog.count({ where: { entityId: req.id } });
    expect(audits).toBeGreaterThanOrEqual(5);
  });

  it('P5-04: grace eligibility, approval, application, concurrent apply and reversal persist in DB', async () => {
    // Reset fixture mark to a failing (but present-case) draft record.
    await prisma.marksRecord.update({
      where: { id: fx.mark.id },
      data: {
        marksObtained: 37, grade: 'F', passed: false, resultCase: 'PRESENT',
        malpracticeFlag: false, withheldFlag: false, status: MarksWorkflowStatus.DRAFT, originalMarks: null,
      },
    });

    const elig: any = await graceCtrl.eligibility(examStaff, fx.exam.id, fx.student.id, fx.subject.id);
    expect(elig.eligible).toBe(true);
    expect(elig.requiredGraceMarks).toBe(3); // passingMarks fixture default 40 - 37

    await expect(graceCtrl.createRequest(examStaff, fx.exam.id, {
      studentId: fx.student.id, subjectId: fx.subject.id, requestedGraceMarks: 9,
    } as any)).rejects.toThrow(/exceeds the shortfall/);

    const req: any = await graceCtrl.createRequest(examStaff, fx.exam.id, {
      studentId: fx.student.id, subjectId: fx.subject.id,
    } as any);
    expect(req.originalMarks).toBe(37);
    expect(req.requestedGraceMarks).toBe(3);
    await expect(graceCtrl.createRequest(examStaff, fx.exam.id, {
      studentId: fx.student.id, subjectId: fx.subject.id,
    } as any)).rejects.toThrow(ConflictException);

    await expect(graceCtrl.transitionRequest(examStaff, fx.exam.id, req.id, { toStatus: 'APPROVED' } as any))
      .rejects.toThrow(ForbiddenException);
    await graceCtrl.transitionRequest(adminUser, fx.exam.id, req.id, {
      toStatus: 'APPROVED', remarks: 'Verified against passing marks',
    } as any);

    const race = await Promise.allSettled([
      graceCtrl.transitionRequest(examStaff, fx.exam.id, req.id, { toStatus: 'APPLIED' } as any),
      graceCtrl.transitionRequest(examStaff, fx.exam.id, req.id, { toStatus: 'APPLIED' } as any),
    ]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(race.filter((r) => r.status === 'rejected')).toHaveLength(1);

    const appliedMark = await prisma.marksRecord.findUnique({ where: { id: fx.mark.id } });
    expect(appliedMark?.marksObtained).toBe(40);
    expect(appliedMark?.originalMarks).toBe(37);
    expect(appliedMark?.grade).toBe('C');
    expect(appliedMark?.passed).toBe(true);

    const reversed: any = await graceCtrl.transitionRequest(adminUser, fx.exam.id, req.id, {
      toStatus: 'REVERSED', remarks: 'Applied in error — DB test reversal',
    } as any);
    expect(reversed.status).toBe('REVERSED');
    const restored = await prisma.marksRecord.findUnique({ where: { id: fx.mark.id } });
    expect(restored?.marksObtained).toBe(37);
    expect(restored?.grade).toBe('F');
    expect(restored?.originalMarks).toBe(37);

    const hist = await prisma.graceMarkRequestHistory.count({ where: { requestId: req.id } });
    expect(hist).toBeGreaterThanOrEqual(4);
    const audits = await prisma.auditLog.count({ where: { entityId: req.id } });
    expect(audits).toBeGreaterThanOrEqual(4);
  });

  it('P5-05: remuneration eligibility, rate/manual amounts, approval workflow and reversal persist in DB', async () => {
    const RATE_KEY = 'examinerRemuneration.evaluationPerScriptPaise';
    await prisma.institutionSetting.deleteMany({ where: { key: RATE_KEY } });
    await prisma.institutionSetting.create({ data: { key: RATE_KEY, value: 500 } });
    const facultyOwn: AuthUser = { ...facultyOfficer, facultyId: fx.faculty.id };
    try {
      // Completed evaluation batch with 3 evaluated scripts -> quantity 3.
      const batch = await prisma.evaluationBatch.create({
        data: {
          examId: fx.exam.id, subjectId: fx.subject.id, facultyId: fx.faculty.id, role: 'EVALUATOR',
          scriptCount: 3, deadline: '2026-12-20', status: 'COMPLETED', assignedBy: 'P403 DB Controller',
          submittedAt: new Date(),
        },
      });
      for (let i = 1; i <= 3; i++) {
        await prisma.scriptEvaluation.create({
          data: { batchId: batch.id, barcode: `P505DB-${fx.student.id.slice(0, 8)}-${String(i).padStart(3, '0')}`, totalMarks: 40, status: 'SUBMITTED' },
        });
      }
      const elig: any = await remunerationCtrl.eligibility(examStaff, fx.exam.id, 'EVALUATION', batch.id, fx.faculty.id);
      expect(elig.eligible).toBe(true);
      expect(elig.quantity).toBe(3);
      expect(elig.configuredRatePaise).toBe(500);
      expect(elig.suggestedAmountPaise).toBe(1500);

      const claim: any = await remunerationCtrl.createClaim(facultyOwn, fx.exam.id, {
        dutyType: 'EVALUATION', dutyId: batch.id,
      } as any);
      expect(claim.calculationBasis).toBe('RATE_CONFIGURED');
      expect(claim.unitPaiseSnapshot).toBe(500);
      expect(claim.amountPaise).toBe(1500);
      expect(claim.facultyId).toBe(fx.faculty.id);
      await expect(remunerationCtrl.createClaim(facultyOwn, fx.exam.id, {
        dutyType: 'EVALUATION', dutyId: batch.id,
      } as any)).rejects.toThrow(ConflictException);

      const strangerClaim: AuthUser = { ...facultyOfficer, id: 'a403db00-0000-4000-8000-000000000009', facultyId: 'a403db00-0000-4000-8000-000000000099' };
      await expect(remunerationCtrl.getClaim(strangerClaim, fx.exam.id, claim.id)).rejects.toThrow(ForbiddenException);
      await expect(remunerationCtrl.getClaim(facultyOwn, fx.exam2.id, claim.id)).rejects.toThrow(NotFoundException);

      // Accounts cannot verify; examination staff cannot approve money.
      await expect(remunerationCtrl.transitionClaim(accountsUser, fx.exam.id, claim.id, { toStatus: 'UNDER_REVIEW' } as any))
        .rejects.toThrow(ForbiddenException);
      await remunerationCtrl.transitionClaim(examStaff, fx.exam.id, claim.id, { toStatus: 'UNDER_REVIEW' } as any);
      await expect(remunerationCtrl.transitionClaim(examStaff, fx.exam.id, claim.id, { toStatus: 'APPROVED' } as any))
        .rejects.toThrow(ForbiddenException);
      await remunerationCtrl.transitionClaim(accountsUser, fx.exam.id, claim.id, { toStatus: 'APPROVED', remarks: 'Rate verified' } as any);

      // Concurrent reversal: exactly one SUPER_ADMIN reversal wins.
      const race = await Promise.allSettled([
        remunerationCtrl.transitionClaim(adminUser, fx.exam.id, claim.id, { toStatus: 'REVERSED', remarks: 'Wrong rate - DB test reversal' } as any),
        remunerationCtrl.transitionClaim(adminUser, fx.exam.id, claim.id, { toStatus: 'REVERSED', remarks: 'Wrong rate - DB test reversal' } as any),
      ]);
      expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const dbClaim = await prisma.examinerRemunerationClaim.findUnique({ where: { id: claim.id } });
      expect(dbClaim?.status).toBe('REVERSED');
      expect(dbClaim?.amountPaise).toBe(1500);
      const hist = await prisma.examinerRemunerationClaimHistory.count({ where: { claimId: claim.id } });
      expect(hist).toBeGreaterThanOrEqual(4); // created + under_review + approved + reversed
      const audits = await prisma.auditLog.count({ where: { entityId: claim.id } });
      expect(audits).toBeGreaterThanOrEqual(4);

      // Invigilation: ACCEPTED duty without hall attendance is ineligible; submitting hall attendance makes it eligible.
      const duty = await prisma.invigilationDuty.create({
        data: {
          examId: fx.exam.id, subjectId: fx.subject.id, slotId: fx.slot.id, roomId: fx.room.id,
          facultyId: fx.faculty.id, date: '2026-12-10', shift: 'Morning', role: 'ROOM_INVIGILATOR',
          status: 'ACCEPTED', assignedBy: 'P403 DB Controller',
        },
      });
      const beforeHall: any = await remunerationCtrl.eligibility(examStaff, fx.exam.id, 'INVIGILATION', duty.id, fx.faculty.id);
      expect(beforeHall.eligible).toBe(false);
      await prisma.hallAttendanceSubmission.create({
        data: {
          examId: fx.exam.id, slotId: fx.slot.id, roomId: fx.room.id, submittedByFacultyId: fx.faculty.id,
          presentCount: 1, absentCount: 0, malpracticeCount: 0,
        },
      });
      const afterHall: any = await remunerationCtrl.eligibility(examStaff, fx.exam.id, 'INVIGILATION', duty.id, fx.faculty.id);
      expect(afterHall.eligible).toBe(true);

      const manual: any = await remunerationCtrl.createClaim(facultyOwn, fx.exam.id, {
        dutyType: 'INVIGILATION', dutyId: duty.id, amountPaise: 9900, rateReference: 'DB-TEST-RATE-ORDER',
      } as any);
      expect(manual.calculationBasis).toBe('MANUAL');
      expect(manual.amountPaise).toBe(9900);
      await remunerationCtrl.transitionClaim(examStaff, fx.exam.id, manual.id, { toStatus: 'UNDER_REVIEW' } as any);
      await expect(remunerationCtrl.transitionClaim(accountsUser, fx.exam.id, manual.id, { toStatus: 'REJECTED' } as any))
        .rejects.toThrow(BadRequestException);
      const rejected: any = await remunerationCtrl.transitionClaim(accountsUser, fx.exam.id, manual.id, {
        toStatus: 'REJECTED', remarks: 'Amount not as per approved scale - DB test',
      } as any);
      expect(rejected.status).toBe('REJECTED');
      // A REJECTED claim frees the duty for a fresh claim.
      const recreated: any = await remunerationCtrl.createClaim(examStaff, fx.exam.id, {
        facultyId: fx.faculty.id, dutyType: 'INVIGILATION', dutyId: duty.id, amountPaise: 9500,
      } as any);
      expect(recreated.status).toBe('SUBMITTED');

      // Practical examiner: COMPLETED session naming fx.faculty is eligible.
      const pBatch: any = await practicalCtrl.createBatch(examStaff, fx.exam.id, {
        subjectId: fx.subject.id, name: 'P505 Practical', maxStudents: 10,
      } as any);
      const pSession: any = await practicalCtrl.createSession(examStaff, fx.exam.id, {
        batchId: pBatch.id, roomId: fx.room.id, date: '2026-12-17', shift: 'Morning',
        examinerFacultyId: fx.faculty.id, submissionDeadline: '2027-01-31',
      } as any);
      await prisma.practicalSession.update({ where: { id: pSession.id }, data: { status: 'COMPLETED' } });
      const pClaim: any = await remunerationCtrl.createClaim(facultyOwn, fx.exam.id, {
        dutyType: 'PRACTICAL_EXAMINER', dutyId: pSession.id, amountPaise: 7000,
      } as any);
      expect(pClaim.status).toBe('SUBMITTED');

      const summary: any = await remunerationCtrl.summary(accountsUser, fx.exam.id);
      expect(summary.byDutyType.EVALUATION?.count).toBeGreaterThanOrEqual(1);
      expect(summary.byDutyType.INVIGILATION?.count).toBeGreaterThanOrEqual(2);
      const strangerList: any[] = await remunerationCtrl.listClaims(strangerClaim, fx.exam.id);
      expect(strangerList).toHaveLength(0);
    } finally {
      await prisma.institutionSetting.deleteMany({ where: { key: RATE_KEY } }).catch(() => {});
    }
  });

  it('isolates examinations: no cases leak between exam 1 and exam 2 listings', async () => {
    const list2: any[] = await ctrl.listCases(examStaff, fx.exam2.id);
    expect(list2).toHaveLength(1);
    expect(list2[0].id).toBe(nullSlotCaseId);
    expect(list2.every((c) => c.examId === fx.exam2.id)).toBe(true);
    const list1: any[] = await ctrl.listCases(examStaff, fx.exam.id);
    expect(list1.length).toBeGreaterThanOrEqual(1);
    expect(list1.every((c) => c.examId === fx.exam.id)).toBe(true);
    expect(list1.some((c) => c.id === nullSlotCaseId)).toBe(false);
  });
});
