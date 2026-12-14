import * as XLSX from 'xlsx';
import type { SeatingInfrastructureRow } from './apiClient';

export type SeatingWorkbookParseResult = {
  rows: SeatingInfrastructureRow[];
  sheetNames: { infrastructure: string | null; allocation: string | null };
  rooms: number;
  totalSeats: number;
  problems: Array<{ sheet: string; row: number; message: string }>;
};

const norm = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

const COLUMNS = {
  block: ['block', 'blockcode', 'blockname', 'building'],
  floor: ['floor', 'floorno', 'floornumber', 'floorname'],
  room: ['room', 'roomno', 'roomnumber', 'roomcode'],
  benches: ['benches', 'benchcount', 'totalbenches', 'noofbenches', 'numberofbenches'],
  seatsPerBench: ['seatsperbench', 'studentsperbench', 'seatsbench', 'capacityperbench'],
  planned: ['planned', 'plannedallocation', 'maximumallocation', 'maxallocation', 'maxstudents', 'plannedcapacity'],
};

const readSheet = (sheet: XLSX.WorkSheet) => {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false, defval: '' });
  const header = (matrix[0] ?? []).map(norm);
  const index = (names: string[]) => {
    for (const name of names) {
      const position = header.indexOf(norm(name));
      if (position >= 0) return position;
    }
    return -1;
  };
  const positions = {
    block: index(COLUMNS.block),
    floor: index(COLUMNS.floor),
    room: index(COLUMNS.room),
    benches: index(COLUMNS.benches),
    seatsPerBench: index(COLUMNS.seatsPerBench),
    planned: index(COLUMNS.planned),
  };
  const data = matrix.slice(1).map((row, i) => ({ row, rowNumber: i + 2 }));
  return { positions, data };
};

const toNumber = (value: unknown) => {
  if (value === '' || value === null || value === undefined) return Number.NaN;
  return Number(value);
};

/**
 * Reads the uploaded workbook. The infrastructure sheet is required.
 * The allocation sheet is optional and only adds the planned capacity per room.
 */
export function parseSeatingWorkbook(buffer: ArrayBuffer): SeatingWorkbookParseResult {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const problems: SeatingWorkbookParseResult['problems'] = [];
  const infrastructureName =
    workbook.SheetNames.find((name) => /infra|room|bench/i.test(name)) ?? workbook.SheetNames[0] ?? null;
  const allocationName =
    workbook.SheetNames.find((name) => /alloc|capacity|plan/i.test(name)) ?? workbook.SheetNames[1] ?? null;

  const rows: SeatingInfrastructureRow[] = [];
  const byRoom = new Map<string, SeatingInfrastructureRow>();
  const roomKey = (block: string, floor: string, room: string) =>
    `${block.trim().toUpperCase()}|${floor.trim().toUpperCase()}|${room.trim().toUpperCase()}`;

  if (!infrastructureName) {
    return { rows: [], sheetNames: { infrastructure: null, allocation: null }, rooms: 0, totalSeats: 0, problems };
  }

  const infra = readSheet(workbook.Sheets[infrastructureName]);
  if (infra.positions.room < 0 || infra.positions.benches < 0 || infra.positions.seatsPerBench < 0) {
    problems.push({
      sheet: infrastructureName,
      row: 1,
      message: 'The infrastructure sheet needs columns: Block, Floor, Room Number, Benches, Seats per Bench',
    });
    return { rows, sheetNames: { infrastructure: infrastructureName, allocation: allocationName }, rooms: 0, totalSeats: 0, problems };
  }

  for (const { row, rowNumber } of infra.data) {
    const get = (position: number) => (position >= 0 ? row[position] : '');
    const rowValue: SeatingInfrastructureRow = {
      sheet: infrastructureName,
      row: rowNumber,
      block: String(get(infra.positions.block) ?? '').trim(),
      floor: String(get(infra.positions.floor) ?? '').trim(),
      roomNumber: String(get(infra.positions.room) ?? '').trim(),
      benches: toNumber(get(infra.positions.benches)),
      seatsPerBench: toNumber(get(infra.positions.seatsPerBench)),
      plannedCapacity: null,
    };
    if (!rowValue.roomNumber && !rowValue.block && !rowValue.floor) continue;
    rows.push(rowValue);
    byRoom.set(roomKey(rowValue.block, rowValue.floor, rowValue.roomNumber), rowValue);
  }

  if (allocationName && allocationName !== infrastructureName) {
    const allocation = readSheet(workbook.Sheets[allocationName]);
    if (allocation.positions.room >= 0 && allocation.positions.planned >= 0) {
      for (const { row, rowNumber } of allocation.data) {
        const get = (position: number) => (position >= 0 ? row[position] : '');
        const key = roomKey(
          String(get(allocation.positions.block) ?? ''),
          String(get(allocation.positions.floor) ?? ''),
          String(get(allocation.positions.room) ?? ''),
        );
        const target = byRoom.get(key);
        const planned = toNumber(get(allocation.positions.planned));
        if (!target) {
          problems.push({
            sheet: allocationName,
            row: rowNumber,
            message: 'This room is not defined in the infrastructure sheet',
          });
          continue;
        }
        target.plannedCapacity = Number.isFinite(planned) ? planned : null;
      }
    }
  }

  const totalSeats = rows.reduce((sum, r) => sum + (Number.isFinite(r.benches) && Number.isFinite(r.seatsPerBench) ? r.benches * r.seatsPerBench : 0), 0);

  return {
    rows,
    sheetNames: { infrastructure: infrastructureName, allocation: allocationName },
    rooms: rows.length,
    totalSeats,
    problems,
  };
}

/** Builds a starter workbook so the institution has the exact column names. */
export function buildSeatingTemplate(): Blob {
  const workbook = XLSX.utils.book_new();
  const infrastructure = XLSX.utils.aoa_to_sheet([
    ['Block', 'Floor', 'Room Number', 'Benches', 'Seats per Bench'],
    ['A', 'Floor 1', 'A-101', 15, 2],
    ['A', 'Floor 1', 'A-102', 15, 2],
    ['B', 'Floor 2', 'B-201', 12, 3],
  ]);
  const allocation = XLSX.utils.aoa_to_sheet([
    ['Block', 'Floor', 'Room Number', 'Planned Allocation'],
    ['A', 'Floor 1', 'A-101', 30],
    ['A', 'Floor 1', 'A-102', 30],
    ['B', 'Floor 2', 'B-201', 36],
  ]);
  XLSX.utils.book_append_sheet(workbook, infrastructure, 'Room Infrastructure');
  XLSX.utils.book_append_sheet(workbook, allocation, 'Room Allocation');
  const out = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
