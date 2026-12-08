/**
 * Zero-dependency educational classroom exporters (works 100% client-side on GitHub Pages
 * and inside all 3 Android APK editions without requiring external servers or heavy libs):
 *  1. `buildMultiPagePdfFromJpegs` — genuine PDF 1.4 multi-page notebook from JPEG frames.
 *  2. `buildAttendanceXlsx`        — genuine OOXML `.xlsx` (2 RTL Persian sheets: جزئیات + خلاصه).
 *  3. `buildAttendanceCsv`         — UTF-8 BOM `.csv` with full hourly/duration/participation data.
 */

export interface PdfJpegPage {
  jpegBytes: Uint8Array;
  /** Original pixel width of the JPEG */
  width: number;
  /** Original pixel height of the JPEG */
  height: number;
}

export interface AttendanceSessionRecord {
  key: string;
  name: string;
  role: string;
  roleLabel: string;
  online: boolean;
  firstJoinedAt: number;
  lastSeenAt: number;
  lastLeftAt: number | null;
  /** Accumulated completed stay duration in milliseconds (excluding current active interval) */
  accumulatedMs: number;
  /** Current active interval start timestamp (null if currently offline) */
  activeSince: number | null;
  joinCount: number;
  chatCount: number;
  handCount: number;
  activityCount: number;
  grantedMic: boolean;
  grantedCam: boolean;
  grantedScreen: boolean;
  grantedBoard: boolean;
}

export interface AttendanceExportRow {
  index: number;
  name: string;
  roleLabel: string;
  statusLabel: string;
  firstJoinTime: string;
  lastExitOrSeenTime: string;
  totalMinutes: number;
  durationFormatted: string;
  joinCount: number;
  chatCount: number;
  handCount: number;
  activityCount: number;
  participationScore: number;
  permissionsSummary: string;
}

const textEncoder = new TextEncoder();

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function computeRecordTotalMs(rec: AttendanceSessionRecord, now = Date.now()): number {
  const active = rec.online && rec.activeSince ? Math.max(0, now - rec.activeSince) : 0;
  return Math.max(0, rec.accumulatedMs + active);
}

