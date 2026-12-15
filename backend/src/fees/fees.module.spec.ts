import { createHmac } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import {
  CondonationStatus,
  EligibilityStatus,
  ExamRegistrationStatus,
  ExamStatus,
  ExamType,
  FeeCategory,
  FeeDueStatus,
  TransactionStatus,
  UserRole,
} from '@prisma/client';
import { FeesController } from './fees.module';
import { AdminController } from '../admin/admin.module';
import { AuditService } from '../common/audit.module';
import { ROLES_KEY } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';

/**
 * Phase 1 financial-integrity suite (Roadmap §12 #7/#11/#2, §9).
 * Runs the real FeesController against an in-memory Prisma fake whose
 * updateMany-CAS, unique constraints and receipt-sequence upsert perform
 * their check-and-set synchronously, mirroring the atomicity the real
 * PostgreSQL constraints / row locks provide. No live DB, no gateway keys.
 */
describe('Accounts Phase 1 — Financial Integrity (fees.module)', () => {
  const SANDBOX_SECRET = 'phase1-test-sandbox-secret';
  const savedEnv = {
    NODE_ENV: process.env.NODE_ENV,
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    RAZORPAY_SANDBOX_SECRET: process.env.RAZORPAY_SANDBOX_SECRET,
    PAYMENT_GATEWAY_WEBHOOK_SECRET: process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET,
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
  };

  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_SANDBOX_SECRET = SANDBOX_SECRET;
    process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET = 'phase1-test-gateway-secret';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'phase1-test-rzp-webhook-secret';
  });

  afterAll(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const accountsUser: any = { id: 'acc-1', name: 'Accounts Officer', role: UserRole.ACCOUNTS, permissions: [] };
  const studentUser = (id: string): any => ({
    id: `user-${id}`, name: `Student ${id}`, role: UserRole.STUDENT, studentId: id, permissions: [],
  });

  function matchWhere(row: any, where: any = {}): boolean {
    return Object.entries(where).every(([k, v]: [string, any]) => {
      if (k === 'OR') return (v as any[]).some((sub) => matchWhere(row, sub));
      if (k === 'AND') return (v as any[]).every((sub) => matchWhere(row, sub));
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
        if ('in' in v) return v.in.includes(row[k]);
        if ('notIn' in v) return !v.notIn.includes(row[k]);
        if ('not' in v) return row[k] !== v.not;
        if ('contains' in v) {
          const target = String(row[k] ?? '');
          return v.mode === 'insensitive'
            ? target.toLowerCase().includes(String(v.contains).toLowerCase())
            : target.includes(v.contains);
        }
        if ('gte' in v || 'lt' in v || 'gt' in v || 'lte' in v) {
          const rv = new Date(row[k]).getTime();
          if ('gte' in v && !(rv >= new Date(v.gte).getTime())) return false;
          if ('lt' in v && !(rv < new Date(v.lt).getTime())) return false;
          if ('gt' in v && !(rv > new Date(v.gt).getTime())) return false;
          if ('lte' in v && !(rv <= new Date(v.lte).getTime())) return false;
          return true;
        }
        // Nested relation filter (rows are enriched before filtering in findMany/count fakes).
        if (row[k] && typeof row[k] === 'object') return matchWhere(row[k], v);
        return false;
      }
      return row[k] === v;
    });
  }

  function pageSlice<T>(rows: T[], skip?: number, take?: number): T[] {
    const s = skip ?? 0;
    return take === undefined ? rows.slice(s) : rows.slice(s, s + take);
  }

  function makeHarness() {
    let seq = 0;
    const nextId = (p: string) => `${p}-${++seq}`;
    const db: any = {
      students: [], feeStructures: [], studentFeeRecords: [], paymentTransactions: [],
      paymentOrders: [], receipts: [], notifications: [], auditLogs: [],
      eligibilityRecords: [], examRegistrations: [], revaluationRequests: [],
      examinations: [], receiptSequences: new Map<number, any>(),
    };
    const p2002 = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

    const enrichFee = (r: any) => {
      const st = db.students.find((s: any) => s.id === r.studentId);
      return { ...r, student: st ? { id: st.id, rollNumber: st.rollNumber, name: st.name } : undefined };
    };
    const enrichTx = (r: any) => ({
      ...r,
      student: db.students.find((s: any) => s.id === r.studentId),
      studentFeeRecord: db.studentFeeRecords.find((f: any) => f.id === r.studentFeeRecordId),
      paymentOrder: db.paymentOrders.find((o: any) => o.transactionId === r.id) ?? null,
      receipt: db.receipts.find((x: any) => x.transactionId === r.id) ?? null,
    });
    const enrichOrder = (r: any) => ({
      ...r,
      studentFeeRecord: db.studentFeeRecords.find((f: any) => f.id === r.studentFeeRecordId),
      student: db.students.find((s: any) => s.id === r.studentId),
    });

    const studentFeeRecordModel: any = {
      create: jest.fn(({ data }: any) => {
        if (db.studentFeeRecords.some((r: any) => r.studentId === data.studentId && r.feeStructureId === data.feeStructureId && r.feeName === data.feeName)) {
          throw p2002();
        }
        const rec = { id: nextId('sfr'), paidPaise: 0, status: FeeDueStatus.UNPAID, createdAt: new Date(), ...data };
        db.studentFeeRecords.push(rec);
        return Promise.resolve(rec);
      }),
      findFirst: jest.fn(async ({ where }: any) => db.studentFeeRecords.find((r: any) => matchWhere(r, where)) ?? null),
      findUnique: jest.fn(async ({ where, include }: any) => {
        const rec = db.studentFeeRecords.find((r: any) => r.id === where.id);
        if (!rec) return null;
        return include?.student ? enrichFee(rec) : rec;
      }),
      findMany: jest.fn(async ({ where, include, skip, take }: any = {}) =>
        pageSlice(
          db.studentFeeRecords.map((r: any) => (include?.student ? enrichFee(r) : r)).filter((r: any) => matchWhere(r, where)),
          skip,
          take,
        )),
      count: jest.fn(async ({ where }: any = {}) =>
        db.studentFeeRecords.map((r: any) => enrichFee(r)).filter((r: any) => matchWhere(r, where)).length),
      update: jest.fn(async ({ where, data }: any) => {
        const rec = db.studentFeeRecords.find((r: any) => r.id === where.id);
        Object.assign(rec, data);
        return rec;
      }),
      updateMany: jest.fn(({ where, data }: any) => {
        const rows = db.studentFeeRecords.filter((r: any) => matchWhere(r, where));
        rows.forEach((r: any) => Object.assign(r, data));
        return Promise.resolve({ count: rows.length });
      }),
    };

    const paymentTransactionModel: any = {
      create: jest.fn(({ data }: any) => {
        if (db.paymentTransactions.some((r: any) => r.gatewayTxId === data.gatewayTxId)) throw p2002();
        if (data.idempotencyKey && db.paymentTransactions.some((r: any) => r.idempotencyKey === data.idempotencyKey)) throw p2002();
        if (data.gatewayEventId && db.paymentTransactions.some((r: any) => r.gatewayEventId === data.gatewayEventId)) throw p2002();
        const rec = { id: nextId('ptx'), initiatedAt: new Date(), completedAt: null, gatewayEventId: null, idempotencyKey: null, reconciliationNote: null, ...data };
        db.paymentTransactions.push(rec);
        return Promise.resolve(rec);
      }),
      findUnique: jest.fn(async ({ where, include }: any) => {
        const rec =
          (where.id && db.paymentTransactions.find((r: any) => r.id === where.id)) ||
          (where.gatewayTxId && db.paymentTransactions.find((r: any) => r.gatewayTxId === where.gatewayTxId)) ||
          (where.idempotencyKey && db.paymentTransactions.find((r: any) => r.idempotencyKey === where.idempotencyKey)) ||
          (where.gatewayEventId && db.paymentTransactions.find((r: any) => r.gatewayEventId === where.gatewayEventId)) ||
          null;
        if (!rec) return null;
        return include ? enrichTx(rec) : rec;
      }),
      findFirst: jest.fn(async ({ where }: any) => db.paymentTransactions.find((r: any) => matchWhere(r, where)) ?? null),
      findMany: jest.fn(async ({ where, skip, take }: any = {}) =>
        pageSlice(db.paymentTransactions.map(enrichTx).filter((r: any) => matchWhere(r, where)), skip, take)),
      count: jest.fn(async ({ where }: any = {}) =>
        db.paymentTransactions.map(enrichTx).filter((r: any) => matchWhere(r, where)).length),
      update: jest.fn(async ({ where, data }: any) => {
        const rec = db.paymentTransactions.find((r: any) => r.id === where.id);
        Object.assign(rec, data);
        return rec;
      }),
      // Synchronous check-and-set: mirrors PostgreSQL CAS updateMany atomicity.
      updateMany: jest.fn(({ where, data }: any) => {
        const rows = db.paymentTransactions.filter((r: any) => matchWhere(r, where));
        rows.forEach((r: any) => Object.assign(r, data));
        return Promise.resolve({ count: rows.length });
      }),
    };

    const paymentOrderModel: any = {
      create: jest.fn(({ data }: any) => {
        if (db.paymentOrders.some((r: any) => r.orderId === data.orderId)) throw p2002();
        if (db.paymentOrders.some((r: any) => r.transactionId === data.transactionId)) throw p2002();
        if (data.paymentId && db.paymentOrders.some((r: any) => r.paymentId === data.paymentId)) throw p2002();
        const rec = { id: nextId('ord'), createdAt: new Date(), paymentId: null, signature: null, refundId: null, refundAmountPaise: null, refundedAt: null, refundNote: null, ...data };
        db.paymentOrders.push(rec);
        return Promise.resolve(rec);
      }),
      findUnique: jest.fn(async ({ where, include }: any) => {
        const rec =
          (where.orderId && db.paymentOrders.find((r: any) => r.orderId === where.orderId)) ||
          (where.id && db.paymentOrders.find((r: any) => r.id === where.id)) ||
          (where.transactionId && db.paymentOrders.find((r: any) => r.transactionId === where.transactionId)) ||
          null;
        if (!rec) return null;
        return include ? enrichOrder(rec) : rec;
      }),
      findFirst: jest.fn(async ({ where, include }: any) => {
        const rec = db.paymentOrders.find((r: any) => matchWhere(r, where));
        return rec ? (include ? enrichOrder(rec) : rec) : null;
      }),
      findMany: jest.fn(async ({ where, skip, take }: any = {}) =>
        pageSlice(db.paymentOrders.map(enrichOrder).filter((r: any) => matchWhere(r, where)), skip, take)),
      count: jest.fn(async ({ where }: any = {}) =>
        db.paymentOrders.map(enrichOrder).filter((r: any) => matchWhere(r, where)).length),
      update: jest.fn(async ({ where, data }: any) => {
        const rec = db.paymentOrders.find((r: any) => r.id === where.id);
        Object.assign(rec, data);
        return rec;
      }),
      updateMany: jest.fn(({ where, data }: any) => {
        const rows = db.paymentOrders.filter((r: any) => matchWhere(r, where));
        rows.forEach((r: any) => Object.assign(r, data));
        return Promise.resolve({ count: rows.length });
      }),
    };

    const receiptModel: any = {
      create: jest.fn(({ data }: any) => {
        if (db.receipts.some((r: any) => r.receiptNumber === data.receiptNumber)) throw p2002();
        if (db.receipts.some((r: any) => r.transactionId === data.transactionId)) throw p2002();
        const rec = { id: nextId('rcp'), issuedAt: new Date(), ...data };
        db.receipts.push(rec);
        return Promise.resolve(rec);
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        const rec =
          (where.transactionId && db.receipts.find((r: any) => r.transactionId === where.transactionId)) ||
          (where.id && db.receipts.find((r: any) => r.id === where.id)) ||
          null;
        if (!rec) return null;
        return { ...rec, transaction: db.paymentTransactions.find((t: any) => t.id === rec.transactionId), student: db.students.find((s: any) => s.id === rec.studentId) };
      }),
      findMany: jest.fn(async ({ where, skip, take }: any = {}) =>
        pageSlice(
          db.receipts.map((r: any) => ({
            ...r,
            transaction: db.paymentTransactions.find((t: any) => t.id === r.transactionId),
            student: db.students.find((s: any) => s.id === r.studentId),
          })).filter((r: any) => matchWhere(r, where)),
          skip,
          take,
        )),
      count: jest.fn(async ({ where }: any = {}) =>
        db.receipts.map((r: any) => ({ ...r, student: db.students.find((s: any) => s.id === r.studentId) })).filter((r: any) => matchWhere(r, where)).length),
    };

    const prisma: any = {
      feeStructure: {
        count: jest.fn(async ({ where }: any = {}) => db.feeStructures.filter((r: any) => matchWhere(r, where)).length),
        create: jest.fn(async ({ data }: any) => {
          const rec = { id: nextId('fs'), createdAt: new Date(), examId: null, status: 'Active', ...data };
          db.feeStructures.push(rec);
          return rec;
        }),
        findUnique: jest.fn(async ({ where }: any) => db.feeStructures.find((r: any) => r.id === where.id) ?? null),
        findMany: jest.fn(async ({ where, skip, take }: any = {}) =>
          pageSlice(db.feeStructures.filter((r: any) => matchWhere(r, where)), skip, take)),
        update: jest.fn(async ({ where, data }: any) => {
          const rec = db.feeStructures.find((r: any) => r.id === where.id);
          if (!rec) throw new Error('not found');
          Object.assign(rec, data);
          return rec;
        }),
        delete: jest.fn(async ({ where }: any) => {
          const idx = db.feeStructures.findIndex((r: any) => r.id === where.id);
          if (idx === -1) throw new Error('not found');
          const [removed] = db.feeStructures.splice(idx, 1);
          return removed;
        }),
      },
      student: {
        findMany: jest.fn(async ({ where }: any = {}) => db.students.filter((s: any) => matchWhere(s, where))),
        findUnique: jest.fn(async ({ where }: any) => db.students.find((s: any) => s.id === where.id) ?? null),
      },
      studentFeeRecord: studentFeeRecordModel,
      paymentTransaction: paymentTransactionModel,
      paymentOrder: paymentOrderModel,
      receipt: receiptModel,
      receiptSequence: {
        // Synchronous increment inside upsert mirrors the atomic row update.
        upsert: jest.fn(({ where, create, update }: any) => {
          const year = where.financialYear;
          let row = db.receiptSequences.get(year);
          if (!row) {
            row = { financialYear: year, lastNumber: create.lastNumber, updatedAt: new Date() };
            db.receiptSequences.set(year, row);
          } else {
            row.lastNumber += update.lastNumber.increment ?? 1;
          }
          return Promise.resolve({ ...row });
        }),
      },
      notification: {
        create: jest.fn(async ({ data }: any) => {
          const rec = { id: nextId('not'), createdAt: new Date(), ...data };
          db.notifications.push(rec);
          return rec;
        }),
      },
      auditLog: {
        create: jest.fn(async ({ data }: any) => {
          const rec = { id: nextId('aud'), timestamp: new Date(), createdAt: new Date(), ...data };
          db.auditLogs.push(rec);
          return rec;
        }),
        findMany: jest.fn(async ({ where, skip, take }: any = {}) =>
          pageSlice(db.auditLogs.filter((r: any) => matchWhere(r, where)), skip, take)),
        count: jest.fn(async ({ where }: any = {}) => db.auditLogs.filter((r: any) => matchWhere(r, where)).length),
      },
      eligibilityRecord: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id) return db.eligibilityRecords.find((r: any) => r.id === where.id) ?? null;
          const c = where.examId_studentId_subjectId;
          return db.eligibilityRecords.find((r: any) => r.examId === c.examId && r.studentId === c.studentId && r.subjectId === c.subjectId) ?? null;
        }),
        findMany: jest.fn(async ({ where }: any = {}) => db.eligibilityRecords.filter((r: any) => matchWhere(r, where))),
        update: jest.fn(async ({ where, data }: any) => {
          const rec = db.eligibilityRecords.find((r: any) => r.id === where.id);
          Object.assign(rec, data);
          return rec;
        }),
        updateMany: jest.fn(({ where, data }: any) => {
          const rows = db.eligibilityRecords.filter((r: any) => matchWhere(r, where));
          rows.forEach((r: any) => Object.assign(r, data));
          return Promise.resolve({ count: rows.length });
        }),
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const c = where.examId_studentId_subjectId;
          let rec = db.eligibilityRecords.find((r: any) => r.examId === c.examId && r.studentId === c.studentId && r.subjectId === c.subjectId);
          if (!rec) {
            rec = { id: nextId('elig'), condonationStatus: CondonationStatus.NONE, approvedBy: null, ...create };
            db.eligibilityRecords.push(rec);
          } else {
            Object.assign(rec, update);
          }
          return rec;
        }),
      },
      examRegistration: {
        findMany: jest.fn(async ({ where, include }: any = {}) =>
          db.examRegistrations.filter((r: any) => matchWhere(r, where)).map((r: any) => (include?.exam ? r : r))),
        updateMany: jest.fn(({ where, data }: any) => {
          const rows = db.examRegistrations.filter((r: any) => matchWhere(r, where));
          rows.forEach((r: any) => Object.assign(r, data));
          return Promise.resolve({ count: rows.length });
        }),
      },
      revaluationRequest: {
        updateMany: jest.fn(({ where, data }: any) => {
          const rows = db.revaluationRequests.filter((r: any) => matchWhere(r, where));
          rows.forEach((r: any) => Object.assign(r, data));
          return Promise.resolve({ count: rows.length });
        }),
      },
      examination: {
        findMany: jest.fn(async ({ where }: any = {}) => {
          const statusIn = where?.status?.in;
          const rows = statusIn ? db.examinations.filter((e: any) => statusIn.includes(e.status)) : [...db.examinations];
          return rows.map((e: any) => ({ id: e.id }));
        }),
        findUnique: jest.fn(async ({ where }: any) => db.examinations.find((e: any) => e.id === where.id) ?? null),
      },
      institutionSetting: { findUnique: jest.fn(async () => null) },
      attendanceRule: { findFirst: jest.fn(async () => null) },
      attendanceStatusType: { findMany: jest.fn(async () => []) },
      attendanceRecord: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn(async (arg: any) => {
        if (Array.isArray(arg)) return Promise.all(arg);
        return arg(prisma);
      }),
    };

    const storage: any = {
      buildPrivateUri: jest.fn((folder: string, owner: string, file: string) => `${folder}/${owner}/${file}`),
      getSignedUrl: jest.fn(async (uri: string) => `signed://${uri}`),
      putObject: jest.fn(async () => undefined),
    };
    const dispatcher: any = { dispatch: jest.fn(async () => ({ delivered: 1 })) };
    const ctrl = new FeesController(prisma, new AuditService(prisma) as any, storage, dispatcher);

    const seedStudent = (id: string) => {
      const rec = {
        id, rollNumber: `ROLL-${id}`, name: `Student ${id}`, status: 'ACTIVE',
        branchId: 'br-1', semesterId: 'sem-1', courseId: 'crs-1',
        course: { name: 'B.Tech' }, branch: { name: 'CSE' },
      };
      db.students.push(rec);
      return rec;
    };
    const seedExam = (studentId: string) => {
      db.examinations.push({
        id: 'exam-1', name: 'Midterm Exam', status: ExamStatus.REGISTRATION_OPEN,
        type: ExamType.SUPPLEMENTARY, minAttendancePct: 75, semesterId: 'sem-1',
      });
      const reg = {
        id: 'reg-1', examId: 'exam-1', studentId, subjectIds: ['sub-1'],
        feePaid: false, status: ExamRegistrationStatus.PENDING_PAYMENT, verificationStatus: 'PAYMENT_PENDING',
        transactionId: null, exam: { id: 'exam-1', name: 'Midterm Exam', semesterId: 'sem-1' },
      };
      db.examRegistrations.push(reg);
      return reg;
    };
    const signRzp = (orderId: string, paymentId: string) =>
      createHmac('sha256', SANDBOX_SECRET).update(`${orderId}|${paymentId}`).digest('hex');

    return { ctrl, db, prisma, storage, dispatcher, seedStudent, seedExam, signRzp, p2002 };
  }

  async function createStructureAndAssign(h: any, opts: { studentId?: string; amountPaise?: number; category?: FeeCategory; feeName?: string } = {}) {
    const structure = await h.ctrl.createStructure(accountsUser, {
      name: opts.feeName ?? 'Semester Fee',
      category: opts.category ?? FeeCategory.SEMESTER_FEE,
      academicYearId: 'ay-1', courseId: 'crs-1', branchId: 'br-1', semesterId: 'sem-1',
      amountPaise: opts.amountPaise ?? 250000, dueDate: '2026-12-31', description: 'Phase 1 test fee', autoAssign: false,
    });
    const fee = (await h.ctrl.assignFeeToStudents(accountsUser, {
      feeStructureId: structure.id, studentIds: [opts.studentId ?? 'stu-1'],
    })).records[0];
    return { structure, fee };
  }

  describe('A. Payment integrity', () => {
    it('settles a dummy payment exactly once end-to-end and syncs eligibility (assign → pay → receipt → ELIGIBLE)', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const reg = h.seedExam('stu-1');
      const { fee } = await createStructureAndAssign(h, { category: FeeCategory.EXAMINATION_FEE, feeName: 'Midterm Exam Fee' });

      // Assignment triggered eligibility sync: fee due blocks eligibility.
      let elig = h.db.eligibilityRecords[0];
      expect(elig).toBeTruthy();
      expect(elig.feeCleared).toBe(false);
      expect(elig.outstandingFeePaise).toBe(250000);
      expect(elig.status).toBe(EligibilityStatus.FEE_DUE);

      const stu = studentUser('stu-1');
      const order = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id });
      expect(order.mode).toBe('dummy');
      const scan = await h.ctrl.dummyScanQr(stu, { orderId: order.orderId });
      const verified: any = await h.ctrl.verifyRazorpayPayment(stu, {
        razorpayOrderId: scan.razorpay_order_id, razorpayPaymentId: scan.razorpay_payment_id, razorpaySignature: scan.razorpay_signature,
      });
      expect(verified.verified).toBe(true);
      expect(verified.receiptNumber).toMatch(/^RCP-\d{4}-000001$/);

      const settledFee = h.db.studentFeeRecords.find((r: any) => r.id === fee.id);
      expect(settledFee.paidPaise).toBe(250000);
      expect(settledFee.outstandingPaise).toBe(0);
      expect(settledFee.status).toBe(FeeDueStatus.PAID);
      expect(h.db.receipts).toHaveLength(1);
      expect(h.db.receipts[0].amountPaise).toBe(250000);
      expect(reg.feePaid).toBe(true);
      expect(reg.status).toBe(ExamRegistrationStatus.CONFIRMED);
      elig = h.db.eligibilityRecords[0];
      expect(elig.feeCleared).toBe(true);
      expect(elig.status).toBe(EligibilityStatus.ELIGIBLE);
      expect(h.dispatcher.dispatch).toHaveBeenCalled();
      expect(h.storage.putObject).toHaveBeenCalled();
      const actions = h.db.auditLogs.map((a: any) => a.action);
      expect(actions).toContain('RECEIPT_ISSUED');
      expect(actions).toContain('RAZORPAY_VERIFY_SUCCESS');
      expect(actions).toContain('ASSIGN_STUDENT_FEES');
    });

    it('rejects bad signatures and never settles on frontend assertion alone', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const { fee } = await createStructureAndAssign(h);
      const stu = studentUser('stu-1');
      const order = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id });
      await expect(h.ctrl.verifyRazorpayPayment(stu, {
        razorpayOrderId: order.orderId, razorpayPaymentId: 'pay_fake', razorpaySignature: 'deadbeef'.repeat(8),
      })).rejects.toThrow(UnauthorizedException);
      expect(h.db.receipts).toHaveLength(0);
      expect(h.db.studentFeeRecords[0].paidPaise).toBe(0);
      expect(h.db.paymentTransactions[0].status).toBe(TransactionStatus.FAILED);
    });

    it('handles duplicate verify replay and concurrent verify callbacks exactly once', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const { fee } = await createStructureAndAssign(h);
      const stu = studentUser('stu-1');
      const order = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id });
      const scan = await h.ctrl.dummyScanQr(stu, { orderId: order.orderId });
      const dto = { razorpayOrderId: scan.razorpay_order_id, razorpayPaymentId: scan.razorpay_payment_id, razorpaySignature: scan.razorpay_signature };

      const [r1, r2] = await Promise.all([h.ctrl.verifyRazorpayPayment(stu, dto), h.ctrl.verifyRazorpayPayment(stu, dto)]);
      const results: any[] = [r1, r2];
      expect(results.filter((r) => r.verified)).toHaveLength(2);
      expect(h.db.receipts).toHaveLength(1);
      expect(h.db.studentFeeRecords[0].paidPaise).toBe(250000);
      expect(h.db.receiptSequences.get(new Date().getFullYear()).lastNumber).toBe(1);

      const replay: any = await h.ctrl.verifyRazorpayPayment(stu, dto);
      expect(replay.idempotent).toBe(true);
      expect(h.db.receipts).toHaveLength(1);
    });

    it('generic webhook: duplicate callback is idempotent; incorrect amount is routed to reconciliation', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const { fee } = await createStructureAndAssign(h);
      const stu = studentUser('stu-1');
      const initiated: any = await h.ctrl.initiatePayment(stu, { studentFeeRecordId: fee.id });
      const sigFor = (dto: any) => createHmac('sha256', process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET!)
        .update(Buffer.from(JSON.stringify(dto))).digest('hex');
      const good = { gatewayEventId: 'evt-good', gatewayTxId: initiated.gatewayTxId, outcome: TransactionStatus.SUCCESSFUL, amountPaise: 250000 };

      const first: any = await h.ctrl.gatewayWebhook(sigFor(good), { rawBody: Buffer.from(JSON.stringify(good)) }, good);
      expect(first.status).toBe(TransactionStatus.SUCCESSFUL);
      expect(h.db.receipts).toHaveLength(1);
      const dup: any = await h.ctrl.gatewayWebhook(sigFor(good), { rawBody: Buffer.from(JSON.stringify(good)) }, good);
      expect(dup.idempotent).toBe(true);
      expect(h.db.receipts).toHaveLength(1);
      expect(h.db.studentFeeRecords[0].paidPaise).toBe(250000);

      // Incorrect amount on a fresh fee/transaction.
      const h2 = makeHarness();
      h2.seedStudent('stu-1');
      const f2 = (await createStructureAndAssign(h2)).fee;
      const init2: any = await h2.ctrl.initiatePayment(studentUser('stu-1'), { studentFeeRecordId: f2.id });
      const bad = { gatewayEventId: 'evt-bad', gatewayTxId: init2.gatewayTxId, outcome: TransactionStatus.SUCCESSFUL, amountPaise: 999 };
      const raw = Buffer.from(JSON.stringify(bad));
      const sig = createHmac('sha256', process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET!).update(raw).digest('hex');
      const res: any = await h2.ctrl.gatewayWebhook(sig, { rawBody: raw }, bad);
      expect(res.status).toBe(TransactionStatus.RECONCILIATION_REQUIRED);
      expect(h2.db.receipts).toHaveLength(0);
      expect(h2.db.studentFeeRecords[0].paidPaise).toBe(0);
    });

    it('failed gateway outcome settles nothing', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const { fee } = await createStructureAndAssign(h);
      const initiated: any = await h.ctrl.initiatePayment(studentUser('stu-1'), { studentFeeRecordId: fee.id });
      const dto = { gatewayEventId: 'evt-fail', gatewayTxId: initiated.gatewayTxId, outcome: TransactionStatus.FAILED, amountPaise: 250000 };
      const raw = Buffer.from(JSON.stringify(dto));
      const sig = createHmac('sha256', process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET!).update(raw).digest('hex');
      const res: any = await h.ctrl.gatewayWebhook(sig, { rawBody: raw }, dto);
      expect(res.status).toBe(TransactionStatus.FAILED);
      expect(h.db.receipts).toHaveLength(0);
      expect(h.db.studentFeeRecords[0].outstandingPaise).toBe(250000);
    });

    it('amount mismatch at verify (adjustment between order and verify) routes to reconciliation without settling', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const { fee } = await createStructureAndAssign(h);
      const stu = studentUser('stu-1');
      const order = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id });
      const scan = await h.ctrl.dummyScanQr(stu, { orderId: order.orderId });
      await h.ctrl.adjustStudentFee(accountsUser, fee.id, { assignedPaise: 100000, reason: 'Concession corrected fee total' });
      await expect(h.ctrl.verifyRazorpayPayment(stu, {
        razorpayOrderId: scan.razorpay_order_id, razorpayPaymentId: scan.razorpay_payment_id, razorpaySignature: scan.razorpay_signature,
      })).rejects.toThrow(BadRequestException);
      expect(h.db.receipts).toHaveLength(0);
      expect(h.db.studentFeeRecords[0].paidPaise).toBe(0);
      expect(h.db.paymentTransactions[0].status).toBe(TransactionStatus.RECONCILIATION_REQUIRED);
      // Receipt sequence untouched by the aborted settlement.
      expect(h.db.receiptSequences.size).toBe(0);
    });

    it('single active order: a second order supersedes the first, history preserved; idempotency replay returns same order', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const { fee } = await createStructureAndAssign(h);
      const stu = studentUser('stu-1');
      const o1 = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id, idempotencyKey: 'key-1' });
      const replay = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id, idempotencyKey: 'key-1' });
      expect(replay.orderId).toBe(o1.orderId);
      const o2 = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id });
      expect(o2.orderId).not.toBe(o1.orderId);
      expect(h.db.paymentOrders.find((o: any) => o.orderId === o1.orderId).status).toBe('Expired');
      expect(h.db.paymentOrders.find((o: any) => o.orderId === o2.orderId).status).toBe('Created');
      expect(h.db.paymentTransactions).toHaveLength(2); // history preserved, never deleted
      expect(h.db.paymentTransactions[0].status).toBe(TransactionStatus.FAILED);
    });

    it('gateway order failure cleans up the INITIATED orphan transaction', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const { fee } = await createStructureAndAssign(h);
      process.env.RAZORPAY_KEY_ID = 'rzp_test_phase1';
      process.env.RAZORPAY_KEY_SECRET = 'phase1-live-secret';
      const originalFetch = global.fetch;
      global.fetch = jest.fn(async () => ({ ok: false, status: 502, json: async () => ({}) })) as any;
      try {
        await expect(h.ctrl.createRazorpayOrder(studentUser('stu-1'), { studentFeeRecordId: fee.id }))
          .rejects.toThrow(BadRequestException);
      } finally {
        global.fetch = originalFetch;
        delete process.env.RAZORPAY_KEY_ID;
        delete process.env.RAZORPAY_KEY_SECRET;
      }
      expect(h.db.paymentTransactions).toHaveLength(1);
      expect(h.db.paymentTransactions[0].status).toBe(TransactionStatus.FAILED);
      expect(h.db.paymentTransactions[0].reconciliationNote).toContain('Gateway order creation failed');
      expect(h.db.paymentOrders).toHaveLength(0);
    });
  });

  describe('B. Receipt integrity', () => {
    it('concurrent settlements allocate unique monotonic receipt numbers with zero collisions', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const N = 60;
      const scenarios: Array<{ fee: any; dto: any }> = [];
      for (let i = 0; i < N; i++) {
        const sf = await h.ctrl.createStructure(accountsUser, {
          name: `Concurrent Fee ${i}`, category: FeeCategory.SEMESTER_FEE,
          academicYearId: 'ay-1', courseId: 'crs-1', branchId: 'br-1', semesterId: 'sem-1',
          amountPaise: 10000 + i, dueDate: '2026-12-31', description: 'concurrency', autoAssign: false,
        });
        const fee = (await h.ctrl.assignFeeToStudents(accountsUser, { feeStructureId: sf.id, studentIds: ['stu-1'] })).records[0];
        const stu = studentUser('stu-1');
        const order = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id });
        const scan = await h.ctrl.dummyScanQr(stu, { orderId: order.orderId });
        scenarios.push({
          fee, dto: { razorpayOrderId: scan.razorpay_order_id, razorpayPaymentId: scan.razorpay_payment_id, razorpaySignature: scan.razorpay_signature },
        });
      }
      const results: any[] = await Promise.all(scenarios.map((s) => h.ctrl.verifyRazorpayPayment(studentUser('stu-1'), s.dto)));
      expect(results.every((r) => r.verified)).toBe(true);
      const numbers = h.db.receipts.map((r: any) => r.receiptNumber);
      expect(numbers).toHaveLength(N);
      expect(new Set(numbers).size).toBe(N); // zero collisions
      const year = new Date().getFullYear();
      const expected = new Set(Array.from({ length: N }, (_, i) => `RCP-${year}-${String(i + 1).padStart(6, '0')}`));
      expect(new Set(numbers)).toEqual(expected); // monotonic allocation 1..N
      expect(h.db.receiptSequences.get(year).lastNumber).toBe(N);
      // No reuse: next settlement continues from N+1.
      const sf = await h.ctrl.createStructure(accountsUser, {
        name: 'After Concurrency', category: FeeCategory.SEMESTER_FEE,
        academicYearId: 'ay-1', courseId: 'crs-1', branchId: 'br-1', semesterId: 'sem-1',
        amountPaise: 5000, dueDate: '2026-12-31', description: 'next', autoAssign: false,
      });
      const fee = (await h.ctrl.assignFeeToStudents(accountsUser, { feeStructureId: sf.id, studentIds: ['stu-1'] })).records[0];
      const stu = studentUser('stu-1');
      const order = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id });
      const scan = await h.ctrl.dummyScanQr(stu, { orderId: order.orderId });
      const nextTot: any = await h.ctrl.verifyRazorpayPayment(stu, {
        razorpayOrderId: scan.razorpay_order_id, razorpayPaymentId: scan.razorpay_payment_id, razorpaySignature: scan.razorpay_signature,
      });
      expect(nextTot.receiptNumber).toBe(`RCP-${year}-${String(N + 1).padStart(6, '0')}`);
    });
  });

  describe('C. DB-1 duplicate assignment protection', () => {
    it('sequential duplicate assignment is skipped (one record only)', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const structure = await h.ctrl.createStructure(accountsUser, {
        name: 'Dup Fee', category: FeeCategory.SEMESTER_FEE,
        academicYearId: 'ay-1', courseId: 'crs-1', branchId: 'br-1', semesterId: 'sem-1',
        amountPaise: 10000, dueDate: '2026-12-31', description: 'dup', autoAssign: false,
      });
      const first = await h.ctrl.assignFeeToStudents(accountsUser, { feeStructureId: structure.id, studentIds: ['stu-1'] });
      const second = await h.ctrl.assignFeeToStudents(accountsUser, { feeStructureId: structure.id, studentIds: ['stu-1'] });
      expect(first.assignedCount).toBe(1);
      expect(second.assignedCount).toBe(0);
      expect(h.db.studentFeeRecords).toHaveLength(1);
    });

    it('concurrent duplicate assignments collapse to a single record (P2002 backstop)', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const structure = await h.ctrl.createStructure(accountsUser, {
        name: 'Race Fee', category: FeeCategory.SEMESTER_FEE,
        academicYearId: 'ay-1', courseId: 'crs-1', branchId: 'br-1', semesterId: 'sem-1',
        amountPaise: 10000, dueDate: '2026-12-31', description: 'race', autoAssign: false,
      });
      const payload = { feeStructureId: structure.id, studentIds: ['stu-1'] };
      const [a, b] = await Promise.all([
        h.ctrl.assignFeeToStudents(accountsUser, payload),
        h.ctrl.assignFeeToStudents(accountsUser, payload),
      ]);
      expect(a.assignedCount + b.assignedCount).toBe(1);
      expect(h.db.studentFeeRecords).toHaveLength(1);
      // Direct duplicate against the constraint throws P2002, as PostgreSQL would.
      await expect(Promise.resolve().then(() => h.prisma.studentFeeRecord.create({
        data: {
          studentId: 'stu-1', feeStructureId: structure.id, feeName: structure.name, category: structure.category,
          academicYearId: 'ay-1', semesterId: 'sem-1', assignedPaise: 10000, outstandingPaise: 10000, dueDate: '2026-12-31',
        },
      }))).rejects.toMatchObject({ code: 'P2002' });
      expect(h.db.studentFeeRecords).toHaveLength(1); // existing record preserved
    });

    it('schema and migration carry the DB-1 unique backstop + DB-2 sequence table', () => {
      const schemaPath = join(__dirname, '..', '..', 'prisma', 'schema.prisma');
      const migrationPath = join(__dirname, '..', '..', 'prisma', 'migrations', '20261214120000_accounts_phase1_integrity', 'migration.sql');
      expect(existsSync(schemaPath)).toBe(true);
      expect(existsSync(migrationPath)).toBe(true);
      const schema = readFileSync(schemaPath, 'utf8');
      expect(schema).toContain('@@unique([studentId, feeStructureId, feeName])');
      expect(schema).toContain('model ReceiptSequence');
      const migration = readFileSync(migrationPath, 'utf8');
      expect(migration).toContain('StudentFeeRecord_studentId_feeStructureId_feeName_key');
      expect(migration).toContain('CREATE TABLE "ReceiptSequence"');
    });
  });

  describe('D. Eligibility synchronization & reconciliation', () => {
    it('adjustment triggers eligibility sync with updated outstanding', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      h.seedExam('stu-1');
      const { fee } = await createStructureAndAssign(h);
      expect(h.db.eligibilityRecords[0].outstandingFeePaise).toBe(250000);
      await h.ctrl.adjustStudentFee(accountsUser, fee.id, { assignedPaise: 150000, reason: 'Fee corrected after audit' });
      expect(h.db.eligibilityRecords[0].outstandingFeePaise).toBe(150000);
      expect(h.db.eligibilityRecords[0].feeCleared).toBe(false);
      // Below-paid guard (F-05): cannot adjust below paid amount.
      await expect(h.ctrl.adjustStudentFee(accountsUser, fee.id, { assignedPaise: 1, reason: 'x' }))
        .rejects.toThrow(BadRequestException);
    });

    it('reconciliation requires structured gateway reference, refuses amount mismatch, then settles + syncs eligibility', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      h.seedExam('stu-1');
      const { fee } = await createStructureAndAssign(h, { category: FeeCategory.EXAMINATION_FEE, feeName: 'Midterm Exam Fee' });
      const stu = studentUser('stu-1');
      const order = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id });
      const scan = await h.ctrl.dummyScanQr(stu, { orderId: order.orderId });
      // Force a reconciliation-needed state by adjusting outstanding away from order amount.
      await h.ctrl.adjustStudentFee(accountsUser, fee.id, { assignedPaise: 100000, reason: 'Temporary correction for recon test' });
      await expect(h.ctrl.verifyRazorpayPayment(stu, {
        razorpayOrderId: scan.razorpay_order_id, razorpayPaymentId: scan.razorpay_payment_id, razorpaySignature: scan.razorpay_signature,
      })).rejects.toThrow(BadRequestException);
      expect(h.db.paymentTransactions[0].status).toBe(TransactionStatus.RECONCILIATION_REQUIRED);
      const txId = h.db.paymentTransactions[0].id;

      // RECONCILED without structured reference: BadRequest, no settlement.
      await expect(h.ctrl.resolveReconciliation(accountsUser, txId, {
        resolution: TransactionStatus.RECONCILED, reason: 'Verified against bank settlement file',
      })).rejects.toThrow(BadRequestException);
      expect(h.db.receipts).toHaveLength(0);

      // With reference but amount still mismatched: stays RECONCILIATION_REQUIRED, reference recorded.
      const refused: any = await h.ctrl.resolveReconciliation(accountsUser, txId, {
        resolution: TransactionStatus.RECONCILED, reason: 'Verified against bank settlement file', gatewayReference: 'GW-REF-2026-001',
      });
      expect(refused.status).toBe(TransactionStatus.RECONCILIATION_REQUIRED);
      expect(h.db.paymentTransactions[0].reconciliationNote).toContain('GW-REF-2026-001');
      expect(h.db.receipts).toHaveLength(0);

      // Restore outstanding to the gateway-confirmed amount, then reconcile settles.
      await h.ctrl.adjustStudentFee(accountsUser, fee.id, { assignedPaise: 250000, reason: 'Restored original fee total' });
      const settled: any = await h.ctrl.resolveReconciliation(accountsUser, txId, {
        resolution: TransactionStatus.RECONCILED, reason: 'Verified against bank settlement file', gatewayReference: 'GW-REF-2026-001',
      });
      expect(settled.status).toBe(TransactionStatus.RECONCILED);
      expect(h.db.receipts).toHaveLength(1);
      expect(h.db.studentFeeRecords[0].status).toBe(FeeDueStatus.PAID);
      // Eligibility sync fired on reconciliation.
      expect(h.db.eligibilityRecords[0].feeCleared).toBe(true);
      const reconAudit = h.db.auditLogs.find((a: any) => a.action === 'RECONCILE_PAYMENT' && a.newValue?.includes('GW-REF-2026-001'));
      expect(reconAudit).toBeTruthy();
      expect(reconAudit.oldValue).toBeTruthy();

      // Settled transactions are immutable to further reconciliation.
      await expect(h.ctrl.resolveReconciliation(accountsUser, txId, {
        resolution: TransactionStatus.FAILED, reason: 'Trying to re-resolve settled',
      })).rejects.toThrow(ConflictException);
    });

    it('FAILED/INITIATED transactions cannot be manually marked RECONCILED', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const { fee } = await createStructureAndAssign(h);
      const initiated: any = await h.ctrl.initiatePayment(studentUser('stu-1'), { studentFeeRecordId: fee.id });
      await expect(h.ctrl.resolveReconciliation(accountsUser, initiated.id, {
        resolution: TransactionStatus.RECONCILED, reason: 'Verified against bank settlement file', gatewayReference: 'GW-REF-X',
      })).rejects.toThrow(BadRequestException);
    });

    it('refund reverses condonation activation and dispatches notification', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      const structure = await h.ctrl.createStructure(accountsUser, {
        name: 'Condonation Fee', category: FeeCategory.CONDONATION_FEE,
        academicYearId: 'ay-1', courseId: 'crs-1', branchId: 'br-1', semesterId: 'sem-1',
        amountPaise: 50000, dueDate: '2026-12-31', description: 'condonation', autoAssign: false,
      });
      const fee = (await h.ctrl.assignFeeToStudents(accountsUser, { feeStructureId: structure.id, studentIds: ['stu-1'] })).records[0];
      const stu = studentUser('stu-1');
      const order = await h.ctrl.createRazorpayOrder(stu, { studentFeeRecordId: fee.id });
      const scan = await h.ctrl.dummyScanQr(stu, { orderId: order.orderId });
      await h.ctrl.verifyRazorpayPayment(stu, {
        razorpayOrderId: scan.razorpay_order_id, razorpayPaymentId: scan.razorpay_payment_id, razorpaySignature: scan.razorpay_signature,
      });
      // Condonation activation seeded as settle() would have left it.
      h.db.eligibilityRecords.push({
        id: 'elig-cond', examId: 'exam-1', studentId: 'stu-1', subjectId: 'sub-1',
        condonationStatus: CondonationStatus.APPROVED_AND_PAID, approvedBy: 'exam-controller',
        feeCleared: true, status: EligibilityStatus.APPROVED_OVERRIDE, reasonCode: 'CONDONATION_PAID_AND_APPROVED',
      });
      const dispatchedBefore = h.dispatcher.dispatch.mock.calls.length;
      const refunded: any = await h.ctrl.refundRazorpayPayment(accountsUser, { orderId: order.orderId, reason: 'Duplicate collection refunded' });
      expect(refunded.status).toBe('Refunded');
      expect(h.db.studentFeeRecords[0].outstandingPaise).toBe(50000);
      const elig = h.db.eligibilityRecords.find((r: any) => r.id === 'elig-cond');
      expect(elig.condonationStatus).toBe(CondonationStatus.REQUESTED);
      expect(elig.feeCleared).toBe(false);
      expect(h.dispatcher.dispatch.mock.calls.length).toBeGreaterThan(dispatchedBefore);
      const actions = h.db.auditLogs.map((a: any) => a.action);
      expect(actions).toContain('REFUND_ISSUED');
    });
  });

  describe('E. Cross-student isolation & RBAC', () => {
    it('cross-student access returns 404 for order, scan, receipt and fee initiation', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      h.seedStudent('stu-2');
      const { fee } = await createStructureAndAssign(h);
      const owner = studentUser('stu-1');
      const intruder = studentUser('stu-2');
      const order = await h.ctrl.createRazorpayOrder(owner, { studentFeeRecordId: fee.id });
      const scan = await h.ctrl.dummyScanQr(owner, { orderId: order.orderId });
      await h.ctrl.verifyRazorpayPayment(owner, {
        razorpayOrderId: scan.razorpay_order_id, razorpayPaymentId: scan.razorpay_payment_id, razorpaySignature: scan.razorpay_signature,
      });
      const receiptId = h.db.receipts[0].id;

      await expect(h.ctrl.getReceipt(intruder, receiptId)).rejects.toThrow(NotFoundException);
      await expect(h.ctrl.dummyScanQr(intruder, { orderId: order.orderId })).rejects.toThrow(NotFoundException);
      await expect(h.ctrl.verifyRazorpayPayment(intruder, {
        razorpayOrderId: order.orderId, razorpayPaymentId: 'pay_x', razorpaySignature: 'x',
      })).rejects.toThrow(NotFoundException);
      await expect(h.ctrl.createRazorpayOrder(intruder, { studentFeeRecordId: fee.id })).rejects.toThrow(NotFoundException);
      await expect(h.ctrl.initiatePayment(intruder, { studentFeeRecordId: fee.id })).rejects.toThrow(NotFoundException);

      // Owner-scoped reads return only the caller's own records.
      const mine: any = await h.ctrl.myFees(owner);
      expect(mine.dues.every((d: any) => d.studentId === 'stu-1')).toBe(true);
      const theirs: any = await h.ctrl.myFees(intruder);
      expect(theirs.dues).toHaveLength(0);
      expect(theirs.receipts).toHaveLength(0);
    });

    it('idempotency key of another student returns 404 (not confirmed)', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      h.seedStudent('stu-2');
      const { fee } = await createStructureAndAssign(h);
      await h.ctrl.initiatePayment(studentUser('stu-1'), { studentFeeRecordId: fee.id, idempotencyKey: 'shared-key' });
      await expect(h.ctrl.initiatePayment(studentUser('stu-2'), { studentFeeRecordId: fee.id, idempotencyKey: 'shared-key' }))
        .rejects.toThrow(NotFoundException);
    });

    it('RBAC matrix: ACCOUNTS-only money movement, shared reads, STUDENT-only payment', () => {
      const reflector = new Reflector();
      const rolesOf = (fn: any) => reflector.get<UserRole[]>(ROLES_KEY, fn);
      expect(rolesOf(FeesController.prototype.createStructure)).toEqual([UserRole.ACCOUNTS]);
      expect(rolesOf(FeesController.prototype.assignFeeToStudents)).toEqual([UserRole.ACCOUNTS]);
      expect(rolesOf(FeesController.prototype.refundRazorpayPayment)).toEqual([UserRole.ACCOUNTS]);
      expect(rolesOf(FeesController.prototype.resolveReconciliation)).toEqual([UserRole.ACCOUNTS]);
      expect(rolesOf(FeesController.prototype.adjustStudentFee)).toEqual([UserRole.ACCOUNTS, UserRole.SUPER_ADMIN]);
      expect(rolesOf(FeesController.prototype.listStudentFees)).toEqual([UserRole.ACCOUNTS, UserRole.SUPER_ADMIN]);
      expect(rolesOf(FeesController.prototype.listTransactions)).toEqual([UserRole.ACCOUNTS, UserRole.SUPER_ADMIN]);
      expect(rolesOf(FeesController.prototype.listRazorpayOrders)).toEqual([UserRole.ACCOUNTS, UserRole.SUPER_ADMIN]);
      expect(rolesOf(FeesController.prototype.listReceipts)).toEqual([UserRole.ACCOUNTS, UserRole.SUPER_ADMIN]);
      expect(rolesOf(FeesController.prototype.createRazorpayOrder)).toEqual([UserRole.STUDENT]);
      expect(rolesOf(FeesController.prototype.verifyRazorpayPayment)).toEqual([UserRole.STUDENT]);
      expect(rolesOf(FeesController.prototype.myFees)).toEqual([UserRole.STUDENT]);

      const guard = new RolesGuard(new Reflector());
      const ctx = (handler: any, role: UserRole): ExecutionContext =>
        ({
          getHandler: () => handler,
          getClass: () => FeesController,
          switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role, name: 'T', permissions: [] } }) }),
        }) as unknown as ExecutionContext;
      // Segregation of duties: SUPER_ADMIN may oversee/adjust but may not move money alone.
      expect(() => guard.canActivate(ctx(FeesController.prototype.createStructure, UserRole.SUPER_ADMIN))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(ctx(FeesController.prototype.refundRazorpayPayment, UserRole.SUPER_ADMIN))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(ctx(FeesController.prototype.resolveReconciliation, UserRole.SUPER_ADMIN))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(ctx(FeesController.prototype.assignFeeToStudents, UserRole.STUDENT))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(ctx(FeesController.prototype.adjustStudentFee, UserRole.STUDENT))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(ctx(FeesController.prototype.adjustStudentFee, UserRole.EXAMINATION))).toThrow(ForbiddenException);
      expect(guard.canActivate(ctx(FeesController.prototype.adjustStudentFee, UserRole.SUPER_ADMIN))).toBe(true);
      expect(guard.canActivate(ctx(FeesController.prototype.resolveReconciliation, UserRole.ACCOUNTS))).toBe(true);
    });
  });

  describe('F. MR-P2-01 pagination & filtering', () => {
    async function seedFeeRecords(h: any, count = 30) {
      for (let i = 0; i < count; i++) {
        const studentId = `stu-p${i}`;
        h.seedStudent(studentId);
        const rec = await h.prisma.studentFeeRecord.create({
          data: {
            studentId, feeStructureId: `fs-${i % 3}`,
            feeName: i < 10 ? 'Semester Tuition Fee' : 'Examination Fee',
            category: i < 20 ? FeeCategory.SEMESTER_FEE : FeeCategory.EXAMINATION_FEE,
            academicYearId: 'ay-1', semesterId: 'sem-1',
            assignedPaise: 10000, outstandingPaise: i < 15 ? 0 : 10000,
            status: i < 15 ? FeeDueStatus.PAID : FeeDueStatus.UNPAID,
            dueDate: '2026-12-31',
          },
        });
        rec.createdAt = i < 15 ? new Date('2026-01-15T00:00:00Z') : new Date('2026-06-15T00:00:00Z');
      }
    }

    it('student-fees: bare-array compatibility without pagination params', async () => {
      const h = makeHarness();
      await seedFeeRecords(h);
      const bare: any = await h.ctrl.listStudentFees();
      expect(Array.isArray(bare)).toBe(true);
      expect(bare).toHaveLength(30);
      const barePaid: any = await h.ctrl.listStudentFees(FeeDueStatus.PAID);
      expect(Array.isArray(barePaid)).toBe(true);
      expect(barePaid).toHaveLength(15);
    });

    it('student-fees: paginated shape, totals, boundaries and clamps', async () => {
      const h = makeHarness();
      await seedFeeRecords(h);
      const p2: any = await h.ctrl.listStudentFees(undefined, '2', '10');
      expect(p2).toMatchObject({ total: 30, page: 2, size: 10, totalPages: 3 });
      expect(p2.data).toHaveLength(10);
      const p4: any = await h.ctrl.listStudentFees(undefined, '4', '10');
      expect(p4.data).toHaveLength(0);
      expect(p4).toMatchObject({ total: 30, totalPages: 3 });
      const clamped: any = await h.ctrl.listStudentFees(undefined, '0', '500');
      expect(clamped).toMatchObject({ page: 1, size: 100, total: 30 });
      expect(clamped.data).toHaveLength(30);
    });

    it('student-fees: status/category/search/date filters and invalid params', async () => {
      const h = makeHarness();
      await seedFeeRecords(h);
      const byStatus: any = await h.ctrl.listStudentFees(FeeDueStatus.PAID, '1', '10');
      expect(byStatus.total).toBe(15);
      const byCategory: any = await h.ctrl.listStudentFees(undefined, '1', '10', undefined, FeeCategory.EXAMINATION_FEE);
      expect(byCategory.total).toBe(10);
      const byFeeName: any = await h.ctrl.listStudentFees(undefined, '1', '10', 'Tuition');
      expect(byFeeName.total).toBe(10);
      const byRoll: any = await h.ctrl.listStudentFees(undefined, '1', '25', 'ROLL-stu-p2');
      expect(byRoll.total).toBe(11); // stu-p2 plus stu-p20..p29
      const byDate: any = await h.ctrl.listStudentFees(undefined, '1', '25', undefined, undefined, '2026-06-01', '2026-06-30');
      expect(byDate.total).toBe(15);
      await expect(h.ctrl.listStudentFees('BOGUS' as any, '1', '10')).rejects.toThrow(BadRequestException);
      await expect(h.ctrl.listStudentFees(undefined, '1', '10', undefined, 'BOGUS')).rejects.toThrow(BadRequestException);
      await expect(h.ctrl.listStudentFees(undefined, '1', '10', undefined, undefined, 'not-a-date')).rejects.toThrow(BadRequestException);
    });

    it('transactions/orders/receipts/structures: paginated shapes with filters, bare arrays preserved', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      for (let i = 0; i < 12; i++) {
        await h.prisma.paymentTransaction.create({
          data: {
            studentFeeRecordId: 'sfr-x', studentId: 'stu-1', gatewayTxId: `GW-${i}`,
            amountPaise: 1000, status: i < 4 ? TransactionStatus.SUCCESSFUL : TransactionStatus.FAILED,
            initiatedAt: new Date('2026-06-10T00:00:00Z'),
          },
        });
      }
      const txBare: any = await h.ctrl.listTransactions();
      expect(Array.isArray(txBare)).toBe(true);
      expect(txBare).toHaveLength(12);
      const txPage: any = await h.ctrl.listTransactions(undefined, '2', '5');
      expect(txPage).toMatchObject({ total: 12, page: 2, size: 5, totalPages: 3 });
      expect(txPage.data).toHaveLength(5);
      const txSearch: any = await h.ctrl.listTransactions(undefined, '1', '25', 'GW-1');
      expect(txSearch.total).toBe(3); // GW-1, GW-10, GW-11

      for (let i = 0; i < 7; i++) {
        await h.prisma.paymentOrder.create({
          data: {
            orderId: `order_${i}`, transactionId: `ptx-o${i}`, studentId: 'stu-1',
            studentFeeRecordId: 'sfr-x', amountPaise: 2000, currency: 'INR', mode: 'dummy',
            status: i % 2 ? 'Paid' : 'Created', createdAt: new Date('2026-06-10T00:00:00Z'),
          },
        });
      }
      const orderPage: any = await h.ctrl.listRazorpayOrders(undefined, '2', '3');
      expect(orderPage).toMatchObject({ total: 7, page: 2, size: 3, totalPages: 3 });
      expect(orderPage.data).toHaveLength(3);
      const orderSearch: any = await h.ctrl.listRazorpayOrders(undefined, '1', '10', 'order_3');
      expect(orderSearch.total).toBe(1);

      for (let i = 0; i < 6; i++) {
        await h.prisma.receipt.create({
          data: {
            receiptNumber: `RCP-2026-00000${i + 1}`, transactionId: `ptx-r${i}`, studentId: 'stu-1',
            feeName: 'Semester Fee', category: i < 3 ? FeeCategory.SEMESTER_FEE : FeeCategory.EXAMINATION_FEE,
            amountPaise: 3000, documentUri: `receipts/stu-1/RCP-2026-00000${i + 1}.pdf`,
            issuedAt: new Date('2026-06-10T00:00:00Z'),
          },
        });
      }
      const receiptBare: any = await h.ctrl.listReceipts();
      expect(Array.isArray(receiptBare)).toBe(true);
      const receiptPage: any = await h.ctrl.listReceipts('1', '4');
      expect(receiptPage).toMatchObject({ total: 6, page: 1, size: 4, totalPages: 2 });
      expect(receiptPage.data).toHaveLength(4);
      expect(receiptPage.data[0].signedUrl).toBeTruthy();
      const receiptCat: any = await h.ctrl.listReceipts('1', '10', undefined, FeeCategory.EXAMINATION_FEE);
      expect(receiptCat.total).toBe(3);

      for (let i = 0; i < 5; i++) {
        await h.prisma.feeStructure.create({
          data: {
            name: `Structure ${i}`, category: i < 2 ? FeeCategory.SEMESTER_FEE : FeeCategory.EXAMINATION_FEE,
            academicYearId: 'ay-1', courseId: 'crs-1', branchId: 'br-1', semesterId: 'sem-1',
            amountPaise: 1000, dueDate: '2026-12-31', description: 'pagination test', version: 'v1.0',
          },
        });
      }
      const structureBare: any = await h.ctrl.listStructures();
      expect(Array.isArray(structureBare)).toBe(true);
      const structurePage: any = await h.ctrl.listStructures('1', '2', undefined, FeeCategory.EXAMINATION_FEE);
      expect(structurePage).toMatchObject({ total: 3, page: 1, size: 2, totalPages: 2 });
      expect(structurePage.data).toHaveLength(2);
    });

    it('audit-logs: bare take-100 path preserved; paginated path keeps Accounts scope', async () => {
      const h = makeHarness();
      for (let i = 0; i < 30; i++) {
        h.db.auditLogs.push({
          id: `aud-a${i}`, actorName: i < 3 ? 'AdminUser' : 'Officer', action: 'TEST_ACTION',
          module: 'Accounts', details: 'detail', role: 'ACCOUNTS', timestamp: new Date('2026-06-10T00:00:00Z'),
        });
      }
      for (let i = 0; i < 5; i++) {
        h.db.auditLogs.push({
          id: `aud-b${i}`, actorName: 'AdminUser', action: 'ADMIN_ACTION',
          module: 'Admin', details: 'detail', role: 'SUPER_ADMIN', timestamp: new Date('2026-06-10T00:00:00Z'),
        });
      }
      const adminCtrl = new AdminController(h.prisma as any, { log: jest.fn() } as any);
      const bare: any = await adminCtrl.auditLogs(accountsUser);
      expect(Array.isArray(bare)).toBe(true);
      expect(bare.every((r: any) => r.module === 'Accounts')).toBe(true);
      expect(bare).toHaveLength(30);
      const page2: any = await adminCtrl.auditLogs(accountsUser, undefined, '2', '10');
      expect(page2).toMatchObject({ total: 30, page: 2, size: 10, totalPages: 3 });
      expect(page2.data).toHaveLength(10);
      expect(page2.data.every((r: any) => r.module === 'Accounts')).toBe(true);
      // Scope cannot be widened by filters: searching an Admin-module actor stays inside Accounts rows.
      const searched: any = await adminCtrl.auditLogs(accountsUser, 'Admin', '1', '10', 'AdminUser');
      expect(searched.total).toBe(3);
      expect(searched.data.every((r: any) => r.module === 'Accounts')).toBe(true);
      const superAdmin: any = { ...accountsUser, role: UserRole.SUPER_ADMIN };
      const adminPage: any = await adminCtrl.auditLogs(superAdmin, 'Admin', '1', '10');
      expect(adminPage.total).toBe(5);
    });
  });

  describe('Offline counter payments & fee structure lifecycle (Accounts #1 & #2)', () => {
    it('records partial and full offline counter payments with official receipts and unlocks exam registration only on full clearance', async () => {
      const h = makeHarness();
      h.seedStudent('stu-1');
      h.seedExam('stu-1');
      const { fee } = await createStructureAndAssign(h, {
        category: FeeCategory.EXAMINATION_FEE,
        feeName: 'Midterm Exam Fee',
        amountPaise: 250000,
      });

      // Missing reference for non-CASH mode is rejected
      await expect(
        h.ctrl.recordOfflinePayment(accountsUser, fee.id, {
          paymentMode: 'DD',
          amountPaise: 100000,
        }),
      ).rejects.toThrow(BadRequestException);

      // Partial CASH installment keeps exam registration locked until full payment
      const part1: any = await h.ctrl.recordOfflinePayment(accountsUser, fee.id, {
        paymentMode: 'CASH',
        amountPaise: 100000,
        remarks: 'Counter installment 1',
      });
      expect(part1.studentFeeRecord.status).toBe(FeeDueStatus.PARTIAL);
      expect(part1.studentFeeRecord.outstandingPaise).toBe(150000);
      expect(part1.receipt.receiptNumber).toMatch(/^RCP-\d{4}-/);
      expect(h.db.examRegistrations[0].feePaid).toBe(false);

      // Final DD settlement clears remaining balance, unlocks ExamRegistration, and stores PDF artifact
      const part2: any = await h.ctrl.recordOfflinePayment(accountsUser, fee.id, {
        paymentMode: 'DD',
        referenceNumber: 'DD-904512',
        paymentDate: '2026-12-15',
      });
      expect(part2.studentFeeRecord.status).toBe(FeeDueStatus.PAID);
      expect(part2.studentFeeRecord.outstandingPaise).toBe(0);
      expect(part2.transaction.gatewayTxId).toMatch(/^OFFLINE-DD-/);
      expect(part2.receipt.receiptNumber).not.toBe(part1.receipt.receiptNumber);
      expect(h.db.examRegistrations[0].feePaid).toBe(true);
      expect(h.storage.putObject).toHaveBeenCalledTimes(2);

      // Re-paying already cleared fee is rejected
      await expect(
        h.ctrl.recordOfflinePayment(accountsUser, fee.id, { paymentMode: 'CASH' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('guards assigned fee structures from amount edits or deletion while permitting archiving and editing unused structures', async () => {
      const h = makeHarness();
      const unused = await h.ctrl.createStructure(accountsUser, {
        name: 'Draft Lab Fee',
        category: FeeCategory.SEMESTER_FEE,
        academicYearId: 'ay-1',
        courseId: 'crs-1',
        branchId: 'br-1',
        semesterId: 'sem-1',
        amountPaise: 100000,
        dueDate: '2026-12-20',
        description: 'draft',
      });

      // Unused structure can edit amount & name freely
      const updatedUnused: any = await h.ctrl.updateStructure(accountsUser, unused.id, {
        name: 'Updated Lab Fee',
        amountPaise: 120000,
      });
      expect(updatedUnused.name).toBe('Updated Lab Fee');
      expect(updatedUnused.amountPaise).toBe(120000);

      // Unused structure can be deleted
      const deleted = await h.ctrl.deleteStructure(accountsUser, unused.id);
      expect(deleted).toEqual({ deleted: true, id: unused.id });

      // Assigned structure blocks amount edits & deletion with ConflictException
      const { structure } = await createStructureAndAssign(h, { amountPaise: 500000 });
      await expect(
        h.ctrl.updateStructure(accountsUser, structure.id, { amountPaise: 600000 }),
      ).rejects.toThrow(ConflictException);
      await expect(h.ctrl.deleteStructure(accountsUser, structure.id)).rejects.toThrow(ConflictException);

      // Name/dueDate/Archive transitions still work cleanly
      const archived: any = await h.ctrl.updateStructure(accountsUser, structure.id, {
        name: 'Semester Fee (Archived)',
        status: 'Archived',
      });
      expect(archived.status).toBe('Archived');

      // Archived structures cannot be assigned
      await expect(
        h.ctrl.assignFeeToStudents(accountsUser, { feeStructureId: structure.id, studentIds: ['stu-2'] }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
