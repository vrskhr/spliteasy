// A very small .xlsx writer (one sheet, no libraries): XML files packed into an uncompressed zip.
/* ---------------- Excel files ---------------- */
// Cell styles, in the order of <cellXfs> below.
const XS = { plain: 0, title: 1, head: 2, text: 3, date: 4, money: 5, plus: 6, minus: 7, zero: 8, bold: 9, note: 10 };
type XlsxCell = { v: string | number; s: number } | null;

const xmlText = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
// Excel stores a date as the number of days since 30 December 1899.
const excelDate = (d: string) => (Date.parse(`${d}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000;

function sheetXml(rows: XlsxCell[][], widths: number[], headerRow: number) {
  const body = rows.map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => {
    if (!cell) return '';
    const ref = `${String.fromCharCode(65 + c)}${r + 1}`;
    return typeof cell.v === 'number' ? `<c r="${ref}" s="${cell.s}"><v>${cell.v}</v></c>`
      : `<c r="${ref}" s="${cell.s}" t="inlineStr"><is><t xml:space="preserve">${xmlText(cell.v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${body}</sheetData><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`;
}

function stylesXml() {
  const font = (color: string, extra = '') => `<font>${extra}<sz val="11"/><color rgb="FF${color}"/><name val="Calibri"/></font>`;
  const xf = (numFmt: number, fontId: number, fill = 0, border = 0) => `<xf numFmtId="${numFmt}" fontId="${fontId}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>`;
  const line = side => `<${side} style="thin"><color rgb="FFD5DDD6"/></${side}>`;
  return `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="mmm d, yyyy"/><numFmt numFmtId="165" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="166" formatCode="+&quot;$&quot;#,##0.00;\\-&quot;$&quot;#,##0.00;&quot;$&quot;0.00"/></numFmts>
<fonts count="7">${font('172E28')}${font('174E42', '<b/>').replace('val="11"', 'val="16"')}${font('FFFFFF', '<b/>')}${font('137A3F', '<b/>')}${font('C62828', '<b/>')}${font('172E28', '<b/>')}${font('6B7772', '<i/>')}</fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF174E42"/></patternFill></fill></fills>
<borders count="2"><border/><border>${line('left')}${line('right')}${line('top')}${line('bottom')}</border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="11">${xf(0, 0)}${xf(0, 1)}${xf(0, 2, 2, 1)}${xf(0, 0, 0, 1)}${xf(164, 0, 0, 1)}${xf(165, 0, 0, 1)}${xf(166, 3, 0, 1)}${xf(166, 4, 0, 1)}${xf(166, 0, 0, 1)}${xf(0, 5)}${xf(0, 6)}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zipFiles(files: [string, string][]): Uint8Array[] {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [], directory: Uint8Array[] = [];
  // A zip record: little-endian numbers, each given as [value, number of bytes].
  const record = (fields: number[][]) => {
    const out: number[] = [];
    for (const [value, size] of fields) for (let i = 0; i < size; i++) out.push((value >>> (8 * i)) & 255);
    return new Uint8Array(out);
  };
  let offset = 0;
  for (const [path, content] of files) {
    const name = encoder.encode(path), data = encoder.encode(content);
    // version, UTF-8 flag, stored, time, date (1 Jan 1980), checksum, sizes, name length, extra length
    const common = [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]];
    const local = record([[0x04034b50, 4], ...common]);
    parts.push(local, name, data);
    directory.push(record([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), name);
    offset += local.length + name.length + data.length;
  }
  const size = directory.reduce((t, d) => t + d.length, 0);
  return [...parts, ...directory, record([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [offset, 4], [0, 2]])];
}

function xlsxBlob(sheetName: string, rows: XlsxCell[][], widths: number[], headerRow: number) {
  const pkg = 'http://schemas.openxmlformats.org/package/2006';
  const doc = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const kind = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const files: [string, string][] = [
    ['[Content_Types].xml', `<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${kind}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${kind}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${kind}.styles+xml"/></Types>`],
    ['_rels/.rels', `<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${doc}"><sheets><sheet name="${xmlText(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${doc}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${doc}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', stylesXml()],
    ['xl/worksheets/sheet1.xml', sheetXml(rows, widths, headerRow)]
  ];
  return new Blob(zipFiles(files) as BlobPart[], { type: `${kind}.sheet` });
}
