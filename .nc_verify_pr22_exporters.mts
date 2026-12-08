import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildAttendanceCsv,
  buildAttendanceRows,
  buildAttendanceXlsx,
  buildMultiPagePdfFromJpegs,
  computeRecordTotalMs,
  type AttendanceSessionRecord,
} from './src/utils/eduExport.ts';

// 1. Multi-page PDF 1.4 exact xref offset verification
const fakeJpeg1 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
const fakeJpeg2 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x08, 0x11, 0x22, 0x33, 0xff, 0xd9]);
const fakeJpeg3 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x09, 0xaa, 0xbb, 0xcc, 0xdd, 0xff, 0xd9]);

const pdfBytes = buildMultiPagePdfFromJpegs(
  [
    { jpegBytes: fakeJpeg1, width: 1600, height: 900 },
    { jpegBytes: fakeJpeg2, width: 1600, height: 900 },
    { jpegBytes: fakeJpeg3, width: 1200, height: 900 },
  ],
  'جزوه تخته ریاضی (۳ صفحه)'
);
fs.writeFileSync('/tmp/nc_pr22_test.pdf', pdfBytes);

const pdfLatin = Buffer.from(pdfBytes).toString('latin1');
assert.ok(pdfLatin.startsWith('%PDF-1.4\n'), 'PDF header missing');
assert.ok(pdfLatin.trimEnd().endsWith('%%EOF'), 'PDF EOF missing');
assert.ok(pdfLatin.includes('/Count 3'), 'Expected 3 pages');
assert.ok(pdfLatin.includes('/Title <FEFF'), 'Expected UTF-16BE Persian PDF title');

// Verify startxref and every single object offset byte-for-byte!
const mStart = pdfLatin.match(/startxref\n(\d+)\n%%EOF/);
assert.ok(mStart, 'Missing startxref');
const xrefPos = Number(mStart[1]);
assert.equal(pdfLatin.slice(xrefPos, xrefPos + 5), 'xref\n', 'startxref offset mismatch!');
const xrefLines = pdfLatin.slice(xrefPos).split('\n');
assert.equal(xrefLines[1], '0 13', 'Expected 13 xref entries (0 + 3 + 3*3)');
for (let objId = 1; objId <= 12; objId++) {
  const entry = xrefLines[2 + objId];
  assert.ok(entry.endsWith(' 00000 n '), `Bad xref line ${objId}: ${JSON.stringify(entry)}`);
  const off = Number(entry.slice(0, 10));
  const prefix = `${objId} 0 obj\n`;
  assert.equal(pdfLatin.slice(off, off + prefix.length), prefix, `Object ${objId} offset mismatch!`);
}

// 2. Attendance duration accumulation (join -> leave -> rejoin) & Excel/CSV export
const now = 1_770_000_000_000;
const records: AttendanceSessionRecord[] = [
  {
    key: 'u:1', name: 'استاد "رضایی" & همکاران', role: 'host', roleLabel: 'برگزارکننده',
    online: true, firstJoinedAt: now - 3600_000, lastSeenAt: now, lastLeftAt: null,
    accumulatedMs: 0, activeSince: now - 3600_000, joinCount: 1,
    chatCount: 5, handCount: 0, activityCount: 0,
    grantedMic: true, grantedCam: true, grantedScreen: true, grantedBoard: true,
  },
  {
    key: 'g:sara', name: 'سارا محمدی <الف>', role: 'guest', roleLabel: 'مهمان',
    online: true, firstJoinedAt: now - 2400_000, lastSeenAt: now, lastLeftAt: now - 1200_000,
    accumulatedMs: 900_000, activeSince: now - 600_000, joinCount: 2,
    chatCount: 3, handCount: 2, activityCount: 1,
    grantedMic: true, grantedCam: false, grantedScreen: true, grantedBoard: false,
  },
  {
    key: 'g:ali', name: 'علی کریمی', role: 'guest', roleLabel: 'مهمان',
    online: false, firstJoinedAt: now - 1800_000, lastSeenAt: now - 600_000, lastLeftAt: now - 600_000,
    accumulatedMs: 1200_000, activeSince: null, joinCount: 1,
    chatCount: 0, handCount: 1, activityCount: 0,
    grantedMic: false, grantedCam: false, grantedScreen: false, grantedBoard: false,
  },
];
assert.equal(computeRecordTotalMs(records[1], now), 1_500_000); // 15m + 10m = 25m
const rows = buildAttendanceRows(records, now);
assert.equal(rows[1].totalMinutes, 25);
assert.equal(rows[1].joinCount, 2);
assert.equal(rows[1].participationScore, 3 * 2 + 2 * 3 + 1 * 5 + 5 + (2 + 3)); // 27
assert.equal(rows[2].statusLabel, 'خارج شده');

const xlsxBytes = buildAttendanceXlsx(rows, {
  roomTitle: 'ریاضی & هندسه <دهم>',
  slug: 'k7m2p9',
  exportedAt: '1405/09/16',
});
fs.writeFileSync('/tmp/nc_pr22_test.xlsx', xlsxBytes);

const csv = buildAttendanceCsv(rows);
assert.ok(csv.startsWith('\uFEFF'), 'CSV must have UTF-8 BOM');
assert.ok(csv.includes('""رضایی""'), 'CSV must escape inner double quotes');
assert.ok(csv.includes('سارا محمدی <الف>'));
console.log('TS_EXPORTER_UNIT_OK');
