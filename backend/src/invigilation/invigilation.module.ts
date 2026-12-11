import { BadRequestException, ConflictException, Injectable, Body, Controller, ForbiddenException, Get, Module, NotFoundException, Optional, Post, Res, Req, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ExamDayStatus, MarksWorkflowStatus, NotificationType, UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsArray, IsEnum, IsIn, IsOptional, IsString, ValidateNested } from 'class-validator';
import type { Request, Response } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { AuditService } from '../common/audit.module';
import { NotificationDispatchService, NotificationsModule } from '../notifications/notifications.module';
import { MarksProcessingService } from '../results/marks-processing.service';
import { ResultsModule } from '../results/results.module';
import { buildPdfDocument } from '../common/pdf.util';
import { PrismaService } from '../prisma/prisma.service';

function getClientIp(req: Request): string {
  return req.ip || req.headers['x-forwarded-for']?.toString() || '127.0.0.1';
}

function getWeekdayName(dateStr: string): string {
  const dt = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return '';
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dt.getDay()] ?? '';
}

function shiftOverlapsTime(shift: string, startTime: string): boolean {
  const s = shift.toLowerCase();
  const hour = Number(startTime.split(':')[0] ?? 9);
  if (s.includes('morning') || s.includes('09:')) return hour >= 8 && hour < 13;
  if (s.includes('afternoon') || s.includes('14:')) return hour >= 13 && hour <= 18;
  return false;
}

class CreateDutyDto {
  @IsString() examId!: string;
  @IsOptional() @IsString() subjectId?: string;
  @IsOptional() @IsString() slotId?: string;
  @IsOptional() @IsString() centreId?: string;
  @IsString() roomId!: string;
  @IsString() facultyId!: string;
  @IsString() date!: string;
  @IsString() shift!: string;
  @IsIn(['CHIEF_INVIGILATOR', 'ROOM_INVIGILATOR']) role!: string;
}

class DutyConflictCheckDto {
  @IsString() examId!: string;
  @IsString() facultyId!: string;
  @IsString() date!: string;
  @IsString() shift!: string;
}

class RespondDutyDto {
  @IsIn(['ACCEPTED', 'DECLINED']) decision!: 'ACCEPTED' | 'DECLINED';
  @IsOptional() @IsString() declineReason?: string;
}

class RequestSwapDto {
  @IsOptional() @IsString() toFacultyId?: string;
  @IsString() reason!: string;
}

class ReviewSwapDto {
  @IsIn(['APPROVED', 'REJECTED']) decision!: 'APPROVED' | 'REJECTED';
  @IsOptional() @IsString() toFacultyId?: string;
  @IsOptional() @IsString() reviewRemarks?: string;
}

class HallAttendanceEntryDto {
  @IsString() studentId!: string;
  @IsString() seatNumber!: string;
  @IsEnum(ExamDayStatus) status!: ExamDayStatus;
  @IsOptional() @IsString() incidentNote?: string;
}

class SubmitHallAttendanceDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HallAttendanceEntryDto)
  entries!: HallAttendanceEntryDto[];

  @IsOptional() @IsString() remarks?: string;
}

