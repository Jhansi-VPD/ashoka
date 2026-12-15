// Minimal pure-Node PDF writer (Helvetica text + ruled tables, A4, multi-page)
// and zero-dependency ZIP archive helper for bulk document bundles.
// Keeps the repo dependency-free: hall tickets, marks memos, seating charts, and
// receipts are rendered as real binary bytes directly in memory.

import { deflateRawSync } from 'zlib';

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN_LEFT = 50;
const MARGIN_RIGHT = 50;
const MARGIN_TOP = 56;
const MARGIN_BOTTOM = 56;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;

export interface PdfSection {
  heading?: string;
  paragraphs?: string[];
  table?: { headers: string[]; rows: string[][] };
}

export interface PdfDocumentInput {
  title: string;
  subtitle?: string;
  metaRows?: { label: string; value: string }[];
  sections: PdfSection[];
  footerNote?: string;
}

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
};

function toAscii(value: string): string {
  let out = '';
  for (const ch of value ?? '') {
    if (ASCII_REPLACEMENTS[ch] !== undefined) {
      out += ASCII_REPLACEMENTS[ch];
    } else if (ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) < 127) {
      out += ch;
    } else {
      out += '?';
    }
  }
  return out;
}

function escapePdfText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function charBudget(width: number, size: number): number {
  return Math.max(4, Math.floor(width / (size * 0.52)));
}

function fitCell(value: string, width: number, size: number): string {
  const budget = charBudget(width, size);
  const text = toAscii(value ?? '');
  return text.length <= budget ? text : `${text.slice(0, Math.max(1, budget - 3))}...`;
}

