import { NotFoundException } from '@nestjs/common';
import { inflateRawSync } from 'zlib';
import { UserRole } from '@prisma/client';
import { ResultsController } from './results.module';
import { classifyBulkResults, computeCgpa } from '../common/domain.util';
import { buildXlsxWorkbook } from '../common/excel.util';

function readZipEntries(buf: Buffer): Array<{ name: string; content: Buffer }> {
  const entries: Array<{ name: string; content: Buffer }> = [];
  let offset = 0;
  while (offset < buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    const method = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const compressed = buf.subarray(dataStart, dataStart + compSize);
    entries.push({ name, content: method === 8 ? inflateRawSync(compressed) : Buffer.from(compressed) });
    offset = dataStart + compSize;
  }
  return entries;
}

describe('Bulk Results Processing (classification, CGPA, memo & consolidated downloads)', () => {
  const examUser: any = {
    id: 'user-exam',
    name: 'Controller Verma',
    email: 'exam@ashoka.edu',
    role: UserRole.EXAMINATION,
  };

  const subjects = {
    sub1: { id: 'sub-1', code: 'CS501', name: 'Compiler Design', credits: 4 },
    sub2: { id: 'sub-2', code: 'CS502', name: 'Operating Systems', credits: 4 },
  };

  const allMarks: any[] = [
    {
      id: 'm1', examId: 'exam-1', studentId: 'stu-1', subjectId: 'sub-1',
      marksObtained: 80, maxMarks: 100, internalMarks: 32, externalMarks: 48,
      grade: 'A+', gradePoints: 9, credits: 4, passed: true, status: 'PUBLISHED',
      resultCase: 'PRESENT', malpracticeFlag: false, withheldFlag: false, subject: subjects.sub1,
      student: { id: 'stu-1', rollNumber: '24CSE001', name: 'Aarav' },
    },
    {
      id: 'm2', examId: 'exam-1', studentId: 'stu-1', subjectId: 'sub-2',
      marksObtained: 72, maxMarks: 100, internalMarks: 30, externalMarks: 42,
      grade: 'A', gradePoints: 8, credits: 4, passed: true, status: 'PUBLISHED',
      resultCase: 'PRESENT', malpracticeFlag: false, withheldFlag: false, subject: subjects.sub2,
      student: { id: 'stu-1', rollNumber: '24CSE001', name: 'Aarav' },
    },
    {
      id: 'm3', examId: 'exam-1', studentId: 'stu-2', subjectId: 'sub-1',
      marksObtained: 0, maxMarks: 100, internalMarks: null, externalMarks: null,
      grade: 'WH', gradePoints: 0, credits: 4, passed: false, status: 'PUBLISHED',
      resultCase: 'WITHHELD', malpracticeFlag: false, withheldFlag: true, subject: subjects.sub1,
      student: { id: 'stu-2', rollNumber: '24CSE002', name: 'Diya' },
    },
    {
      id: 'm4', examId: 'exam-1', studentId: 'stu-2', subjectId: 'sub-2',
      marksObtained: 0, maxMarks: 100, internalMarks: null, externalMarks: null,
      grade: 'AB', gradePoints: 0, credits: 4, passed: false, status: 'PUBLISHED',
      resultCase: 'ABSENT', malpracticeFlag: false, withheldFlag: false, subject: subjects.sub2,
      student: { id: 'stu-2', rollNumber: '24CSE002', name: 'Diya' },
    },
  ];

  function makeResponseMock() {
    const headers: Record<string, string> = {};
    let sentBody: Buffer | null = null;
    const res: any = {
      setHeader: jest.fn((k: string, v: string) => {
        headers[k.toLowerCase()] = v;
      }),
      send: jest.fn((buf: Buffer) => {
        sentBody = buf;
      }),
    };
    return { res, headers, getSentBody: () => sentBody };
  }

  function makeCtrl() {
    const examMemos: any[] = [
      {
        id: 'memo-1', examId: 'exam-1', studentId: 'stu-1', memoNumber: 'MEMO-2026-001',
        version: 2, sgpa: 8.5, totalCredits: 8, earnedCredits: 8, backlogCount: 0,
        student: { id: 'stu-1', rollNumber: '24CSE001', name: 'Aarav', course: { name: 'B.Tech' }, branch: { name: 'CSE' } },
      },
    ];
    const allMemos: any[] = [
      { studentId: 'stu-1', sgpa: 8.5, totalCredits: 20 },
      { studentId: 'stu-1', sgpa: 9, totalCredits: 20 },
      { studentId: 'stu-2', sgpa: 0, totalCredits: 20 },
    ];
    const prisma: any = {
      examination: {
        findUnique: jest.fn(async ({ where }: any) =>
          where.id === 'exam-1'
            ? {
                id: 'exam-1', name: 'End-Semester Dec 2026', type: 'REGULAR',
                branchId: 'branch-1', semesterId: 'sem-1', courseId: 'course-1',
                branch: { name: 'CSE' }, semester: { label: 'Semester 5' }, academicYear: { label: '2026-2027' },
                subjects: [{ subject: subjects.sub1 }, { subject: subjects.sub2 }],
              }
            : null
        ),
      },
      marksMemo: {
        findMany: jest.fn(async ({ where }: any) => {
          if (where?.examId) return examMemos.filter((m) => m.examId === where.examId);
          if (where?.studentId?.in) return allMemos.filter((m) => where.studentId.in.includes(m.studentId));
          if (where?.studentId) return allMemos.filter((m) => m.studentId === where.studentId);
          return [];
        }),
      },
      marksRecord: {
        findMany: jest.fn(async ({ where }: any) => {
          let rows = allMarks.filter((m) => m.examId === where.examId);
          if (where.studentId?.in) rows = rows.filter((m) => where.studentId.in.includes(m.studentId));
          if (where.status) rows = rows.filter((m) => m.status === where.status);
          return rows;
        }),
      },
      examRegistration: {
        findMany: jest.fn(async () => [
          { examId: 'exam-1', studentId: 'stu-1', subjectIds: ['sub-1', 'sub-2'], student: { id: 'stu-1', rollNumber: '24CSE001', name: 'Aarav' } },
          { examId: 'exam-1', studentId: 'stu-2', subjectIds: ['sub-1', 'sub-2'], student: { id: 'stu-2', rollNumber: '24CSE002', name: 'Diya' } },
        ]),
      },
      examCandidateAttendance: {
        findMany: jest.fn(async () => [
          { studentId: 'stu-2', status: 'ABSENT', slot: { subjectId: 'sub-2' } },
        ]),
      },
    };
    const audit: any = { log: jest.fn(async () => undefined) };
    const ctrl = new ResultsController(prisma, audit, { putObject: jest.fn(async () => undefined) } as any, {} as any);
    return { ctrl, audit, examMemos };
  }

  it('computeCgpa credit-weights published semester SGPA and returns null with no memos', () => {
    expect(computeCgpa([{ sgpa: 8.5, totalCredits: 20 }, { sgpa: 9, totalCredits: 20 }])).toBe(8.75);
    expect(computeCgpa([])).toBeNull();
    expect(computeCgpa([{ sgpa: null, totalCredits: 0 }])).toBeNull();
  });

  it('classifyBulkResults flags ABSENT / INCOMPLETE / MALPRACTICE / WITHHELD and computes SGPA', () => {
    const result = classifyBulkResults({
      registrations: [
        { studentId: 'stu-1', subjectIds: ['sub-1', 'sub-2'], rollNumber: '24CSE001', studentName: 'Aarav' },
        { studentId: 'stu-2', subjectIds: ['sub-1', 'sub-2'], rollNumber: '24CSE002', studentName: 'Diya' },
        { studentId: 'stu-3', subjectIds: ['sub-1'], rollNumber: '24CSE003', studentName: 'Kabir' },
        { studentId: 'stu-4', subjectIds: ['sub-1'], rollNumber: '24CSE004', studentName: 'Meera' },
      ],
      marksRecords: [
        ...allMarks,
        {
          studentId: 'stu-4', subjectId: 'sub-1', grade: 'MP', status: 'DRAFT', marksObtained: 0,
          maxMarks: 100, credits: 4, gradePoints: 0, passed: false, malpracticeFlag: true, subject: subjects.sub1,
        },
      ],
      attendance: [{ studentId: 'stu-2', subjectId: 'sub-2', status: 'ABSENT' }],
      blockedStudentIds: ['stu-3'],
    });

    const byRoll = Object.fromEntries(result.students.map((s) => [s.rollNumber, s]));
    expect(byRoll['24CSE001'].outcome).toBe('PASS');
    expect(byRoll['24CSE001'].readyToProcess).toBe(true);
    expect(byRoll['24CSE001'].sgpa).toBe(8.5);
    expect(byRoll['24CSE002'].outcome).toBe('WITHHELD');
    expect(byRoll['24CSE002'].readyToProcess).toBe(false);
    expect(byRoll['24CSE003'].outcome).toBe('BLOCKED');
    expect(byRoll['24CSE004'].outcome).toBe('MALPRACTICE');

    expect(result.exceptions.absent.map((e) => e.rollNumber)).toContain('24CSE002');
    expect(result.exceptions.incomplete.map((e) => e.rollNumber)).toContain('24CSE003');
    expect(result.exceptions.malpractice.map((e) => e.rollNumber)).toContain('24CSE004');
    expect(result.exceptions.withheld.map((e) => e.rollNumber)).toContain('24CSE002');
    expect(result.counts.ready).toBe(1);
    expect(result.counts.absentStudents).toBe(1);
    expect(result.counts.incompleteStudents).toBe(1);
  });

  it('buildXlsxWorkbook produces a valid multi-sheet OOXML package', () => {
    const buffer = buildXlsxWorkbook([
      { name: 'Consolidated Gazette', headers: ['Roll No', 'SGPA'], rows: [['24CSE001', 8.5]] },
      { name: 'Exceptions & Holds', headers: ['Roll No', 'Type'], rows: [['24CSE002', 'WITHHELD']] },
    ]);
    const entries = readZipEntries(buffer);
    const byName = Object.fromEntries(entries.map((e) => [e.name, e.content.toString('utf8')]));
    expect(byName['xl/workbook.xml']).toContain('Consolidated Gazette');
    expect(byName['xl/workbook.xml']).toContain('Exceptions');
    expect(byName['xl/worksheets/sheet1.xml']).toContain('24CSE001');
    expect(byName['xl/worksheets/sheet1.xml']).toContain('<v>8.5</v>');
    expect(byName['xl/worksheets/sheet2.xml']).toContain('WITHHELD');
  });

  it('POST results/memos/download exports ZIP (per-student PDFs + manifest) and combined PDF with CGPA', async () => {
    const { ctrl, audit } = makeCtrl();

    const zipMock = makeResponseMock();
    await ctrl.downloadBulkMemos(examUser, 'exam-1', zipMock.res, { format: 'zip' });
    expect(zipMock.headers['content-type']).toBe('application/zip');
    const zipEntries = readZipEntries(zipMock.getSentBody()!);
    expect(zipEntries.map((e) => e.name)).toContain('24CSE001_MEMO-2026-001.pdf');
    const manifest = zipEntries.find((e) => e.name === 'manifest.csv');
    expect(manifest?.content.toString('utf8')).toContain('24CSE001');
    expect(manifest?.content.toString('utf8')).toContain('8.75'); // CGPA
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'BULK_DOWNLOAD_MEMOS' }));

    const pdfMock = makeResponseMock();
    await ctrl.downloadBulkMemos(examUser, 'exam-1', pdfMock.res, { format: 'pdf' });
    expect(pdfMock.headers['content-type']).toBe('application/pdf');
    const pdfText = pdfMock.getSentBody()!.toString('latin1');
    expect(pdfText).toContain('MEMO-2026-001');
    expect(pdfText).toContain('CGPA');
    expect(pdfText).toContain('8.75');
    expect(pdfText).toContain('Revised'); // PDF-escaped as v2 \(Revised\)
  });

  it('GET results/consolidated exports gazette PDF and multi-sheet XLSX with exceptions', async () => {
    const { ctrl, audit } = makeCtrl();

    const pdfMock = makeResponseMock();
    await ctrl.downloadConsolidatedResults(examUser, 'exam-1', pdfMock.res, 'pdf');
    expect(pdfMock.headers['content-type']).toBe('application/pdf');
    const pdfText = pdfMock.getSentBody()!.toString('latin1');
    expect(pdfText).toContain('Consolidated Result Gazette');
    expect(pdfText).toContain('24CSE001');
    expect(pdfText).toContain('WITHHELD');
    expect(pdfText).toContain('CS501');

    const xlsxMock = makeResponseMock();
    await ctrl.downloadConsolidatedResults(examUser, 'exam-1', xlsxMock.res, 'xlsx');
    expect(xlsxMock.headers['content-type']).toContain('spreadsheetml');
    const entries = readZipEntries(xlsxMock.getSentBody()!);
    const byName = Object.fromEntries(entries.map((e) => [e.name, e.content.toString('utf8')]));
    expect(byName['xl/workbook.xml']).toContain('Consolidated Gazette');
    expect(byName['xl/workbook.xml']).toContain('Subject-Wise Summary');
    expect(byName['xl/workbook.xml']).toContain('Exceptions');
    expect(byName['xl/worksheets/sheet1.xml']).toContain('24CSE001');
    expect(byName['xl/worksheets/sheet1.xml']).toContain('8.75');
    expect(byName['xl/worksheets/sheet3.xml']).toContain('WITHHELD');
    expect(byName['xl/worksheets/sheet3.xml']).toContain('ABSENT');
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'BULK_DOWNLOAD_CONSOLIDATED_RESULTS' }));

    const missing = makeResponseMock();
    await expect(ctrl.downloadConsolidatedResults(examUser, 'exam-missing', missing.res, 'pdf')).rejects.toThrow(NotFoundException);
  });
});
