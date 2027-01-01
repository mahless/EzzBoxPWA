/**
 * Zero-dependency OOXML (.xlsx) workbook generator with full RTL Arabic support.
 * Produces a standard Excel 2007+ workbook readable by Microsoft Excel, Google Sheets,
 * Apple Numbers, and WPS Office on both Desktop and Mobile.
 */

export type ExcelCellValue = string | number | null | undefined;

export interface ExcelColumn {
  header: string;
  width?: number;
  type?: 'string' | 'number';
  styleIndex?: number;
}

export interface ExcelTotalRow {
  label: string;
  sumColumnIndex: number; // 0-based column index to SUM
  sumValue: number;
}

export interface ExcelSummaryRow {
  label: string;
  value: string | number;
  tone?: 'default' | 'primary' | 'success' | 'danger' | 'warning' | 'muted';
  isHeader?: boolean;
}

interface ZipEntry {
  nameBytes: Uint8Array;
  data: Uint8Array;
  crc32: number;
  offset: number;
}

const textEncoder = new TextEncoder();

// Standard IEEE 802.3 CRC-32 lookup table
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

const computeCrc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const createZip = (files: { path: string; content: string }[]): Uint8Array => {
  const entries: ZipEntry[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = textEncoder.encode(file.path);
    const data = textEncoder.encode(file.content);
    const crc32 = computeCrc32(data);
    entries.push({ nameBytes, data, crc32, offset });
    offset += 30 + nameBytes.length + data.length;
  }

  const centralDirStart = offset;
  let centralDirSize = 0;
  for (const entry of entries) {
    centralDirSize += 46 + entry.nameBytes.length;
  }

  const totalSize = centralDirStart + centralDirSize + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  // Local file headers + file data (Store method 0)
  for (const entry of entries) {
    const p = entry.offset;
    view.setUint32(p, 0x04034b50, true); // Local file header signature
    view.setUint16(p + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(p + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(p + 8, 0, true); // Compression method: 0 (store)
    view.setUint16(p + 10, 0, true); // Mod time
    view.setUint16(p + 12, 0x5421, true); // Mod date
    view.setUint32(p + 14, entry.crc32, true);
    view.setUint32(p + 18, entry.data.length, true); // Compressed size
    view.setUint32(p + 22, entry.data.length, true); // Uncompressed size
    view.setUint16(p + 26, entry.nameBytes.length, true);
    view.setUint16(p + 28, 0, true); // Extra field length
    output.set(entry.nameBytes, p + 30);
    output.set(entry.data, p + 30 + entry.nameBytes.length);
  }

  // Central directory headers
  let cdOffset = centralDirStart;
  for (const entry of entries) {
    view.setUint32(cdOffset, 0x02014b50, true); // Central file header signature
    view.setUint16(cdOffset + 4, 20, true); // Version made by
    view.setUint16(cdOffset + 6, 20, true); // Version needed
    view.setUint16(cdOffset + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(cdOffset + 10, 0, true); // Compression method: 0 (store)
    view.setUint16(cdOffset + 12, 0, true); // Mod time
    view.setUint16(cdOffset + 14, 0x5421, true); // Mod date
    view.setUint32(cdOffset + 16, entry.crc32, true);
    view.setUint32(cdOffset + 20, entry.data.length, true);
    view.setUint32(cdOffset + 24, entry.data.length, true);
    view.setUint16(cdOffset + 28, entry.nameBytes.length, true);
    view.setUint16(cdOffset + 30, 0, true); // Extra field length
    view.setUint16(cdOffset + 32, 0, true); // File comment length
    view.setUint16(cdOffset + 34, 0, true); // Disk number start
    view.setUint16(cdOffset + 36, 0, true); // Internal file attributes
    view.setUint32(cdOffset + 38, 0, true); // External file attributes
    view.setUint32(cdOffset + 42, entry.offset, true); // Relative offset of local header
    output.set(entry.nameBytes, cdOffset + 46);
    cdOffset += 46 + entry.nameBytes.length;
  }

  // End of central directory record
  view.setUint32(cdOffset, 0x06054b50, true);
  view.setUint16(cdOffset + 4, 0, true);
  view.setUint16(cdOffset + 6, 0, true);
  view.setUint16(cdOffset + 8, entries.length, true);
  view.setUint16(cdOffset + 10, entries.length, true);
  view.setUint32(cdOffset + 12, centralDirSize, true);
  view.setUint32(cdOffset + 16, centralDirStart, true);
  view.setUint16(cdOffset + 20, 0, true);

  return output;
};

const escapeXml = (str: string): string =>
  str
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const colLetter = (index: number): string => {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
};

const buildInlineStrCell = (ref: string, text: string, styleIdx: number): string =>
  `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;

const buildNumberCell = (ref: string, value: number, styleIdx: number): string => {
  const safeNum = Number.isFinite(value) ? value : 0;
  return `<c r="${ref}" t="n" s="${styleIdx}"><v>${safeNum}</v></c>`;
};

export const buildXlsxBytes = (
  sheetName: string,
  columns: ExcelColumn[],
  rows: ExcelCellValue[][],
  totalRow?: ExcelTotalRow,
  summaryRows?: ExcelSummaryRow[]
): Uint8Array => {
  const safeSheetName = escapeXml(sheetName.slice(0, 31) || 'Sheet1');

  const colsXml = columns
    .map((col, idx) => {
      const width = col.width ?? Math.max(14, col.header.length + 6);
      return `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`;
    })
    .join('');

  const sheetRows: string[] = [];

  // Header row (Row 1)
  const headerCells = columns
    .map((col, colIdx) => buildInlineStrCell(`${colLetter(colIdx)}1`, col.header, 1))
    .join('');
  sheetRows.push(`<row r="1" ht="24" customHeight="1">${headerCells}</row>`);

  // Data rows (Row 2..N+1)
  rows.forEach((row, rIdx) => {
    const excelRow = rIdx + 2;
    const cellsXml = columns
      .map((col, colIdx) => {
        const ref = `${colLetter(colIdx)}${excelRow}`;
        const raw = row[colIdx];
        if (raw === null || raw === undefined || raw === '') {
          return `<c r="${ref}" s="${col.styleIndex ?? 0}"/>`;
        }
        if (typeof raw === 'number') {
          return buildNumberCell(ref, raw, col.styleIndex ?? 2);
        }
        return buildInlineStrCell(ref, String(raw), col.styleIndex ?? 0);
      })
      .join('');
    sheetRows.push(`<row r="${excelRow}" ht="20" customHeight="1">${cellsXml}</row>`);
  });

  // Optional totals row
  let nextExcelRow = rows.length + 2;
  if (totalRow) {
    const totalExcelRow = nextExcelRow;
    const lastDataRow = Math.max(2, rows.length + 1);
    const totalCells = columns
      .map((_, colIdx) => {
        const ref = `${colLetter(colIdx)}${totalExcelRow}`;
        if (colIdx === 0) {
          return buildInlineStrCell(ref, totalRow.label, 4);
        }
        if (colIdx === totalRow.sumColumnIndex) {
          const colLet = colLetter(colIdx);
          if (rows.length > 0) {
            return `<c r="${ref}" s="5"><f>SUM(${colLet}2:${colLet}${lastDataRow})</f><v>${Number.isFinite(totalRow.sumValue) ? totalRow.sumValue : 0}</v></c>`;
          }
          return buildNumberCell(ref, 0, 5);
        }
        return `<c r="${ref}" s="4"/>`;
      })
      .join('');
    sheetRows.push(`<row r="${totalExcelRow}" ht="22" customHeight="1">${totalCells}</row>`);
    nextExcelRow += 1;
  }

  // Optional fund summary block separated by one blank row so SUM range stays clean
  const mergeRefs: string[] = [];
  if (summaryRows && summaryRows.length > 0 && columns.length >= 2) {
    // Blank spacer row
    nextExcelRow += 1;
    const lastColIdx = columns.length - 1;
    const mergeEndCol = colLetter(lastColIdx - 1);
    const valCol = colLetter(lastColIdx);

    for (const sRow of summaryRows) {
      const rNum = nextExcelRow;
      if (sRow.isHeader) {
        const fullEndCol = colLetter(lastColIdx);
        let cells = buildInlineStrCell(`A${rNum}`, sRow.label, 6);
        for (let c = 1; c <= lastColIdx; c++) {
          cells += `<c r="${colLetter(c)}${rNum}" s="6"/>`;
        }
        sheetRows.push(`<row r="${rNum}" ht="24" customHeight="1">${cells}</row>`);
        mergeRefs.push(`A${rNum}:${fullEndCol}${rNum}`);
      } else {
        const labelStyle = sRow.tone === 'muted' ? 12 : 7;
        let valueStyle = 8;
        if (sRow.tone === 'success') valueStyle = 9;
        else if (sRow.tone === 'primary') valueStyle = 10;
        else if (sRow.tone === 'danger') valueStyle = 11;
        else if (sRow.tone === 'warning') valueStyle = 13;
        else if (sRow.tone === 'muted') valueStyle = 12;

        let cells = buildInlineStrCell(`A${rNum}`, sRow.label, labelStyle);
        for (let c = 1; c < lastColIdx; c++) {
          cells += `<c r="${colLetter(c)}${rNum}" s="${labelStyle}"/>`;
        }
        if (typeof sRow.value === 'number') {
          cells += buildNumberCell(`${valCol}${rNum}`, sRow.value, valueStyle);
        } else {
          cells += buildInlineStrCell(`${valCol}${rNum}`, String(sRow.value), valueStyle === 8 ? 12 : valueStyle);
        }
        sheetRows.push(`<row r="${rNum}" ht="22" customHeight="1">${cells}</row>`);
        if (lastColIdx > 1) {
          mergeRefs.push(`A${rNum}:${mergeEndCol}${rNum}`);
        }
      }
      nextExcelRow += 1;
    }
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  // Styles:
  // 0=default text, 1=header, 2=number, 3=debt(red bold), 4=total label, 5=total number
  // 6=summary header, 7=summary label, 8=summary num default, 9=summary num success,
  // 10=summary num primary, 11=summary num danger, 12=summary muted text, 13=summary num warning
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0"/>
  </numFmts>
  <fonts count="8">
    <font><sz val="11"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FFDC2626"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FF111827"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FF047857"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FF1D4ED8"/><name val="Arial"/></font>
    <font><sz val="10"/><color rgb="FF475569"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FFB45309"/><name val="Arial"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF3F4F6"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD1D5DB"/></left>
      <right style="thin"><color rgb="FFD1D5DB"/></right>
      <top style="thin"><color rgb="FFD1D5DB"/></top>
      <bottom style="thin"><color rgb="FFD1D5DB"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="FFD1D5DB"/></left>
      <right style="thin"><color rgb="FFD1D5DB"/></right>
      <top style="medium"><color rgb="FF9CA3AF"/></top>
      <bottom style="thin"><color rgb="FFD1D5DB"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="14">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1" applyBorder="1">
      <alignment horizontal="right" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="164" fontId="2" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center"/>
    </xf>
    <xf numFmtId="164" fontId="3" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center"/>
    </xf>
    <xf numFmtId="164" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="164" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="164" fontId="5" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="164" fontId="2" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="6" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="164" fontId="7" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;

  const mergeCellsXml =
    mergeRefs.length > 0
      ? `<mergeCells count="${mergeRefs.length}">${mergeRefs.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`
      : '';

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView rightToLeft="1" tabSelected="1" workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <cols>${colsXml}</cols>
  <sheetData>${sheetRows.join('')}</sheetData>
  ${mergeCellsXml}
</worksheet>`;

  return createZip([
    { path: '[Content_Types].xml', content: contentTypesXml },
    { path: '_rels/.rels', content: rootRelsXml },
    { path: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { path: 'xl/workbook.xml', content: workbookXml },
    { path: 'xl/styles.xml', content: stylesXml },
    { path: 'xl/worksheets/sheet1.xml', content: sheetXml },
  ]);
};

export const uint8ArrayToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};
