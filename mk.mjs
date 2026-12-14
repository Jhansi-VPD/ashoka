import * as XLSX from 'xlsx';
const wb = XLSX.utils.book_new();
const infra = XLSX.utils.aoa_to_sheet([
  ['Block', 'Floor', 'Room Number', 'Benches', 'Seats per Bench'],
  ['Block A', 'Floor 1', 'A-101', 5, 2],
  ['Block A', 'Floor 1', 'A-102', 5, 2],
  ['Block B', 'Floor 2', 'B-201', 5, 2],
]);
const alloc = XLSX.utils.aoa_to_sheet([
  ['Block', 'Floor', 'Room Number', 'Planned Allocation'],
  ['Block A', 'Floor 1', 'A-101', 10],
  ['Block A', 'Floor 1', 'A-102', 10],
  ['Block B', 'Floor 2', 'B-201', 10],
]);
XLSX.utils.book_append_sheet(wb, infra, 'Room Infrastructure');
XLSX.utils.book_append_sheet(wb, alloc, 'Room Allocation');
XLSX.writeFile(wb, 'public/seating-test.xlsx');

const bad = XLSX.utils.book_new();
const badInfra = XLSX.utils.aoa_to_sheet([
  ['Block', 'Floor', 'Room Number', 'Benches', 'Seats per Bench'],
  ['Block A', 'Floor 1', 'A-101', 5, 2],
  ['Block A', 'Floor 1', 'A-101', 0, 2],
  ['', 'Floor 1', 'A-103', -3, 2],
]);
XLSX.utils.book_append_sheet(bad, badInfra, 'Room Infrastructure');
XLSX.writeFile(bad, 'public/seating-bad.xlsx');
console.log('written');
