import { Body, Controller, Get, Header, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ExamType, UserRole } from '@prisma/client';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { Response } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { toCsv } from '../common/domain.util';
import { buildPdfDocument } from '../common/pdf.util';
import { PrismaService } from '../prisma/prisma.service';

class GenerateFacultyReportDto {
  @IsIn([
    'ATTENDANCE_REPORT',
    'MARKS_SHEET',
    'ASSESSMENT_RESULT',
    'EVALUATION_SUMMARY',
    'INVIGILATION_ORDER',
    'SEATING_ATTENDANCE',
    'CLASS_PERFORMANCE',
  ])
  reportType!: string;

  @IsIn(['PDF', 'EXCEL', 'CSV'])
  format!: 'PDF' | 'EXCEL' | 'CSV';

  @IsOptional() @IsString() subjectId?: string;
  @IsOptional() @IsString() batchId?: string;
  @IsOptional() @IsString() assessmentId?: string;
  @IsOptional() @IsString() dutyId?: string;
}

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly prisma: PrismaService) {}

  private sendFormat(res: Response, format: string | undefined, filename: string, headers: string[], rows: (string | number | boolean | null | undefined)[][], jsonData: unknown) {
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(toCsv(headers, rows));
    }
    return res.json(jsonData);
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('students')
  async students(@Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.student.findMany({ include: { branch: true, semester: true } });
    return this.sendFormat(
      res,
      format,
      'students-report.csv',
      ['RollNo', 'RegNo', 'Name', 'Branch', 'Semester', 'Status'],
      data.map((s) => [s.rollNumber, s.registrationNumber, s.name, s.branch.code, s.semester.label, s.status]),
      data.map(({ aadhaarEncrypted: _, ...safe }) => {
        void _;
        return safe;
      })
    );
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('exam-registrations')
  async examRegistrations(@Query('examId') examId: string | undefined, @Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.examRegistration.findMany({
      where: { ...(examId ? { examId } : {}) },
      include: { student: { select: { rollNumber: true, name: true } }, exam: { select: { name: true } } },
    });
    return this.sendFormat(
      res,
      format,
      'exam-registrations.csv',
      ['AppNo', 'Exam', 'RollNo', 'Student', 'FeePaid', 'Status'],
      data.map((r) => [r.applicationNo, r.exam.name, r.student.rollNumber, r.student.name, r.feePaid, r.status]),
      data
    );
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('hall-ticket-eligibility')
  async eligibility(@Query('examId') examId: string | undefined, @Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.eligibilityRecord.findMany({
      where: { ...(examId ? { examId } : {}) },
      include: { student: { select: { rollNumber: true, name: true } }, subject: { select: { code: true } } },
    });
    return this.sendFormat(
      res,
      format,
      'eligibility.csv',
      ['RollNo', 'Student', 'Subject', 'AttendancePct', 'Status', 'Condonation'],
      data.map((e) => [e.student.rollNumber, e.student.name, e.subject.code, e.attendancePct, e.status, e.condonationStatus]),
      data
    );
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('results')
  async results(@Query('examId') examId: string | undefined, @Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.marksRecord.findMany({
      where: { ...(examId ? { examId } : {}) },
      include: { student: { select: { rollNumber: true, name: true } }, subject: { select: { code: true } } },
    });
    return this.sendFormat(
      res,
      format,
      'results.csv',
      ['RollNo', 'Student', 'Subject', 'Marks', 'Max', 'Grade', 'Status'],
      data.map((m) => [m.student.rollNumber, m.student.name, m.subject.code, m.marksObtained, m.maxMarks, m.grade, m.status]),
      data
    );
  }

  @Roles(UserRole.EXAMINATION, UserRole.SUPER_ADMIN)
  @Get('supplementary')
  async supplementary(@Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.examination.findMany({
      where: { type: ExamType.SUPPLEMENTARY },
      include: { registrations: true },
    });
    return this.sendFormat(
      res,
      format,
      'supplementary-examinations.csv',
      ['ExamCode', 'Name', 'AcademicYearId', 'StartDate', 'EndDate', 'Status', 'Registrations'],
      data.map((e) => [e.examinationCode ?? e.id, e.name, e.academicYearId, e.examStart, e.examEnd, e.status, e.registrations.length]),
      data,
    );
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.FACULTY)
  @Get('attendance')
  async attendanceSessionsReport(@Query('format') format: string | undefined, @Res() res: Response) {
    const sessions = await this.prisma.attendanceSession.findMany({
      relationLoadStrategy: 'join',
      include: {
        subject: { select: { code: true, name: true } },
        batch: { select: { name: true } },
        faculty: { select: { name: true } },
        records: { select: { status: true } },
      },
      orderBy: [{ date: 'desc' }],
      take: 500,
    });
    return this.sendFormat(
      res,
      format,
      'attendance-sessions.csv',
      ['Date', 'Batch', 'Subject', 'Faculty', 'Periods', 'Status', 'TotalMarked', 'PresentCount'],
      sessions.map((s) => [
        s.date,
        s.batch?.name ?? s.batchId,
        s.subject?.code ?? s.subjectId,
        s.faculty?.name ?? s.facultyId,
        s.periodCount,
        s.status,
        s.records.length,
        s.records.filter((r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'ON_DUTY').length,
      ]),
      sessions,
    );
  }

  @Roles(UserRole.ACCOUNTS, UserRole.SUPER_ADMIN)
  @Get('fee-collections')
  @Header('Cache-Control', 'no-store')
  async feeCollections(@Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.studentFeeRecord.findMany({
      include: { student: { select: { rollNumber: true, name: true } } },
    });
    return this.sendFormat(
      res,
      format,
      'fee-collections.csv',
      ['RollNo', 'Student', 'FeeName', 'Category', 'AssignedPaise', 'PaidPaise', 'OutstandingPaise', 'Status'],
      data.map((f) => [f.student.rollNumber, f.student.name, f.feeName, f.category, f.assignedPaise, f.paidPaise, f.outstandingPaise, f.status]),
      data
    );
  }

  // ---- PRD §5: additional institutional report categories ----

  @Roles(UserRole.SUPER_ADMIN)
  @Get('faculty')
  async facultyWorkload(@Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.faculty.findMany({
      include: {
        department: true,
        allocations: { where: { status: 'Active' }, include: { subject: true, batch: true, semester: true } },
        attendanceSessions: { select: { id: true } },
      },
      orderBy: { facultyCode: 'asc' },
    });
    return this.sendFormat(
      res,
      format,
      'faculty-workload.csv',
      ['FacultyCode', 'Name', 'Department', 'Designation', 'Status', 'ActiveAllocations', 'Subjects', 'SessionsTaken'],
      data.map((f) => [
        f.facultyCode,
        f.name,
        f.department.name,
        f.designation,
        f.status,
        f.allocations.length,
        Array.from(new Set(f.allocations.map((a) => a.subject.code))).join('; '),
        f.attendanceSessions.length,
      ]),
      data.map((f) => ({ ...f, attendanceSessions: undefined }))
    );
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('courses')
  async courses(@Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.course.findMany({
      include: {
        department: true,
        branches: true,
        students: { select: { id: true, status: true } },
        examinations: { select: { id: true } },
      },
      orderBy: { code: 'asc' },
    });
    return this.sendFormat(
      res,
      format,
      'courses-report.csv',
      ['Code', 'Course', 'Department', 'Branches', 'Students', 'ActiveStudents', 'Examinations'],
      data.map((c) => [
        c.code,
        c.name,
        c.department.name,
        c.branches.length,
        c.students.length,
        c.students.filter((s) => s.status === 'ACTIVE').length,
        c.examinations.length,
      ]),
      data
    );
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('branches')
  async branches(@Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.branch.findMany({
      include: {
        course: true,
        department: true,
        students: { select: { id: true, status: true } },
        subjects: { select: { id: true } },
        facultyAllocations: { where: { status: 'Active' } },
      },
      orderBy: { code: 'asc' },
    });
    return this.sendFormat(
      res,
      format,
      'branches-report.csv',
      ['Code', 'Branch', 'Course', 'Department', 'Students', 'ActiveStudents', 'Subjects', 'ActiveAllocations'],
      data.map((b) => [
        b.code,
        b.name,
        b.course.name,
        b.department.name,
        b.students.length,
        b.students.filter((s) => s.status === 'ACTIVE').length,
        b.subjects.length,
        b.facultyAllocations.length,
      ]),
      data
    );
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('batches')
  async batches(@Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.batch.findMany({
      include: {
        branch: true,
        semester: true,
        academicYear: true,
        students: { select: { id: true, status: true } },
        attendanceSessions: { select: { id: true } },
      },
      orderBy: [{ academicYearId: 'asc' }, { name: 'asc' }],
    });
    return this.sendFormat(
      res,
      format,
      'batches-report.csv',
      ['Batch', 'Branch', 'Semester', 'AcademicYear', 'Students', 'ActiveStudents', 'AttendanceSessions'],
      data.map((b) => [
        b.name,
        b.branch.code,
        b.semester.label,
        b.academicYear.label,
        b.students.length,
        b.students.filter((s) => s.status === 'ACTIVE').length,
        b.attendanceSessions.length,
      ]),
      data
    );
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Get('semesters')
  async semesters(@Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.semester.findMany({
      include: {
        students: { select: { id: true, status: true } },
        subjects: { select: { id: true } },
        examinations: { select: { id: true } },
        semesterEnrolments: { select: { id: true } },
      },
      orderBy: { number: 'asc' },
    });
    return this.sendFormat(
      res,
      format,
      'semesters-report.csv',
      ['Semester', 'Students', 'ActiveStudents', 'Subjects', 'Examinations', 'SemesterEnrolments'],
      data.map((s) => [
        s.label,
        s.students.length,
        s.students.filter((st) => st.status === 'ACTIVE').length,
        s.subjects.length,
        s.examinations.length,
        s.semesterEnrolments.length,
      ]),
      data
    );
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('class-timetable')
  async classTimetable(@Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.classTimetableEntry.findMany({
      include: {
        version: { include: { batch: true, semester: true } },
        subject: true,
        faculty: true,
        batch: true,
      },
      orderBy: [{ versionId: 'asc' }, { dayOfWeek: 'asc' }],
    });
    return this.sendFormat(
      res,
      format,
      'class-timetable.csv',
      ['VersionStatus', 'Batch', 'Semester', 'Day', 'Periods', 'StartTime', 'EndTime', 'Subject', 'Faculty', 'Room', 'ClassType'],
      data.map((e) => [
        e.version.status,
        e.batch.name,
        e.version.semester.label,
        e.dayOfWeek,
        e.periodNumbers.join(';'),
        e.startTime,
        e.endTime,
        e.subject.code,
        e.faculty.name,
        e.roomLabel,
        e.classType,
      ]),
      data
    );
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('rooms')
  async rooms(@Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.examRoom.findMany({ orderBy: { roomNumber: 'asc' } });
    return this.sendFormat(
      res,
      format,
      'rooms-report.csv',
      ['RoomNumber', 'Building', 'Floor', 'Rows', 'Columns', 'Capacity', 'Accessible', 'Status'],
      data.map((r) => [r.roomNumber, r.building, r.floor, r.rowsCount, r.columnsCount, r.capacity, r.accessible, r.status]),
      data
    );
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
  @Get('seating-allocations')
  async seatingAllocations(@Query('examId') examId: string | undefined, @Query('format') format: string | undefined, @Res() res: Response) {
    const data = await this.prisma.seatingAllocation.findMany({
      where: { ...(examId ? { examId } : {}) },
      include: {
        student: { select: { rollNumber: true, name: true } },
        room: true,
        slot: { include: { subject: true } },
        exam: { select: { name: true, type: true } },
      },
      orderBy: [{ roomId: 'asc' }, { seatNumber: 'asc' }],
    });
    return this.sendFormat(
      res,
      format,
      'seating-allocations.csv',
      ['Exam', 'Date', 'Shift', 'Subject', 'Room', 'Seat', 'RollNo', 'Student', 'Approved'],
      data.map((a) => [
        a.exam.name,
        a.slot.date,
        a.slot.shift,
        a.slot.subject.code,
        a.room.roomNumber,
        a.seatNumber,
        a.student.rollNumber,
        a.student.name,
        a.approved,
      ]),
      data
    );
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/history')
  async facultyReportHistory(@CurrentUser() user: AuthUser) {
    return this.prisma.reportHistory.findMany({
      where: { userId: user.id },
      orderBy: { generatedAt: 'desc' },
      take: 30,
    });
  }

  private async buildFacultyReportPayload(user: AuthUser, dto: GenerateFacultyReportDto) {
    if (!user.facultyId) throw new NotFoundException('Faculty profile not linked');
    const fid = user.facultyId;
    let title = 'Faculty Report';
    let headers: string[] = [];
    let rows: (string | number | boolean | null | undefined)[][] = [];

    if (dto.reportType === 'ATTENDANCE_REPORT') {
      title = 'Subject Attendance Report';
      headers = ['Date', 'Period', 'Subject', 'Batch', 'Present', 'Absent', 'Status'];
      const sessions = await this.prisma.attendanceSession.findMany({
        where: { facultyId: fid, ...(dto.subjectId ? { subjectId: dto.subjectId } : {}), ...(dto.batchId ? { batchId: dto.batchId } : {}) },
        include: { subject: true, batch: true, records: true },
        orderBy: { date: 'desc' },
      });
      rows = sessions.map((s) => [
        s.date,
        s.period,
        `${s.subject.code} - ${s.subject.name}`,
        s.batch.name,
        s.records.filter((r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'ON_DUTY').length,
        s.records.filter((r) => r.status === 'ABSENT').length,
        s.status,
      ]);
    } else if (dto.reportType === 'MARKS_SHEET' || dto.reportType === 'ASSESSMENT_RESULT') {
      title = dto.reportType === 'MARKS_SHEET' ? 'Consolidated Marks Sheet' : 'Assessment-Wise Result';
      headers = ['Roll No', 'Student', 'Assessment', 'Subject', 'Marks', 'Max', 'Grade', 'Status'];
      const marks = await this.prisma.assessmentMark.findMany({
        where: {
          assessment: {
            facultyId: fid,
            ...(dto.assessmentId ? { id: dto.assessmentId } : {}),
            ...(dto.subjectId ? { subjectId: dto.subjectId } : {}),
            ...(dto.batchId ? { batchId: dto.batchId } : {}),
          },
        },
        include: { student: true, assessment: { include: { subject: true } } },
        orderBy: { student: { rollNumber: 'asc' } },
      });
      rows = marks.map((m) => [
        m.student.rollNumber,
        m.student.name,
        m.assessment.title,
        m.assessment.subject.code,
        m.isAbsent ? 'AB' : m.marksObtained ?? 0,
        m.assessment.maxMarks,
        m.grade ?? '-',
        m.status,
      ]);
    } else if (dto.reportType === 'EVALUATION_SUMMARY') {
      title = 'Examination Script Evaluation Summary';
      headers = ['Exam', 'Subject', 'Role', 'Total Scripts', 'Evaluated', 'Deadline', 'Status'];
      const batches = await this.prisma.evaluationBatch.findMany({
        where: { facultyId: fid },
        include: { exam: true, subject: true, scripts: true },
      });
      rows = batches.map((b) => [
        b.exam.name,
        `${b.subject.code} - ${b.subject.name}`,
        b.role,
        b.scripts.length || b.scriptCount,
        b.scripts.filter((s) => s.status !== 'PENDING' && s.totalMarks !== null).length,
        b.deadline,
        b.status,
      ]);
    } else if (dto.reportType === 'INVIGILATION_ORDER') {
      title = 'Invigilation Duty Order Roster';
      headers = ['Exam', 'Date', 'Shift', 'Room', 'Role', 'Status'];
      const duties = await this.prisma.invigilationDuty.findMany({
        where: { facultyId: fid, ...(dto.dutyId ? { id: dto.dutyId } : {}) },
        include: { exam: true, room: true },
        orderBy: { date: 'asc' },
      });
      rows = duties.map((d) => [d.exam.name, d.date, d.shift, d.room.roomNumber, d.role, d.status]);
    } else if (dto.reportType === 'SEATING_ATTENDANCE') {
      title = 'Exam Room Seating & Hall Attendance Sheet';
      headers = ['Exam', 'Room', 'Seat', 'Roll No', 'Student', 'Hall Status'];
      const duties = await this.prisma.invigilationDuty.findMany({
        where: { facultyId: fid, ...(dto.dutyId ? { id: dto.dutyId } : {}) },
      });
      const roomIds = duties.map((d) => d.roomId);
      const allocs = await this.prisma.seatingAllocation.findMany({
        where: { roomId: { in: roomIds.length ? roomIds : ['__none__'] } },
        include: { exam: true, room: true, student: true },
        orderBy: { seatNumber: 'asc' },
      });
      const att = await this.prisma.examCandidateAttendance.findMany({
        where: { roomId: { in: roomIds.length ? roomIds : ['__none__'] } },
      });
      const attMap = new Map(att.map((a) => [`${a.slotId}:${a.studentId}`, a.status]));
      rows = allocs.map((a) => [
        a.exam.name,
        a.room.roomNumber,
        a.seatNumber,
        a.student.rollNumber,
        a.student.name,
        attMap.get(`${a.slotId}:${a.studentId}`) ?? 'PENDING',
      ]);
    } else {
      title = 'Class Performance Summary';
      headers = ['Subject', 'Assessment', 'Students', 'Average %', 'Highest', 'Lowest', 'Pass %'];
      const assessments = await this.prisma.assessment.findMany({
        where: { facultyId: fid, ...(dto.subjectId ? { subjectId: dto.subjectId } : {}) },
        include: { subject: true, marks: true },
      });
      rows = assessments.map((a) => {
        const vals = a.marks.filter((m) => m.marksObtained !== null && !m.isAbsent).map((m) => m.marksObtained!);
        const avg = vals.length ? Math.round((vals.reduce((x, y) => x + y, 0) / vals.length / a.maxMarks) * 1000) / 10 : 0;
        const passPct = a.marks.length ? Math.round((a.marks.filter((m) => m.passed).length / a.marks.length) * 1000) / 10 : 0;
        return [
          a.subject.code,
          a.title,
          a.marks.length,
          avg,
          vals.length ? Math.max(...vals) : 0,
          vals.length ? Math.min(...vals) : 0,
          passPct,
        ];
      });
    }

    return { title, headers, rows };
  }

  @Roles(UserRole.FACULTY)
  @Post('faculty/generate')
  async generateFacultyReport(@CurrentUser() user: AuthUser, @Body() dto: GenerateFacultyReportDto) {
    const { title, headers, rows } = await this.buildFacultyReportPayload(user, dto);
    const history = await this.prisma.reportHistory.create({
      data: {
        userId: user.id,
        facultyId: user.facultyId || null,
        reportType: dto.reportType,
        title,
        format: dto.format,
        parameters: {
          subjectId: dto.subjectId || null,
          batchId: dto.batchId || null,
          assessmentId: dto.assessmentId || null,
          dutyId: dto.dutyId || null,
        },
        rowCount: rows.length,
      },
    });

    const csvText = toCsv(headers, rows);
    const pdfBuf = buildPdfDocument({
      title: `ASHOKA CMS — ${title.toUpperCase()}`,
      subtitle: `Generated by ${user.name} on ${new Date().toISOString().slice(0, 10)}`,
      sections: [
        {
          heading: 'Report Data',
          table: {
            headers,
            rows: rows.map((r) => r.map((c) => String(c ?? ''))),
          },
        },
      ],
      footerNote: 'Ashoka Institute of Technology & Management · Faculty Workspace',
    });

    return {
      history,
      title,
      headers,
      rows,
      csv: csvText,
      pdfBase64: pdfBuf.toString('base64'),
    };
  }

  @Roles(UserRole.FACULTY)
  @Get('faculty/:historyId/download')
  async downloadReportHistory(
    @CurrentUser() user: AuthUser,
    @Param('historyId', new ParseUUIDPipe()) historyId: string,
    @Res() res: Response
  ) {
    const rec = await this.prisma.reportHistory.findUnique({ where: { id: historyId } });
    if (!rec || rec.userId !== user.id) throw new NotFoundException('Report record not found');
    const params = (rec.parameters ?? {}) as Record<string, string | undefined>;
    const { title, headers, rows } = await this.buildFacultyReportPayload(user, {
      reportType: rec.reportType,
      format: rec.format as 'PDF' | 'EXCEL' | 'CSV',
      subjectId: params.subjectId,
      batchId: params.batchId,
      assessmentId: params.assessmentId,
      dutyId: params.dutyId,
    });

    if (rec.format === 'PDF') {
      const pdfBuf = buildPdfDocument({
        title: `ASHOKA CMS — ${title.toUpperCase()}`,
        subtitle: `Re-downloaded by ${user.name}`,
        sections: [{ heading: 'Report Data', table: { headers, rows: rows.map((r) => r.map((c) => String(c ?? ''))) } }],
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${rec.reportType.toLowerCase()}.pdf"`);
      return res.send(pdfBuf);
    }

    const csvText = toCsv(headers, rows);
    res.setHeader('Content-Type', rec.format === 'EXCEL' ? 'application/vnd.ms-excel' : 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${rec.reportType.toLowerCase()}.${rec.format === 'EXCEL' ? 'xls' : 'csv'}"`);
    return res.send(csvText);
  }
}

@Module({ controllers: [ReportsController] })
export class ReportsModule {}
