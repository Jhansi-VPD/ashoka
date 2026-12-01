import { Controller, Get, Header, Module, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ExamType, UserRole } from '@prisma/client';
import { Response } from 'express';
import { Roles } from '../auth/decorators';
import { toCsv } from '../common/domain.util';
import { PrismaService } from '../prisma/prisma.service';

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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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
  supplementary() {
    return this.prisma.examination.findMany({
      where: { type: ExamType.SUPPLEMENTARY },
      include: { registrations: true },
    });
  }

  @Roles(UserRole.ACCOUNTS, UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN)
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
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

  @Roles(UserRole.COLLEGE_ADMIN, UserRole.SUPER_ADMIN, UserRole.EXAMINATION)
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
}

@Module({ controllers: [ReportsController] })
export class ReportsModule {}
