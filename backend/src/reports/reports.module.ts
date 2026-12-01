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
}

@Module({ controllers: [ReportsController] })
export class ReportsModule {}
