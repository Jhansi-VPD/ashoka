import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  CondonationStatus,
  EligibilityStatus,
  ExamRegistrationStatus,
  FeeCategory,
  FeeDueStatus,
  NotificationType,
  TransactionStatus,
  UserRole,
} from '@prisma/client';
import { createHmac } from 'crypto';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { AuthUser, CurrentUser, Public, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { buildPdfDocument, formatPaise } from '../common/pdf.util';
import { StorageService } from '../common/storage.module';
import { PrismaService } from '../prisma/prisma.service';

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

class ResolveReconDto {
  @IsEnum(TransactionStatus) resolution!: TransactionStatus;
  @IsString() reason!: string;
}

@ApiTags('Fees & Accounts')
@ApiBearerAuth()
@Controller()
export class FeesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService
  ) {}

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fee-structures')
  listStructures() {
    return this.prisma.feeStructure.findMany({ orderBy: { createdAt: 'desc' } });
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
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
          await tx.studentFeeRecord.createMany({
            data: students.map((st) => ({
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

  @Roles(UserRole.ACCOUNTS, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('student-fees')
  listStudentFees(@Query('status') status?: FeeDueStatus) {
    return this.prisma.studentFeeRecord.findMany({
      where: { ...(status ? { status } : {}) },
      include: { student: { select: { rollNumber: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles(UserRole.STUDENT)
  @Get('fees/me')
  async myFees(@CurrentUser() user: AuthUser) {
    if (!user.studentId) throw new NotFoundException('Student profile not linked');
    const [dues, transactions, receipts] = await Promise.all([
      this.prisma.studentFeeRecord.findMany({ where: { studentId: user.studentId }, orderBy: { createdAt: 'desc' } }),
      this.prisma.paymentTransaction.findMany({ where: { studentId: user.studentId }, orderBy: { initiatedAt: 'desc' } }),
      this.prisma.receipt.findMany({ where: { studentId: user.studentId }, orderBy: { issuedAt: 'desc' } }),
    ]);
    return { dues, transactions, receipts };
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

  @Public()
  @Post('fees/payments/webhook')
  async gatewayWebhook(
    @Headers('x-webhook-signature') sig: string | undefined,
    @Body() dto: PaymentWebhookDto
  ) {
    const secret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
    if (secret && sig) {
      const expected = createHmac('sha256', secret).update(JSON.stringify(dto)).digest('hex');
      if (sig !== expected) throw new UnauthorizedException('Invalid gateway webhook signature');
    }

    // Idempotent duplicate callback guard
    const dupEvent = await this.prisma.paymentTransaction.findUnique({ where: { gatewayEventId: dto.gatewayEventId } });
    if (dupEvent) return { idempotent: true, transaction: dupEvent };

    const txRecord = await this.prisma.paymentTransaction.findUnique({
      where: { gatewayTxId: dto.gatewayTxId },
      include: { studentFeeRecord: true },
    });
    if (!txRecord) throw new NotFoundException('Gateway transaction not found');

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

    const receiptsToRender: { receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null }[] = [];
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
        const fee = txRecord.studentFeeRecord;
        await tx.studentFeeRecord.update({
          where: { id: fee.id },
          data: { paidPaise: fee.assignedPaise, outstandingPaise: 0, status: FeeDueStatus.PAID },
        });
        const receiptNumber = `RCP-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
        const createdReceipt = await tx.receipt.create({
          data: {
            receiptNumber,
            transactionId: txRecord.id,
            studentId: txRecord.studentId,
            feeName: fee.feeName,
            category: fee.category,
            amountPaise: txRecord.amountPaise,
            documentUri: this.storage.buildPrivateUri('receipts', txRecord.studentId, `${receiptNumber}.pdf`),
          },
        });
        receiptsToRender.push(createdReceipt);
        if (fee.category === FeeCategory.EXAMINATION_FEE) {
          await tx.examRegistration.updateMany({
            where: { studentId: txRecord.studentId, feePaid: false },
            data: { feePaid: true, transactionId: txRecord.id, status: ExamRegistrationStatus.CONFIRMED },
          });
        }
        if (fee.category === FeeCategory.CONDONATION_FEE) {
          await tx.eligibilityRecord.updateMany({
            where: { studentId: txRecord.studentId, condonationStatus: CondonationStatus.REQUESTED },
            data: {
              status: EligibilityStatus.APPROVED_OVERRIDE,
              condonationStatus: CondonationStatus.APPROVED_AND_PAID,
              reasonCode: 'CONDONATION_PAID_AND_APPROVED',
            },
          });
        }
        await tx.notification.create({
          data: {
            title: `Payment Verified — ${receiptNumber}`,
            message: `Verified payment for ${fee.feeName}.`,
            type: NotificationType.FEE,
            targetRoles: [UserRole.STUDENT, UserRole.ACCOUNTS],
            targetStudentId: txRecord.studentId,
            createdBy: 'Payment Verification',
          },
        });
      }
      return updatedTx;
    });

    for (const receipt of receiptsToRender) {
      await this.renderReceiptArtifact(receipt);
    }

    return updated;
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fees/transactions')
  listTransactions(@Query('status') status?: TransactionStatus) {
    return this.prisma.paymentTransaction.findMany({
      where: { ...(status ? { status } : {}) },
      include: { student: { select: { rollNumber: true, name: true } }, receipt: true },
      orderBy: { initiatedAt: 'desc' },
    });
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Post('fees/reconciliation/:txId/resolve')
  async resolveReconciliation(@CurrentUser() user: AuthUser, @Param('txId') txId: string, @Body() dto: ResolveReconDto) {
    const txRecord = await this.prisma.paymentTransaction.findUnique({
      where: { id: txId },
      include: { studentFeeRecord: true, receipt: true },
    });
    if (!txRecord) throw new NotFoundException('Transaction not found');

    const reconciledReceipts: { receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null }[] = [];
    const resolved = await this.prisma.$transaction(async (tx) => {
      const updatedTx = await tx.paymentTransaction.update({
        where: { id: txId },
        data: { status: dto.resolution, reconciliationNote: dto.reason, completedAt: new Date() },
      });
      if (dto.resolution === TransactionStatus.RECONCILED) {
        const fee = txRecord.studentFeeRecord;
        await tx.studentFeeRecord.update({
          where: { id: fee.id },
          data: { paidPaise: fee.assignedPaise, outstandingPaise: 0, status: FeeDueStatus.PAID },
        });
        if (!txRecord.receipt) {
          const receiptNumber = `RCP-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
          const createdReceipt = await tx.receipt.create({
            data: {
              receiptNumber,
              transactionId: txRecord.id,
              studentId: txRecord.studentId,
              feeName: fee.feeName,
              category: fee.category,
              amountPaise: txRecord.amountPaise,
              documentUri: this.storage.buildPrivateUri('receipts', txRecord.studentId, `${receiptNumber}.pdf`),
            },
          });
          reconciledReceipts.push(createdReceipt);
        }
      }
      return updatedTx;
    });

    for (const receipt of reconciledReceipts) {
      await this.renderReceiptArtifact(receipt);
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

  @Roles(UserRole.ACCOUNTS, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('fees/reports/collection')
  async collectionReport() {
    const rows = await this.prisma.studentFeeRecord.findMany();
    const totalAssignedPaise = rows.reduce((a, r) => a + r.assignedPaise, 0);
    const totalPaidPaise = rows.reduce((a, r) => a + r.paidPaise, 0);
    const totalOutstandingPaise = rows.reduce((a, r) => a + r.outstandingPaise, 0);
    return { totalAssignedPaise, totalPaidPaise, totalOutstandingPaise, count: rows.length };
  }

  @Roles(UserRole.ACCOUNTS, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
  @Get('fees/reports/dues')
  outstandingDues() {
    return this.prisma.studentFeeRecord.findMany({
      where: { status: { not: FeeDueStatus.PAID } },
      include: { student: { select: { rollNumber: true, name: true } } },
    });
  }
}

@Module({ controllers: [FeesController] })
export class FeesModule {}
