import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Headers,
  Module,
  NotFoundException,
  Param,
  Patch,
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
import { IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { AuthUser, CurrentUser, Public, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { buildPdfDocument, formatPaise } from '../common/pdf.util';
import { StorageService } from '../common/storage.module';
import { getOrLoadSharedCache, invalidateSharedCache } from '../common/ttl-cache';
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

class UpdateFeeStructureDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsEnum(FeeCategory) category?: FeeCategory;
  @IsOptional() @IsString() academicYearId?: string;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() semesterId?: string;
  @IsOptional() @IsInt() @Min(1) amountPaise?: number;
  @IsOptional() @IsString() dueDate?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsIn(['Active', 'Archived']) status?: 'Active' | 'Archived';
}

class RecordOfflinePaymentDto {
  @IsIn(['CASH', 'DD', 'CHALLAN', 'NEFT', 'UPI_COUNTER']) paymentMode!: 'CASH' | 'DD' | 'CHALLAN' | 'NEFT' | 'UPI_COUNTER';
  @IsOptional() @IsString() referenceNumber?: string;
  @IsOptional() @IsString() paymentDate?: string;
  @IsOptional() @IsInt() @Min(1) amountPaise?: number;
  @IsOptional() @IsString() remarks?: string;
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
  @IsString() @MinLength(6) reason!: string;
}

class ResolveReconDto {
  @IsEnum(TransactionStatus) resolution!: TransactionStatus;
  @IsString() reason!: string;
  @IsOptional() @IsString() gatewayReference?: string;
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

/** Internal control-flow signals for settlement CAS / amount guard (never exposed to clients). */
class SettlementAlreadyClaimedError extends Error {}
class SettlementAmountMismatchError extends Error {
  constructor(
    public readonly expectedPaise: number,
    public readonly receivedPaise: number,
  ) {
    super(`Gateway amount ${receivedPaise} paise does not match outstanding ${expectedPaise} paise`);
  }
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
  async listStructures(
    @Query('page') page?: string,
    @Query('size') size?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
  ) {
    const paging = this.parsePageParams(page, size);
    if (!paging.requested) {
      return getOrLoadSharedCache('fees:structures', 180_000, () =>
        this.prisma.feeStructure.findMany({ orderBy: { createdAt: 'desc' } }),
      );
    }
    const validCategory = this.assertEnumFilter(category, Object.values(FeeCategory), 'category');
    const where: Prisma.FeeStructureWhereInput = {
      ...(validCategory ? { category: validCategory } : {}),
      ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.feeStructure.findMany({
        where,
        skip: (paging.page - 1) * paging.size,
        take: paging.size,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.feeStructure.count({ where }),
    ]);
    return this.paginatedResult(data, total, paging.page, paging.size);
  }

  @Roles(UserRole.ACCOUNTS)
  @Post('fee-structures')
  async createStructure(@CurrentUser() user: AuthUser, @Body() dto: CreateFeeStructureDto) {
    const count = await this.prisma.feeStructure.count();
    let assignedStudentIds: string[] = [];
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
          // Per-row creates so the DB-1 unique backstop (studentId+feeStructureId+feeName)
          // can skip a concurrent duplicate instead of aborting the whole auto-assign.
          for (const st of toCreate) {
            try {
              await tx.studentFeeRecord.create({
                data: {
                  studentId: st.id,
                  feeStructureId: fs.id,
                  feeName: fs.name,
                  category: fs.category,
                  academicYearId: fs.academicYearId,
                  semesterId: fs.semesterId,
                  assignedPaise: fs.amountPaise,
                  outstandingPaise: fs.amountPaise,
                  dueDate: fs.dueDate,
                },
              });
              assignedStudentIds.push(st.id);
            } catch (err) {
              if ((err as { code?: string })?.code !== 'P2002') throw err;
            }
          }
        }
      }
      await this.audit.log(
        {
          actorId: user.id,
          actorName: user.name,
          role: user.role,
          action: 'CREATE_FEE_STRUCTURE',
          module: 'Accounts',
          entityId: fs.id,
          details: `${fs.name} (${fs.amountPaise} paise)`,
          newValue: JSON.stringify({ amountPaise: fs.amountPaise, category: fs.category, autoAssign: !!dto.autoAssign, assignedCount: assignedStudentIds.length }),
        },
        tx,
      );
      return fs;
    });
    invalidateSharedCache('fees:structures');
    if (assignedStudentIds.length > 0) {
      await syncActiveExamEligibilityForScope(this.prisma, { studentIds: assignedStudentIds });
      await this.notifyFeeStudents({
        branchId: dto.branchId,
        semesterId: dto.semesterId,
        title: `New fee assigned — ${created.name}`,
        message: `${created.name} of ${formatPaise(created.amountPaise)} has been assigned to you. Due date: ${created.dueDate}.`,
        createdBy: user.name,
      });
    }
    return created;
  }

  @Roles(UserRole.ACCOUNTS)
  @Patch('fee-structures/:id')
  async updateStructure(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateFeeStructureDto,
  ) {
    const existing = await this.prisma.feeStructure.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Fee structure not found');

    const assignedCount = await this.prisma.studentFeeRecord.count({ where: { feeStructureId: id } });
    const amountOrScopeChanged =
      (dto.amountPaise !== undefined && dto.amountPaise !== existing.amountPaise) ||
      (dto.category !== undefined && dto.category !== existing.category) ||
      (dto.academicYearId !== undefined && dto.academicYearId !== existing.academicYearId) ||
      (dto.courseId !== undefined && dto.courseId !== existing.courseId) ||
      (dto.branchId !== undefined && dto.branchId !== existing.branchId) ||
      (dto.semesterId !== undefined && dto.semesterId !== existing.semesterId);

    if (assignedCount > 0 && amountOrScopeChanged) {
      throw new ConflictException(
        `Cannot modify amount or academic scope because ${assignedCount} student fee record(s) are already assigned. Update the label/due date/status, or archive it and create a new version.`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const rec = await tx.feeStructure.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.category !== undefined ? { category: dto.category } : {}),
          ...(dto.academicYearId !== undefined ? { academicYearId: dto.academicYearId } : {}),
          ...(dto.courseId !== undefined ? { courseId: dto.courseId } : {}),
          ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
          ...(dto.semesterId !== undefined ? { semesterId: dto.semesterId } : {}),
          ...(dto.amountPaise !== undefined ? { amountPaise: dto.amountPaise } : {}),
          ...(dto.dueDate !== undefined ? { dueDate: dto.dueDate } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      });
      await this.audit.log(
        {
          actorId: user.id,
          actorName: user.name,
          role: user.role,
          action: 'UPDATE_FEE_STRUCTURE',
          module: 'Accounts',
          entityId: id,
          details: `Updated ${rec.name} (${rec.status}, ${rec.amountPaise} paise)`,
          oldValue: JSON.stringify({
            name: existing.name,
            amountPaise: existing.amountPaise,
            dueDate: existing.dueDate,
            status: existing.status,
          }),
          newValue: JSON.stringify({
            name: rec.name,
            amountPaise: rec.amountPaise,
            dueDate: rec.dueDate,
            status: rec.status,
          }),
        },
        tx,
      );
      return rec;
    });
    invalidateSharedCache('fees:structures');
    return updated;
  }

  @Roles(UserRole.ACCOUNTS)
  @Delete('fee-structures/:id')
  async deleteStructure(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const existing = await this.prisma.feeStructure.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Fee structure not found');

    const assignedCount = await this.prisma.studentFeeRecord.count({ where: { feeStructureId: id } });
    if (assignedCount > 0) {
      throw new ConflictException(
        `Cannot delete fee structure "${existing.name}" because ${assignedCount} student fee record(s) reference it. Archive it instead to prevent future assignments.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.feeStructure.delete({ where: { id } });
      await this.audit.log(
        {
          actorId: user.id,
          actorName: user.name,
          role: user.role,
          action: 'DELETE_FEE_STRUCTURE',
          module: 'Accounts',
          entityId: id,
          details: `Deleted unused fee structure ${existing.name} (${existing.version})`,
          oldValue: JSON.stringify({ name: existing.name, amountPaise: existing.amountPaise, version: existing.version }),
        },
        tx,
      );
    });
    invalidateSharedCache('fees:structures');
    return { deleted: true, id };
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('student-fees')
  async listStudentFees(
    @Query('status') status?: FeeDueStatus,
    @Query('page') page?: string,
    @Query('size') size?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const paging = this.parsePageParams(page, size);
    const validStatus = this.assertEnumFilter(status, Object.values(FeeDueStatus), 'status');
    if (!paging.requested) {
      return this.prisma.studentFeeRecord.findMany({
        where: { ...(validStatus ? { status: validStatus } : {}) },
        include: { student: { select: { rollNumber: true, name: true } } },
        orderBy: { createdAt: 'desc' },
      });
    }
    const validCategory = this.assertEnumFilter(category, Object.values(FeeCategory), 'category');
    const createdRange = this.parseListDateRange(dateFrom, dateTo);
    const where: Prisma.StudentFeeRecordWhereInput = {
      ...(validStatus ? { status: validStatus } : {}),
      ...(validCategory ? { category: validCategory } : {}),
      ...(createdRange ? { createdAt: createdRange } : {}),
      ...(search
        ? {
            OR: [
              { feeName: { contains: search, mode: 'insensitive' as const } },
              { student: { rollNumber: { contains: search, mode: 'insensitive' as const } } },
              { student: { name: { contains: search, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.studentFeeRecord.findMany({
        where,
        include: { student: { select: { rollNumber: true, name: true } } },
        skip: (paging.page - 1) * paging.size,
        take: paging.size,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.studentFeeRecord.count({ where }),
    ]);
    return this.paginatedResult(data, total, paging.page, paging.size);
  }

  @Roles(UserRole.ACCOUNTS)
  @Post('student-fees')
  async assignFeeToStudents(@CurrentUser() user: AuthUser, @Body() dto: AssignStudentFeeDto) {
    const fs = await this.prisma.feeStructure.findUnique({ where: { id: dto.feeStructureId } });
    if (!fs) throw new NotFoundException('Fee structure not found');
    if (fs.status === 'Archived') {
      throw new BadRequestException('Cannot assign an Archived fee structure to students');
    }
    const uniqueStudentIds = Array.from(new Set(dto.studentIds.filter(Boolean)));
    if (uniqueStudentIds.length === 0) throw new BadRequestException('Select at least one student');

    const created: Array<Record<string, any>> = [];
    await this.prisma.$transaction(async (tx) => {
      for (const studentId of uniqueStudentIds) {
        const existing = await tx.studentFeeRecord.findFirst({
          where: { studentId, feeStructureId: fs.id },
        });
        if (existing) continue;
        try {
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
        } catch (err) {
          // DB unique backstop (studentId+feeStructureId+feeName) lost a race: treat as already assigned.
          if ((err as { code?: string })?.code !== 'P2002') throw err;
        }
      }
      await this.audit.log(
        {
          actorId: user.id,
          actorName: user.name,
          role: user.role,
          action: 'ASSIGN_STUDENT_FEES',
          module: 'Accounts',
          entityId: fs.id,
          details: `Assigned ${fs.name} to ${created.length} student(s)`,
          newValue: JSON.stringify({ assignedCount: created.length, studentIds: created.map((r) => r.studentId) }),
        },
        tx,
      );
    });
    if (created.length > 0) {
      await syncActiveExamEligibilityForScope(this.prisma, { studentIds: created.map((r) => r.studentId) });
      await this.notifyFeeStudents({
        studentIds: created.map((r) => r.studentId),
        title: `New fee assigned — ${fs.name}`,
        message: `${fs.name} of ${formatPaise(fs.amountPaise)} has been assigned to you. Due date: ${dto.dueDate ?? fs.dueDate}.`,
        createdBy: user.name,
      });
    }
    return { assignedCount: created.length, records: created };
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Post('student-fees/:id/adjust')
  async adjustStudentFee(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: AdjustStudentFeeDto) {
    const fee = await this.prisma.studentFeeRecord.findUnique({ where: { id } });
    if (!fee) throw new NotFoundException('Student fee record not found');
    const nextAssigned = dto.assignedPaise ?? fee.assignedPaise;
    if (nextAssigned < fee.paidPaise) {
      throw new BadRequestException('Adjusted amount cannot be less than the amount already paid; excess payments must be handled through the refund process');
    }
    if (!dto.reason || dto.reason.trim().length < 6) {
      throw new BadRequestException('Adjustment requires a detailed reason (at least 6 characters)');
    }
    const nextOutstanding = Math.max(0, nextAssigned - fee.paidPaise);
    const nextStatus =
      nextOutstanding <= 0 ? FeeDueStatus.PAID : fee.paidPaise > 0 ? FeeDueStatus.PARTIAL : FeeDueStatus.UNPAID;
    const nextDueDate = dto.dueDate ?? fee.dueDate;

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
      if (fee.category === FeeCategory.EXAMINATION_FEE && nextStatus === FeeDueStatus.PAID) {
        await tx.examRegistration.updateMany({
          where: { studentId: fee.studentId, feePaid: false },
          data: { feePaid: true, status: ExamRegistrationStatus.CONFIRMED },
        });
      } else if (fee.category === FeeCategory.EXAMINATION_FEE && fee.status === FeeDueStatus.PAID && nextStatus !== FeeDueStatus.PAID) {
        await tx.examRegistration.updateMany({
          where: { studentId: fee.studentId, feePaid: true },
          data: { feePaid: false, status: ExamRegistrationStatus.PENDING_PAYMENT, verificationStatus: 'PAYMENT_PENDING' },
        });
      }
      await this.audit.log(
        {
          actorId: user.id,
          actorName: user.name,
          role: user.role,
          action: 'ADJUST_STUDENT_FEE',
          module: 'Accounts',
          entityId: id,
          details: `${fee.feeName} adjusted to ${nextAssigned} paise (outstanding ${nextOutstanding}): ${dto.reason.trim()}`,
          oldValue: JSON.stringify({ assignedPaise: fee.assignedPaise, outstandingPaise: fee.outstandingPaise, status: fee.status, dueDate: fee.dueDate }),
          newValue: JSON.stringify({ assignedPaise: nextAssigned, outstandingPaise: nextOutstanding, status: nextStatus, dueDate: nextDueDate }),
        },
        tx,
      );
      return rec;
    });
    await syncActiveExamEligibilityForScope(this.prisma, { studentId: fee.studentId });
    await this.notifyFeeStudents({
      studentIds: [fee.studentId],
      title: `Fee balance adjusted — ${fee.feeName}`,
      message: `Your ${fee.feeName} balance was adjusted to ${formatPaise(nextAssigned)} (outstanding ${formatPaise(nextOutstanding)}). Reason: ${dto.reason.trim()}`,
      createdBy: user.name,
    });
    return updated;
  }

  @Roles(UserRole.ACCOUNTS)
  @Post('student-fees/:id/offline-payment')
  async recordOfflinePayment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RecordOfflinePaymentDto,
  ) {
    const fee = await this.prisma.studentFeeRecord.findUnique({ where: { id } });
    if (!fee) throw new NotFoundException('Student fee record not found');
    if (fee.outstandingPaise <= 0) {
      throw new BadRequestException('Fee record is already cleared');
    }
    const payPaise = dto.amountPaise ?? fee.outstandingPaise;
    if (payPaise <= 0 || payPaise > fee.outstandingPaise) {
      throw new BadRequestException(
        `Offline payment amount (${payPaise} paise) must be between 1 and outstanding balance (${fee.outstandingPaise} paise)`,
      );
    }
    const refTrim = dto.referenceNumber?.trim() || '';
    if (dto.paymentMode !== 'CASH' && !refTrim) {
      throw new BadRequestException(`Reference / DD / Challan number is required for ${dto.paymentMode} payments`);
    }

    const paymentDate = dto.paymentDate?.trim() || new Date().toISOString().slice(0, 10);
    const gatewayTxId = `OFFLINE-${dto.paymentMode}-${randomBytes(6).toString('hex').toUpperCase()}`;
    const noteParts = [
      `Mode=${dto.paymentMode}`,
      refTrim ? `Ref=${refTrim}` : null,
      `Date=${paymentDate}`,
      `RecordedBy=${user.name}`,
      dto.remarks?.trim() ? `Remarks=${dto.remarks.trim()}` : null,
    ].filter(Boolean);

    const { txRecord, settled } = await this.prisma.$transaction(async (tx) => {
      const createdTx = await tx.paymentTransaction.create({
        data: {
          studentFeeRecordId: fee.id,
          studentId: fee.studentId,
          gatewayTxId,
          amountPaise: payPaise,
          status: TransactionStatus.SUCCESSFUL,
          reconciliationNote: noteParts.join(' | '),
          completedAt: new Date(),
        },
      });
      const receipt = await this.settleSuccessfulPayment(
        tx,
        {
          id: createdTx.id,
          studentId: fee.studentId,
          amountPaise: payPaise,
          studentFeeRecord: fee,
        },
        { allowPartial: true },
      );
      await this.audit.log(
        {
          actorId: user.id,
          actorName: user.name,
          role: user.role,
          action: 'RECORD_OFFLINE_PAYMENT',
          module: 'Accounts',
          entityId: fee.id,
          details: `${fee.feeName}: ${payPaise} paise via ${dto.paymentMode}${refTrim ? ` (${refTrim})` : ''} -> ${receipt.receiptNumber}`,
          newValue: JSON.stringify({
            transactionId: createdTx.id,
            gatewayTxId,
            receiptNumber: receipt.receiptNumber,
            paymentMode: dto.paymentMode,
            referenceNumber: refTrim || undefined,
            paymentDate,
            amountPaise: payPaise,
          }),
        },
        tx,
      );
      return { txRecord: createdTx, settled: receipt };
    });

    await this.renderReceiptArtifact(settled);
    if (settled.notificationId) {
      await this.dispatcher.dispatch(settled.notificationId);
    }
    await syncActiveExamEligibilityForScope(this.prisma, { studentId: fee.studentId });

    const updatedFee = await this.prisma.studentFeeRecord.findUnique({ where: { id } });
    return {
      transaction: txRecord,
      receipt: settled,
      studentFeeRecord: updatedFee,
    };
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
      if (existing) {
        // Cross-student isolation: never confirm another student's transaction exists.
        if (existing.studentId !== user.studentId) {
          throw new NotFoundException('Payment transaction not found');
        }
        return existing;
      }
    }
    const fee = await this.prisma.studentFeeRecord.findUnique({ where: { id: dto.studentFeeRecordId } });
    if (!fee || fee.studentId !== user.studentId) throw new NotFoundException('Fee record not found');
    if (fee.outstandingPaise <= 0) throw new BadRequestException('Fee already cleared');

    await this.supersedeActiveOrders(this.prisma, fee.id);
    const gatewayTxId = this.newGatewayTxId();
    try {
      return await this.prisma.$transaction(async (tx) => {
      const created = await tx.paymentTransaction.create({
        data: {
          studentFeeRecordId: fee.id,
          studentId: user.studentId!,
          gatewayTxId,
          idempotencyKey: dto.idempotencyKey,
          amountPaise: fee.outstandingPaise,
          status: TransactionStatus.INITIATED,
        },
      });
      await this.audit.log(
        {
          actorId: user.id,
          actorName: user.name,
          role: user.role,
          action: 'PAYMENT_INITIATED',
          module: 'Accounts',
          entityId: created.id,
          details: `${gatewayTxId} initiated for ${fee.feeName} (${fee.outstandingPaise} paise)`,
          newValue: JSON.stringify({ gatewayTxId, amountPaise: fee.outstandingPaise, studentFeeRecordId: fee.id }),
        },
        tx,
      );
        return created;
      });
    } catch (err) {
      // Concurrent duplicate initiate with the same idempotency key lost the DB unique race.
      if ((err as { code?: string })?.code === 'P2002' && dto.idempotencyKey) {
        const existing = await this.prisma.paymentTransaction.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
        if (existing && existing.studentId === user.studentId) return existing;
        if (existing) throw new NotFoundException('Payment transaction not found');
      }
      throw err;
    }
  }

  private readonly DUMMY_RZP_KEY_ID = process.env.RAZORPAY_SANDBOX_KEY_ID?.trim() || 'rzp_test_dummy_scanner';

  private sandboxSecret(): string {
    const secret = process.env.RAZORPAY_SANDBOX_SECRET;
    if (!secret) {
      throw new ServiceUnavailableException('Sandbox payment secret is not configured (RAZORPAY_SANDBOX_SECRET)');
    }
    return secret;
  }

  private razorpayKeys(): { keyId: string; keySecret: string } | null {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (keyId && keySecret) return { keyId, keySecret };
    return null;
  }

  private razorpaySecretForMode(mode: string): string {
    const keys = this.razorpayKeys();
    if (keys) return keys.keySecret;
    if (mode === 'dummy' && process.env.NODE_ENV !== 'production') {
      return this.sandboxSecret();
    }
    throw new ServiceUnavailableException('Razorpay payment verification key is not configured');
  }

  private newGatewayTxId(): string {
    return `GW-PAY-${Date.now().toString(36).toUpperCase()}-${randomBytes(6).toString('hex').toUpperCase()}`;
  }

  /**
   * Compare-and-swap claim of a payment transaction for settlement/next transition.
   * Exactly one concurrent caller wins (count=1); losers get false and must treat the
   * operation as an idempotent replay. Falls back to plain update only when the
   * (mock) client has no updateMany.
   */
  private async claimTransaction(
    tx: Pick<Prisma.TransactionClient, 'paymentTransaction'>,
    txId: string,
    fromStatuses: TransactionStatus[],
    data: Prisma.PaymentTransactionUpdateManyMutationInput,
  ): Promise<boolean> {
    if (typeof tx.paymentTransaction?.updateMany === 'function') {
      const res = await tx.paymentTransaction.updateMany({
        where: { id: txId, status: { in: fromStatuses } },
        data,
      });
      return res.count > 0;
    }
    await tx.paymentTransaction.update({ where: { id: txId }, data });
    return true;
  }

  /** Routes a transaction to RECONCILIATION_REQUIRED without settling any amount. */
  private async markTransactionReconciliationRequired(txId: string, note: string, gatewayEventId?: string) {
    return this.prisma.paymentTransaction.update({
      where: { id: txId },
      data: {
        status: TransactionStatus.RECONCILIATION_REQUIRED,
        reconciliationNote: note,
        ...(gatewayEventId ? { gatewayEventId } : {}),
      },
    });
  }

  /**
   * Atomic sequential receipt number allocation (DB-2).
   * The increment runs inside the settlement transaction on the ReceiptSequence
   * row (financialYear PK), so concurrent settlements serialize on that row and
   * can never allocate the same number; a rolled-back settlement also rolls back
   * its allocation. Numbers are MONOTONIC per financial year and never reused
   * once issued. Gapless numbering is NOT guaranteed (e.g. a losing concurrent
   * transaction that allocated before a serialization failure) and is not claimed.
   */
  private async allocateReceiptNumber(tx: Pick<Prisma.TransactionClient, 'receiptSequence'>): Promise<string> {
    const financialYear = new Date().getFullYear();
    const seq = await tx.receiptSequence.upsert({
      where: { financialYear },
      create: { financialYear, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    return `RCP-${financialYear}-${String(seq.lastNumber).padStart(6, '0')}`;
  }

  // MR-P2-01: opt-in server-side pagination. Requests without page/size keep the
  // legacy bare-array response untouched (Admin/Student consumers depend on it);
  // requests with page and/or size get {data,total,page,size,totalPages} computed
  // at query level with skip/take + count under the same filters.
  private parsePageParams(page?: string, size?: string): { requested: boolean; page: number; size: number } {
    const requested = page !== undefined || size !== undefined;
    const parsedPage = Math.floor(Number(page));
    const parsedSize = Math.floor(Number(size));
    return {
      requested,
      page: Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1,
      size: Number.isFinite(parsedSize) && parsedSize >= 1 ? Math.min(100, parsedSize) : 25,
    };
  }

  private paginatedResult<T>(data: T[], total: number, page: number, size: number) {
    return { data, total, page, size, totalPages: Math.max(1, Math.ceil(total / size)) };
  }

  /** Parses dateFrom/dateTo into a Prisma created-style range; date-only `to` is inclusive (lt next day). */
  private parseListDateRange(dateFrom?: string, dateTo?: string): { gte?: Date; lt?: Date } | undefined {
    if (!dateFrom && !dateTo) return undefined;
    const range: { gte?: Date; lt?: Date } = {};
    const parse = (value: string, label: string) => {
      const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
      const d = new Date(isDateOnly ? `${value}T00:00:00.000Z` : value);
      if (Number.isNaN(d.getTime())) throw new BadRequestException(`Invalid ${label} date filter`);
      return { d, isDateOnly };
    };
    if (dateFrom) range.gte = parse(dateFrom, 'dateFrom').d;
    if (dateTo) {
      const { d, isDateOnly } = parse(dateTo, 'dateTo');
      if (isDateOnly) d.setUTCDate(d.getUTCDate() + 1);
      range.lt = d;
    }
    return range;
  }

  private assertEnumFilter<T extends string>(value: string | undefined, allowed: readonly T[], label: string): T | undefined {
    if (!value) return undefined;
    if (!(allowed as readonly string[]).includes(value)) throw new BadRequestException(`Invalid ${label} filter`);
    return value as T;
  }

  /** Marks still-open orders/transactions for a fee as superseded by a newer payment attempt. History rows are kept, never deleted. */
  private async supersedeActiveOrders(
    tx: Pick<Prisma.TransactionClient, 'paymentOrder' | 'paymentTransaction'>,
    studentFeeRecordId: string,
    keepTransactionId?: string,
  ) {
    if (typeof tx.paymentOrder?.updateMany === 'function') {
      await tx.paymentOrder.updateMany({
        where: {
          studentFeeRecordId,
          status: { in: ['Created', 'Scanned'] },
          ...(keepTransactionId ? { transactionId: { not: keepTransactionId } } : {}),
        },
        data: { status: 'Expired' },
      });
    }
    if (typeof tx.paymentTransaction?.updateMany === 'function') {
      await tx.paymentTransaction.updateMany({
        where: {
          studentFeeRecordId,
          status: { in: [TransactionStatus.INITIATED, TransactionStatus.GATEWAY_PROCESSING] },
          ...(keepTransactionId ? { id: { not: keepTransactionId } } : {}),
        },
        data: {
          status: TransactionStatus.FAILED,
          reconciliationNote: 'Superseded by a newer payment attempt for the same fee',
          completedAt: new Date(),
        },
      });
    }
  }

  private async notifyFeeStudents(params: {
    studentIds?: string[];
    branchId?: string;
    semesterId?: string;
    title: string;
    message: string;
    createdBy: string;
  }) {
    const targets: Array<{ targetStudentId?: string; targetBranchId?: string; targetSemesterId?: string }> =
      params.studentIds?.length
        ? params.studentIds.map((studentId) => ({ targetStudentId: studentId }))
        : [{ targetBranchId: params.branchId, targetSemesterId: params.semesterId }];
    for (const target of targets) {
      const notification = await this.prisma.notification.create({
        data: {
          title: params.title,
          message: params.message,
          type: NotificationType.FEE,
          targetRoles: [UserRole.STUDENT],
          createdBy: params.createdBy,
          ...target,
        },
      });
      await this.dispatcher.dispatch(notification.id);
    }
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
          throw new NotFoundException('Payment transaction not found');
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
    const gatewayTxId = this.newGatewayTxId();

    // Single active attempt per fee record: supersede still-open siblings
    // (history rows are kept, marked Expired/FAILED — never deleted).
    await this.supersedeActiveOrders(this.prisma, fee.id);

    let transaction;
    try {
      transaction = await this.prisma.paymentTransaction.create({
        data: {
          studentFeeRecordId: fee.id,
          studentId: user.studentId,
          gatewayTxId,
          idempotencyKey: dto.idempotencyKey,
          amountPaise: fee.outstandingPaise,
          status: TransactionStatus.INITIATED,
        },
      });
    } catch (err) {
      // Lost a concurrent idempotency-key unique race: replay the winner's order.
      if ((err as { code?: string })?.code === 'P2002' && dto.idempotencyKey) {
        const existingTx = await this.prisma.paymentTransaction.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          include: { paymentOrder: true, studentFeeRecord: true },
        });
        if (existingTx?.paymentOrder) {
          if (existingTx.studentId !== user.studentId) throw new NotFoundException('Payment transaction not found');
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
      throw err;
    }

    let orderId: string;
    try {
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
    } catch (err) {
      // Orphan cleanup: never strand an INITIATED transaction after gateway failure.
      await this.prisma.paymentTransaction.update({
        where: { id: transaction.id },
        data: {
          status: TransactionStatus.FAILED,
          completedAt: new Date(),
          reconciliationNote: `Gateway order creation failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        },
      }).catch(() => undefined);
      throw err;
    }

    let order;
    try {
      order = await this.prisma.$transaction(async (tx) => {
        const created = await tx.paymentOrder.create({
          data: {
            orderId,
            transactionId: transaction.id,
            studentId: user.studentId!,
            studentFeeRecordId: fee.id,
            amountPaise: fee.outstandingPaise,
            currency: 'INR',
            mode,
            status: 'Created',
          },
        });
        await this.audit.log(
          {
            actorId: user.id,
            actorName: user.name,
            role: user.role,
            action: 'RAZORPAY_ORDER_CREATED',
            module: 'Accounts',
            entityId: created.id,
            details: `${orderId} for ${fee.feeName} (${fee.outstandingPaise} paise) via ${transaction.gatewayTxId} [${mode}]`,
          },
          tx,
        );
        return created;
      });
    } catch (err) {
      await this.prisma.paymentTransaction.update({
        where: { id: transaction.id },
        data: {
          status: TransactionStatus.FAILED,
          completedAt: new Date(),
          reconciliationNote: `Payment order persistence failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        },
      }).catch(() => undefined);
      if ((err as { code?: string })?.code === 'P2002' && dto.idempotencyKey) {
        const existingTx = await this.prisma.paymentTransaction.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          include: { paymentOrder: true, studentFeeRecord: true },
        });
        if (existingTx?.paymentOrder) {
          if (existingTx.studentId !== user.studentId) throw new NotFoundException('Payment transaction not found');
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
        throw new ConflictException('A payment attempt for this fee is already in progress; please retry');
      }
      throw err;
    }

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
    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.paymentOrder.update({
        where: { id: order.id },
        data: { paymentId, signature, status: 'Scanned' },
      });
      await tx.paymentTransaction.update({
        where: { id: order.transactionId },
        data: { status: TransactionStatus.GATEWAY_PROCESSING },
      });
      await this.audit.log(
        {
          actorId: user.id,
          actorName: user.name,
          role: user.role,
          action: 'RAZORPAY_QR_SCANNED',
          module: 'Accounts',
          entityId: order.id,
          details: `Sandbox QR scan produced ${paymentId} for ${order.orderId} [dummy, non-production]`,
          newValue: JSON.stringify({ paymentId, status: 'Scanned' }),
        },
        tx,
      );
      return updated;
    });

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
      await this.prisma.$transaction(async (tx) => {
        await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'Failed' } });
        await tx.paymentTransaction.update({
          where: { id: order.transactionId },
          data: { status: TransactionStatus.FAILED, completedAt: new Date(), reconciliationNote: 'Razorpay signature verification failed' },
        });
        await this.audit.log(
          {
            actorId: user.id,
            actorName: user.name,
            role: user.role,
            action: 'RAZORPAY_VERIFY_FAILED',
            module: 'Accounts',
            entityId: order.id,
            details: `Signature mismatch for ${order.orderId} / ${dto.razorpayPaymentId}`,
          },
          tx,
        );
      });
      throw new UnauthorizedException('Invalid payment signature');
    }

    const txRecord = await this.prisma.paymentTransaction.findUnique({
      where: { id: order.transactionId },
      include: { studentFeeRecord: true },
    });
    if (!txRecord) throw new NotFoundException('Gateway transaction not found');
    if (txRecord.studentId !== user.studentId || txRecord.studentFeeRecordId !== order.studentFeeRecordId) {
      throw new NotFoundException('Gateway transaction not found');
    }
    if (txRecord.amountPaise !== order.amountPaise) {
      await this.markTransactionReconciliationRequired(
        txRecord.id,
        `Amount mismatch: order ${order.amountPaise} paise, transaction ${txRecord.amountPaise} paise`,
      );
      throw new BadRequestException('Payment amount mismatch; the transaction has been routed to reconciliation and no amount was settled');
    }

    const receiptsToRender: { receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null; notificationId: string }[] = [];
    try {
      await this.prisma.$transaction(async (tx) => {
        // CAS claim: exactly one concurrent verifier/webhook settles this transaction.
        const claimed = await this.claimTransaction(tx, txRecord.id, [
          TransactionStatus.INITIATED,
          TransactionStatus.GATEWAY_PROCESSING,
          TransactionStatus.PENDING,
          TransactionStatus.RECONCILIATION_REQUIRED,
        ], { status: TransactionStatus.SUCCESSFUL, completedAt: new Date() });
        if (!claimed) throw new SettlementAlreadyClaimedError();
        receiptsToRender.push(await this.settleSuccessfulPayment(tx, txRecord));
        await tx.paymentOrder.update({
          where: { id: order.id },
          data: { status: 'Paid', paidAt: new Date(), paymentId: dto.razorpayPaymentId, signature: dto.razorpaySignature },
        });
        await this.audit.log(
          {
            actorId: user.id,
            actorName: user.name,
            role: user.role,
            action: 'RAZORPAY_VERIFY_SUCCESS',
            module: 'Accounts',
            entityId: order.id,
            details: `${order.orderId} / ${dto.razorpayPaymentId} settled ${order.amountPaise} paise for ${order.studentFeeRecord.feeName}`,
            newValue: JSON.stringify({ amountPaise: order.amountPaise, paymentId: dto.razorpayPaymentId, receiptNumber: receiptsToRender[0]?.receiptNumber }),
          },
          tx,
        );
      });
    } catch (err) {
      if (err instanceof SettlementAlreadyClaimedError) {
        return { verified: true, idempotent: true, orderId: order.orderId };
      }
      if (err instanceof SettlementAmountMismatchError) {
        await this.markTransactionReconciliationRequired(
          txRecord.id,
          `Amount mismatch at settlement: gateway confirmed ${err.receivedPaise} paise, outstanding ${err.expectedPaise} paise`,
        );
        throw new BadRequestException('Payment amount mismatch; the transaction has been routed to reconciliation and no amount was settled');
      }
      throw err;
    }

    for (const receipt of receiptsToRender) {
      await this.renderReceiptArtifact(receipt);
      if (receipt.notificationId) await this.dispatcher.dispatch(receipt.notificationId);
    }
    await syncActiveExamEligibilityForScope(this.prisma, { studentId: user.studentId });

    return {
      verified: true,
      orderId: order.orderId,
      paymentId: dto.razorpayPaymentId,
      receiptNumber: receiptsToRender[0]?.receiptNumber ?? null,
    };
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fees/razorpay/orders')
  async listRazorpayOrders(
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('size') size?: string,
    @Query('search') search?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const paging = this.parsePageParams(page, size);
    if (!paging.requested) {
      return this.prisma.paymentOrder.findMany({
        where: { ...(status ? { status } : {}) },
        include: {
          student: { select: { rollNumber: true, name: true } },
          studentFeeRecord: { select: { feeName: true, category: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
    }
    const createdRange = this.parseListDateRange(dateFrom, dateTo);
    const where: Prisma.PaymentOrderWhereInput = {
      ...(status ? { status } : {}),
      ...(createdRange ? { createdAt: createdRange } : {}),
      ...(search
        ? {
            OR: [
              { orderId: { contains: search, mode: 'insensitive' as const } },
              { paymentId: { contains: search, mode: 'insensitive' as const } },
              { student: { rollNumber: { contains: search, mode: 'insensitive' as const } } },
              { student: { name: { contains: search, mode: 'insensitive' as const } } },
              { studentFeeRecord: { feeName: { contains: search, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.paymentOrder.findMany({
        where,
        include: {
          student: { select: { rollNumber: true, name: true } },
          studentFeeRecord: { select: { feeName: true, category: true } },
        },
        skip: (paging.page - 1) * paging.size,
        take: paging.size,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.paymentOrder.count({ where }),
    ]);
    return this.paginatedResult(data, total, paging.page, paging.size);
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

    const feeSnapshot = order.studentFeeRecord;
    let refundNotificationId: string | undefined;
    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      const liveFee = typeof tx.studentFeeRecord?.findUnique === 'function'
        ? await tx.studentFeeRecord.findUnique({ where: { id: feeSnapshot.id } })
        : null;
      const fee = liveFee ?? feeSnapshot;
      const paidAfter = Math.max(0, fee.paidPaise - refundAmount);
      const outstandingAfter = fee.assignedPaise - paidAfter;
      const feeStatus = outstandingAfter <= 0 ? FeeDueStatus.PAID : paidAfter > 0 ? FeeDueStatus.PARTIAL : FeeDueStatus.UNPAID;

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
      if (fee.category === FeeCategory.CONDONATION_FEE && outstandingAfter > 0) {
        // Reverse the settlement-time condonation activation (fees-side only).
        if (typeof tx.eligibilityRecord?.findMany === 'function') {
          const paidCondonations = await tx.eligibilityRecord.findMany({
            where: { studentId: order.studentId, condonationStatus: CondonationStatus.APPROVED_AND_PAID },
            select: { id: true },
          });
          for (const elig of paidCondonations) {
            await tx.eligibilityRecord.update({
              where: { id: elig.id },
              data: {
                feeCleared: false,
                status: EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK,
                condonationStatus: CondonationStatus.REQUESTED,
                reasonCode: 'CONDONATION_FEE_REFUNDED',
              },
            });
          }
        } else if (typeof tx.eligibilityRecord?.updateMany === 'function') {
          await tx.eligibilityRecord.updateMany({
            where: { studentId: order.studentId, condonationStatus: CondonationStatus.APPROVED_AND_PAID },
            data: {
              feeCleared: false,
              status: EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK,
              condonationStatus: CondonationStatus.REQUESTED,
              reasonCode: 'CONDONATION_FEE_REFUNDED',
            },
          });
        }
      }
      if (fee.category === FeeCategory.REVALUATION_FEE && outstandingAfter > 0) {
        await tx.revaluationRequest.updateMany({
          where: { feeRecordId: fee.id },
          data: { feePaid: false, status: 'Pending' },
        });
      }
      const notification = await tx.notification.create({
        data: {
          title: 'Payment Refunded',
          message: `Refund ${refundId} of ${formatPaise(refundAmount)} was issued for ${fee.feeName}.`,
          type: NotificationType.FEE,
          targetRoles: [UserRole.STUDENT, UserRole.ACCOUNTS],
          targetStudentId: order.studentId,
          createdBy: user.name,
        },
      });
      refundNotificationId = notification.id;
      await this.audit.log(
        {
          actorId: user.id,
          actorName: user.name,
          role: user.role,
          action: 'REFUND_ISSUED',
          module: 'Accounts',
          entityId: order.id,
          details: `${refundId} (${refundAmount} paise) for ${order.orderId}: ${dto.reason ?? 'no reason given'}`,
          oldValue: JSON.stringify({ status: order.status, paidPaise: fee.paidPaise, outstandingPaise: fee.outstandingPaise }),
          newValue: JSON.stringify({ status: 'Refunded', refundId, refundAmountPaise: refundAmount, paidPaise: paidAfter, outstandingPaise: outstandingAfter }),
        },
        tx,
      );
      return uOrder;
    });
    await syncActiveExamEligibilityForScope(this.prisma, { studentId: order.studentId });
    if (refundNotificationId) await this.dispatcher.dispatch(refundNotificationId);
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
      // Stable dedupe id persisted on the transaction (gatewayEventId unique).
      const gatewayEventId = `rzp:${paymentId}`;
      if (txRecord.amountPaise !== order.amountPaise) {
        await this.markTransactionReconciliationRequired(
          txRecord.id,
          `Amount mismatch: order ${order.amountPaise} paise, transaction ${txRecord.amountPaise} paise`,
          gatewayEventId,
        );
        return { handled: false, reconciliationRequired: true, orderId: order.orderId };
      }
      const receiptsToRender: { receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null; notificationId: string }[] = [];
      try {
        await this.prisma.$transaction(async (tx) => {
          const claimed = await this.claimTransaction(tx, txRecord.id, [
            TransactionStatus.INITIATED,
            TransactionStatus.GATEWAY_PROCESSING,
            TransactionStatus.PENDING,
            TransactionStatus.RECONCILIATION_REQUIRED,
          ], { status: TransactionStatus.SUCCESSFUL, completedAt: new Date(), gatewayEventId });
          if (!claimed) throw new SettlementAlreadyClaimedError();
          receiptsToRender.push(await this.settleSuccessfulPayment(tx, txRecord));
          await tx.paymentOrder.update({
            where: { id: order.id },
            data: { status: 'Paid', paidAt: new Date(), paymentId },
          });
          await this.audit.log(
            {
              actorName: 'Razorpay Webhook',
              role: 'SYSTEM',
              action: 'RAZORPAY_WEBHOOK_SETTLED',
              module: 'Accounts',
              entityId: order.id,
              details: `${order.orderId} / ${paymentId} settled ${order.amountPaise} paise via payment.captured`,
              newValue: JSON.stringify({ amountPaise: order.amountPaise, paymentId, gatewayEventId }),
            },
            tx,
          );
        });
      } catch (err) {
        if (err instanceof SettlementAlreadyClaimedError) {
          return { idempotent: true, orderId: order.orderId };
        }
        if (err instanceof SettlementAmountMismatchError) {
          await this.markTransactionReconciliationRequired(
            txRecord.id,
            `Amount mismatch at settlement: gateway confirmed ${err.receivedPaise} paise, outstanding ${err.expectedPaise} paise`,
            gatewayEventId,
          );
          return { handled: false, reconciliationRequired: true, orderId: order.orderId };
        }
        throw err;
      }
      for (const receipt of receiptsToRender) {
        await this.renderReceiptArtifact(receipt);
        if (receipt.notificationId) await this.dispatcher.dispatch(receipt.notificationId);
      }
      await syncActiveExamEligibilityForScope(this.prisma, { studentId: order.studentId });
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
      const feeSnapshot = order.studentFeeRecord;
      let refundNotificationId: string | undefined;
      await this.prisma.$transaction(async (tx) => {
        const liveFee = typeof tx.studentFeeRecord?.findUnique === 'function'
          ? await tx.studentFeeRecord.findUnique({ where: { id: feeSnapshot.id } })
          : null;
        const fee = liveFee ?? feeSnapshot;
        const paidAfter = Math.max(0, fee.paidPaise - order.amountPaise);
        const outstandingAfter = fee.assignedPaise - paidAfter;
        const feeStatus = outstandingAfter <= 0 ? FeeDueStatus.PAID : paidAfter > 0 ? FeeDueStatus.PARTIAL : FeeDueStatus.UNPAID;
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
        if (fee.category === FeeCategory.CONDONATION_FEE && outstandingAfter > 0) {
          if (typeof tx.eligibilityRecord?.findMany === 'function') {
            const paidCondonations = await tx.eligibilityRecord.findMany({
              where: { studentId: order.studentId, condonationStatus: CondonationStatus.APPROVED_AND_PAID },
              select: { id: true },
            });
            for (const elig of paidCondonations) {
              await tx.eligibilityRecord.update({
                where: { id: elig.id },
                data: {
                  feeCleared: false,
                  status: EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK,
                  condonationStatus: CondonationStatus.REQUESTED,
                  reasonCode: 'CONDONATION_FEE_REFUNDED',
                },
              });
            }
          } else if (typeof tx.eligibilityRecord?.updateMany === 'function') {
            await tx.eligibilityRecord.updateMany({
              where: { studentId: order.studentId, condonationStatus: CondonationStatus.APPROVED_AND_PAID },
              data: {
                feeCleared: false,
                status: EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK,
                condonationStatus: CondonationStatus.REQUESTED,
                reasonCode: 'CONDONATION_FEE_REFUNDED',
              },
            });
          }
        }
        if (fee.category === FeeCategory.REVALUATION_FEE && outstandingAfter > 0) {
          await tx.revaluationRequest.updateMany({
            where: { feeRecordId: fee.id },
            data: { feePaid: false, status: 'Pending' },
          });
        }
        const notification = await tx.notification.create({
          data: {
            title: 'Payment Refunded',
            message: `Refund ${entity?.id ?? ''} of ${formatPaise(order.amountPaise)} was issued for ${fee.feeName}.`,
            type: NotificationType.FEE,
            targetRoles: [UserRole.STUDENT, UserRole.ACCOUNTS],
            targetStudentId: order.studentId,
            createdBy: 'Razorpay Webhook',
          },
        });
        refundNotificationId = notification.id;
      });
      await syncActiveExamEligibilityForScope(this.prisma, { studentId: order.studentId });
      if (refundNotificationId) await this.dispatcher.dispatch(refundNotificationId);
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
    let updated: any;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        // CAS transition: duplicate/concurrent callbacks cannot re-claim the transaction.
        const claimed = await this.claimTransaction(
          tx,
          txRecord.id,
          [TransactionStatus.INITIATED, TransactionStatus.GATEWAY_PROCESSING, TransactionStatus.PENDING, TransactionStatus.RECONCILIATION_REQUIRED],
          {
            gatewayEventId: dto.gatewayEventId,
            status: dto.outcome,
            completedAt: dto.outcome === TransactionStatus.PENDING ? null : new Date(),
          },
        );
        if (!claimed) throw new SettlementAlreadyClaimedError();
        const updatedTx = await tx.paymentTransaction.findUnique({ where: { id: txRecord.id } });

        if (dto.outcome === TransactionStatus.SUCCESSFUL) {
          receiptsToRender.push(await this.settleSuccessfulPayment(tx, txRecord));
          if (linkedOrder && linkedOrder.status !== 'Paid') {
            await tx.paymentOrder.update({
              where: { id: linkedOrder.id },
              data: { status: 'Paid', paidAt: new Date() },
            });
          }
          await this.audit.log(
            {
              actorName: 'Payment Gateway Webhook',
              role: 'SYSTEM',
              action: 'GATEWAY_WEBHOOK_SETTLED',
              module: 'Accounts',
              entityId: txRecord.id,
              details: `Gateway event ${dto.gatewayEventId} settled ${dto.amountPaise} paise for ${txRecord.gatewayTxId}`,
              newValue: JSON.stringify({ amountPaise: dto.amountPaise, gatewayEventId: dto.gatewayEventId, status: dto.outcome }),
            },
            tx,
          );
        }
        return updatedTx;
      });
    } catch (err) {
      if (err instanceof SettlementAlreadyClaimedError) {
        const current = await this.prisma.paymentTransaction.findUnique({ where: { id: txRecord.id } });
        return { idempotent: true, transaction: current };
      }
      if (err instanceof SettlementAmountMismatchError) {
        const marked = await this.markTransactionReconciliationRequired(
          txRecord.id,
          `Amount mismatch at settlement: gateway confirmed ${err.receivedPaise} paise, outstanding ${err.expectedPaise} paise`,
          dto.gatewayEventId,
        );
        return marked;
      }
      throw err;
    }

    for (const receipt of receiptsToRender) {
      await this.renderReceiptArtifact(receipt);
      if (receipt.notificationId) await this.dispatcher.dispatch(receipt.notificationId);
    }
    await syncActiveExamEligibilityForScope(this.prisma, { studentId: txRecord.studentId });

    return updated;
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fees/transactions')
  async listTransactions(
    @Query('status') status?: TransactionStatus,
    @Query('page') page?: string,
    @Query('size') size?: string,
    @Query('search') search?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const paging = this.parsePageParams(page, size);
    const validStatus = this.assertEnumFilter(status, Object.values(TransactionStatus), 'status');
    if (!paging.requested) {
      return this.prisma.paymentTransaction.findMany({
        where: { ...(validStatus ? { status: validStatus } : {}) },
        relationLoadStrategy: 'join',
        include: { student: { select: { rollNumber: true, name: true } }, receipt: true },
        orderBy: { initiatedAt: 'desc' },
      });
    }
    const initiatedRange = this.parseListDateRange(dateFrom, dateTo);
    const where: Prisma.PaymentTransactionWhereInput = {
      ...(validStatus ? { status: validStatus } : {}),
      ...(initiatedRange ? { initiatedAt: initiatedRange } : {}),
      ...(search
        ? {
            OR: [
              { gatewayTxId: { contains: search, mode: 'insensitive' as const } },
              { student: { rollNumber: { contains: search, mode: 'insensitive' as const } } },
              { student: { name: { contains: search, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.paymentTransaction.findMany({
        where,
        relationLoadStrategy: 'join',
        include: { student: { select: { rollNumber: true, name: true } }, receipt: true },
        skip: (paging.page - 1) * paging.size,
        take: paging.size,
        orderBy: [{ initiatedAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.paymentTransaction.count({ where }),
    ]);
    return this.paginatedResult(data, total, paging.page, paging.size);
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
    // Structured transaction reference is mandatory proof for a manual RECONCILED
    // settlement (A-04); a free-text reason alone never settles money.
    const gatewayReference = dto.gatewayReference?.trim() ?? '';
    if (dto.resolution === TransactionStatus.RECONCILED && !gatewayReference) {
      throw new BadRequestException('Reconciliation to RECONCILED requires a structured gateway reference');
    }
    const reconciliationNote = `[${txRecord.status}->${dto.resolution} by ${user.name}] ${dto.reason.trim()}${gatewayReference ? ` | GatewayRef: ${gatewayReference}` : ''}`;

    const reconciledReceipts: { receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null; notificationId: string }[] = [];
    let reconciledNotifId: string | null = null;
    let resolved;
    try {
      resolved = await this.prisma.$transaction(async (tx) => {
        const claimed = await this.claimTransaction(
          tx,
          txId,
          dto.resolution === TransactionStatus.RECONCILED
            ? [TransactionStatus.PENDING, TransactionStatus.GATEWAY_PROCESSING, TransactionStatus.RECONCILIATION_REQUIRED]
            : [TransactionStatus.INITIATED, TransactionStatus.PENDING, TransactionStatus.GATEWAY_PROCESSING, TransactionStatus.RECONCILIATION_REQUIRED],
          {
            status: dto.resolution,
            reconciliationNote,
            completedAt: new Date(),
          },
        );
        if (!claimed) {
          throw new ConflictException(`Transaction ${txRecord.gatewayTxId} is already settled (${txRecord.status})`);
        }
        const updatedTx = await tx.paymentTransaction.findUnique({ where: { id: txId } });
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
          reconciledNotifId = settled.notificationId || null;
          if (!txRecord.receipt) {
            reconciledReceipts.push(settled);
          }
        }
        await this.audit.log(
          {
            actorId: user.id,
            actorName: user.name,
            role: user.role,
            action: 'RECONCILE_PAYMENT',
            module: 'Accounts',
            entityId: txId,
            details: `${txRecord.gatewayTxId} -> ${dto.resolution}: ${dto.reason.trim()}${gatewayReference ? ` [GatewayRef: ${gatewayReference}]` : ''}`,
            oldValue: JSON.stringify({ status: txRecord.status, amountPaise: txRecord.amountPaise }),
            newValue: JSON.stringify({ status: dto.resolution, gatewayReference: gatewayReference || undefined, reason: dto.reason.trim() }),
          },
          tx,
        );
        return updatedTx;
      });
    } catch (err) {
      if (err instanceof SettlementAmountMismatchError) {
        // Amount no longer matches live outstanding: do not settle; keep the
        // transaction in RECONCILIATION_REQUIRED with the structured reference.
        const marked = await this.markTransactionReconciliationRequired(
          txId,
          `${reconciliationNote} | Amount mismatch at settlement: recorded ${err.receivedPaise} paise, outstanding ${err.expectedPaise} paise`,
        );
        await this.audit.log({
          actorId: user.id,
          actorName: user.name,
          role: user.role,
          action: 'RECONCILE_PAYMENT',
          module: 'Accounts',
          entityId: txId,
          details: `${txRecord.gatewayTxId} RECONCILED refused (amount mismatch): ${dto.reason.trim()}`,
          oldValue: JSON.stringify({ status: txRecord.status, amountPaise: txRecord.amountPaise }),
          newValue: JSON.stringify({ status: TransactionStatus.RECONCILIATION_REQUIRED, gatewayReference: gatewayReference || undefined }),
        });
        return marked;
      }
      throw err;
    }

    for (const receipt of reconciledReceipts) {
      await this.renderReceiptArtifact(receipt);
    }
    if (reconciledNotifId) {
      await this.dispatcher.dispatch(reconciledNotifId);
    }
    // Eligibility parity (A-02): reconciliation is a ledger mutation like any other.
    await syncActiveExamEligibilityForScope(this.prisma, { studentId: txRecord.studentId });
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
      studentFeeRecord: {
        id: string; feeName: string; category: FeeCategory; semesterId: string; assignedPaise: number;
        paidPaise?: number; outstandingPaise?: number;
      };
    },
    opts?: { allowPartial?: boolean },
  ): Promise<{ receiptNumber: string; studentId: string; feeName: string; category: string; amountPaise: number; documentUri: string | null; notificationId: string }> {
    // Idempotent replay: a receipt for this transaction means settlement already
    // committed exactly once (receipt + credit are in the same transaction).
    const existingReceipt = await tx.receipt.findUnique({ where: { transactionId: txRecord.id } });
    if (existingReceipt) {
      return { ...existingReceipt, notificationId: '' };
    }

    // Re-read the live fee record inside the settlement transaction (callers may
    // hold a stale snapshot taken before an adjustment).
    const feeSnapshot = txRecord.studentFeeRecord;
    const liveFee = typeof tx.studentFeeRecord?.findUnique === 'function'
      ? await tx.studentFeeRecord.findUnique({ where: { id: feeSnapshot.id } })
      : null;
    const fee = liveFee ?? {
      ...feeSnapshot,
      paidPaise: feeSnapshot.paidPaise ?? 0,
      outstandingPaise: feeSnapshot.outstandingPaise ?? feeSnapshot.assignedPaise,
    };
    if (!fee) throw new SettlementAmountMismatchError(0, txRecord.amountPaise);

    // Amount guard: credit ONLY the gateway-confirmed transaction amount, and
    // settle only when it exactly matches the currently outstanding balance.
    // Any mismatch aborts the caller transaction (rolled back) and is routed to
    // RECONCILIATION_REQUIRED by the caller — never silently clears the fee.
    if (!opts?.allowPartial && txRecord.amountPaise !== fee.outstandingPaise) {
      throw new SettlementAmountMismatchError(fee.outstandingPaise, txRecord.amountPaise);
    }
    if (opts?.allowPartial && (txRecord.amountPaise <= 0 || txRecord.amountPaise > fee.outstandingPaise)) {
      throw new SettlementAmountMismatchError(fee.outstandingPaise, txRecord.amountPaise);
    }
    const paidAfter = fee.paidPaise + txRecord.amountPaise;
    const outstandingAfter = Math.max(0, fee.assignedPaise - paidAfter);
    await tx.studentFeeRecord.update({
      where: { id: fee.id },
      data: {
        paidPaise: paidAfter,
        outstandingPaise: outstandingAfter,
        status: outstandingAfter <= 0 ? FeeDueStatus.PAID : paidAfter > 0 ? FeeDueStatus.PARTIAL : FeeDueStatus.UNPAID,
      },
    });

    const receiptNumber = await this.allocateReceiptNumber(tx);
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
    await this.audit.log(
      {
        actorName: 'SYSTEM',
        role: 'SYSTEM',
        action: 'RECEIPT_ISSUED',
        module: 'Accounts',
        entityId: createdReceipt.id,
        details: `${receiptNumber} issued for ${txRecord.amountPaise} paise (${fee.feeName})`,
        newValue: JSON.stringify({ receiptNumber, amountPaise: txRecord.amountPaise, transactionId: txRecord.id, studentFeeRecordId: fee.id }),
      },
      tx,
    );
    if (outstandingAfter <= 0 && fee.category === FeeCategory.EXAMINATION_FEE) {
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
    if (outstandingAfter <= 0 && fee.category === FeeCategory.CONDONATION_FEE) {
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
    if (outstandingAfter <= 0 && fee.category === FeeCategory.REVALUATION_FEE) {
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
  async listReceipts(
    @Query('page') page?: string,
    @Query('size') size?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const paging = this.parsePageParams(page, size);
    if (!paging.requested) {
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
    const validCategory = this.assertEnumFilter(category, Object.values(FeeCategory), 'category');
    const issuedRange = this.parseListDateRange(dateFrom, dateTo);
    const where: Prisma.ReceiptWhereInput = {
      ...(validCategory ? { category: validCategory } : {}),
      ...(issuedRange ? { issuedAt: issuedRange } : {}),
      ...(search
        ? {
            OR: [
              { receiptNumber: { contains: search, mode: 'insensitive' as const } },
              { feeName: { contains: search, mode: 'insensitive' as const } },
              { student: { rollNumber: { contains: search, mode: 'insensitive' as const } } },
              { student: { name: { contains: search, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.receipt.findMany({
        where,
        relationLoadStrategy: 'join',
        include: {
          student: { select: { id: true, rollNumber: true, name: true } },
          transaction: true,
        },
        skip: (paging.page - 1) * paging.size,
        take: paging.size,
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.receipt.count({ where }),
    ]);
    const data = await Promise.all(
      rows.map(async (r) => ({
        ...r,
        signedUrl: r.documentUri ? await this.storage.getSignedUrl(r.documentUri) : null,
      }))
    );
    return this.paginatedResult(data, total, paging.page, paging.size);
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
