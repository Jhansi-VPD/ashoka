// Minimal pure-Node PDF writer (Helvetica text + ruled tables, A4, multi-page).
// Keeps the repo dependency-free: hall tickets, marks memos, and receipts are
// rendered as real PDF bytes and pushed to storage where their documentUri points.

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

export function buildPdfDocument(input: PdfDocumentInput): Buffer {
  const pages: PageContent[] = [];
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

export function formatPaise(amountPaise: number): string {
  return `Rs. ${(amountPaise / 100).toFixed(2)}`;
}
