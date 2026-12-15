// Fixed-layout A4 PDF for the official Academic Calendar & Examination Timetable.
// Every page is drawn at absolute coordinates (595 x 842 pt, A4 portrait) with
// ruled, wrapped tables. One year per page; optional annexure with holidays,
// working days, activities and notes.

const PAGE_W = 595;
const PAGE_H = 842;
const ML = 42;
const MR = 42;
const CW = PAGE_W - ML - MR; // 511
const TOP = PAGE_H - 46;
const BOTTOM = 64; // keep content above the footer block

const NAVY = '0.07 0.13 0.24';
const INK = '0.09 0.11 0.15';
const GRAY = '0.36 0.41 0.48';
const LINE = '0.58 0.63 0.70';
const HEADER_FILL = '0.925 0.945 0.965';
const ZEBRA_FILL = '0.975 0.98 0.985';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

const ASCII_REPLACEMENTS: Record<string, string> = {
  '\u20B9': 'Rs.',
  '\u2013': '-',
  '\u2014': '-',
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u2026': '...',
  '\u00A0': ' ',
  '\u00B7': '-',
  '\u2022': '-',
  '\u2192': 'to',
};

function toAscii(value: unknown): string {
  let out = '';
  for (const ch of String(value ?? '')) {
    if (ASCII_REPLACEMENTS[ch] !== undefined) {
      out += ASCII_REPLACEMENTS[ch];
    } else if (ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) < 127) {
      out += ch;
    } else if (ch === '\n' || ch === '\t') {
      out += ' ';
    } else {
      out += '?';
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function escapePdfText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function measureText(value: string, size: number, bold: boolean): number {
  let units = 0;
  for (const ch of toAscii(value)) {
    if (ch === ' ' || ch === '.' || ch === ',' || ch === ':' || ch === ';' || ch === "'" || ch === '|' || ch === '!' || ch === 'i' || ch === 'l' || ch === 'I') {
      units += 0.28;
    } else if (ch === 'm' || ch === 'w' || ch === 'M' || ch === 'W') {
      units += 0.82;
    } else if (ch === '-' || ch === '/' || ch === '(' || ch === ')') {
      units += 0.36;
    } else if (ch >= 'A' && ch <= 'Z') {
      units += 0.66;
    } else if (ch >= '0' && ch <= '9') {
      units += 0.56;
    } else {
      units += 0.53;
    }
  }
  return units * size * (bold ? 1.06 : 1.0);
}

function wrapText(value: unknown, maxWidth: number, size: number, bold: boolean): string[] {
  const text = toAscii(value);
  if (!text) return [''];
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  const fits = (s: string) => measureText(s, size, bold) <= maxWidth;
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    let rest = word;
    while (!fits(rest) && rest.length > 1) {
      let cut = rest.length;
      while (cut > 1 && !fits(rest.slice(0, cut))) cut--;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    current = rest;
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function formatDate(value: unknown): string {
  if (!value) return '-';
  let iso = '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '-';
    iso = value.toISOString().slice(0, 10);
  } else {
    iso = String(value).slice(0, 10);
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso || '-';
  const monthIdx = Number(m[2]) - 1;
  return `${m[3]} ${MONTHS[monthIdx] ?? m[2]} ${m[1]}`;
}

function formatDateRange(start: unknown, end: unknown): string {
  const s = formatDate(start);
  const e = formatDate(end);
  return !end || s === e ? s : `${s} to ${e}`;
}

function daysInclusive(start: unknown, end: unknown): number {
  const s = String(start ?? '').slice(0, 10);
  const e = String(end ?? '').slice(0, 10);
  const ms = Date.parse(`${e}T00:00:00Z`) - Date.parse(`${s}T00:00:00Z`);
  if (Number.isNaN(ms) || ms < 0) return 1;
  return Math.round(ms / 86400000) + 1;
}

function yearOrdinal(y: number): string {
  if (y === 1) return '1st Year';
  if (y === 2) return '2nd Year';
  if (y === 3) return '3rd Year';
  return `${y}th Year`;
}

function yearRoman(y: number): string {
  return ROMAN[y - 1] ?? String(y);
}

function prettifyEnum(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function examSlotLabel(ev: CalendarPdfEvent): string {
  switch (ev.scheduleSlot) {
    case 'MID_1':
      return 'Mid-I Examination';
    case 'MID_2':
      return 'Mid-II Examination';
    case 'PRACTICAL':
      return 'Practical Examination';
    case 'SEMESTER_EXAM':
      return 'Semester-End Examination';
    default:
      return prettifyEnum(ev.eventType);
  }
}

function slugPart(value: unknown, fallback: string): string {
  const s = String(value ?? '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, '-');
  return s || fallback;
}

export interface CalendarPdfEvent {
  id?: string;
  title: string;
  eventType: string;
  eventCategory?: string | null;
  yearNumber?: number | null;
  semesterInYear?: number | null;
  scheduleSlot?: string | null;
  holidayType?: string | null;
  startDate: string;
  endDate: string;
  description?: string | null;
  instructions?: string | null;
  status?: string | null;
  semester?: { number?: number | null; label?: string | null } | null;
  course?: { code?: string | null; name?: string | null } | null;
}

export interface CalendarPdfInput {
  id: string;
  name: string;
  startDate: string | Date;
  endDate: string | Date;
  status: string;
  revisionNumber: number;
  description?: string | null;
  publishedAt?: string | Date | null;
  course?: { code?: string | null; name?: string | null } | null;
  academicYear?: { label?: string | null } | null;
  applicableRegulations?: string[] | null;
  applicabilities?: Array<{ course?: { code?: string | null; name?: string | null } | null }> | null;
  generalNotes?: string[] | null;
  monthlyWorkingDays?: Array<{
    semesterLabel: string;
    months: Array<{
      monthLabel: string;
      totalDays: number;
      holidays: number;
      workingDays: number;
      secondSaturdays: number;
    }>;
  }> | null;
  annualActivities?: Array<{ sNo?: number | null; activity: string; indicativePeriod: string }> | null;
  events?: CalendarPdfEvent[] | null;
}

interface CalendarPdfOptions {
  institutionName: string;
  year?: number;
}

class PdfPage {
  ops: string[] = [];

  text(x: number, y: number, size: number, bold: boolean, value: unknown, rgb = INK): void {
    const clean = toAscii(value);
    if (!clean) return;
    this.ops.push(
      `BT ${rgb} rg /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfText(clean)}) Tj ET`
    );
  }

  textRight(rightX: number, y: number, size: number, bold: boolean, value: unknown, rgb = INK): void {
    const clean = toAscii(value);
    if (!clean) return;
    this.text(rightX - measureText(clean, size, bold), y, size, bold, clean, rgb);
  }

  textCenter(centerX: number, y: number, size: number, bold: boolean, value: unknown, rgb = INK): void {
    const clean = toAscii(value);
    if (!clean) return;
    this.text(centerX - measureText(clean, size, bold) / 2, y, size, bold, clean, rgb);
  }

  line(x1: number, y1: number, x2: number, y2: number, width = 0.5, rgb = LINE): void {
    this.ops.push(`${width} w ${rgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  }

  fillRect(x: number, bottom: number, w: number, h: number, rgb: string): void {
    this.ops.push(`${rgb} rg ${x.toFixed(2)} ${bottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }
}

class CalendarPdfDoc {
  pages: PdfPage[] = [];
  page!: PdfPage;
  y = TOP;

  constructor(
    private readonly institutionName: string,
    private readonly calendarName: string,
    private readonly ayLabel: string,
  ) {}

  startPage(): void {
    this.page = new PdfPage();
    this.pages.push(this.page);
    this.y = TOP;
  }

  ensureRoom(needed: number): boolean {
    if (this.y - needed < BOTTOM) return false;
    return true;
  }

  private paintCellLines(
    x: number,
    top: number,
    width: number,
    fontSize: number,
    bold: boolean,
    lines: string[],
    align: 'left' | 'center',
    padX: number,
    padY: number,
    lineHeight: number,
  ): void {
    lines.forEach((line, i) => {
      const baseline = top - padY - fontSize * 0.82 - i * lineHeight;
      if (align === 'center') {
        this.page.textCenter(x + width / 2, baseline, fontSize, bold, line, bold ? NAVY : INK);
      } else {
        this.page.text(x + padX, baseline, fontSize, bold, line, bold ? NAVY : INK);
      }
    });
  }

  /**
   * Ruled table with wrapped cells. Columns use absolute widths in points.
   */
  drawTable(
    x: number,
    columns: Array<{ label: string; width: number; align?: 'left' | 'center' }>,
    rows: string[][],
    opts: {
      fontSize?: number;
      rowPadY?: number;
      onNewPage?: () => void;
      zebra?: boolean;
      emptyText?: string;
    } = {},
  ): void {
    const fontSize = opts.fontSize ?? 8.2;
    const boldFont = 8.0;
    const lineHeight = fontSize * 1.28;
    const padX = 3.4;
    const padY = opts.rowPadY ?? 3.4;
    const colX: number[] = [];
    let acc = x;
    for (const c of columns) {
      colX.push(acc);
      acc += c.width;
    }
    const totalW = columns.reduce((a, c) => a + c.width, 0);

    const measureRow = (cells: string[], bold: boolean) => {
      const size = bold ? boldFont : fontSize;
      const wrapped = columns.map((col, i) =>
        wrapText(cells[i] ?? '', col.width - padX * 2, size, bold)
      );
      const maxLines = Math.max(1, ...wrapped.map((l) => l.length));
      return { wrapped, rowH: maxLines * size * 1.28 + padY * 2, size };
    };

    const paintRow = (
      cells: string[],
      bold: boolean,
      shadedFirstCol: boolean,
      zebraFill: boolean,
    ): void => {
      const { wrapped, rowH, size } = measureRow(cells, bold);
      if (!this.ensureRoom(rowH)) {
        if (opts.onNewPage) opts.onNewPage();
        else this.startPage();
      }
      const top = this.y;
      const bottom = top - rowH;
      if (bold) {
        this.page.fillRect(x, bottom, totalW, rowH, HEADER_FILL);
      } else if (zebraFill) {
        this.page.fillRect(x, bottom, totalW, rowH, ZEBRA_FILL);
      }
      if (shadedFirstCol) {
        this.page.fillRect(colX[0], bottom, columns[0].width, rowH, HEADER_FILL);
      }
      // grid
      this.page.line(x, top, x + totalW, top, bold ? 0.7 : 0.4);
      this.page.line(x, bottom, x + totalW, bottom, 0.4);
      for (let i = 0; i <= columns.length - 1; i++) {
        this.page.line(colX[i], top, colX[i], bottom, 0.4);
      }
      this.page.line(x + totalW, top, x + totalW, bottom, 0.4);
      // text
      columns.forEach((col, i) => {
        this.paintCellLines(
          colX[i],
          top,
          col.width,
          size,
          bold,
          wrapped[i],
          col.align ?? 'left',
          padX,
          padY,
          size * 1.28,
        );
      });
      this.y = bottom;
    };

    const headers = columns.map((c) => c.label);
    const paintHeader = () => paintRow(headers, true, false, false);

    paintHeader();
    if (rows.length === 0) {
      // Span empty message across the table by rendering a single cell row manually.
      const rowH = fontSize * 1.28 + padY * 2;
      if (!this.ensureRoom(rowH)) {
        if (opts.onNewPage) opts.onNewPage();
        else this.startPage();
        paintHeader();
      }
      const top = this.y;
      const bottom = top - rowH;
      this.page.line(x, bottom, x + totalW, bottom, 0.4);
      this.page.line(colX[0], top, colX[0], bottom, 0.4);
      this.page.line(x + totalW, top, x + totalW, bottom, 0.4);
      this.page.textCenter(x + totalW / 2, top - padY - fontSize * 0.82, fontSize, false, opts.emptyText ?? 'No records.', GRAY);
      this.y = bottom;
    } else {
      rows.forEach((row, idx) => {
        const { rowH } = measureRow(row, false);
        if (!this.ensureRoom(rowH)) {
          if (opts.onNewPage) opts.onNewPage();
          else this.startPage();
          paintHeader();
        }
        paintRow(row, false, false, Boolean(opts.zebra) && idx % 2 === 1);
      });
    }
    this.y -= 10;
  }

  finish(): Buffer {
    const total = this.pages.length;
    const footerLeft = `${this.institutionName}  |  ${this.calendarName}`;
    this.pages.forEach((p, idx) => {
      p.line(ML, 40, PAGE_W - MR, 40, 0.4, LINE);
      const left = wrapText(footerLeft, CW - 90, 7.2, false)[0] ?? footerLeft;
      p.text(ML, 28, 7.2, false, left, GRAY);
      p.textRight(PAGE_W - MR, 28, 7.2, false, `Page ${idx + 1} of ${total}`, GRAY);
    });

    const objects: { num: number; body: string }[] = [];
    objects.push({ num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' });
    const kids = this.pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ');
    objects.push({ num: 2, body: `<< /Type /Pages /Kids [${kids}] /Count ${this.pages.length} >>` });
    objects.push({ num: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>' });
    objects.push({ num: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>' });
    this.pages.forEach((p, i) => {
      const pageObjNum = 5 + i * 2;
      const contentObjNum = pageObjNum + 1;
      objects.push({
        num: pageObjNum,
        body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>`,
      });
      const stream = p.ops.join('\n');
      objects.push({
        num: contentObjNum,
        body: `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
      });
    });

    const parts: string[] = ['%PDF-1.4\n'];
    let pos = Buffer.byteLength(parts[0], 'latin1');
    const offsets: number[] = [];
    for (const obj of objects) {
      const serialized = `${obj.num} 0 obj\n${obj.body}\nendobj\n`;
      offsets[obj.num] = pos;
      parts.push(serialized);
      pos += Buffer.byteLength(serialized, 'latin1');
    }
    const xrefPos = pos;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
    parts.push(xref);
    return Buffer.from(parts.join(''), 'latin1');
  }
}

const PERIOD_EVENT_TYPES = new Set(['HOLIDAY', 'VACATION', 'ACADEMIC_BREAK', 'COLLEGE_EVENT']);
const PERIOD_CATEGORIES = new Set(['HOLIDAY', 'VACATION', 'BREAK', 'COLLEGE_EVENT']);
const EXAM_EVENT_TYPES = new Set([
  'INTERNAL_ASSESSMENT',
  'SEMESTER_END_EXAMINATION',
  'PRACTICAL_EXAMINATION',
  'MID_TERM_EXAMINATION',
  'SUPPLEMENTARY_EXAMINATION',
]);

function isPeriodEvent(ev: CalendarPdfEvent): boolean {
  return PERIOD_EVENT_TYPES.has(ev.eventType) || PERIOD_CATEGORIES.has(String(ev.eventCategory ?? ''));
}

function isExaminationEvent(ev: CalendarPdfEvent): boolean {
  if (isPeriodEvent(ev)) return false;
  if (ev.scheduleSlot) return true;
  if (ev.eventCategory === 'YEAR_EXAM_SCHEDULE' || ev.eventCategory === 'EXAM_WINDOW') return true;
  return EXAM_EVENT_TYPES.has(ev.eventType) || /EXAM|ASSESSMENT/i.test(ev.eventType);
}

function eventYear(ev: CalendarPdfEvent): number | null {
  if (ev.yearNumber) return ev.yearNumber;
  const sn = ev.semester?.number ?? null;
  return sn ? Math.ceil(sn / 2) : null;
}

function eventSemesterInYear(ev: CalendarPdfEvent): 1 | 2 | null {
  if (ev.yearNumber && ev.semesterInYear) return ev.semesterInYear === 2 ? 2 : 1;
  const sn = ev.semester?.number ?? null;
  if (sn) return sn % 2 === 1 ? 1 : 2;
  return null;
}

function byDate(a: CalendarPdfEvent, b: CalendarPdfEvent): number {
  return String(a.startDate).localeCompare(String(b.startDate)) || String(a.endDate).localeCompare(String(b.endDate));
}

interface YearBlock {
  yearNumber: number;
  semester1: CalendarPdfEvent[];
  semester2: CalendarPdfEvent[];
  examEvents: CalendarPdfEvent[];
  startDate: string | null;
  endDate: string | null;
}

function buildYearBlocks(events: CalendarPdfEvent[]): YearBlock[] {
  const scheduleEvents = events.filter((ev) => !isPeriodEvent(ev) && ev.eventType !== 'COLLEGE_EVENT');
  const years = new Set<number>();
  for (const ev of scheduleEvents) {
    const y = eventYear(ev);
    if (y) years.add(y);
  }
  return Array.from(years)
    .sort((a, b) => a - b)
    .map((y) => {
      const all = scheduleEvents.filter((ev) => eventYear(ev) === y);
      const semester1 = all.filter((ev) => eventSemesterInYear(ev) === 1).sort(byDate);
      const semester2 = all.filter((ev) => eventSemesterInYear(ev) === 2).sort(byDate);
      const examEvents = all.filter(isExaminationEvent).sort(byDate);
      const starts = all.map((e) => String(e.startDate)).filter(Boolean).sort();
      const ends = all.map((e) => String(e.endDate)).filter(Boolean).sort();
      return {
        yearNumber: y,
        semester1,
        semester2,
        examEvents,
        startDate: starts[0] ?? null,
        endDate: ends[ends.length - 1] ?? null,
      };
    });
}

export function academicCalendarPdfFileName(calendar: CalendarPdfInput, year?: number): string {
  const ay = slugPart(calendar.academicYear?.label ?? String(calendar.startDate ?? '').slice(0, 4), 'Academic-Year');
  const course = slugPart(calendar.course?.code ?? 'Institution', 'Institution');
  if (year) {
    return `${yearOrdinal(year).replace(/\s+/g, '-')}_${course}_${ay}_Academic-Timetable.pdf`;
  }
  return `${course}_${ay}_Academic-Calendar-and-Timetable.pdf`;
}

export function buildAcademicCalendarPdf(calendar: CalendarPdfInput, options: CalendarPdfOptions): Buffer {
  const events = calendar.events ?? [];
  const ayLabelRaw = calendar.academicYear?.label ?? String(calendar.startDate ?? '').slice(0, 4) ?? 'Academic Year';
  const institution = (options.institutionName || 'Ashoka Institute of Technology & Management').toUpperCase();
  const doc = new CalendarPdfDoc(institution, calendar.name, ayLabelRaw);

  const courseLabels = new Set<string>();
  for (const a of calendar.applicabilities ?? []) {
    if (a.course) courseLabels.add(`${a.course.code ?? ''} (${a.course.name ?? ''})`.trim());
  }
  if (courseLabels.size === 0 && calendar.course) {
    courseLabels.add(`${calendar.course.code ?? ''} (${calendar.course.name ?? ''})`.trim());
  }
  const regulations = calendar.applicableRegulations?.length
    ? calendar.applicableRegulations
    : ['Configured Institutional Regulations'];

  const yearBlocks = buildYearBlocks(events);
  const requestedYear = options.year && Number.isFinite(options.year) ? options.year : undefined;

  // ======================= COVER PAGE (full document only) =======================
  if (!requestedYear) {
    doc.startPage();
    doc.y = PAGE_H - 118;
    doc.page.textCenter(PAGE_W / 2, doc.y, 15, true, institution, NAVY);
    doc.y -= 17;
    doc.page.textCenter(PAGE_W / 2, doc.y, 8.4, true, 'OFFICE OF THE CONTROLLER OF EXAMINATIONS', GRAY);
    doc.y -= 12;
    doc.page.line(ML + 86, doc.y, PAGE_W - MR - 86, doc.y, 1.2, NAVY);
    doc.y -= 4;
    doc.page.line(ML + 86, doc.y, PAGE_W - MR - 86, doc.y, 0.5, NAVY);
    doc.y -= 38;
    doc.page.textCenter(PAGE_W / 2, doc.y, 19, true, 'ACADEMIC CALENDAR & EXAMINATION TIMETABLE', NAVY);
    doc.y -= 23;
    doc.page.textCenter(PAGE_W / 2, doc.y, 13, true, ayLabelRaw, NAVY);
    doc.y -= 30;
    doc.page.textCenter(PAGE_W / 2, doc.y, 11, true, calendar.name, INK);
    doc.y -= 26;

    // Details table
    const metaX = 96;
    doc.drawTable(
      metaX,
      [
        { label: 'Particulars', width: 118 },
        { label: 'Details', width: 285 },
      ],
      [
        ['Academic Year', ayLabelRaw],
        ['Calendar Period', formatDateRange(calendar.startDate, calendar.endDate)],
        ['Programme(s)', Array.from(courseLabels).join(', ') || 'All Configured Courses'],
        ['Regulation(s)', regulations.join(', ')],
        ['Document Status', `${calendar.status} (Revision ${calendar.revisionNumber})`],
        ['Published On', calendar.publishedAt ? formatDate(calendar.publishedAt) : 'Pending publication'],
      ],
      { fontSize: 8.6, rowPadY: 3.8 },
    );

    if (calendar.description?.trim()) {
      doc.y -= 4;
      if (!doc.ensureRoom(40)) doc.startPage();
      doc.page.text(ML, doc.y, 9.6, true, 'NOTES', NAVY);
      doc.y -= 13;
      for (const line of wrapText(calendar.description.trim(), CW, 8.8, false)) {
        if (!doc.ensureRoom(12)) {
          doc.startPage();
        }
        doc.page.text(ML, doc.y, 8.8, false, line, INK);
        doc.y -= 11.5;
      }
      doc.y -= 6;
    }

    // Contents
    if (yearBlocks.length > 0) {
      if (!doc.ensureRoom(90)) doc.startPage();
      doc.page.text(ML, doc.y, 9.6, true, 'CONTENTS', NAVY);
      doc.y -= 12;
      doc.drawTable(
        ML,
        [
          { label: 'Section', width: 155 },
          { label: 'Semesters', width: 120 },
          { label: 'Examination & Assessment Items', width: 110, align: 'center' },
          { label: 'Scheduled Period', width: 126 },
        ],
        yearBlocks.map((yb) => [
          `${yearRoman(yb.yearNumber)} Year - ${yearOrdinal(yb.yearNumber)}`,
          `Semester ${yb.yearNumber * 2 - 1} & Semester ${yb.yearNumber * 2}`,
          String(yb.semester1.length + yb.semester2.length),
          yb.startDate && yb.endDate ? formatDateRange(yb.startDate, yb.endDate) : '-',
        ]),
        { fontSize: 8.2 },
      );
    } else {
      doc.page.text(ML, doc.y, 8.6, false, 'No year-wise schedule entries are configured in this calendar.', GRAY);
    }
  }

  // ======================= ONE PAGE PER YEAR =======================
  const drawYearHeader = (yb: YearBlock, continuation: boolean) => {
    doc.startPage();
    doc.page.text(ML, TOP, 8.4, true, institution, NAVY);
    doc.page.textRight(PAGE_W - MR, TOP, 8.4, true, ayLabelRaw, NAVY);
    doc.page.line(ML, TOP - 7, PAGE_W - MR, TOP - 7, 0.7, NAVY);
    doc.y = TOP - 27;
    doc.page.text(
      ML,
      doc.y,
      14.5,
      true,
      `${yearRoman(yb.yearNumber)} YEAR - ACADEMIC & EXAMINATION TIMETABLE${continuation ? ' (continued)' : ''}`,
      NAVY,
    );
    doc.y -= 15;
    const subtitle = `Academic Year ${ayLabelRaw}  |  Semester ${yb.yearNumber * 2 - 1} & Semester ${yb.yearNumber * 2}${
      calendar.course ? `  |  ${calendar.course.code ?? ''} ${calendar.course.name ?? ''}`.trimEnd() : ''
    }`;
    doc.page.text(ML, doc.y, 8.8, false, subtitle, GRAY);
    doc.y -= 10;
    doc.page.line(ML, doc.y, PAGE_W - MR, doc.y, 0.5, LINE);
    doc.y -= 4;
  };

  const drawSemesterSection = (yb: YearBlock, semesterNumber: number, items: CalendarPdfEvent[]) => {
    if (!doc.ensureRoom(56)) drawYearHeader(yb, true);
    doc.y -= 4;
    doc.page.text(ML, doc.y, 9.6, true, `SEMESTER ${semesterNumber} - EXAMINATION & ASSESSMENT SCHEDULE`, NAVY);
    doc.page.textRight(
      PAGE_W - MR,
      doc.y,
      7.6,
      false,
      `${items.length} scheduled item(s)`,
      GRAY,
    );
    doc.y -= 13;
    doc.drawTable(
      ML,
      [
        { label: 'Sl.', width: 30, align: 'center' },
        { label: 'Examination / Activity', width: 150 },
        { label: 'From', width: 70 },
        { label: 'To', width: 70 },
        { label: 'Days', width: 36, align: 'center' },
        { label: 'Instructions / Remarks', width: 155 },
      ],
      items.map((ev, i) => [
        String(i + 1),
        ev.title,
        formatDate(ev.startDate),
        formatDate(ev.endDate),
        String(daysInclusive(ev.startDate, ev.endDate)),
        ev.instructions || ev.description || '-',
      ]),
      {
        fontSize: 8.1,
        zebra: true,
        emptyText: 'No activities configured for this semester.',
        onNewPage: () => {
          drawYearHeader(yb, true);
          doc.page.text(ML, doc.y - 2, 9.4, true, `SEMESTER ${semesterNumber} - EXAMINATION & ASSESSMENT SCHEDULE`, NAVY);
          doc.y -= 15;
        },
      },
    );
  };

  const drawExamDetailSection = (yb: YearBlock) => {
    if (!doc.ensureRoom(56)) drawYearHeader(yb, true);
    doc.y -= 2;
    doc.page.text(ML, doc.y, 9.6, true, 'DETAILED EXAMINATION DATES', NAVY);
    doc.y -= 13;
    doc.drawTable(
      ML,
      [
        { label: 'Sl.', width: 30, align: 'center' },
        { label: 'Examination', width: 190 },
        { label: 'Type', width: 110 },
        { label: 'From', width: 70 },
        { label: 'To', width: 70 },
        { label: 'Days', width: 41, align: 'center' },
      ],
      yb.examEvents.map((ev, i) => [
        String(i + 1),
        ev.title,
        examSlotLabel(ev),
        formatDate(ev.startDate),
        formatDate(ev.endDate),
        String(daysInclusive(ev.startDate, ev.endDate)),
      ]),
      {
        fontSize: 8.1,
        zebra: true,
        emptyText: 'No examination windows are notified for this year in this calendar.',
        onNewPage: () => {
          drawYearHeader(yb, true);
          doc.page.text(ML, doc.y - 2, 9.4, true, 'DETAILED EXAMINATION DATES', NAVY);
          doc.y -= 15;
        },
      },
    );
  };

  const blocksToRender = requestedYear
    ? [
        yearBlocks.find((b) => b.yearNumber === requestedYear) ?? {
          yearNumber: requestedYear,
          semester1: [],
          semester2: [],
          examEvents: [],
          startDate: null,
          endDate: null,
        },
      ]
    : yearBlocks;

  for (const yb of blocksToRender) {
    drawYearHeader(yb, false);
    drawSemesterSection(yb, yb.yearNumber * 2 - 1, yb.semester1);
    drawSemesterSection(yb, yb.yearNumber * 2, yb.semester2);
    drawExamDetailSection(yb);
  }

  // ======================= ANNEXURE (full document only) =======================
  if (!requestedYear) {
    const periodEvents = events
      .filter((e) => {
        const t = String(e.eventType);
        const c = String(e.eventCategory ?? '');
        return (
          c === 'HOLIDAY' ||
          c === 'VACATION' ||
          c === 'BREAK' ||
          t === 'HOLIDAY' ||
          t === 'VACATION' ||
          t === 'ACADEMIC_BREAK'
        );
      })
      .sort(byDate);

    doc.startPage();
    doc.page.text(ML, TOP, 8.4, true, institution, NAVY);
    doc.page.textRight(PAGE_W - MR, TOP, 8.4, true, ayLabelRaw, NAVY);
    doc.page.line(ML, TOP - 7, PAGE_W - MR, TOP - 7, 0.7, NAVY);
    doc.y = TOP - 28;
    doc.page.text(ML, doc.y, 14.5, true, 'ANNEXURE - HOLIDAYS, NOTES & WORKING DAYS', NAVY);
    doc.y -= 15;
    doc.page.text(ML, doc.y, 8.8, false, `Academic Year ${ayLabelRaw}  |  ${calendar.name}`, GRAY);
    doc.y -= 10;
    doc.page.line(ML, doc.y, PAGE_W - MR, doc.y, 0.5, LINE);
    doc.y -= 10;

    // Holidays & breaks
    if (!doc.ensureRoom(60)) doc.startPage();
    doc.page.text(ML, doc.y, 9.6, true, 'DECLARED HOLIDAYS & BREAKS', NAVY);
    doc.y -= 13;
    doc.drawTable(
      ML,
      [
        { label: 'Sl.', width: 28, align: 'center' },
        { label: 'Holiday / Break', width: 130 },
        { label: 'Type', width: 85 },
        { label: 'From', width: 68 },
        { label: 'To', width: 68 },
        { label: 'Days', width: 32, align: 'center' },
        { label: 'Remarks', width: 100 },
      ],
      periodEvents.map((h, i) => [
        String(i + 1),
        h.title,
        h.holidayType || prettifyEnum(h.eventType),
        formatDate(h.startDate),
        formatDate(h.endDate),
        String(daysInclusive(h.startDate, h.endDate)),
        h.description || '-',
      ]),
      {
        fontSize: 8.0,
        zebra: true,
        emptyText: 'No holidays or breaks are declared in this calendar.',
      },
    );

    // Month-wise working days
    for (const semSummary of calendar.monthlyWorkingDays ?? []) {
      const months = semSummary.months ?? [];
      const totalDays = months.reduce((a, m) => a + m.totalDays, 0);
      const totalHolidays = months.reduce((a, m) => a + m.holidays, 0);
      const totalWorking = months.reduce((a, m) => a + m.workingDays, 0);
      const totalSecondSat = months.reduce((a, m) => a + m.secondSaturdays, 0);
      const extraHourDays = Math.round((totalWorking + totalSecondSat) / 6);
      const totalInstructional = totalWorking + totalSecondSat + extraHourDays;
      const monthW = months.length > 0 ? Math.max(34, (CW - 110 - 55) / months.length) : 0;
      const cols = [
        { label: 'Particulars', width: 110 },
        ...months.map((m) => ({ label: m.monthLabel, width: monthW, align: 'center' as const })),
        { label: 'Total', width: 55, align: 'center' as const },
      ];
      if (!doc.ensureRoom(80)) doc.startPage();
      doc.page.text(ML, doc.y, 9.6, true, `MONTH-WISE WORKING DAYS - ${semSummary.semesterLabel.toUpperCase()}`, NAVY);
      doc.y -= 13;
      doc.drawTable(
        ML,
        cols,
        [
          ['Total Days', ...months.map((m) => String(m.totalDays)), String(totalDays)],
          ['Holidays', ...months.map((m) => String(m.holidays)), String(totalHolidays)],
          ['Working Days', ...months.map((m) => String(m.workingDays)), String(totalWorking)],
          ['Second Saturdays (working)', ...months.map((m) => String(m.secondSaturdays)), String(totalSecondSat)],
          ['Extra-hour days: (working + second Saturdays) / 6', ...months.map(() => ''), String(extraHourDays)],
          ['Total Instructional Days', ...months.map(() => ''), String(totalInstructional)],
        ],
        { fontSize: 8.0, rowPadY: 3.2 },
      );
    }

    // Annual activities
    if ((calendar.annualActivities ?? []).length > 0) {
      if (!doc.ensureRoom(70)) doc.startPage();
      doc.page.text(ML, doc.y, 9.6, true, 'ANNUAL ACADEMIC & CO-CURRICULAR ACTIVITIES', NAVY);
      doc.y -= 13;
      doc.drawTable(
        ML,
        [
          { label: 'S.No.', width: 34, align: 'center' },
          { label: 'Activity', width: 300 },
          { label: 'Indicative Date / Period', width: 177 },
        ],
        (calendar.annualActivities ?? []).map((act, idx) => [
          String(act.sNo ?? idx + 1),
          act.activity,
          act.indicativePeriod,
        ]),
        { fontSize: 8.1 },
      );
    }

    // General notes
    if ((calendar.generalNotes ?? []).length > 0) {
      if (!doc.ensureRoom(50)) doc.startPage();
      doc.page.text(ML, doc.y, 9.6, true, 'GENERAL NOTES', NAVY);
      doc.y -= 13;
      (calendar.generalNotes ?? []).forEach((note, idx) => {
        const lines = wrapText(`${idx + 1}. ${note}`, CW, 8.6, false);
        lines.forEach((line, li) => {
          if (!doc.ensureRoom(12)) doc.startPage();
          doc.page.text(ML + (li === 0 ? 0 : 10), doc.y, 8.6, false, line, INK);
          doc.y -= 11.5;
        });
        doc.y -= 1.5;
      });
      doc.y -= 6;
    }
  }

  return doc.finish();
}
