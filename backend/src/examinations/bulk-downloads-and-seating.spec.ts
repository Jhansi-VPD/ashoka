import { NotFoundException } from '@nestjs/common';
import { inflateRawSync } from 'zlib';
import { UserRole } from '@prisma/client';
import { ExaminationsController } from './examinations.module';
import { buildMultiDocumentPdf, buildZipArchive } from '../common/pdf.util';

describe('Bulk Hall Ticket Downloads & Printable Seating Charts', () => {
  const examUser: any = {
    id: 'user-exam',
    name: 'Controller Verma',
    email: 'exam@ashoka.edu',
    role: UserRole.EXAMINATION,
  };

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
      json: jest.fn(),
    };
    return { res, headers, getSentBody: () => sentBody };
  }

  function makeCtrl() {
    const db = {
      exam: {
        id: 'exam-1',
        name: 'End-Semester Dec 2026',
        type: 'REGULAR',
        academicYear: { label: '2026-2027' },
        semester: { label: 'Semester 5' },
      },
      hallTickets: [
        {
          id: 'ht-1',
          examId: 'exam-1',
          studentId: 'stu-1',
          ticketNumber: 'HT-2026-001',
          verificationToken: 'tok-1',
          status: 'Published',
          student: { id: 'stu-1', rollNumber: '24CSE001', name: 'Aarav', course: { name: 'B.Tech' }, branch: { name: 'CSE' } },
        },
        {
          id: 'ht-2',
          examId: 'exam-1',
          studentId: 'stu-2',
          ticketNumber: 'HT-2026-002',
          verificationToken: 'tok-2',
          status: 'Generated',
          student: { id: 'stu-2', rollNumber: '24CSE002', name: 'Diya', course: { name: 'B.Tech' }, branch: { name: 'CSE' } },
        },
        {
          id: 'ht-blocked',
          examId: 'exam-1',
          studentId: 'stu-3',
          ticketNumber: 'HT-2026-003',
          verificationToken: 'tok-3',
          status: 'Blocked',
          student: { id: 'stu-3', rollNumber: '24CSE003', name: 'Blocked Student', course: { name: 'B.Tech' }, branch: { name: 'CSE' } },
        },
      ],
      slots: [
        { id: 'slot-1', examId: 'exam-1', subjectId: 'sub-1', date: '2026-12-10', shift: 'Morning', published: true, subject: { code: 'CS501', name: 'Compiler Design' } },
      ],
      regs: [
        { examId: 'exam-1', studentId: 'stu-1', subjectIds: ['sub-1'] },
        { examId: 'exam-1', studentId: 'stu-2', subjectIds: ['sub-1'] },
      ],
      seatingPlans: [
        { id: 'plan-1', examId: 'exam-1', version: 2, status: 'PUBLISHED', allocationMethod: 'INTERLEAVED' },
      ],
      allocations: [
        {
          id: 'alloc-1',
          examId: 'exam-1',
          planId: 'plan-1',
          roomId: 'room-1',
          slotId: 'slot-1',
          studentId: 'stu-1',
          seatNumber: '101-R1C1',
          benchNumber: 'B1',
          room: { id: 'room-1', roomNumber: '101', building: 'Block A', floor: '1', blockCode: 'A', capacity: 30, rowsCount: 5, columnsCount: 6 },
          student: { id: 'stu-1', rollNumber: '24CSE001', name: 'Aarav', branch: { code: 'CSE', name: 'CSE' } },
          slot: { id: 'slot-1', date: '2026-12-10', shift: 'Morning', subject: { code: 'CS501', name: 'Compiler Design' } },
        },
        {
          id: 'alloc-2',
          examId: 'exam-1',
          planId: 'plan-1',
          roomId: 'room-2',
          slotId: 'slot-1',
          studentId: 'stu-2',
          seatNumber: '102-R1C1',
          benchNumber: 'B1',
          room: { id: 'room-2', roomNumber: '102', building: 'Block A', floor: '2', blockCode: 'A', capacity: 30, rowsCount: 5, columnsCount: 6 },
          student: { id: 'stu-2', rollNumber: '24CSE002', name: 'Diya', branch: { code: 'CSE', name: 'CSE' } },
          slot: { id: 'slot-1', date: '2026-12-10', shift: 'Morning', subject: { code: 'CS501', name: 'Compiler Design' } },
        },
      ],
    };

    const prisma: any = {
      examination: {
        findUnique: jest.fn(async ({ where }: any) => (where.id === db.exam.id ? db.exam : null)),
      },
      hallTicket: {
        findMany: jest.fn(async ({ where }: any) => {
          const allowed = Array.isArray(where?.status?.in)
            ? where.status.in
            : typeof where?.status === 'string'
              ? [where.status]
              : [];
          return db.hallTickets.filter(
            (t) => t.examId === where.examId && (allowed.length === 0 || allowed.includes(t.status)),
          );
        }),
      },
      examRegistration: {
        findMany: jest.fn(async ({ where }: any) =>
          db.regs.filter((r) => r.examId === where.examId && where.studentId.in.includes(r.studentId)),
        ),
      },
      examTimetableSlot: {
        findMany: jest.fn(async ({ where }: any) =>
          db.slots.filter((s) => s.examId === where.examId && s.published === where.published),
        ),
      },
      seatingPlan: {
        findFirst: jest.fn(async ({ where }: any) => db.seatingPlans.find((p) => p.examId === where.examId) ?? null),
      },
      seatingAllocation: {
        findMany: jest.fn(async ({ where }: any) =>
          db.allocations.filter((a) => {
            if (a.examId !== where.examId) return false;
            if (where.roomId && a.roomId !== where.roomId) return false;
            if (where.planId && a.planId !== where.planId) return false;
            if (where.studentId?.in && !where.studentId.in.includes(a.studentId)) return false;
            return true;
          }),
        ),
      },
    };
    const audit: any = { log: jest.fn(async () => undefined) };
    const ctrl = new ExaminationsController(
      prisma,
      audit,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    return { ctrl, db, audit };
  }

  it('pdf.util helpers generate valid multi-page PDF and deflate-compressed ZIP archives', () => {
    const combined = buildMultiDocumentPdf([
      { title: 'Ticket 1', sections: [{ paragraphs: ['Student A'] }] },
      { title: 'Ticket 2', sections: [{ paragraphs: ['Student B'] }] },
    ]);
    const pdfStr = combined.toString('latin1');
    expect(pdfStr.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfStr).toContain('/Count 2');
    expect(pdfStr).toContain('Page 1 of 2');
    expect(pdfStr).toContain('Page 2 of 2');

    const payload = Buffer.from('Hello Hall Ticket Binary Content Repeated Repeated Repeated', 'utf8');
    const zip = buildZipArchive([{ name: '24CSE001.pdf', content: payload }]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50); // Local file header signature
    expect(zip.toString('utf8')).toContain('24CSE001.pdf');
    const method = zip.readUInt16LE(8);
    const compSize = zip.readUInt32LE(18);
    const nameLen = zip.readUInt16LE(26);
    const compressedData = zip.subarray(30 + nameLen, 30 + nameLen + compSize);
    const extracted = method === 8 ? inflateRawSync(compressedData) : compressedData;
    expect(extracted.equals(payload)).toBe(true);
  });

  it('POST hall-tickets/download exports combined PDF excluding blocked tickets', async () => {
    const { ctrl, audit } = makeCtrl();
    const { res, headers, getSentBody } = makeResponseMock();
    await ctrl.downloadHallTickets(examUser, 'exam-1', res, { format: 'pdf', scope: 'all' });

    expect(headers['content-type']).toBe('application/pdf');
    expect(headers['content-disposition']).toContain('.pdf');
    const bodyText = getSentBody()!.toString('latin1');
    expect(bodyText.startsWith('%PDF-1.4')).toBe(true);
    expect(bodyText).toContain('HT-2026-001');
    expect(bodyText).toContain('HT-2026-002');
    expect(bodyText).not.toContain('HT-2026-003');
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'BULK_DOWNLOAD_HALL_TICKETS' }));
  });

  it('POST hall-tickets/download exports ZIP archive with one PDF per issued student ticket', async () => {
    const { ctrl } = makeCtrl();
    const { res, headers, getSentBody } = makeResponseMock();
    await ctrl.downloadHallTickets(examUser, 'exam-1', res, { format: 'zip', scope: 'published' });

    expect(headers['content-type']).toBe('application/zip');
    expect(headers['content-disposition']).toContain('.zip');
    const buf = getSentBody()!;
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
    expect(buf.toString('utf8')).toContain('24CSE001_HT-2026-001.pdf');
    expect(buf.toString('utf8')).not.toContain('24CSE002_HT-2026-002.pdf');
  });

  it('GET seating/printable-pdf generates consolidated multi-room and single-room seating PDF charts', async () => {
    const { ctrl, db, audit } = makeCtrl();

    // Consolidated multi-room PDF
    const allRes = makeResponseMock();
    await ctrl.downloadPrintableSeatingPdf(examUser, 'exam-1', allRes.res);
    expect(allRes.headers['content-type']).toBe('application/pdf');
    const allPdf = allRes.getSentBody()!.toString('latin1');
    expect(allPdf).toContain('Consolidated Examination Seating Summary');
    expect(allPdf).toContain('Seating Chart - Room 101');
    expect(allPdf).toContain('Seating Chart - Room 102');
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'PRINT_SEATING_CHART_PDF' }));

    // Single-room PDF
    const roomRes = makeResponseMock();
    await ctrl.downloadPrintableSeatingPdf(examUser, 'exam-1', roomRes.res, 'room-1');
    const roomPdf = roomRes.getSentBody()!.toString('latin1');
    expect(roomPdf).toContain('Seating Chart - Room 101');
    expect(roomPdf).not.toContain('Seating Chart - Room 102');

    // Empty allocations guard
    db.allocations = [];
    const emptyRes = makeResponseMock();
    await expect(ctrl.downloadPrintableSeatingPdf(examUser, 'exam-1', emptyRes.res)).rejects.toThrow(NotFoundException);
  });
});