@Injectable()
export class InvigilationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly marksProcessing: MarksProcessingService
  ) {}

  async assertNoFacultyDutyOverlap(examId: string, facultyId: string, date: string, shift: string): Promise<void> {
    const existing = await this.prisma.invigilationDuty.findFirst({
      where: {
        facultyId,
        date,
        shift,
        status: { not: 'DECLINED' },
      },
    });
    if (existing) {
      throw new ConflictException(`Faculty already has an invigilation duty on ${date} (${shift}) - cannot double-book`);
    }
  }
}

 @ApiTags('Invigilation & Seating')
 @ApiBearerAuth()
 @Controller('invigilation')
 export class InvigilationController {
   constructor(
     private readonly prisma: PrismaService,
     private readonly audit: AuditService,
     private readonly marksProcessing: MarksProcessingService,
     @Optional() private readonly dispatcher?: NotificationDispatchService
   ) {}

   private async dispatchQuietly(notificationId: string | undefined | null): Promise<void> {
     if (!notificationId || !this.dispatcher) return;
     try {
       await this.dispatcher.dispatch(notificationId);
     } catch {
       // Notification delivery never fails the primary operation.
     }
   }

   @Roles(UserRole.FACULTY, UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
   @Get('duties')
   async listDuties(@CurrentUser() user: AuthUser) {
     const isFaculty = user.role === UserRole.FACULTY;
     if (isFaculty && !user.facultyId) throw new NotFoundException('Faculty profile not linked');

     const duties = await this.prisma.invigilationDuty.findMany({
       where: isFaculty ? { facultyId: user.facultyId! } : {},
       include: {
         exam: { select: { id: true, name: true } },
         subject: { select: { id: true, code: true, name: true } },
         slot: true,
         centre: true,
         room: true,
         faculty: { select: { id: true, name: true, facultyCode: true, departmentId: true } },
         swapRequests: {
           include: {
             fromFaculty: { select: { id: true, name: true, facultyCode: true } },
             toFaculty: { select: { id: true, name: true, facultyCode: true } },
           },
           orderBy: { createdAt: 'desc' },
         },
       },
       orderBy: { date: 'asc' },
     });

     const [ttEntries, colleagues, swapRequests] = await Promise.all([
       isFaculty
         ? this.prisma.classTimetableEntry.findMany({
             where: { facultyId: user.facultyId!, version: { status: 'PUBLISHED' } },
             include: { subject: { select: { code: true, name: true } } },
           })
         : Promise.resolve([]),
       this.prisma.faculty.findMany({
         where: user.facultyId ? { id: { not: user.facultyId }, status: 'Active' } : { status: 'Active' },
         select: { id: true, name: true, facultyCode: true, departmentId: true },
       }),
       this.prisma.dutySwapRequest.findMany({
         where: isFaculty
           ? { OR: [{ fromFacultyId: user.facultyId! }, { toFacultyId: user.facultyId! }] }
           : {},
         include: {
           duty: { include: { exam: true, room: true, subject: true } },
           fromFaculty: { select: { id: true, name: true, facultyCode: true } },
           toFaculty: { select: { id: true, name: true, facultyCode: true } },
         },
         orderBy: { createdAt: 'desc' },
       }),
     ]);

     const enriched = duties.map((d) => {
       const conflicts: string[] = [];
       const dayName = getWeekdayName(d.date);
       for (const tt of ttEntries) {
         if (tt.dayOfWeek === dayName && shiftOverlapsTime(d.shift, tt.startTime)) {
           conflicts.push(`Overlaps teaching class ${tt.subject.code} (${tt.dayOfWeek} ${tt.startTime}-${tt.endTime})`);
         }
       }
       const sameSlotDuties = duties.filter(
         (other) => other.id !== d.id && other.facultyId === d.facultyId && other.date === d.date && other.shift === d.shift && other.status !== 'DECLINED'
       );
       if (sameSlotDuties.length > 0) {
         conflicts.push(`Overlaps another invigilation duty in Room ${sameSlotDuties[0].room.roomNumber}`);
       }
       return { ...d, conflicts };
     });

     return { duties: enriched, colleagues, swapRequests };
   }

   @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
   @Post('duties')
   async assignDuty(@CurrentUser() user: AuthUser, @Body() dto: CreateDutyDto, @Req() req: Request) {
     const [exam, room, faculty] = await Promise.all([
       this.prisma.examination.findUnique({ where: { id: dto.examId } }),
       this.prisma.examRoom.findUnique({ where: { id: dto.roomId } }),
       this.prisma.faculty.findUnique({ where: { id: dto.facultyId } }),
     ]);
     if (!exam || !room || !faculty) throw new NotFoundException('Exam, room, or faculty not found');

     // P1-05: Atomically verify no overlapping duty and create duty + notification
     let assignNotificationId: string | null = null;
     const duty = await this.prisma.$transaction(async (tx) => {
       const existingOverlap = await tx.invigilationDuty.findFirst({
         where: {
           facultyId: dto.facultyId,
           date: dto.date,
           shift: dto.shift,
           status: { not: 'DECLINED' },
         },
       });
       if (existingOverlap) {
         throw new ConflictException(`Faculty already has an invigilation duty on ${dto.date} (${dto.shift}) - cannot double-book`);
       }

       const practicalClash = await tx.practicalSession.findFirst({
         where: {
           date: dto.date,
           shift: dto.shift,
           status: 'SCHEDULED',
           OR: [{ examinerFacultyId: dto.facultyId }, { externalExaminerFacultyId: dto.facultyId }],
         },
         select: { id: true },
       });
       if (practicalClash) {
         throw new ConflictException(`Faculty is already assigned as a practical/viva examiner on ${dto.date} (${dto.shift}) - cannot double-book`);
       }

       const created = await tx.invigilationDuty.create({
         data: {
           examId: dto.examId,
           subjectId: dto.subjectId || null,
           slotId: dto.slotId || null,
           centreId: dto.centreId || room.centreId || null,
           roomId: dto.roomId,
           facultyId: dto.facultyId,
           date: dto.date,
           shift: dto.shift,
           role: dto.role,
           status: 'ASSIGNED',
           assignedBy: user.name,
         },
         include: { exam: true, room: true, subject: true, centre: true },
       });

       const assignNotif = await tx.notification.create({
         data: {
           title: `Invigilation Duty Assigned (Room ${room.roomNumber})`,
           message: `Assigned ${dto.role} for ${exam.name} on ${dto.date} (${dto.shift}) in Room ${room.roomNumber}.`,
           type: NotificationType.EXAM,
           targetRoles: [UserRole.FACULTY],
           targetFacultyIds: [faculty.id],
           createdBy: user.name,
         },
       });
       assignNotificationId = assignNotif.id;

       return created;
     });

     await this.audit.log({
       actorId: user.id,
       actorName: user.name,
       role: user.role,
       action: 'ASSIGN_INVIGILATION_DUTY',
       module: 'Invigilation',
       entityId: duty.id,
       details: `Assigned ${faculty.name} to Room ${room.roomNumber} on ${dto.date} (${dto.shift})`,
       newValue: JSON.stringify({ facultyId: faculty.id, room: room.roomNumber, date: dto.date }),
       ipAddress: req.ip || '127.0.0.1',
     });

     await this.dispatchQuietly(assignNotificationId);
     return duty;
   }

   @Roles(UserRole.FACULTY)
   @Post('duties/:id/respond')
   async respondToDuty(
     @CurrentUser() user: AuthUser,
     @Param('id') id: string,
     @Body() dto: RespondDutyDto,
     @Req() req: Request
   ) {
     if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
     const duty = await this.prisma.invigilationDuty.findUnique({
       where: { id },
       include: { room: true, exam: true },
     });
     if (!duty) throw new NotFoundException('Duty not found');
     if (duty.facultyId !== user.facultyId) throw new ForbiddenException('Not your invigilation duty');

     // P1-05: Strict state-transition validation (only ASSIGNED -> ACCEPTED | DECLINED)
     if (duty.status !== 'ASSIGNED') {
       throw new ConflictException(
         `Invalid or repeated duty response: duty is already in ${duty.status} state`
       );
     }

     if (dto.decision === 'DECLINED' && !dto.declineReason?.trim()) {
       throw new BadRequestException('Reason is mandatory when declining an invigilation duty');
     }

     let respondNotificationId: string | null = null;
     const updated = await this.prisma.$transaction(async (tx) => {
       const res = await tx.invigilationDuty.update({
         where: { id },
         data: {
           status: dto.decision,
           declineReason: dto.decision === 'DECLINED' ? dto.declineReason!.trim() : null,
           respondedAt: new Date(),
         },
       });

       const respondNotif = await tx.notification.create({
         data: {
           title: `Invigilation Duty ${dto.decision} (${duty.room.roomNumber})`,
           message: `${user.name} ${dto.decision.toLowerCase()} duty for ${duty.exam.name} on ${duty.date}.${dto.declineReason ? ` Reason: ${dto.declineReason}` : ''}`,
           type: NotificationType.EXAM,
           targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
           createdBy: user.name,
         },
       });
       respondNotificationId = respondNotif.id;

       return res;
     });

     await this.audit.log({
       actorId: user.id,
       actorName: user.name,
       role: user.role,
       action: `DUTY_${dto.decision}`,
       module: 'Invigilation',
       entityId: id,
       details: `${user.name} ${dto.decision} duty in Room ${duty.room.roomNumber} (${duty.date})${dto.declineReason ? `: ${dto.declineReason}` : ''}`,
       oldValue: duty.status,
       newValue: dto.decision,
       ipAddress: req.ip || '127.0.0.1',
     });

     await this.dispatchQuietly(respondNotificationId);
     return updated;
   }

   @Roles(UserRole.FACULTY)
   @Post('duties/:id/swap')
   async requestSwap(
     @CurrentUser() user: AuthUser,
     @Param('id') id: string,
     @Body() dto: RequestSwapDto,
     @Req() req: Request
   ) {
     if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
     const duty = await this.prisma.invigilationDuty.findUnique({
       where: { id },
       include: { room: true, exam: true },
     });
     if (!duty) throw new NotFoundException('Duty not found');
     if (duty.facultyId !== user.facultyId) throw new ForbiddenException('Not your invigilation duty');
     if (!dto.reason.trim()) throw new BadRequestException('Swap reason is required');

     const [swap] = await this.prisma.$transaction([
       this.prisma.dutySwapRequest.create({
         data: {
           dutyId: id,
           fromFacultyId: user.facultyId,
           toFacultyId: dto.toFacultyId || null,
           reason: dto.reason.trim(),
           status: 'PENDING',
         },
       }),
       this.prisma.invigilationDuty.update({
         where: { id },
         data: { status: 'SWAP_REQUESTED' },
       }),
     ]);

     const swapNotif = await this.prisma.notification.create({
       data: {
         title: `Invigilation Swap Requested (Room ${duty.room.roomNumber})`,
         message: `${user.name} requested a duty swap for ${duty.date} (${duty.shift}). Reason: ${dto.reason}`,
         type: NotificationType.EXAM,
         targetRoles: [UserRole.EXAMINATION, UserRole.SUPER_ADMIN],
         createdBy: user.name,
       },
     });

     await this.audit.log({
       actorId: user.id,
       actorName: user.name,
       role: user.role,
       action: 'REQUEST_DUTY_SWAP',
       module: 'Invigilation',
       entityId: swap.id,
       details: `${user.name} requested swap for duty ${id} (Room ${duty.room.roomNumber}, ${duty.date})`,
       oldValue: duty.status,
       newValue: 'SWAP_REQUESTED',
       ipAddress: getClientIp(req),
     });

     await this.dispatchQuietly(swapNotif.id);
     return swap;
   }

   @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
   @Post('swaps/:id/review')
   async reviewSwap(
     @CurrentUser() user: AuthUser,
     @Param('id') id: string,
     @Body() dto: ReviewSwapDto,
     @Req() req: Request
   ) {
     const swap = await this.prisma.dutySwapRequest.findUnique({
       where: { id },
       include: { duty: { include: { room: true, exam: true } }, fromFaculty: true },
     });
     if (!swap) throw new NotFoundException('Swap request not found');
     if (swap.status !== 'PENDING') throw new BadRequestException('Swap request already reviewed');

     const targetFacultyId = dto.toFacultyId || swap.toFacultyId;

     await this.prisma.$transaction(async (tx) => {
       await tx.dutySwapRequest.update({
         where: { id },
         data: {
           status: dto.decision,
           toFacultyId: targetFacultyId || null,
           reviewedBy: user.name,
           reviewRemarks: dto.reviewRemarks?.trim() || null,
           reviewedAt: new Date(),
         },
       });
       if (dto.decision === 'APPROVED' && targetFacultyId) {
         await tx.invigilationDuty.update({
           where: { id: swap.dutyId },
           data: { facultyId: targetFacultyId, status: 'ASSIGNED', respondedAt: null },
         });
       } else {
         await tx.invigilationDuty.update({
           where: { id: swap.dutyId },
           data: { status: dto.decision === 'APPROVED' ? 'DECLINED' : 'ASSIGNED' },
         });
       }
     });

     const targetList = [swap.fromFacultyId, ...(targetFacultyId ? [targetFacultyId] : [])];
     const reviewNotif = await this.prisma.notification.create({
       data: {
         title: `Duty Swap ${dto.decision === 'APPROVED' ? 'Approved' : 'Rejected'}`,
         message: `Swap request for Room ${swap.duty.room.roomNumber} (${swap.duty.date}) was ${dto.decision.toLowerCase()} by ${user.name}.`,
         type: NotificationType.EXAM,
         targetRoles: [UserRole.FACULTY],
         targetFacultyIds: targetList,
         createdBy: user.name,
       },
     });

     await this.audit.log({
       actorId: user.id,
       actorName: user.name,
       role: user.role,
       action: `SWAP_${dto.decision}`,
       module: 'Invigilation',
       entityId: id,
       details: `${dto.decision} duty swap for Room ${swap.duty.room.roomNumber} (${swap.duty.date})`,
       oldValue: swap.fromFacultyId,
       newValue: targetFacultyId ?? dto.decision,
       ipAddress: getClientIp(req),
     });

     await this.dispatchQuietly(reviewNotif.id);
     return { ok: true };
   }

   @Roles(UserRole.FACULTY)
   @Get('duties/:id/seating-attendance')
   async getRoomSeatingAndAttendance(@CurrentUser() user: AuthUser, @Param('id') id: string) {
     if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
     const duty = await this.prisma.invigilationDuty.findUnique({
       where: { id },
       include: { exam: true, subject: true, slot: true, centre: true, room: true },
     });
     if (!duty) throw new NotFoundException('Duty not found');
     if (duty.facultyId !== user.facultyId) throw new ForbiddenException('Not your invigilation duty');

     const slotWhere = duty.slotId ? { slotId: duty.slotId, roomId: duty.roomId } : { examId: duty.examId, roomId: duty.roomId };
     const [allocations, attendanceRows, submission] = await Promise.all([
       this.prisma.seatingAllocation.findMany({
         where: slotWhere,
         include: { student: { select: { id: true, rollNumber: true, name: true } } },
         orderBy: { seatNumber: 'asc' },
       }),
       duty.slotId
         ? this.prisma.examCandidateAttendance.findMany({
             where: { slotId: duty.slotId, roomId: duty.roomId },
           })
         : Promise.resolve([]),
       duty.slotId
         ? this.prisma.hallAttendanceSubmission.findUnique({
             where: { slotId_roomId: { slotId: duty.slotId, roomId: duty.roomId } },
           })
         : Promise.resolve(null),
     ]);

     return { duty, allocations, attendanceRows, submission };
   }

   @Roles(UserRole.FACULTY)
   @Post('duties/:id/hall-attendance')
   async submitHallAttendance(
     @CurrentUser() user: AuthUser,
     @Param('id') id: string,
     @Body() dto: SubmitHallAttendanceDto,
     @Req() req: Request
   ) {
     const facultyId = user.facultyId;
     if (!facultyId) throw new NotFoundException('Faculty profile not linked');
     const duty = await this.prisma.invigilationDuty.findUnique({
       where: { id },
       include: { room: true, exam: true, slot: true },
     });
     if (!duty) throw new NotFoundException('Duty not found');
     if (duty.facultyId !== facultyId) throw new ForbiddenException('Not your invigilation duty');
     const slotId = duty.slotId;
     if (!slotId) throw new BadRequestException('Duty is not linked to an exam timetable slot');
     const resolvedSubjectId = duty.subjectId ?? duty.slot?.subjectId ?? null;

     const submission = await this.prisma.$transaction(async (tx) => {
       let presentCount = 0;
       let absentCount = 0;
       let malpracticeCount = 0;

       for (const entry of dto.entries) {
         if (entry.status === ExamDayStatus.PRESENT) presentCount++;
         else if (entry.status === ExamDayStatus.ABSENT) {
           absentCount++;
           if (resolvedSubjectId) {
             await this.marksProcessing.process(
               {
                 user: { id: user.id, name: user.name, facultyId },
                 examId: duty.examId,
                 studentId: entry.studentId,
                 subjectId: resolvedSubjectId,
                 marksObtained: 0,
                 resultCase: 'ABSENT',
                 remarks: entry.incidentNote?.trim() || 'Marked Absent in Exam Hall',
                 targetStatus: MarksWorkflowStatus.DRAFT,
               },
               tx as unknown as Parameters<typeof MarksProcessingService.prototype.process>[1],
             );
           }
         } else if (entry.status === ExamDayStatus.MALPRACTICE) {
           malpracticeCount++;
           if (resolvedSubjectId) {
             await this.marksProcessing.process(
               {
                 user: { id: user.id, name: user.name, facultyId },
                 examId: duty.examId,
                 studentId: entry.studentId,
                 subjectId: resolvedSubjectId,
                 marksObtained: 0,
                 resultCase: 'WITHHELD',
                 malpracticeFlag: true,
                 withheldFlag: true,
                 remarks: entry.incidentNote?.trim() || 'Malpractice reported in Exam Hall',
                 targetStatus: MarksWorkflowStatus.DRAFT,
               },
               tx as unknown as Parameters<typeof MarksProcessingService.prototype.process>[1],
             );
           }
         }

         await tx.examCandidateAttendance.upsert({
           where: { slotId_studentId: { slotId, studentId: entry.studentId } },
           update: {
             status: entry.status,
             incidentNote: entry.incidentNote?.trim() || null,
             recordedBy: user.name,
             recordedAt: new Date(),
           },
           create: {
             examId: duty.examId,
             slotId,
             roomId: duty.roomId,
             studentId: entry.studentId,
             seatNumber: entry.seatNumber,
             status: entry.status,
             incidentNote: entry.incidentNote?.trim() || null,
             recordedBy: user.name,
           },
         });
       }

       return tx.hallAttendanceSubmission.upsert({
         where: { slotId_roomId: { slotId, roomId: duty.roomId } },
         update: {
           submittedByFacultyId: facultyId,
           presentCount,
           absentCount,
           malpracticeCount,
           remarks: dto.remarks?.trim() || null,
           submittedAt: new Date(),
         },
         create: {
           examId: duty.examId,
           slotId,
           roomId: duty.roomId,
           submittedByFacultyId: facultyId,
           presentCount,
           absentCount,
           malpracticeCount,
           remarks: dto.remarks?.trim() || null,
         },
       });
     });

     await this.audit.log({
       actorId: user.id,
       actorName: user.name,
       role: user.role,
       action: 'SUBMIT_HALL_ATTENDANCE',
       module: 'Invigilation',
       entityId: submission.id,
       details: `Submitted hall attendance for Room ${duty.room.roomNumber} (${duty.date}): P=${submission.presentCount}, A=${submission.absentCount}, MP=${submission.malpracticeCount}`,
       ipAddress: getClientIp(req),
     });

     return submission;
   }

   @Roles(UserRole.FACULTY)
   @Get('duties/:id/duty-order.pdf')
   async dutyOrderPdf(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res() res: Response) {
     if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
     const duty = await this.prisma.invigilationDuty.findUnique({
       where: { id },
       include: { exam: true, subject: true, centre: true, room: true, faculty: true },
     });
     if (!duty || duty.facultyId !== user.facultyId) throw new ForbiddenException('Duty not accessible');

     const pdf = buildPdfDocument({
       title: 'ASHOKA INSTITUTE OF TECHNOLOGY & MANAGEMENT',
       subtitle: 'Official Examination Invigilation Duty Order',
       metaRows: [
         { label: 'Faculty:', value: `${duty.faculty.name} (${duty.faculty.facultyCode})` },
         { label: 'Examination:', value: duty.exam.name },
         { label: 'Subject:', value: duty.subject ? `${duty.subject.code} - ${duty.subject.name}` : 'All Slot Subjects' },
         { label: 'Date & Shift:', value: `${duty.date} | ${duty.shift}` },
         { label: 'Centre & Room:', value: `${duty.centre?.name ?? duty.room.building} | Room ${duty.room.roomNumber}` },
         { label: 'Duty Role:', value: duty.role.replace('_', ' ') },
         { label: 'Status:', value: duty.status },
       ],
       sections: [
         {
           heading: 'Instructions for Invigilator',
           paragraphs: [
             '1. Report to the Examination Control Room 30 minutes prior to shift start.',
             '2. Verify student Hall Tickets against the Room Seating Allocation Plan.',
             '3. Record Present / Absent / Malpractice status in the portal immediately after attendance.',
           ],
         },
       ],
       footerNote: `Issued by ${duty.assignedBy} · Ashoka CMS`,
     });

     res.setHeader('Content-Type', 'application/pdf');
     res.setHeader('Content-Disposition', `attachment; filename="duty-order-${duty.room.roomNumber}.pdf"`);
     res.send(pdf);
   }

   @Roles(UserRole.FACULTY)
   @Get('duties/:id/seating-sheet.pdf')
   async seatingSheetPdf(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res() res: Response) {
     if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
     const duty = await this.prisma.invigilationDuty.findUnique({
       where: { id },
       include: { exam: true, subject: true, centre: true, room: true },
     });
     if (!duty || duty.facultyId !== user.facultyId) throw new ForbiddenException('Duty not accessible');

     const allocations = await this.prisma.seatingAllocation.findMany({
       where: duty.slotId ? { slotId: duty.slotId, roomId: duty.roomId } : { examId: duty.examId, roomId: duty.roomId },
       include: { student: { select: { rollNumber: true, name: true } } },
       orderBy: { seatNumber: 'asc' },
     });
     const attRows = duty.slotId
       ? await this.prisma.examCandidateAttendance.findMany({ where: { slotId: duty.slotId, roomId: duty.roomId } })
       : [];
     const attByStu = new Map(attRows.map((a) => [a.studentId, a.status]));

     const pdf = buildPdfDocument({
       title: `ROOM SEATING & ATTENDANCE SHEET - ${duty.room.roomNumber}`,
       subtitle: `${duty.exam.name} | ${duty.date} (${duty.shift})`,
       metaRows: [
         { label: 'Centre:', value: duty.centre?.name ?? duty.room.building },
         { label: 'Room Grid:', value: `${duty.room.rowsCount} Rows x ${duty.room.columnsCount} Cols (Cap: ${duty.room.capacity})` },
         { label: 'Allocated Seats:', value: String(allocations.length) },
       ],
       sections: [
         {
           heading: 'Allocated Candidates',
           table: {
             headers: ['Seat', 'Roll No.', 'Candidate Name', 'Attendance'],
             rows: allocations.map((a) => [
               a.seatNumber,
               a.student.rollNumber,
               a.student.name,
               attByStu.get(a.studentId) ?? 'PENDING',
             ]),
           },
         },
       ],
       footerNote: 'Generated from Ashoka CMS Room & Seating Module',
     });

     res.setHeader('Content-Type', 'application/pdf');
     res.setHeader('Content-Disposition', `attachment; filename="seating-${duty.room.roomNumber}.pdf"`);
     res.send(pdf);
   }
 }

 @Module({
   imports: [ResultsModule, NotificationsModule],
   controllers: [InvigilationController],
   providers: [InvigilationService],
   exports: [InvigilationService],
 })
 export class InvigilationModule {}