export function formatDurationCompact(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function computeParticipationScore(rec: AttendanceSessionRecord, totalMinutes: number): number {
  const presencePts = Math.min(20, Math.floor(totalMinutes / 5));
  const permPts =
    (rec.grantedMic ? 2 : 0) +
    (rec.grantedCam ? 2 : 0) +
    (rec.grantedScreen ? 3 : 0) +
    (rec.grantedBoard ? 2 : 0);
  return rec.chatCount * 2 + rec.handCount * 3 + rec.activityCount * 5 + presencePts + permPts;
}

export function buildAttendanceRows(
  records: AttendanceSessionRecord[],
  now = Date.now()
): AttendanceExportRow[] {
  const fmtTime = (ts: number) => {
    try {
      return new Date(ts).toLocaleTimeString('fa-IR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return new Date(ts).toISOString().slice(11, 19);
    }
  };
  return records.map((rec, i) => {
    const totalMs = computeRecordTotalMs(rec, now);
    const totalMinutes = Math.round((totalMs / 60_000) * 10) / 10;
    const perms: string[] = [];
    if (rec.grantedMic) perms.push('میکروفون');
    if (rec.grantedCam) perms.push('دوربین');
    if (rec.grantedScreen) perms.push('صفحه');
    if (rec.grantedBoard) perms.push('تخته');
    return {
      index: i + 1,
      name: rec.name,
      roleLabel: rec.roleLabel,
      statusLabel: rec.online ? 'آنلاین' : 'خارج شده',
      firstJoinTime: fmtTime(rec.firstJoinedAt),
      lastExitOrSeenTime: rec.online ? 'حاضر در کلاس' : fmtTime(rec.lastLeftAt || rec.lastSeenAt),
      totalMinutes,
      durationFormatted: formatDurationCompact(totalMs),
      joinCount: Math.max(1, rec.joinCount),
      chatCount: rec.chatCount,
      handCount: rec.handCount,
      activityCount: rec.activityCount,
      participationScore: computeParticipationScore(rec, totalMinutes),
      permissionsSummary: perms.length > 0 ? perms.join('، ') : 'شنونده',
    };
  });
}

// ============================================================================
// 1. Multi-page PDF 1.4 builder embedding JPEG images (/DCTDecode)
// ============================================================================

function asciiPdfString(input: string): string {
  // Encode safely inside PDF literal string (escape \, (, ) and strip non-ASCII to hex fallback)
  let hasNonAscii = false;
  for (let i = 0; i < input.length; i++) {
    if (input.charCodeAt(i) > 126 || input.charCodeAt(i) < 32) {
      hasNonAscii = true;
      break;
    }
  }
  if (!hasNonAscii) {
    return '(' + input.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)') + ')';
  }
  // UTF-16BE BOM hex string (PDF standard Unicode metadata)
  let hex = 'FEFF';
  for (let i = 0; i < input.length; i++) {
    hex += input.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

function concatUint8(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export function buildMultiPagePdfFromJpegs(
  pages: PdfJpegPage[],
  title = 'NavidClass Whiteboard Notebook'
): Uint8Array {
  if (pages.length === 0) {
    throw new Error('هیچ صفحه‌ای برای ساخت PDF وجود ندارد.');
  }
  // Object layout:
  // 1: Catalog
  // 2: Pages
  // 3: Info
  // For page i (0..N-1):
  //   imgObj     = 4 + i*3
  //   contentObj = 5 + i*3
  //   pageObj    = 6 + i*3
  const pageObjIds = pages.map((_, i) => 6 + i * 3);
  const totalObjs = 3 + pages.length * 3;
  const chunks: Uint8Array[] = [];
  let cursor = 0;
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    cursor += b.length;
  };
  const pushStr = (s: string) => pushBytes(textEncoder.encode(s));

  const offsets = new Array<number>(totalObjs + 1).fill(0);

  // Header + binary marker comment
  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Obj 1: Catalog
  offsets[1] = cursor;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Obj 2: Pages
  offsets[2] = cursor;
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`
  );

  // Obj 3: Info
  offsets[3] = cursor;
  pushStr(
    `3 0 obj\n<< /Title ${asciiPdfString(title)} /Producer (NavidClass PDF Exporter) >>\nendobj\n`
  );

  // A4 Landscape (841.89 x 595.28 pt) — clean 16:9 fit with soft margin
  const pageW = 842;
  const pageH = 595;
  const margin = 18;
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2;

  pages.forEach((pg, i) => {
    const imgId = 4 + i * 3;
    const cntId = 5 + i * 3;
    const pgId = 6 + i * 3;
    const pw = Math.max(1, Math.round(pg.width));
    const ph = Math.max(1, Math.round(pg.height));
    const scale = Math.min(availW / pw, availH / ph);
    const drawW = (pw * scale).toFixed(2);
    const drawH = (ph * scale).toFixed(2);
    const dx = ((pageW - pw * scale) / 2).toFixed(2);
    const dy = ((pageH - ph * scale) / 2).toFixed(2);

    // Image XObject
    offsets[imgId] = cursor;
    pushStr(
      `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pw} /Height ${ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(pg.jpegBytes);
    pushStr('\nendstream\nendobj\n');

    // Content stream
    const streamStr = `q\n0.96 0.97 0.99 rg\n0 0 ${pageW} ${pageH} re f\n${drawW} 0 0 ${drawH} ${dx} ${dy} cm\n/Im${i} Do\nQ\n`;
    const streamBytes = textEncoder.encode(streamStr);
    offsets[cntId] = cursor;
    pushStr(`${cntId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('endstream\nendobj\n');

    // Page object
    offsets[pgId] = cursor;
    pushStr(
      `${pgId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im${i} ${imgId} 0 R >> >> /Contents ${cntId} 0 R >>\nendobj\n`
    );
  });

  // xref
  const xrefOffset = cursor;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjs; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );
  return concatUint8(chunks);
}

// ============================================================================
// 2. Genuine OOXML `.xlsx` builder (uncompressed ZIP store + valid CRC-32)
// ============================================================================

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipStore(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = textEncoder.encode(f.name);
    const crc = crc32(f.data);
    const size = f.data.length;

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // method 0 = STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, f.data);

    // Central directory header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + size;
  }

  let cdSize = 0;
  for (const c of centralParts) cdSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return concatUint8([...localParts, ...centralParts, eocd]);
}

function xmlEscape(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Strip illegal XML 1.0 control chars
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

function colLetter(colIdx0: number): string {
  let n = colIdx0 + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

type CellVal = string | number;

function buildSheetXml(
  rows: CellVal[][],
  colWidths: number[],
  headerRowIndices = new Set<number>([0])
): string {
  const colsXml = colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');
  const rowsXml = rows
    .map((r, rIdx) => {
      const rNum = rIdx + 1;
      const isHdr = headerRowIndices.has(rIdx);
      const cells = r
        .map((val, cIdx) => {
          const ref = `${colLetter(cIdx)}${rNum}`;
          const styleAttr = isHdr ? ' s="1"' : ' s="2"';
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${xmlEscape(String(val))}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}"${isHdr ? ' ht="26" customHeight="1"' : ' ht="20" customHeight="1"'}>${cells}</row>`;
    })
    .join('');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="20"/>` +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowsXml}</sheetData>` +
    `</worksheet>`
  );
}

export function buildAttendanceXlsx(
  rows: AttendanceExportRow[],
  meta: { roomTitle: string; slug: string; exportedAt: string }
): Uint8Array {
  const detailHeader: CellVal[] = [
    'ردیف',
    'نام شرکت‌کننده',
    'نقش',
    'وضعیت فعلی',
    'اولین ورود',
    'آخرین خروج / وضعیت',
    'مجموع حضور (دقیقه)',
    'مدت حضور',
    'دفعات ورود',
    'پیام چت',
    'دست بالا',
    'پاسخ آزمون/فرم',
    'امتیاز مشارکت',
    'دسترسی‌های داده‌شده',
  ];
  const detailRows: CellVal[][] = [
    detailHeader,
    ...rows.map((r) => [
      r.index,
      r.name,
      r.roleLabel,
      r.statusLabel,
      r.firstJoinTime,
      r.lastExitOrSeenTime,
      r.totalMinutes,
      r.durationFormatted,
      r.joinCount,
      r.chatCount,
      r.handCount,
      r.activityCount,
      r.participationScore,
      r.permissionsSummary,
    ]),
  ];

  const onlineNow = rows.filter((r) => r.statusLabel === 'آنلاین').length;
  const totalChats = rows.reduce((s, r) => s + r.chatCount, 0);
  const totalHands = rows.reduce((s, r) => s + r.handCount, 0);
  const totalActs = rows.reduce((s, r) => s + r.activityCount, 0);
  const avgMin =
    rows.length > 0
      ? Math.round((rows.reduce((s, r) => s + r.totalMinutes, 0) / rows.length) * 10) / 10
      : 0;

  const summaryRows: CellVal[][] = [
    ['شاخص گزارش کلاس', 'مقدار'],
    ['عنوان کلاس', meta.roomTitle || meta.slug],
    ['کد کلاس', meta.slug],
    ['زمان خروجی گزارش', meta.exportedAt],
    ['کل افراد حاضر در طول جلسه', rows.length],
    ['افراد آنلاین در لحظه خروجی', onlineNow],
    ['میانگین مدت حضور (دقیقه)', avgMin],
    ['مجموع پیام‌های چت', totalChats],
    ['مجموع دفعات دست بالا', totalHands],
    ['مجموع پاسخ‌های آزمون / فرم', totalActs],
  ];

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `</Types>`;

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbook =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    `<sheet name="حضور و غیاب" sheetId="1" r:id="rId1"/>` +
    `<sheet name="خلاصه جلسه" sheetId="2" r:id="rId2"/>` +
    `</sheets>` +
    `</workbook>`;

  const wbRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` +
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const styles =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2">` +
    `<font><sz val="11"/><name val="Tahoma"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Tahoma"/></font>` +
    `</fonts>` +
    `<fills count="3">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF0E7490"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="2">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>` +
    `</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="3">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>` +
    `</cellXfs>` +
    `</styleSheet>`;

  const sheet1 = buildSheetXml(detailRows, [7, 24, 14, 13, 13, 16, 16, 12, 11, 10, 10, 14, 13, 24]);
  const sheet2 = buildSheetXml(summaryRows, [28, 28]);

  return buildZipStore([
    { name: '[Content_Types].xml', data: textEncoder.encode(contentTypes) },
    { name: '_rels/.rels', data: textEncoder.encode(rootRels) },
    { name: 'xl/workbook.xml', data: textEncoder.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: textEncoder.encode(wbRels) },
    { name: 'xl/styles.xml', data: textEncoder.encode(styles) },
    { name: 'xl/worksheets/sheet1.xml', data: textEncoder.encode(sheet1) },
    { name: 'xl/worksheets/sheet2.xml', data: textEncoder.encode(sheet2) },
  ]);
}

// ============================================================================
// 3. UTF-8 BOM CSV exporter (for Excel/Sheets compatibility)
// ============================================================================

function csvCell(val: string | number): string {
  const s = String(val).replace(/"/g, '""');
  return `"${s}"`;
}

export function buildAttendanceCsv(rows: AttendanceExportRow[]): string {
  const header = [
    'ردیف',
    'نام شرکت‌کننده',
    'نقش',
    'وضعیت فعلی',
    'اولین ورود',
    'آخرین خروج / وضعیت',
    'مجموع حضور (دقیقه)',
    'مدت حضور',
    'دفعات ورود',
    'پیام چت',
    'دست بالا',
    'پاسخ آزمون/فرم',
    'امتیاز مشارکت',
    'دسترسی‌های داده‌شده',
  ]
    .map(csvCell)
    .join(',');
  const body = rows
    .map((r) =>
      [
        r.index,
        r.name,
        r.roleLabel,
        r.statusLabel,
        r.firstJoinTime,
        r.lastExitOrSeenTime,
        r.totalMinutes,
        r.durationFormatted,
        r.joinCount,
        r.chatCount,
        r.handCount,
        r.activityCount,
        r.participationScore,
        r.permissionsSummary,
      ]
        .map(csvCell)
        .join(',')
    )
    .join('\n');
  return '\uFEFF' + header + '\n' + body;
}