function wrapParagraph(value: string, width: number, size: number): string[] {
  const budget = charBudget(width, size);
  const words = toAscii(value ?? '').split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= budget) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.length > budget ? word.slice(0, budget) : word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function computeColumnWidths(headers: string[], rows: string[][]): number[] {
  const weights = headers.map((h, i) => {
    const maxCell = rows.reduce((m, r) => Math.max(m, String(r[i] ?? '').length), 0);
    return Math.min(48, Math.max(h.length, maxCell, 5));
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => (w / totalWeight) * CONTENT_WIDTH);
}

class PageContent {
  ops: string[] = [];
  y = PAGE_HEIGHT - MARGIN_TOP;

  text(x: number, y: number, size: number, font: 'F1' | 'F2', value: string): void {
    this.ops.push(
      `BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfText(toAscii(value))}) Tj ET`
    );
  }

  rule(y: number): void {
    this.ops.push(`0.6 w ${MARGIN_LEFT} ${y.toFixed(2)} m ${(PAGE_WIDTH - MARGIN_RIGHT).toFixed(2)} ${y.toFixed(2)} l S`);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    this.ops.push(`0.92 0.94 0.97 rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f 0 0 0 rg`);
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    this.ops.push(`0.5 w ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
  }
}

function renderPdfDocumentPages(input: PdfDocumentInput, pages: PageContent[]): void {
  const newPage = (): PageContent => {
    const page = new PageContent();
    pages.push(page);
    return page;
  };

  let page = newPage();
  const ensureSpace = (needed: number): void => {
    if (page.y - needed < MARGIN_BOTTOM) {
      page = newPage();
    }
  };

  // Header block
  page.text(MARGIN_LEFT, page.y, 16, 'F2', input.title);
  page.y -= 20;
  if (input.subtitle) {
    page.text(MARGIN_LEFT, page.y, 11, 'F1', input.subtitle);
    page.y -= 16;
  }
  page.rule(page.y);
  page.y -= 14;

  if (input.metaRows && input.metaRows.length > 0) {
    for (const row of input.metaRows) {
      ensureSpace(14);
      page.text(MARGIN_LEFT, page.y, 9.5, 'F2', row.label);
      page.text(MARGIN_LEFT + 150, page.y, 9.5, 'F1', row.value);
      page.y -= 14;
    }
    page.y -= 8;
  }

  for (const section of input.sections) {
    if (section.heading) {
      ensureSpace(26);
      page.y -= 6;
      page.text(MARGIN_LEFT, page.y, 11.5, 'F2', section.heading);
      page.y -= 16;
    }
    if (section.paragraphs) {
      for (const para of section.paragraphs) {
        for (const line of wrapParagraph(para, CONTENT_WIDTH, 9.5)) {
          ensureSpace(14);
          page.text(MARGIN_LEFT, page.y, 9.5, 'F1', line);
          page.y -= 13;
        }
        page.y -= 4;
      }
    }
    if (section.table) {
      const { headers, rows } = section.table;
      const colWidths = computeColumnWidths(headers, rows);
      const cellSize = 8.5;
      const rowH = 16;
      const colX = (idx: number): number =>
        MARGIN_LEFT + colWidths.slice(0, idx).reduce((a, b) => a + b, 0);

      const drawHeader = (): void => {
        ensureSpace(rowH * 2);
        page.fillRect(MARGIN_LEFT, page.y - rowH + 4, CONTENT_WIDTH, rowH);
        headers.forEach((h, i) => {
          page.text(colX(i) + 4, page.y - 10, cellSize, 'F2', fitCell(h, colWidths[i], cellSize));
        });
        page.rule(page.y - rowH + 4);
        page.y -= rowH;
      };

      drawHeader();
      for (const row of rows) {
        ensureSpace(rowH * 2);
        row.forEach((cell, i) => {
          page.text(colX(i) + 4, page.y - 10, cellSize, 'F1', fitCell(cell, colWidths[i], cellSize));
        });
        page.rule(page.y - rowH + 5);
        page.y -= rowH;
      }
      // closing box around the table on the final page it spans
      page.strokeRect(MARGIN_LEFT, page.y, CONTENT_WIDTH, 0.5);
      page.y -= 12;
    }
  }

  if (input.footerNote) {
    for (const line of wrapParagraph(input.footerNote, CONTENT_WIDTH, 8.5)) {
      ensureSpace(12);
      page.text(MARGIN_LEFT, page.y, 8.5, 'F1', line);
      page.y -= 11;
    }
  }
}

function serializePdfPages(pages: PageContent[]): Buffer {
  // Page footers (page numbers need the final page count)
  pages.forEach((p, i) => {
    p.text(MARGIN_LEFT, 32, 8, 'F1', 'Ashoka CMS - System Generated Document');
    p.text(PAGE_WIDTH - MARGIN_RIGHT - 60, 32, 8, 'F1', `Page ${i + 1} of ${pages.length}`);
  });

  // Serialize
  const objects: { num: number; body: string }[] = [];
  objects.push({ num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' });
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ');
  objects.push({ num: 2, body: `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>` });
  objects.push({ num: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>' });
  objects.push({ num: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>' });
  pages.forEach((p, i) => {
    const pageObjNum = 5 + i * 2;
    const contentObjNum = pageObjNum + 1;
    objects.push({
      num: pageObjNum,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>`,
    });
    const stream = p.ops.join('\n');
    objects.push({
      num: contentObjNum,
      body: `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    });
  });

  const parts: string[] = ['%PDF-1.4\n'];
  let pos = parts[0].length;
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

export function buildPdfDocument(input: PdfDocumentInput): Buffer {
  const pages: PageContent[] = [];
  renderPdfDocumentPages(input, pages);
  return serializePdfPages(pages);
}

/** Combine multiple independent documents (e.g. bulk hall tickets or room charts) into one PDF, each starting on a fresh page. */
export function buildMultiDocumentPdf(inputs: PdfDocumentInput[]): Buffer {
  if (inputs.length === 0) {
    return buildPdfDocument({ title: 'Document Bundle', sections: [{ paragraphs: ['No records found.'] }] });
  }
  const pages: PageContent[] = [];
  for (const input of inputs) {
    renderPdfDocumentPages(input, pages);
  }
  return serializePdfPages(pages);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Build a standard PKZIP archive buffer from in-memory binary entries using zlib raw deflate. */
export function buildZipArchive(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    ((Math.max(0, now.getFullYear() - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0xf) << 5) | (now.getDate() & 0x1f);

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const rawSize = entry.content.length;
    const crc = crc32(entry.content);
    const compressed = deflateRawSync(entry.content);
    const useDeflate = compressed.length < rawSize;
    const payload = useDeflate ? compressed : entry.content;
    const method = useDeflate ? 8 : 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawSize, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawSize, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, nameBuf, payload);
    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

export interface CertificatePdfInput {
  institutionName?: string;
  certificateNo: string;
  title: string;
  certificateType: string;
  issuedDate: string;
  studentName: string;
  rollNumber: string;
  registrationNumber?: string;
  courseName: string;
  branchName: string;
  academicYearLabel: string;
  semesterLabel: string;
  studentStatus: string;
  authorizedBy: string;
  remarks?: string;
}

function estimateTextWidth(value: string, size: number, bold: boolean): number {
  let units = 0;
  for (const ch of toAscii(value)) {
    if (ch === ' ' || ch === '.' || ch === ',' || ch === ':' || ch === ';' || ch === '\'' || ch === 'i' || ch === 'l' || ch === 'I') {
      units += 0.29;
    } else if (ch === 'm' || ch === 'w' || ch === 'M' || ch === 'W') {
      units += 0.80;
    } else if (ch >= 'A' && ch <= 'Z') {
      units += 0.67;
    } else {
      units += 0.53;
    }
  }
  return units * size * (bold ? 1.05 : 1.0);
}

export function buildCertificatePdf(input: CertificatePdfInput): Buffer {
  const W = 842;
  const H = 595;
  const ops: string[] = [];

  const textAt = (
    x: number,
    y: number,
    size: number,
    font: 'F1' | 'F2',
    value: string,
    rgb = '0.078 0.118 0.196'
  ) => {
    ops.push(
      `BT ${rgb} rg /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfText(toAscii(value))}) Tj ET`
    );
  };

  const centeredText = (
    y: number,
    size: number,
    font: 'F1' | 'F2',
    value: string,
    rgb = '0.078 0.118 0.196'
  ) => {
    const clean = toAscii(value);
    const w = estimateTextWidth(clean, size, font === 'F2');
    const x = Math.max(48, (W - w) / 2);
    textAt(x, y, size, font, clean, rgb);
  };

  const drawCircle = (cx: number, cy: number, r: number, strokeRgb: string, lineWidth = 1.0) => {
    const k = 0.55228475 * r;
    ops.push(`${lineWidth} w ${strokeRgb} RG`);
    ops.push(`${(cx + r).toFixed(2)} ${cy.toFixed(2)} m`);
    ops.push(`${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx + k).toFixed(2)} ${(cy + r).toFixed(2)} ${cx.toFixed(2)} ${(cy + r).toFixed(2)} c`);
    ops.push(`${(cx - k).toFixed(2)} ${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx - r).toFixed(2)} ${cy.toFixed(2)} c`);
    ops.push(`${(cx - r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx - k).toFixed(2)} ${(cy - r).toFixed(2)} ${cx.toFixed(2)} ${(cy - r).toFixed(2)} c`);
    ops.push(`${(cx + k).toFixed(2)} ${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx + r).toFixed(2)} ${cy.toFixed(2)} c S`);
  };

  // White paper background + subtle top masthead fill
  ops.push(`1 1 1 rg 0 0 ${W} ${H} re f`);
  ops.push(`0.945 0.969 0.996 rg 32 468 778 95 re f`);

  // Outer navy border + inner gold border
  ops.push(`2.2 w 0.055 0.196 0.420 RG 24 24 794 547 re S`);
  ops.push(`1.0 w 0.722 0.525 0.145 RG 32 32 778 531 re S`);
  ops.push(`0.8 w 0.722 0.525 0.145 RG 32 468 m 810 468 l S`);

  // Corner accent squares
  ops.push(`0.055 0.196 0.420 rg 24 559 12 12 re f 806 559 12 12 re f 24 24 12 12 re f 806 24 12 12 re f`);

  // Masthead
  const institution = (input.institutionName || 'ASHOKA INSTITUTE OF TECHNOLOGY & MANAGEMENT').toUpperCase();
  centeredText(526, 17, 'F2', institution, '0.055 0.196 0.420');
  centeredText(504, 9.5, 'F2', 'OFFICE OF THE REGISTRAR & CONTROLLER OF EXAMINATIONS', '0.320 0.390 0.490');
  centeredText(484, 8.5, 'F1', 'AUTONOMOUS INSTITUTION · DIGITAL RECORDS & VERIFICATION PORTAL', '0.450 0.510 0.600');

  // Certificate No (left) & Issued Date (right)
  textAt(54, 442, 9.5, 'F2', `Certificate No: ${input.certificateNo}`, '0.055 0.196 0.420');
  const dateLabel = `Issued Date: ${input.issuedDate}`;
  const dateW = estimateTextWidth(dateLabel, 9.5, true);
  textAt(W - 54 - dateW, 442, 9.5, 'F2', dateLabel, '0.250 0.320 0.420');

  // Type badge & Main Title
  const typeText = `${input.certificateType.toUpperCase()} CERTIFICATE`;
  const pillW = Math.min(340, Math.max(150, estimateTextWidth(typeText, 9, true) + 32));
  const pillX = (W - pillW) / 2;
  ops.push(`0.925 0.955 0.996 rg ${pillX.toFixed(2)} 406 ${pillW.toFixed(2)} 20 re f`);
  ops.push(`0.7 w 0.580 0.720 0.900 RG ${pillX.toFixed(2)} 406 ${pillW.toFixed(2)} 20 re S`);
  centeredText(412.5, 9, 'F2', typeText, '0.055 0.196 0.420');

  const safeTitle = input.title.trim().length > 52 ? `${input.title.trim().slice(0, 49)}...` : input.title.trim();
  centeredText(374, 20, 'F2', safeTitle.toUpperCase(), '0.078 0.118 0.196');
  ops.push(`1.4 w 0.722 0.525 0.145 RG ${(W / 2 - 95).toFixed(2)} 362 m ${(W / 2 + 95).toFixed(2)} 362 l S`);

  // Formal centered citation
  centeredText(334, 11.5, 'F1', 'This is to certify that', '0.320 0.380 0.470');
  centeredText(310, 16, 'F2', input.studentName, '0.055 0.196 0.420');
  centeredText(
    288,
    11,
    'F1',
    `bearing Roll Number ${input.rollNumber}, enrolled in ${input.courseName} - ${input.branchName}`,
    '0.160 0.210 0.290'
  );

  const statusLine =
    input.studentStatus === 'Passed Out'
      ? `(${input.academicYearLabel} · ${input.semesterLabel}), has successfully completed the academic requirements of the program.`
      : input.studentStatus === 'Active'
        ? `(${input.academicYearLabel} · ${input.semesterLabel}), is a bona fide student in good academic standing.`
        : `(${input.academicYearLabel} · ${input.semesterLabel}), holds institutional record status: ${input.studentStatus}.`;
  centeredText(268, 10.5, 'F1', statusLine, '0.160 0.210 0.290');

  if (input.remarks?.trim()) {
    const remarkLines = wrapParagraph(`Note / Purpose: ${input.remarks.trim()}`, 660, 10).slice(0, 2);
    remarkLines.forEach((line, idx) => {
      centeredText(244 - idx * 14, 10, 'F1', line, '0.320 0.380 0.470');
    });
  }

  // Student Details Summary Box
  ops.push(`0.968 0.978 0.992 rg 54 166 734 48 re f`);
  ops.push(`0.7 w 0.780 0.830 0.900 RG 54 166 734 48 re S`);
  const cols = [
    { label: 'ROLL NUMBER', value: input.rollNumber, x: 70 },
    { label: 'REGISTRATION NO', value: input.registrationNumber || '-', x: 235 },
    { label: 'PROGRAM / BRANCH', value: `${input.courseName} · ${input.branchName}`, x: 405 },
    { label: 'YEAR / SEMESTER', value: `${input.academicYearLabel} · ${input.semesterLabel}`, x: 615 },
  ];
  cols.forEach((c) => {
    textAt(c.x, 196, 7.5, 'F2', c.label, '0.430 0.490 0.580');
    textAt(c.x, 179, 9.5, 'F2', fitCell(c.value, 165, 9.5), '0.078 0.118 0.196');
  });

  // Signatures & Official Vector Seal
  ops.push(`0.8 w 0.450 0.510 0.600 RG 70 100 m 260 100 l S`);
  textAt(70, 84, 9, 'F2', input.authorizedBy || 'Academic Administrator', '0.078 0.118 0.196');
  textAt(70, 71, 8, 'F1', 'Authorized Signatory · Academic Records', '0.430 0.490 0.580');

  drawCircle(421, 102, 34, '0.055 0.196 0.420', 1.4);
  drawCircle(421, 102, 27, '0.722 0.525 0.145', 0.9);
  centeredText(111, 7.5, 'F2', 'ASHOKA', '0.055 0.196 0.420');
  centeredText(100, 6.5, 'F2', 'VERIFIED', '0.722 0.525 0.145');
  centeredText(89, 6.5, 'F1', 'OFFICIAL SEAL', '0.055 0.196 0.420');

  ops.push(`0.8 w 0.450 0.510 0.600 RG 582 100 m 772 100 l S`);
  const rightSignTitle = 'Controller of Examinations';
  const rightSignW = estimateTextWidth(rightSignTitle, 9, true);
  textAt(772 - rightSignW, 84, 9, 'F2', rightSignTitle, '0.078 0.118 0.196');
  const rightSignSub = 'Registrar & Examination Cell';
  const rightSubW = estimateTextWidth(rightSignSub, 8, false);
  textAt(772 - rightSubW, 71, 8, 'F1', rightSignSub, '0.430 0.490 0.580');

  // Footer
  centeredText(
    42,
    8,
    'F1',
    `System-Verified Institutional Certificate · Ref: ${input.certificateNo} · Digitally Signed by Ashoka CMS`,
    '0.450 0.510 0.600'
  );

  const stream = ops.join('\n');
  const objects = [
    { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
    { num: 2, body: '<< /Type /Pages /Kids [5 0 R] /Count 1 >>' },
    { num: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>' },
    { num: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>' },
    {
      num: 5,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents 6 0 R >>`,
    },
    {
      num: 6,
      body: `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    },
  ];

  const parts: string[] = ['%PDF-1.4\n'];
  let pos = parts[0].length;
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

export function formatPaise(amountPaise: number): string {
  return `Rs. ${(amountPaise / 100).toFixed(2)}`;
}
