import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  CondonationStatus,
  EligibilityStatus,
  ExamRegistrationStatus,
  FeeCategory,
  FeeDueStatus,
  NotificationType,
  Prisma,
  TransactionStatus,
  UserRole,
} from '@prisma/client';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { AuthUser, CurrentUser, Public, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { buildPdfDocument, formatPaise } from '../common/pdf.util';
import { StorageService } from '../common/storage.module';
import { getOrLoadSharedCache } from '../common/ttl-cache';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';
import { syncActiveExamEligibilityForScope } from '../examinations/eligibility-sync.util';

class CreateFeeStructureDto {
  @IsString() name!: string;
  @IsEnum(FeeCategory) category!: FeeCategory;
  @IsString() academicYearId!: string;
  @IsString() courseId!: string;
  @IsString() branchId!: string;
  @IsString() semesterId!: string;
  @IsInt() @Min(1) amountPaise!: number;
  @IsString() dueDate!: string;
  @IsString() description!: string;
  @IsOptional() @IsBoolean() autoAssign?: boolean;
}

class InitiatePaymentDto {
  @IsString() studentFeeRecordId!: string;
  @IsOptional() @IsString() idempotencyKey?: string;
}

class PaymentWebhookDto {
  @IsString() gatewayTxId!: string;
  @IsString() gatewayEventId!: string;
  @IsEnum(TransactionStatus) outcome!: TransactionStatus;
  @IsInt() amountPaise!: number;
}

class AssignStudentFeeDto {
  @IsString() feeStructureId!: string;
  @IsArray() @IsString({ each: true }) studentIds!: string[];
  @IsOptional() @IsString() dueDate?: string;
}

class AdjustStudentFeeDto {
  @IsOptional() @IsInt() @Min(0) assignedPaise?: number;
  @IsOptional() @IsString() dueDate?: string;
  @IsString() reason!: string;
}

class ResolveReconDto {
  @IsEnum(TransactionStatus) resolution!: TransactionStatus;
  @IsString() reason!: string;
}

class RazorpayScanDto {
  @IsString() orderId!: string;
}

class RazorpayVerifyDto {
  @IsString() razorpayOrderId!: string;
  @IsString() razorpayPaymentId!: string;
  @IsString() razorpaySignature!: string;
}

class RazorpayRefundDto {
  @IsString() orderId!: string;
  @IsOptional() @IsInt() @Min(1) amountPaise?: number;
  @IsOptional() @IsString() reason?: string;
}

@ApiTags('Fees & Accounts')
@ApiBearerAuth()
@Controller()
export class FeesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly dispatcher: NotificationDispatchService
  ) {}

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fee-structures')
  listStructures() {
    return getOrLoadSharedCache('fees:structures', 180_000, () =>
      this.prisma.feeStructure.findMany({ orderBy: { createdAt: 'desc' } }),
    );
  }

  @Roles(UserRole.ACCOUNTS)
  @Post('fee-structures')
  async createStructure(@CurrentUser() user: AuthUser, @Body() dto: CreateFeeStructureDto) {
    const count = await this.prisma.feeStructure.count();
    const created = await this.prisma.$transaction(async (tx) => {
      const fs = await tx.feeStructure.create({
        data: {
          name: dto.name,
          category: dto.category,
          academicYearId: dto.academicYearId,
          courseId: dto.courseId,
          branchId: dto.branchId,
          semesterId: dto.semesterId,
          amountPaise: dto.amountPaise,
          dueDate: dto.dueDate,
          description: dto.description,
          version: `v${count + 1}.0`,
        },
      });
      if (dto.autoAssign) {
        const students = await tx.student.findMany({
          where: { status: 'ACTIVE', branchId: dto.branchId, semesterId: dto.semesterId },
        });
        if (students.length > 0) {
          const existingRows = await tx.studentFeeRecord.findMany({
            where: {
              studentId: { in: students.map((s) => s.id) },
              category: fs.category,
              semesterId: fs.semesterId,
              feeName: fs.name,
            },
            select: { studentId: true },
          });
          const existingSet = new Set(existingRows.map((r) => r.studentId));
          const toCreate = students.filter((st) => !existingSet.has(st.id));
          if (toCreate.length > 0) {
            await tx.studentFeeRecord.createMany({
              data: toCreate.map((st) => ({
                studentId: st.id,
                feeStructureId: fs.id,
                feeName: fs.name,
                category: fs.category,
                academicYearId: fs.academicYearId,
                semesterId: fs.semesterId,
                assignedPaise: fs.amountPaise,
                outstandingPaise: fs.amountPaise,
                dueDate: fs.dueDate,
              })),
            });
          }
        }
      }
      return fs;
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'CREATE_FEE_STRUCTURE',
      module: 'Accounts',
      entityId: created.id,
      details: `${created.name} (${created.amountPaise} paise)`,
    });
    return created;
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('student-fees')
  listStudentFees(@Query('status') status?: FeeDueStatus) {
    if (status !== undefined && !Object.values(FeeDueStatus).includes(status)) {
      throw new BadRequestException(`Invalid fee status filter: ${status}`);
    }
    return this.prisma.studentFeeRecord.findMany({
      where: { ...(status ? { status } : {}) },
      include: { student: { select: { rollNumber: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.ACCOUNTS)
  @Post('student-fees')
  async assignFeeToStudents(@CurrentUser() user: AuthUser, @Body() dto: AssignStudentFeeDto) {
    const fs = await this.prisma.feeStructure.findUnique({ where: { id: dto.feeStructureId } });
    if (!fs) throw new NotFoundException('Fee structure not found');
    const uniqueStudentIds = Array.from(new Set(dto.studentIds.filter(Boolean)));
    if (uniqueStudentIds.length === 0) throw new BadRequestException('Select at least one student');

    const created: Array<Record<string, any>> = [];
    await this.prisma.$transaction(async (tx) => {
      for (const studentId of uniqueStudentIds) {
        const existing = await tx.studentFeeRecord.findFirst({
          where: { studentId, feeStructureId: fs.id },
        });
        if (existing) continue;
        const row = await tx.studentFeeRecord.create({
          data: {
            studentId,
            feeStructureId: fs.id,
            feeName: fs.name,
            category: fs.category,
            academicYearId: fs.academicYearId,
            semesterId: fs.semesterId,
            assignedPaise: fs.amountPaise,
            outstandingPaise: fs.amountPaise,
            dueDate: dto.dueDate ?? fs.dueDate,
          },
        });
        created.push(row);
      }
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ASSIGN_STUDENT_FEES',
      module: 'Accounts',
      entityId: fs.id,
      details: `Assigned ${fs.name} to ${created.length} student(s)`,
    });
    return { assignedCount: created.length, records: created };
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Post('student-fees/:id/adjust')
  async adjustStudentFee(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: AdjustStudentFeeDto) {
    const fee = await this.prisma.studentFeeRecord.findUnique({ where: { id } });
    if (!fee) throw new NotFoundException('Student fee record not found');
    const nextAssigned = dto.assignedPaise ?? fee.assignedPaise;
    const nextOutstanding = Math.max(0, nextAssigned - fee.paidPaise);
    const nextStatus =
      nextOutstanding <= 0 ? FeeDueStatus.PAID : fee.paidPaise > 0 ? FeeDueStatus.PARTIAL : FeeDueStatus.UNPAID;

    const updated = await this.prisma.$transaction(async (tx) => {
      const rec = await tx.studentFeeRecord.update({
        where: { id },
        data: {
          assignedPaise: nextAssigned,
          outstandingPaise: nextOutstanding,
          status: nextStatus,
          ...(dto.dueDate ? { dueDate: dto.dueDate } : {}),
        },
      });
      if (nextStatus === FeeDueStatus.PAID && fee.category === FeeCategory.EXAMINATION_FEE) {
        await tx.examRegistration.updateMany({
          where: { studentId: fee.studentId, feePaid: false },
          data: { feePaid: true, status: ExamRegistrationStatus.CONFIRMED },
        });
      }
      return rec;
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'ADJUST_STUDENT_FEE',
      module: 'Accounts',
      entityId: id,
      details: `${fee.feeName} adjusted to ${nextAssigned} paise (outstanding ${nextOutstanding}): ${dto.reason}`,
    });
    return updated;
  }

  @Roles(UserRole.STUDENT)
  @Get('fees/me')
  async myFees(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const [dues, transactions, rawReceipts, orders] = await Promise.all([
      this.prisma.studentFeeRecord.findMany({ where: { studentId: user.studentId }, orderBy: { createdAt: 'desc' } }),
      this.prisma.paymentTransaction.findMany({ where: { studentId: user.studentId }, orderBy: { initiatedAt: 'desc' } }),
      this.prisma.receipt.findMany({ where: { studentId: user.studentId }, orderBy: { issuedAt: 'desc' } }),
      this.prisma.paymentOrder.findMany({ where: { studentId: user.studentId }, orderBy: { createdAt: 'desc' } }),
    ]);
    const receipts = await Promise.all(
      rawReceipts.map(async (r) => ({
        ...r,
        signedUrl: r.documentUri ? await this.storage.getSignedUrl(r.documentUri) : null,
      }))
    );
    return { dues, transactions, receipts, orders };
  }

  @Roles(UserRole.STUDENT)
  @Get('receipts/me')
  async myReceipts(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const receipts = await this.prisma.receipt.findMany({
      where: { studentId: user.studentId },
      include: { transaction: true },
      orderBy: { issuedAt: 'desc' },
    });
    return Promise.all(
      receipts.map(async (r) => ({
        ...r,
        signedUrl: r.documentUri ? await this.storage.getSignedUrl(r.documentUri) : null,
      }))
    );
  }

  @Roles(UserRole.STUDENT)
  @Post('fees/payments/initiate')
  async initiatePayment(@CurrentUser() user: AuthUser, @Body() dto: InitiatePaymentDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    if (dto.idempotencyKey) {
      const existing = await this.prisma.paymentTransaction.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (existing) return existing;
    }
    const fee = await this.prisma.studentFeeRecord.findUnique({ where: { id: dto.studentFeeRecordId } });
    if (!fee || fee.studentId !== user.studentId) throw new NotFoundException('Fee record not found');
    if (fee.outstandingPaise <= 0) throw new BadRequestException('Fee already cleared');

    const gatewayTxId = `GW-PAY-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`;
    return this.prisma.paymentTransaction.create({
      data: {
        studentFeeRecordId: fee.id,
        studentId: user.studentId,
        gatewayTxId,
        idempotencyKey: dto.idempotencyKey,
        amountPaise: fee.outstandingPaise,
        status: TransactionStatus.INITIATED,
      },
    });
  }

  private readonly DUMMY_RZP_KEY_ID = 'rzp_test_dummy_scanner';
  private readonly DUMMY_RZP_SECRET = 'dummy_scanner_secret_ashoka_cms';

  private razorpayKeys(): { keyId: string; keySecret: string } | null {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (keyId && keySecret) return { keyId, keySecret };
    return null;
  }

  private isSandboxModeEnabled(): boolean {
    return process.env.NODE_ENV !== 'production' && !this.razorpayKeys();
  }

  private razorpaySecretForMode(mode: string): string {
    const keys = this.razorpayKeys();
    if (keys) return keys.keySecret;
    if (mode === 'dummy' && process.env.NODE_ENV !== 'production') {
      return this.DUMMY_RZP_SECRET;
    }
    throw new ServiceUnavailableException('Razorpay payment verification key is not configured');
  }

  private razorpaySignature(orderId: string, paymentId: string, mode = 'live'): string {
    return createHmac('sha256', this.razorpaySecretForMode(mode)).update(`${orderId}|${paymentId}`).digest('hex');
  }

  /**
   * Creates a Razorpay-style payment order for an outstanding fee record.
   * Live mode (RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET set) calls the Razorpay Orders API;
   * otherwise a dummy order is generated locally for the non-production sandbox QR flow.
   */
  @Roles(UserRole.STUDENT)
  @Post('fees/razorpay/order')
  async createRazorpayOrder(@CurrentUser() user: AuthUser, @Body() dto: InitiatePaymentDto) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    if (dto.idempotencyKey) {
      const existingTx = await this.prisma.paymentTransaction.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
        include: { paymentOrder: true, studentFeeRecord: true },
      });
      if (existingTx?.paymentOrder) {
        if (existingTx.studentId !== user.studentId) {
          throw new ConflictException('Idempotency key belongs to another student');
        }
        return {
          orderId: existingTx.paymentOrder.orderId,
          amountPaise: existingTx.paymentOrder.amountPaise,
          currency: existingTx.paymentOrder.currency,
          mode: existingTx.paymentOrder.mode,
          keyId: this.razorpayKeys()?.keyId ?? this.DUMMY_RZP_KEY_ID,
          gatewayTxId: existingTx.gatewayTxId,
          feeName: existingTx.studentFeeRecord.feeName,
        };
      }
    }
    const fee = await this.prisma.studentFeeRecord.findUnique({ where: { id: dto.studentFeeRecordId } });
    if (!fee || fee.studentId !== user.studentId) throw new NotFoundException('Fee record not found');
    if (fee.outstandingPaise <= 0) throw new BadRequestException('Fee already cleared');

    const keys = this.razorpayKeys();
    if (!keys && process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('Online payment gateway is not configured');
    }
    const mode = keys ? 'live' : 'dummy';
    const gatewayTxId = `GW-PAY-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`;

    const transaction = await this.prisma.paymentTransaction.create({
      data: {
        studentFeeRecordId: fee.id,
        studentId: user.studentId,
        gatewayTxId,
        idempotencyKey: dto.idempotencyKey,
        amountPaise: fee.outstandingPaise,
        status: TransactionStatus.INITIATED,
      },
    });

    let orderId: string;
    if (keys) {
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: fee.outstandingPaise,
          currency: 'INR',
          receipt: gatewayTxId,
          notes: { studentFeeRecordId: fee.id, rollNumber: (await this.prisma.student.findUnique({ where: { id: user.studentId }, select: { rollNumber: true } }))?.rollNumber ?? '' },
        }),
      });
      if (!res.ok) {
        throw new BadRequestException(`Razorpay order creation failed (${res.status})`);
      }
      const rzp = (await res.json()) as { id: string };
      orderId = rzp.id;
    } else {
      orderId = `order_dummy_${randomBytes(9).toString('hex')}`;
    }

    const order = await this.prisma.paymentOrder.create({
      data: {
        orderId,
        transactionId: transaction.id,
        studentId: user.studentId,
        studentFeeRecordId: fee.id,
        amountPaise: fee.outstandingPaise,
        currency: 'INR',
        mode,
        status: 'Created',
      },
    });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'RAZORPAY_ORDER_CREATED',
      module: 'Accounts',
      entityId: order.id,
      details: `${orderId} for ${fee.feeName} (${fee.outstandingPaise} paise) via ${transaction.gatewayTxId} [${mode}]`,
    });

    return {
      orderId,
      amountPaise: order.amountPaise,
      currency: order.currency,
      mode,
      keyId: keys?.keyId ?? this.DUMMY_RZP_KEY_ID,
      gatewayTxId,
      feeName: fee.feeName,
    };
  }

  /**
   * Dummy UPI QR scanner: simulates a phone scanning the checkout QR code and
   * returns the exact handler payload a real Razorpay checkout would deliver
   * (payment id + HMAC signature) so the same verify endpoint serves both modes.
   */
  @Roles(UserRole.STUDENT)
  @Post('fees/razorpay/scan')
  async dummyScanQr(@CurrentUser() user: AuthUser, @Body() dto: RazorpayScanDto) {
    if (process.env.NODE_ENV === 'production') {
      throw new BadRequestException('Sandbox QR scan simulation is disabled in production');
    }
    if (this.razorpayKeys()) {
      throw new BadRequestException('QR scan simulation is disabled while Razorpay live keys are configured');
    }
    const order = await this.prisma.paymentOrder.findUnique({ where: { orderId: dto.orderId } });
    if (!order || order.studentId !== user.studentId) throw new NotFoundException('Payment order not found');
    if (order.status === 'Paid') throw new BadRequestException('Order already paid');

    const paymentId = `pay_dummy_${randomBytes(9).toString('hex')}`;
    const signature = this.razorpaySignature(order.orderId, paymentId, 'dummy');
    const [updatedOrder] = await this.prisma.$transaction([
      this.prisma.paymentOrder.update({
        where: { id: order.id },
        data: { paymentId, signature, status: 'Scanned' },
      }),
      this.prisma.paymentTransaction.update({
        where: { id: order.transactionId },
        data: { status: TransactionStatus.GATEWAY_PROCESSING },
      }),
    ]);

    return {
      razorpay_order_id: updatedOrder.orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
      upiRef: `UPI/${Date.now().toString(36).toUpperCase()}`,
    };
  }

  /**
   * Verifies the Razorpay checkout signature (HMAC-SHA256 of "order_id|payment_id"
   * with the key secret) and, on success, settles the fee exactly like a verified
   * gateway webhook (fee paid, receipt + PDF, exam/condonation sync, notification).
   */
  @Roles(UserRole.STUDENT)
  @Post('fees/razorpay/verify')
  async verifyRazorpayPayment(@CurrentUser() user: AuthUser, @Body() dto: RazorpayVerifyDto) {
    const order = await this.prisma.paymentOrder.findUnique({
      where: { orderId: dto.razorpayOrderId },
      include: { studentFeeRecord: true },
    });
    if (!order || order.studentId !== user.studentId) throw new NotFoundException('Payment order not found');
    if (order.status === 'Paid') return { verified: true, idempotent: true, orderId: order.orderId };

    const expected = this.razorpaySignature(order.orderId, dto.razorpayPaymentId, order.mode);
    const sigBuf = Buffer.from(dto.razorpaySignature ?? '', 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    const sigMatches = sigBuf.length === expBuf.length && timingSafeEqual(sigBuf, expBuf);
    if (!sigMatches || (order.paymentId && order.paymentId !== dto.razorpayPaymentId)) {
      await this.prisma.$transaction([
        this.prisma.paymentOrder.update({ where: { id: order.id }, data: { status: 'Failed' } }),
        this.prisma.paymentTransaction.update({
          where: { id: order.transactionId },
          data: { status: TransactionStatus.FAILED, completedAt: new Date(), reconciliationNote: 'Razorpay signature verification failed' },
        }),
      ]);
      await this.audit.log({
        actorId: user.id,
        actorName: user.name,
        role: user.role,
        action: 'RAZORPAY_VERIFY_FAILED',
        module: 'Accounts',
        entityId: order.id,
        details: `Signature mismatch for ${order.orderId} / ${dto.razorpayPaymentId}`,
      });
      throw new UnauthorizedException('Invalid payment signature');
    }

    const txRecord = await this.prisma.paymentTransaction.findUnique({
      where: { id: order.transactionId },
      include: { studentFeeRecord: true },
    });
    if (!txRecord) throw new NotFoundException('Gateway transaction not found');
    if (txRecord.studentId !== user.studentId || txRecord.studentFeeRecordId !== order.studentFeeRecordId) {
      throw new BadRequestException('Payment order does not match expected student fee transaction');
    }

    const receiptsToRender: { receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null; notificationId: string }[] = [];
    await this.prisma.$transaction(async (tx) => {
      await tx.paymentTransaction.update({
        where: { id: txRecord.id },
        data: { status: TransactionStatus.SUCCESSFUL, completedAt: new Date() },
      });
      receiptsToRender.push(await this.settleSuccessfulPayment(tx, txRecord));
      await tx.paymentOrder.update({
        where: { id: order.id },
        data: { status: 'Paid', paidAt: new Date(), paymentId: dto.razorpayPaymentId, signature: dto.razorpaySignature },
      });
    });

    for (const receipt of receiptsToRender) {
      await this.renderReceiptArtifact(receipt);
      await this.dispatcher.dispatch(receipt.notificationId);
    }
    await syncActiveExamEligibilityForScope(this.prisma, { studentId: user.studentId });

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'RAZORPAY_VERIFY_SUCCESS',
      module: 'Accounts',
      entityId: order.id,
      details: `${order.orderId} / ${dto.razorpayPaymentId} settled ${order.amountPaise} paise for ${order.studentFeeRecord.feeName}`,
    });

    return {
      verified: true,
      orderId: order.orderId,
      paymentId: dto.razorpayPaymentId,
      receiptNumber: receiptsToRender[0]?.receiptNumber ?? null,
    };
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fees/razorpay/orders')
  listRazorpayOrders(@Query('status') status?: string) {
    return this.prisma.paymentOrder.findMany({
      where: { ...(status ? { status } : {}) },
      include: {
        student: { select: { rollNumber: true, name: true } },
        studentFeeRecord: { select: { feeName: true, category: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Issues a refund against a settled Razorpay order: live mode calls the
   * Razorpay Refunds API, dummy mode mints a local refund id; the fee record is
   * reversed (paid/outstanding/status) and the order is marked Refunded.
   */
  @Roles(UserRole.ACCOUNTS)
  @Post('fees/razorpay/refund')
  async refundRazorpayPayment(@CurrentUser() user: AuthUser, @Body() dto: RazorpayRefundDto) {
    const order = await this.prisma.paymentOrder.findUnique({
      where: { orderId: dto.orderId },
      include: { studentFeeRecord: true },
    });
    if (!order) throw new NotFoundException('Payment order not found');
    if (order.status !== 'Paid') {
      throw new ConflictException(`Only paid orders can be refunded (current status: ${order.status})`);
    }
    if (!order.paymentId) throw new ConflictException('Order has no gateway payment id');

    const alreadyRefunded = order.refundAmountPaise ?? 0;
    const refundAmount = Math.min(dto.amountPaise ?? order.amountPaise, order.amountPaise - alreadyRefunded);
    if (refundAmount <= 0) throw new BadRequestException('Order is already fully refunded');

    const keys = this.razorpayKeys();
    let refundId: string;
    if (keys) {
      const res = await fetch(`https://api.razorpay.com/v1/payments/${order.paymentId}/refund`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ amount: refundAmount, notes: { orderId: order.orderId, reason: dto.reason ?? '' } }),
      });
      if (!res.ok) throw new BadRequestException(`Razorpay refund failed (${res.status})`);
      refundId = ((await res.json()) as { id: string }).id;
    } else {
      refundId = `rfnd_dummy_${randomBytes(9).toString('hex')}`;
    }

    const fee = order.studentFeeRecord;
    const paidAfter = Math.max(0, fee.paidPaise - refundAmount);
    const outstandingAfter = fee.assignedPaise - paidAfter;
    const feeStatus = outstandingAfter <= 0 ? FeeDueStatus.PAID : paidAfter > 0 ? FeeDueStatus.PARTIAL : FeeDueStatus.UNPAID;

    const [updatedOrder] = await this.prisma.$transaction(async (tx) => {
      const uOrder = await tx.paymentOrder.update({
        where: { id: order.id },
        data: {
          refundId,
          refundAmountPaise: alreadyRefunded + refundAmount,
          refundedAt: new Date(),
          refundNote: dto.reason,
          status: 'Refunded',
        },
      });
      await tx.studentFeeRecord.update({
        where: { id: fee.id },
        data: { paidPaise: paidAfter, outstandingPaise: outstandingAfter, status: feeStatus },
      });
      if (fee.category === FeeCategory.EXAMINATION_FEE && outstandingAfter > 0) {
        await tx.examRegistration.updateMany({
          where: { studentId: order.studentId, transactionId: order.transactionId },
          data: { feePaid: false, status: ExamRegistrationStatus.PENDING_PAYMENT, verificationStatus: 'PAYMENT_PENDING' },
        });
      }
      if (fee.category === FeeCategory.REVALUATION_FEE && outstandingAfter > 0) {
        await tx.revaluationRequest.updateMany({
          where: { feeRecordId: fee.id },
          data: { feePaid: false, status: 'Pending' },
        });
      }
      return [uOrder];
    });
    await syncActiveExamEligibilityForScope(this.prisma, { studentId: order.studentId });

    await this.prisma.notification.create({
      data: {
        title: 'Payment Refunded',
        message: `Refund ${refundId} of ${formatPaise(refundAmount)} was issued for ${fee.feeName}.`,
        type: NotificationType.FEE,
        targetRoles: [UserRole.STUDENT, UserRole.ACCOUNTS],
        targetStudentId: order.studentId,
        createdBy: user.name,
      },
    });
    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'REFUND_ISSUED',
      module: 'Accounts',
      entityId: order.id,
      details: `${refundId} (${refundAmount} paise) for ${order.orderId}: ${dto.reason ?? 'no reason given'}`,
    });
    return updatedOrder;
  }

  /**
   * Razorpay live-mode webhook (payment.captured / refund.processed). Verifies
   * the x-razorpay-signature HMAC-SHA256 over the raw request body (main.ts
   * enables rawBody capture) with RAZORPAY_WEBHOOK_SECRET, then settles the
   * matching order through the shared settlement path.
   */
  @Public()
  // Gateway retries are bursty, so the webhook limit only stops abuse.
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Post('fees/razorpay/webhook')
  async razorpayWebhook(
    @Headers('x-razorpay-signature') sig: string | undefined,
    @Req() req: { rawBody?: Buffer; body?: unknown }
  ) {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) throw new ServiceUnavailableException('Razorpay webhook secret not configured');
    if (!sig) throw new UnauthorizedException('Missing webhook signature');
    if (!req.rawBody) throw new BadRequestException('Raw request body required for signature verification');
    const expected = createHmac('sha256', secret).update(req.rawBody).digest('hex');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    const body = req.body as {
      event?: string;
      payload?: {
        payment?: { entity?: { id?: string; order_id?: string; amount?: number } };
        refund?: { entity?: { id?: string; payment_id?: string } };
      };
    };

    if (body.event === 'payment.captured') {
      const entity = body.payload?.payment?.entity;
      if (!entity?.order_id) return { handled: false, reason: 'missing order_id' };
      const order = await this.prisma.paymentOrder.findUnique({
        where: { orderId: entity.order_id },
        include: { studentFeeRecord: true },
      });
      if (!order) throw new NotFoundException('Payment order not found for webhook event');
      if (order.status === 'Paid') return { idempotent: true, orderId: order.orderId };

      const txRecord = await this.prisma.paymentTransaction.findUnique({
        where: { id: order.transactionId },
        include: { studentFeeRecord: true },
      });
      if (!txRecord) throw new NotFoundException('Gateway transaction not found');
      if (order.studentId !== txRecord.studentId || order.studentFeeRecordId !== txRecord.studentFeeRecordId) {
        throw new BadRequestException('Order and transaction ownership mismatch');
      }
      if (typeof entity.amount === 'number' && entity.amount !== order.amountPaise) {
        await this.prisma.paymentTransaction.update({
          where: { id: txRecord.id },
          data: {
            status: TransactionStatus.RECONCILIATION_REQUIRED,
            reconciliationNote: `Webhook amount mismatch: expected ${order.amountPaise}, received ${entity.amount}`,
          },
        });
        return { handled: false, reconciliationRequired: true, orderId: order.orderId };
      }

      const paymentId = entity.id ?? order.paymentId ?? `pay_webhook_${randomBytes(9).toString('hex')}`;
      const receiptsToRender: { receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null; notificationId: string }[] = [];
      await this.prisma.$transaction(async (tx) => {
        await tx.paymentTransaction.update({
          where: { id: txRecord.id },
          data: { status: TransactionStatus.SUCCESSFUL, completedAt: new Date() },
        });
        receiptsToRender.push(await this.settleSuccessfulPayment(tx, txRecord));
        await tx.paymentOrder.update({
          where: { id: order.id },
          data: { status: 'Paid', paidAt: new Date(), paymentId },
        });
      });
      for (const receipt of receiptsToRender) {
        await this.renderReceiptArtifact(receipt);
        await this.dispatcher.dispatch(receipt.notificationId);
      }
      await syncActiveExamEligibilityForScope(this.prisma, { studentId: order.studentId });
      await this.audit.log({
        actorName: 'Razorpay Webhook',
        role: 'SYSTEM',
        action: 'RAZORPAY_WEBHOOK_SETTLED',
        module: 'Accounts',
        entityId: order.id,
        details: `${order.orderId} / ${paymentId} settled ${order.amountPaise} paise via payment.captured`,
      });
      return { handled: true, orderId: order.orderId };
    }

    if (body.event === 'refund.processed') {
      const entity = body.payload?.refund?.entity;
      const order = entity?.payment_id
        ? await this.prisma.paymentOrder.findFirst({
            where: { paymentId: entity.payment_id },
            include: { studentFeeRecord: true },
          })
        : null;
      if (!order) return { handled: false, reason: 'no matching payment order' };
      if (order.status === 'Refunded') return { idempotent: true, orderId: order.orderId };
      const fee = order.studentFeeRecord;
      const paidAfter = Math.max(0, fee.paidPaise - order.amountPaise);
      const outstandingAfter = fee.assignedPaise - paidAfter;
      const feeStatus = outstandingAfter <= 0 ? FeeDueStatus.PAID : paidAfter > 0 ? FeeDueStatus.PARTIAL : FeeDueStatus.UNPAID;
      await this.prisma.$transaction(async (tx) => {
        await tx.paymentOrder.update({
          where: { id: order.id },
          data: {
            refundId: entity?.id,
            refundAmountPaise: order.amountPaise,
            refundedAt: new Date(),
            status: 'Refunded',
            refundNote: 'Gateway webhook refund.processed',
          },
        });
        await tx.studentFeeRecord.update({
          where: { id: fee.id },
          data: { paidPaise: paidAfter, outstandingPaise: outstandingAfter, status: feeStatus },
        });
        if (fee.category === FeeCategory.EXAMINATION_FEE && outstandingAfter > 0) {
          await tx.examRegistration.updateMany({
            where: { studentId: order.studentId, transactionId: order.transactionId },
            data: { feePaid: false, status: ExamRegistrationStatus.PENDING_PAYMENT, verificationStatus: 'PAYMENT_PENDING' },
          });
        }
        if (fee.category === FeeCategory.REVALUATION_FEE && outstandingAfter > 0) {
          await tx.revaluationRequest.updateMany({
            where: { feeRecordId: fee.id },
            data: { feePaid: false, status: 'Pending' },
          });
        }
      });
      await syncActiveExamEligibilityForScope(this.prisma, { studentId: order.studentId });
      await this.audit.log({
        actorName: 'Razorpay Webhook',
        role: 'SYSTEM',
        action: 'RAZORPAY_WEBHOOK_REFUND',
        module: 'Accounts',
        entityId: order.id,
        details: `${order.orderId} marked Refunded via refund.processed`,
      });
      return { handled: true, orderId: order.orderId };
    }

    return { handled: false, reason: `unhandled event ${body.event ?? 'unknown'}` };
  }

  @Public()
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Post('fees/payments/webhook')
  async gatewayWebhook(
    @Headers('x-webhook-signature') sig: string | undefined,
    @Req() req: { rawBody?: Buffer },
    @Body() dto: PaymentWebhookDto
  ) {
    const secret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
    if (!secret) throw new ServiceUnavailableException('Payment gateway webhook secret not configured');
    if (!sig) throw new UnauthorizedException('Missing gateway webhook signature');
    if (!req.rawBody) throw new BadRequestException('Raw request body required for signature verification');
    const expected = createHmac('sha256', secret).update(req.rawBody).digest('hex');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Invalid gateway webhook signature');
    }

    // Idempotent duplicate callback guard
    const dupEvent = await this.prisma.paymentTransaction.findUnique({ where: { gatewayEventId: dto.gatewayEventId } });
    if (dupEvent) return { idempotent: true, transaction: dupEvent };

    const txRecord = await this.prisma.paymentTransaction.findUnique({
      where: { gatewayTxId: dto.gatewayTxId },
      include: { studentFeeRecord: true },
    });
    if (!txRecord) throw new NotFoundException('Gateway transaction not found');
    if (txRecord.status === TransactionStatus.SUCCESSFUL) {
      return { idempotent: true, transaction: txRecord };
    }
    const linkedOrder = await this.prisma.paymentOrder.findFirst({ where: { transactionId: txRecord.id } });
    if (linkedOrder && (linkedOrder.studentId !== txRecord.studentId || linkedOrder.studentFeeRecordId !== txRecord.studentFeeRecordId)) {
      throw new BadRequestException('Linked payment order does not match student fee transaction');
    }

    if (dto.amountPaise !== txRecord.amountPaise) {
      return this.prisma.paymentTransaction.update({
        where: { id: txRecord.id },
        data: {
          gatewayEventId: dto.gatewayEventId,
          status: TransactionStatus.RECONCILIATION_REQUIRED,
          reconciliationNote: `Amount mismatch: expected ${txRecord.amountPaise}, received ${dto.amountPaise}`,
        },
      });
    }

    const receiptsToRender: { receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null; notificationId: string }[] = [];
    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedTx = await tx.paymentTransaction.update({
        where: { id: txRecord.id },
        data: {
          gatewayEventId: dto.gatewayEventId,
          status: dto.outcome,
          completedAt: dto.outcome === TransactionStatus.PENDING ? null : new Date(),
        },
      });

      if (dto.outcome === TransactionStatus.SUCCESSFUL) {
        receiptsToRender.push(await this.settleSuccessfulPayment(tx, txRecord));
        if (linkedOrder && linkedOrder.status !== 'Paid') {
          await tx.paymentOrder.update({
            where: { id: linkedOrder.id },
            data: { status: 'Paid', paidAt: new Date() },
          });
        }
      }
      return updatedTx;
    });

    for (const receipt of receiptsToRender) {
      await this.renderReceiptArtifact(receipt);
      await this.dispatcher.dispatch(receipt.notificationId);
    }
    await syncActiveExamEligibilityForScope(this.prisma, { studentId: txRecord.studentId });

    return updated;
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fees/transactions')
  listTransactions(@Query('status') status?: TransactionStatus) {
    return this.prisma.paymentTransaction.findMany({
      where: { ...(status ? { status } : {}) },
      relationLoadStrategy: 'join',
      include: { student: { select: { rollNumber: true, name: true } }, receipt: true },
      orderBy: { initiatedAt: 'desc' },
    });
  }

  @Roles(UserRole.ACCOUNTS)
  @Post('fees/reconciliation/:txId/resolve')
  async resolveReconciliation(@CurrentUser() user: AuthUser, @Param('txId') txId: string, @Body() dto: ResolveReconDto) {
    const txRecord = await this.prisma.paymentTransaction.findUnique({
      where: { id: txId },
      include: { studentFeeRecord: true, receipt: true, paymentOrder: true },
    });
    if (!txRecord) throw new NotFoundException('Transaction not found');
    if (!dto.reason || dto.reason.trim().length < 6) {
      throw new BadRequestException('Reconciliation requires a detailed verification reason and gateway reference');
    }
    if (
      txRecord.status === TransactionStatus.SUCCESSFUL ||
      txRecord.status === TransactionStatus.RECONCILED
    ) {
      throw new ConflictException(`Transaction ${txRecord.gatewayTxId} is already settled (${txRecord.status})`);
    }
    if (
      dto.resolution === TransactionStatus.RECONCILED &&
      (txRecord.status === TransactionStatus.FAILED || txRecord.status === TransactionStatus.INITIATED)
    ) {
      throw new BadRequestException(
        `Cannot manually mark ${txRecord.status} transaction as RECONCILED without gateway confirmation event (gatewayEventId)`
      );
    }
    if (
      dto.resolution !== TransactionStatus.RECONCILED &&
      dto.resolution !== TransactionStatus.FAILED
    ) {
      throw new BadRequestException('Reconciliation resolution must be RECONCILED or FAILED');
    }

    const reconciledReceipts: { receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null }[] = [];
    let reconciledNotifId: string | null = null;
    const resolved = await this.prisma.$transaction(async (tx) => {
      const updatedTx = await tx.paymentTransaction.update({
        where: { id: txId },
        data: {
          status: dto.resolution,
          reconciliationNote: `[${txRecord.status}->${dto.resolution} by ${user.name}] ${dto.reason.trim()}`,
          completedAt: new Date(),
        },
      });
      if (txRecord.paymentOrder) {
        await tx.paymentOrder.update({
          where: { id: txRecord.paymentOrder.id },
          data: { status: dto.resolution === TransactionStatus.RECONCILED ? 'Paid' : 'Failed' },
        });
      }
      if (dto.resolution === TransactionStatus.RECONCILED) {
        const settled = await this.settleSuccessfulPayment(tx, {
          id: txRecord.id,
          studentId: txRecord.studentId,
          amountPaise: txRecord.amountPaise,
          studentFeeRecord: txRecord.studentFeeRecord,
        });
        reconciledNotifId = settled.notificationId;
        if (!txRecord.receipt) {
          reconciledReceipts.push(settled);
        }
      }
      return updatedTx;
    });

    for (const receipt of reconciledReceipts) {
      await this.renderReceiptArtifact(receipt);
    }
    if (reconciledNotifId) {
      await this.dispatcher.dispatch(reconciledNotifId);
    }

    await this.audit.log({
      actorId: user.id,
      actorName: user.name,
      role: user.role,
      action: 'RECONCILE_PAYMENT',
      module: 'Accounts',
      entityId: txId,
      details: `${txRecord.gatewayTxId} -> ${dto.resolution}: ${dto.reason}`,
    });
    return resolved;
  }

  /**
   * Shared settlement for a successful gateway payment: clears the fee record,
   * issues the receipt, syncs exam registrations / condonation approvals, and
   * notifies the student + Accounts. Returns the created receipt for PDF rendering.
   */
  private async settleSuccessfulPayment(
    tx: Prisma.TransactionClient,
    txRecord: {
      id: string;
      studentId: string;
      amountPaise: number;
      studentFeeRecord: { id: string; feeName: string; category: FeeCategory; semesterId: string; assignedPaise: number };
    }
  ): Promise<{ receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null; notificationId: string }> {
    const fee = txRecord.studentFeeRecord;
    await tx.studentFeeRecord.update({
      where: { id: fee.id },
      data: { paidPaise: fee.assignedPaise, outstandingPaise: 0, status: FeeDueStatus.PAID },
    });
    const existingReceipt = await tx.receipt.findUnique({ where: { transactionId: txRecord.id } });
    const receiptNumber =
      existingReceipt?.receiptNumber ?? `RCP-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
    const createdReceipt =
      existingReceipt ??
      (await tx.receipt.create({
        data: {
          receiptNumber,
          transactionId: txRecord.id,
          studentId: txRecord.studentId,
          feeName: fee.feeName,
          category: fee.category,
          amountPaise: txRecord.amountPaise,
          documentUri: this.storage.buildPrivateUri('receipts', txRecord.studentId, `${receiptNumber}.pdf`),
        },
      }));
    if (fee.category === FeeCategory.EXAMINATION_FEE) {
      if (typeof tx.examRegistration?.findMany === 'function') {
        const unpaidRegs = await tx.examRegistration.findMany({
          where: { studentId: txRecord.studentId, feePaid: false },
          include: { exam: { select: { id: true, name: true, semesterId: true } } },
        });
        const exactMatch = unpaidRegs.filter((r) => `${r.exam.name} Fee` === fee.feeName);
        const targetRegIds = (
          exactMatch.length > 0
            ? exactMatch
            : unpaidRegs.filter((r) => r.exam.semesterId === fee.semesterId)
        ).map((r) => r.id);
        if (targetRegIds.length > 0) {
          await tx.examRegistration.updateMany({
            where: { id: { in: targetRegIds } },
            data: { feePaid: true, transactionId: txRecord.id, status: ExamRegistrationStatus.CONFIRMED },
          });
        }
      } else {
        await tx.examRegistration.updateMany({
          where: { studentId: txRecord.studentId, feePaid: false },
          data: { feePaid: true, transactionId: txRecord.id, status: ExamRegistrationStatus.CONFIRMED },
        });
      }
    }
    if (fee.category === FeeCategory.CONDONATION_FEE) {
      // Only activate condonation override if an authorized Admin/Exam Controller previously approved the shortage record
      const liveOutstandingRows =
        typeof tx.studentFeeRecord?.findMany === 'function'
          ? await tx.studentFeeRecord.findMany({
              where: { studentId: txRecord.studentId, outstandingPaise: { gt: 0 } },
              select: { id: true },
            })
          : [];
      const liveFeeCleared = liveOutstandingRows.length === 0;
      if (typeof tx.eligibilityRecord?.findMany === 'function') {
        const approvedShortages = await tx.eligibilityRecord.findMany({
          where: {
            studentId: txRecord.studentId,
            condonationStatus: CondonationStatus.REQUESTED,
            approvedBy: { not: null },
          },
        });
        for (const elig of approvedShortages) {
          await tx.eligibilityRecord.update({
            where: { id: elig.id },
            data: {
              feeCleared: liveFeeCleared,
              status: liveFeeCleared ? EligibilityStatus.APPROVED_OVERRIDE : EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK,
              condonationStatus: CondonationStatus.APPROVED_AND_PAID,
              reasonCode: liveFeeCleared ? 'CONDONATION_PAID_AND_APPROVED' : 'CONDONATION_PAID_OTHER_FEES_DUE',
            },
          });
        }
      } else {
        await tx.eligibilityRecord.updateMany({
          where: { studentId: txRecord.studentId, condonationStatus: CondonationStatus.REQUESTED, approvedBy: { not: null } },
          data: {
            feeCleared: liveFeeCleared,
            status: liveFeeCleared ? EligibilityStatus.APPROVED_OVERRIDE : EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK,
            condonationStatus: CondonationStatus.APPROVED_AND_PAID,
            reasonCode: liveFeeCleared ? 'CONDONATION_PAID_AND_APPROVED' : 'CONDONATION_PAID_OTHER_FEES_DUE',
          },
        });
      }
    }
    if (fee.category === FeeCategory.REVALUATION_FEE) {
      await tx.revaluationRequest.updateMany({
        where: { feeRecordId: fee.id, status: 'Pending' },
        data: { feePaid: true, status: 'Paid' },
      });
    }
    const notification = await tx.notification.create({
      data: {
        title: `Payment Verified — ${receiptNumber}`,
        message: `Verified payment for ${fee.feeName}.`,
        type: NotificationType.FEE,
        targetRoles: [UserRole.STUDENT, UserRole.ACCOUNTS],
        targetStudentId: txRecord.studentId,
        createdBy: 'Payment Verification',
      },
    });
    return { ...createdReceipt, notificationId: notification.id };
  }

  private async renderReceiptArtifact(receipt: {
    receiptNumber: string;
    studentId: string;
    feeName: string;
    category: string;
    amountPaise: number;
    documentUri: string | null;
  }) {
    if (!receipt.documentUri) return;
    const stu = await this.prisma.student.findUnique({
      where: { id: receipt.studentId },
      include: { course: true, branch: true },
    });
    const pdf = buildPdfDocument({
      title: 'Fee Payment Receipt',
      subtitle: `${receipt.feeName} (${receipt.category})`,
      metaRows: [
        { label: 'Receipt Number', value: receipt.receiptNumber },
        { label: 'Roll Number', value: stu?.rollNumber ?? '-' },
        { label: 'Student Name', value: stu?.name ?? '-' },
        { label: 'Course / Branch', value: `${stu?.course?.name ?? '-'} / ${stu?.branch?.name ?? '-'}` },
        { label: 'Amount Paid', value: formatPaise(receipt.amountPaise) },
        { label: 'Issued On', value: new Date().toISOString().slice(0, 10) },
      ],
      sections: [
        {
          heading: 'Payment Verification',
          paragraphs: [
            `Fee collected under category ${receipt.category}. This receipt was issued after the Accounts office verified the payment gateway confirmation server-side.`,
          ],
        },
      ],
      footerNote: 'Computer-generated receipt. Retain this document for fee clearance and examination eligibility verification.',
    });
    await this.storage.putObject(receipt.documentUri, pdf);
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fees/receipts')
  async listReceipts() {
    const receipts = await this.prisma.receipt.findMany({
      relationLoadStrategy: 'join',
      include: {
        student: { select: { id: true, rollNumber: true, name: true } },
        transaction: true,
      },
      orderBy: { issuedAt: 'desc' },
    });
    return Promise.all(
      receipts.map(async (r) => ({
        ...r,
        signedUrl: r.documentUri ? await this.storage.getSignedUrl(r.documentUri) : null,
      }))
    );
  }

  @Roles(UserRole.ACCOUNTS, UserRole.STUDENT, UserRole.SUPER_ADMIN)
  @Get('fees/receipts/:id')
  async getReceipt(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const receipt = await this.prisma.receipt.findUnique({ where: { id }, include: { student: true, transaction: true } });
    if (!receipt) throw new NotFoundException('Receipt not found');
    if (user.role === UserRole.STUDENT && receipt.studentId !== user.studentId) {
      throw new NotFoundException('Receipt not found');
    }
    return {
      ...receipt,
      signedUrl: receipt.documentUri ? await this.storage.getSignedUrl(receipt.documentUri) : null,
    };
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fees/reports/collection')
  async collectionReport() {
    const rows = await this.prisma.studentFeeRecord.findMany();
    const totalAssignedPaise = rows.reduce((a, r) => a + r.assignedPaise, 0);
    const totalPaidPaise = rows.reduce((a, r) => a + r.paidPaise, 0);
    const totalOutstandingPaise = rows.reduce((a, r) => a + r.outstandingPaise, 0);
    return { totalAssignedPaise, totalPaidPaise, totalOutstandingPaise, count: rows.length };
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fees/reports/dues')
  outstandingDues() {
    return this.prisma.studentFeeRecord.findMany({
      where: { status: { not: FeeDueStatus.PAID } },
      include: { student: { select: { rollNumber: true, name: true } } },
    });
  }
}

@Module({ imports: [NotificationsModule], controllers: [FeesController] })
export class FeesModule {}
