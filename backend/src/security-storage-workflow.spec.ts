import { createHmac } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExamStatus, ExamType, FeeCategory, FeeDueStatus, StudentStatus, TransactionStatus, UserRole } from '@prisma/client';
import { AssignmentsController, InternalAssessmentService } from './assignments/assignments.module';
import { AuthUser, ROLES_KEY } from './auth/decorators';
import { AuditService } from './common/audit.module';
import { StorageService } from './common/storage.module';
import { CondonationService, ExaminationsController } from './examinations/examinations.module';
import { FeesController } from './fees/fees.module';
import { NotificationDispatchService } from './notifications/notifications.module';
import { RequestsController } from './requests/requests.module';

describe('Security, Webhook, Registration Window & Storage Verification Suite', () => {
  const createLocalStorage = () => {
    const saved = {
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
      SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    };
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_ANON_KEY;
    const storage = new StorageService();
    process.env.SUPABASE_URL = saved.SUPABASE_URL;
    process.env.SUPABASE_SERVICE_ROLE_KEY = saved.SUPABASE_SERVICE_ROLE_KEY;
    process.env.SUPABASE_ANON_KEY = saved.SUPABASE_ANON_KEY;
    return storage;
  };

  describe('Payment Webhook Security, Idempotency & Production Sandbox Gate', () => {
    it('fails closed when PAYMENT_GATEWAY_WEBHOOK_SECRET is missing and rejects missing/invalid HMAC signatures', async () => {
      const prevSecret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
      delete process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;

      const prismaMock: any = {
        paymentTransaction: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      };
      const storage = createLocalStorage();
      const ctrl = new FeesController(
        prismaMock,
        { log: jest.fn() } as unknown as AuditService,
        storage,
        { dispatch: jest.fn() } as unknown as NotificationDispatchService,
      );

      await expect(
        ctrl.gatewayWebhook('any-sig', { rawBody: Buffer.from('{}') }, {
          gatewayEventId: 'evt-1',
          gatewayTxId: 'tx-1',
          outcome: TransactionStatus.SUCCESSFUL,
          amountPaise: 250000,
        }),
      ).rejects.toThrow(ServiceUnavailableException);

      process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET = 'test-webhook-secret-32chars!';
      await expect(
        ctrl.gatewayWebhook(undefined, { rawBody: Buffer.from('{}') }, {
          gatewayEventId: 'evt-1',
          gatewayTxId: 'tx-1',
          outcome: TransactionStatus.SUCCESSFUL,
          amountPaise: 250000,
        }),
      ).rejects.toThrow(UnauthorizedException);

      await expect(
        ctrl.gatewayWebhook('deadbeef'.repeat(8), { rawBody: Buffer.from('{"gatewayEventId":"evt-1"}') }, {
          gatewayEventId: 'evt-1',
          gatewayTxId: 'tx-1',
          outcome: TransactionStatus.SUCCESSFUL,
          amountPaise: 250000,
        }),
      ).rejects.toThrow(UnauthorizedException);

      process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET = prevSecret;
    });

    it('settles payment, uploads receipt PDF, dispatches notification, and is idempotent on replay', async () => {
      const prevSecret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
      process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET = 'unit-test-webhook-secret-key';
      const storage = createLocalStorage();
      const putSpy = jest.spyOn(storage, 'putObject');
      const dispatchMock = { dispatch: jest.fn().mockResolvedValue({ delivered: 1 }) };

      const txState = {
        id: 'ptx-1',
        gatewayTxId: 'gw-1',
        gatewayEventId: null as string | null,
        studentId: 'stu-1',
        studentFeeRecordId: 'sfr-1',
        amountPaise: 250000,
        status: TransactionStatus.INITIATED,
        studentFeeRecord: {
          id: 'sfr-1',
          feeName: 'Exam Fee Sem 3',
          category: FeeCategory.EXAMINATION_FEE,
          assignedPaise: 250000,
        },
      };
      const receipts: Array<Record<string, any>> = [];

      const receiptSeqState = { lastNumber: 0 };
      const txClient: any = {
        paymentTransaction: {
          update: jest.fn(async ({ data }: any) => Object.assign(txState, data)),
          updateMany: jest.fn(async ({ data }: any) => {
            Object.assign(txState, data);
            return { count: 1 };
          }),
          findUnique: jest.fn(async () => txState),
        },
        receiptSequence: {
          upsert: jest.fn(async () => {
            receiptSeqState.lastNumber += 1;
            return { financialYear: new Date().getFullYear(), lastNumber: receiptSeqState.lastNumber };
          }),
        },
        studentFeeRecord: {
          update: jest.fn(async () => ({})),
          findUnique: jest.fn(async () => ({
            id: 'sfr-1',
            feeName: 'Exam Fee Sem 3',
            category: FeeCategory.EXAMINATION_FEE,
            semesterId: 'sem-3',
            assignedPaise: 250000,
            paidPaise: 0,
            outstandingPaise: 250000,
          })),
        },
        receipt: {
          findUnique: jest.fn(async () => receipts[0] ?? null),
          create: jest.fn(async ({ data }: any) => {
            const rec = { id: 'rcp-1', ...data };
            receipts.push(rec);
            return rec;
          }),
        },
        examRegistration: { updateMany: jest.fn(async () => ({ count: 1 })) },
        eligibilityRecord: { updateMany: jest.fn(async () => ({ count: 0 })) },
        revaluationRequest: { updateMany: jest.fn(async () => ({ count: 0 })) },
        notification: { create: jest.fn(async () => ({ id: 'not-1' })) },
      };

      const prismaMock: any = {
        paymentTransaction: {
          findUnique: jest.fn(async ({ where }: any) => {
            if (where.gatewayEventId && txState.gatewayEventId === where.gatewayEventId) return txState;
            if (where.gatewayTxId && txState.gatewayTxId === where.gatewayTxId) return txState;
            return null;
          }),
        },
        paymentOrder: { findFirst: jest.fn(async () => null) },
        student: { findUnique: jest.fn(async () => ({ id: 'stu-1', rollNumber: 'ASH26CSE001', name: 'Aarav', course: { name: 'B.Tech' }, branch: { name: 'CSE' } })) },
        $transaction: jest.fn(async (cb: (tx: any) => Promise<void>) => cb(txClient)),
      };

      const ctrl = new FeesController(
        prismaMock,
        { log: jest.fn() } as unknown as AuditService,
        storage,
        dispatchMock as unknown as NotificationDispatchService,
      );

      const dto = { gatewayEventId: 'evt-900', gatewayTxId: 'gw-1', outcome: TransactionStatus.SUCCESSFUL, amountPaise: 250000 };
      const rawBody = Buffer.from(JSON.stringify(dto));
      const sig = createHmac('sha256', process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET).update(rawBody).digest('hex');

      const res1: any = await ctrl.gatewayWebhook(sig, { rawBody }, dto);
      expect(res1.status).toBe(TransactionStatus.SUCCESSFUL);
      expect(receipts).toHaveLength(1);
      expect(putSpy).toHaveBeenCalledTimes(1);
      expect(await storage.objectExists(receipts[0].documentUri)).toBe(true);
      expect(dispatchMock.dispatch).toHaveBeenCalledWith('not-1');

      const res2: any = await ctrl.gatewayWebhook(sig, { rawBody }, dto);
      expect(res2.idempotent).toBe(true);
      expect(receipts).toHaveLength(1);

      process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET = prevSecret;
    });

    it('blocks sandbox QR scan in NODE_ENV=production', async () => {
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      const ctrl = new FeesController(
        {} as any,
        { log: jest.fn() } as unknown as AuditService,
        createLocalStorage(),
        { dispatch: jest.fn() } as unknown as NotificationDispatchService,
      );
      await expect(
        ctrl.dummyScanQr({ id: 'u1', email: 's@ashoka.edu', role: UserRole.STUDENT, name: 'S', studentId: 'stu-1', permissions: [] }, { orderId: 'order_1' }),
      ).rejects.toThrow(BadRequestException);
      process.env.NODE_ENV = prevEnv;
    });
  });

  describe('Examination Authorization & Registration Date Window Enforcement', () => {
    it('enforces @Roles on GET /supplementary-examinations and scopes /me to authenticated studentId', async () => {
      const reflector = new Reflector();
      const roles = reflector.get<UserRole[]>(ROLES_KEY, ExaminationsController.prototype.listSupplementary);
      expect(roles).toBeDefined();
      expect(roles).not.toContain(UserRole.STUDENT);
      expect(roles).toContain(UserRole.EXAMINATION);

      const examFindMany = jest.fn().mockResolvedValue([]);
      const ctrl = new ExaminationsController(
        { student: { findUnique: jest.fn().mockResolvedValue({ id: 'stu-real-uuid', courseId: 'c1', branchId: 'b1' }) }, examination: { findMany: examFindMany } } as any,
        { log: jest.fn() } as unknown as AuditService,
        createLocalStorage(),
        {} as unknown as CondonationService,
        {} as any,
        { dispatch: jest.fn() } as unknown as NotificationDispatchService,
      );

      await ctrl.mySupplementary({
        id: 'u-stu',
        email: 's@ashoka.edu',
        role: UserRole.STUDENT,
        name: 'Aarav',
        studentId: 'stu-real-uuid',
        permissions: [],
      });
      const callArg = examFindMany.mock.calls[0][0];
      expect(callArg.include.registrations.where).toEqual({ studentId: 'stu-real-uuid' });
    });

    it('rejects exam registration outside configured regStart..regEnd window and mismatched academic structure', async () => {
      const studentUser: AuthUser = {
        id: 'u1',
        email: 's@ashoka.edu',
        role: UserRole.STUDENT,
        name: 'S',
        studentId: 'stu-1',
        permissions: [],
      };
      const prismaMock: any = {
        examination: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'exam-closed-date',
            type: ExamType.REGULAR,
            status: ExamStatus.REGISTRATION_OPEN,
            regStart: '2020-01-01',
            regEnd: '2020-01-10',
            courseId: 'crs-1',
            branchId: 'br-1',
            semesterId: 'sem-1',
            subjects: [{ subjectId: 'sub-1' }],
          }),
        },
        student: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'stu-1',
            courseId: 'crs-other',
            branchId: 'br-1',
            semesterId: 'sem-1',
            status: StudentStatus.ACTIVE,
            subjectEnrolments: [{ subjectId: 'sub-1' }],
          }),
        },
      };
      const ctrl = new ExaminationsController(
        prismaMock,
        { log: jest.fn() } as unknown as AuditService,
        createLocalStorage(),
        {} as unknown as CondonationService,
        {} as any,
        { dispatch: jest.fn() } as unknown as NotificationDispatchService,
      );

      await expect(ctrl.register(studentUser, 'exam-closed-date', { subjectIds: ['sub-1'] })).rejects.toThrow(ConflictException);

      const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      prismaMock.examination.findUnique.mockResolvedValue({
        id: 'exam-open-date',
        type: ExamType.REGULAR,
        status: ExamStatus.REGISTRATION_OPEN,
        regStart: todayIst,
        regEnd: todayIst,
        courseId: 'crs-1',
        branchId: 'br-1',
        semesterId: 'sem-1',
        subjects: [{ subjectId: 'sub-1' }],
      });
      await expect(ctrl.register(studentUser, 'exam-open-date', { subjectIds: ['sub-1'] })).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Real Storage Byte Validation & Uploads', () => {
    it('rejects empty, malformed, executable MIME, and forged PDF header before upload', async () => {
      const storage = createLocalStorage();
      await expect(
        storage.uploadValidatedBase64({
          folder: 'student-documents',
          ownerId: 'stu-1',
          fileName: 'doc.pdf',
          contentBase64: Buffer.from('NOT-A-PDF').toString('base64'),
          mimeType: 'application/pdf',
          maxSizeMb: 5,
          allowedExtensions: ['pdf'],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        storage.uploadValidatedBase64({
          folder: 'student-documents',
          ownerId: 'stu-1',
          fileName: 'evil.pdf',
          contentBase64: Buffer.from('%PDF-1.4\n%fake').toString('base64'),
          mimeType: 'application/x-msdownload',
          maxSizeMb: 5,
          allowedExtensions: ['pdf'],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('uploads real PDF bytes on submitDoc, issueCertificate, createAssignment & submitMyAssignment', async () => {
      const storage = createLocalStorage();
      const validPdfBase64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n').toString('base64');

      const docReqPrisma: any = {
        documentRequest: {
          findUnique: jest.fn().mockResolvedValue({ id: 'dr-1', title: 'Bonafide ID', allowedFormats: 'PDF', maxSizeMb: 5 }),
        },
        studentDocumentSubmission: {
          findUnique: jest.fn().mockResolvedValue(null),
          upsert: jest.fn(async ({ create }: any) => ({ id: 'sub-1', ...create, version: 1, status: 'SUBMITTED', submittedAt: new Date() })),
        },
        student: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'stu-1',
            rollNumber: 'ASH26CSE001',
            name: 'Aarav',
            course: { name: 'B.Tech' },
            branch: { name: 'CSE' },
            semester: { label: 'Sem 3' },
            academicYear: { label: '2026-2027' },
          }),
        },
        certificate: {
          create: jest.fn(async ({ data }: any) => ({ id: 'cert-1', ...data })),
        },
        notification: { create: jest.fn(async () => ({ id: 'not-cert' })) },
      };

      const reqCtrl = new RequestsController(
        docReqPrisma,
        { log: jest.fn() } as unknown as AuditService,
        storage,
        {} as unknown as CondonationService,
        { dispatch: jest.fn() } as unknown as NotificationDispatchService,
      );

      const submittedDoc: any = await reqCtrl.submitDoc(
        { id: 'u1', email: 's@ashoka.edu', role: UserRole.STUDENT, name: 'Aarav', studentId: 'stu-1', permissions: [] },
        'dr-1',
        { fileName: 'id_proof.pdf', fileType: 'application/pdf', fileSizeKb: 1, contentBase64: validPdfBase64 },
      );
      expect(await storage.objectExists(submittedDoc.storageUri)).toBe(true);
      expect(submittedDoc.signedUrl).toContain('ashoka-private-docs');

      const cert: any = await reqCtrl.issueCertificate(
        { id: 'u-adm', email: 'admin@ashoka.edu', role: UserRole.SUPER_ADMIN, name: 'Admin', permissions: [] },
        { studentId: 'stu-1', title: 'Bonafide', type: 'Official' },
      );
      expect(await storage.objectExists(cert.storageUri)).toBe(true);
      expect(cert.signedUrl).toContain('ashoka-private-docs');

      let createdAttachmentKey = '';
      const asgnPrisma: any = {
        facultyAllocation: { findFirst: jest.fn().mockResolvedValue({ id: 'alloc-1' }) },
        assignment: {
          create: jest.fn(async ({ data }: any) => ({ id: 'asgn-1', ...data })),
          findUnique: jest.fn(async () => ({
            id: 'asgn-1',
            attachments: createdAttachmentKey ? [{ id: 'att-1', storageKey: createdAttachmentKey }] : [],
          })),
        },
        assignmentAttachment: {
          create: jest.fn(async ({ data }: any) => {
            createdAttachmentKey = data.storageKey;
            return { id: 'att-1', ...data };
          }),
        },
        student: { findMany: jest.fn().mockResolvedValue([]) },
        assignmentRecipient: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'rec-1',
            assignmentId: 'asgn-1',
            studentId: 'stu-1',
            individualDeadline: null,
            assignment: { id: 'asgn-1', status: 'PUBLISHED', dueDate: '2099-12-31', allowResubmission: true, maxFileSizeMb: 5, allowedFileTypes: ['pdf'] },
          }),
          update: jest.fn(),
        },
        assignmentSubmission: {
          findFirst: jest.fn().mockResolvedValue(null),
          updateMany: jest.fn(),
          create: jest.fn(async ({ data }: any) => ({ id: 'asub-1', ...data, files: data.files?.create ? [data.files.create] : [] })),
        },
        $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb(asgnPrisma)),
      };

      const asgnCtrl = new AssignmentsController(
        asgnPrisma,
        {} as unknown as InternalAssessmentService,
        storage,
        { log: jest.fn() } as unknown as AuditService,
      );

      const createdAsgn: any = await asgnCtrl.createAssignment(
        { id: 'u-fac', email: 'f@ashoka.edu', role: UserRole.FACULTY, name: 'Dr. Rao', facultyId: 'fac-1', permissions: [] },
        {
          title: 'DBMS Lab 1',
          description: 'ER diagram',
          subjectId: 'sub-1',
          batchId: 'bat-1',
          academicYearId: 'ay-1',
          semesterId: 'sem-3',
          maxMarks: 20,
          assignedDate: '2026-08-01',
          dueDate: '2099-12-31',
          attachmentFileName: 'prompt.pdf',
          attachmentFileType: 'application/pdf',
          attachmentContentBase64: validPdfBase64,
        },
      );
      expect(await storage.objectExists(createdAsgn.attachments[0].storageKey)).toBe(true);

      const stuSub: any = await asgnCtrl.submitMyAssignment(
        { id: 'u1', email: 's@ashoka.edu', role: UserRole.STUDENT, name: 'Aarav', studentId: 'stu-1', permissions: [] },
        'asgn-1',
        { fileName: 'solution.pdf', fileType: 'application/pdf', fileSizeBytes: 32, contentBase64: validPdfBase64 },
      );
      expect(await storage.objectExists(stuSub.files[0].storageKey)).toBe(true);
    });
  });
});
