// Minimal zero-dependency .xlsx (OOXML) workbook writer.
// Builds a standards-compliant spreadsheet package (inline strings + numeric
// cells) using the same PKZIP writer as `buildZipArchive`, so bulk exports
// (consolidated result gazette, subject summaries, exception lists) need no
// external Excel dependency.

import { buildZipArchive } from './pdf.util';

export interface XlsxSheetInput {
  name: string;
  headers: Array<string | number>;
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnLetter(indexOneBased: number): string {
  let n = indexOneBased;
  let letters = '';
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function sanitizeSheetName(name: string, taken: Set<string>): string {
  const cleaned = (name || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let candidate = cleaned;
  let suffix = 2;
  while (taken.has(candidate.toLowerCase())) {
    const tail = ` ${suffix}`;
    candidate = `${cleaned.slice(0, 31 - tail.length)}${tail}`;
    suffix += 1;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

function cellXml(ref: string, value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined || value === '') return `<c r="${ref}"/>`;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}"><v>${value}</v></c>`;
  }
  if (typeof value === 'boolean') {
    return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
  }
  return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(String(value))}</t></is></c>`;
}

function sheetXml(sheet: XlsxSheetInput): string {
  const allRows: Array<Array<string | number | boolean | null | undefined>> = [sheet.headers, ...sheet.rows];
  const rowsXml = allRows
    .map((row, rowIdx) => {
      const cells = row.map((cell, colIdx) => cellXml(`${columnLetter(colIdx + 1)}${rowIdx + 1}`, cell)).join('');
      return `<row r="${rowIdx + 1}">${cells}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`;
}

/** Build a multi-sheet .xlsx workbook buffer from in-memory sheet data. */
export function buildXlsxWorkbook(sheets: XlsxSheetInput[]): Buffer {
  if (sheets.length === 0) {
    throw new Error('buildXlsxWorkbook requires at least one sheet');
  }
  const taken = new Set<string>();
  const resolved = sheets.map((sheet) => ({ ...sheet, name: sanitizeSheetName(sheet.name, taken) }));

  const sheetEntries = resolved
    .map((sheet, i) => {
      const sheetId = i + 1;
      return `<sheet name="${escapeXml(sheet.name)}" sheetId="${sheetId}" r:id="rId${sheetId}"/>`;
    })
    .join('');

  const contentTypesOverrides = resolved
    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('');

  const workbookRels = resolved
    .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
    .join('');

  const entries: Array<{ name: string; content: Buffer }> = [
    {
      name: '[Content_Types].xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${contentTypesOverrides}</Types>`,
        'utf8',
      ),
    },
    {
      name: '_rels/.rels',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
        'utf8',
      ),
    },
    {
      name: 'xl/workbook.xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetEntries}</sheets></workbook>`,
        'utf8',
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRels}</Relationships>`,
        'utf8',
      ),
    },
    ...resolved.map((sheet, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      content: Buffer.from(sheetXml(sheet), 'utf8'),
    })),
  ];

  return buildZipArchive(entries);
}
