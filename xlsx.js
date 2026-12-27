'use strict';
/* 无第三方依赖的轻量 Excel(.xlsx) 读写：
   - buildTemplate(state) 生成带下拉选择、日期校验与灰色提示的批量导入模板
   - readXlsx(buffer) 读取第一个工作表为二维字符串数组（兼容内联字符串、共享字符串与日期序列号） */
const zlib = require('node:zlib');

/* ---------- ZIP 写入 ---------- */
let CRC_TABLE = null;
function crcTable() {
  if (CRC_TABLE) return CRC_TABLE;
  CRC_TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[n] = c >>> 0;
  }
  return CRC_TABLE;
}
function crc32(buf) {
  const t = crcTable();
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function zip(files) {
  const chunks = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.from(f.data);
    const comp = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    chunks.push(lh, name, comp);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(8, 10); cd.writeUInt16LE(0, 12); cd.writeUInt16LE(0x21, 14); cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(0, 30); cd.writeUInt16LE(0, 32); cd.writeUInt16LE(0, 34); cd.writeUInt16LE(0, 36); cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += lh.length + name.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16); eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, cdBuf, eocd]);
}

/* ---------- XML 工具 ---------- */
const escXml = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const unescXml = v => String(v ?? '').replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, g) => {
  if (g === 'amp') return '&'; if (g === 'lt') return '<'; if (g === 'gt') return '>'; if (g === 'quot') return '"'; if (g === 'apos') return "'";
  const n = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
  return Number.isFinite(n) ? String.fromCodePoint(n) : m;
});
const colLetter = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const DAY = 86400000;
const excelSerial = isoDate => Math.round((Date.parse(isoDate + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / DAY);
const serialToIso = n => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * DAY).toISOString().slice(0, 10);

/* ---------- 生成模板 ---------- */
const HEADERS = ['姓名', '部门', '性别', '人员类型', '住宿开始', '住宿结束', '抵马日期', '离马日期', '公寓', '备注'];
const HINT = '填写提示：只需手动输入「姓名」「部门」；「性别」「人员类型」「公寓」点击单元格右侧下拉箭头选择；日期按 YYYY-MM-DD 输入（例 2026-12-28）。灰色示例行导入时自动忽略。';
function buildTemplate(state) {
  const aptNames = (state.apartments || []).map(a => String(a.name || '').replace(/[,"\r\n]/g, ' ').trim()).filter(Boolean);
  const aptOptions = [...aptNames, '待分配'];
  const firstApt = aptNames[0] || '待分配';
  const dataRows = 300, firstRow = 5, lastRow = firstRow + dataRows - 1;

  const rowsXml = [];
  rowsXml.push('<row r="1" ht="42" customHeight="1"><c r="A1" s="2" t="inlineStr"><is><t xml:space="preserve">' + escXml(HINT) + '</t></is></c></row>');
  rowsXml.push('<row r="2" ht="26" customHeight="1">' + HEADERS.map((h, i) => '<c r="' + colLetter(i + 1) + '2" s="1" t="inlineStr"><is><t>' + escXml(h) + '</t></is></c>').join('') + '</row>');
  const examples = [
    ['示例：张明', '项目组', '男', '短期出差', '2026-12-28', '2027-01-05', '2026-12-27', '2027-01-06', firstApt, '示例行：导入时自动忽略，可直接覆盖'],
    ['示例：李华', '交付组', '女', '长期出差', '2027-01-03', '', '2027-01-02', '', '待分配', '示例行：长期出差可留空住宿结束、离马日期与公寓']
  ];
  examples.forEach((ex, i) => {
    const r = i + 3;
    rowsXml.push('<row r="' + r + '" ht="22" customHeight="1">' + ex.map((v, c) => {
      const style = [5, 6, 7, 8].includes(c + 1) ? 6 : 5;
      return '<c r="' + colLetter(c + 1) + r + '" s="' + style + '"' + (v === '' ? '' : ' t="inlineStr"') + '>' + (v === '' ? '' : '<is><t xml:space="preserve">' + escXml(v) + '</t></is>') + '</c>';
    }).join('') + '</row>');
  });
  for (let r = firstRow; r <= lastRow; r++) {
    rowsXml.push('<row r="' + r + '" ht="21" customHeight="1">' + HEADERS.map((_, c) => {
      const col = c + 1, style = [5, 6, 7, 8].includes(col) ? 3 : 4;
      return '<c r="' + colLetter(col) + r + '" s="' + style + '"/>';
    }).join('') + '</row>');
  }

  const dv = (sqref, inner, extra) => '<dataValidation ' + extra + ' sqref="' + sqref + '">' + inner + '</dataValidation>';
  const listDv = (sqref, values, title, prompt, error) => dv(sqref, '<formula1>' + escXml('"' + values.join(',') + '"') + '</formula1>',
    'type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorStyle="stop" promptTitle="' + escXml(title) + '" prompt="' + escXml(prompt) + '" errorTitle="' + escXml(title) + '" error="' + escXml(error) + '"');
  const dateDv = sqref => dv(sqref, '<formula1>' + excelSerial('2020-01-01') + '</formula1><formula2>' + excelSerial('2040-12-31') + '</formula2>',
    'type="date" operator="between" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorStyle="stop" promptTitle="日期" prompt="按 YYYY-MM-DD 输入，例如 2026-12-28；也可直接输入 2026/12/28" errorTitle="日期格式有误" error="请输入 2020 至 2040 年间的有效日期，格式 YYYY-MM-DD（例 2026-12-28）"');
  const validations = [
    listDv('C' + firstRow + ':C' + lastRow, ['男', '女'], '选择性别', '点击右侧下拉箭头选择：男 / 女', '请从下拉列表选择「男」或「女」'),
    listDv('D' + firstRow + ':D' + lastRow, ['短期出差', '长期出差'], '选择人员类型', '点击右侧下拉箭头选择：短期出差 / 长期出差', '请从下拉列表选择「短期出差」或「长期出差」'),
    listDv('I' + firstRow + ':I' + lastRow, aptOptions, '选择公寓', '点击右侧下拉箭头选择公寓；暂不确定请选「待分配」，由管理员审核时分配', '请从下拉列表选择现有公寓，或选「待分配」'),
    ...['E', 'F', 'G', 'H'].map(c => dateDv(c + firstRow + ':' + c + lastRow))
  ];

  const sheet1 = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<dimension ref="A1:J' + lastRow + '"/>' +
    '<sheetViews><sheetView workbookViewId="0" tabSelected="1"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="20"/>' +
    '<cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="2" width="14" customWidth="1"/><col min="3" max="3" width="9" customWidth="1"/><col min="4" max="4" width="13" customWidth="1"/><col min="5" max="8" width="13.5" customWidth="1"/><col min="9" max="9" width="18" customWidth="1"/><col min="10" max="10" width="34" customWidth="1"/></cols>' +
    '<sheetData>' + rowsXml.join('') + '</sheetData>' +
    '<mergeCells count="1"><mergeCell ref="A1:J1"/></mergeCells>' +
    '<dataValidations count="' + validations.length + '">' + validations.join('') + '</dataValidations>' +
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/></worksheet>';

  const notes = [
    '填写说明（灰色提示，仅供填写参考，不参与导入）',
    '1. 只需手动输入：姓名、部门。',
    '2. 性别、人员类型、公寓：点击单元格右侧的下拉箭头选择；公寓暂不确定时选「待分配」，由管理员审核时分配。',
    '3. 日期按 YYYY-MM-DD 填写（例 2026-12-28）；住宿结束须晚于住宿开始，长期出差可留空；离马日期可留空，填写时不得早于抵马日期。',
    '4. 灰色示例行（姓名以「示例」开头的行）导入时自动忽略，可直接覆盖成真实人员。',
    '5. 同一人相同入住、退房日期重复提交会提示「重复申请」；每次最多 300 条。',
    '6. 填好后回到看板：批量导入导出 → 选择文件并校验 → 确认导入；导入后为待审核申请。',
    '7. 必填：姓名、部门、性别、人员类型、住宿开始、抵马日期；住宿结束与离马日期按实际填写。'
  ];
  const sheet2 = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<dimension ref="A1:A' + notes.length + '"/>' +
    '<sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="22"/>' +
    '<cols><col min="1" max="1" width="110" customWidth="1"/></cols>' +
    '<sheetData>' + notes.map((n, i) => '<row r="' + (i + 1) + '" ht="' + (i === 0 ? 26 : 22) + '" customHeight="1"><c r="A' + (i + 1) + '" s="2" t="inlineStr"><is><t xml:space="preserve">' + escXml(n) + '</t></is></c></row>').join('') + '</sheetData></worksheet>';

  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>' +
    '<fonts count="4"><font><sz val="11"/><color rgb="FF1F2937"/><name val="Microsoft YaHei"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font>' +
    '<font><sz val="10"/><color rgb="FF8A96A3"/><name val="Microsoft YaHei"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFC0392B"/><name val="Microsoft YaHei"/></font></fonts>' +
    '<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1F3B57"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF3F6F9"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEAF3FA"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left style="thin"><color rgb="FFD3DCE3"/></left><right style="thin"><color rgb="FFD3DCE3"/></right><top style="thin"><color rgb="FFD3DCE3"/></top><bottom style="thin"><color rgb="FFD3DCE3"/></bottom><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="7">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '</cellXfs><cellStyles count="1"><cellStyle name="常规" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/></styleSheet>';

  const workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="住宿申请" sheetId="1" r:id="rId1"/><sheet name="填写说明" sheetId="2" r:id="rId2"/></sheets></workbook>';
  const wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>';
  const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';
  return zip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
    { name: 'xl/styles.xml', data: styles },
    { name: 'xl/worksheets/sheet1.xml', data: sheet1 },
    { name: 'xl/worksheets/sheet2.xml', data: sheet2 }
  ]);
}

/* ---------- 读取 xlsx ---------- */
function unzip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw Error('不是有效的 xlsx 文件');
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw Error('不是有效的 xlsx 文件');
  const count = buf.readUInt16LE(eocd + 10), cdOff = buf.readUInt32LE(eocd + 16);
  const files = {};
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    if (lho + 30 <= buf.length && buf.readUInt32LE(lho) === 0x04034b50) {
      const lnlen = buf.readUInt16LE(lho + 26), lelen = buf.readUInt16LE(lho + 28);
      const start = lho + 30 + lnlen + lelen, comp = buf.slice(start, start + csize);
      try { files[name] = method === 0 ? comp : zlib.inflateRawSync(comp); } catch (e) { /* 跳过损坏条目 */ }
    }
    p += 46 + nlen + elen + clen;
  }
  return files;
}
const attr = (attrs, name) => { const m = new RegExp('(?:^|\\s)' + name.replace(':', '\\:') + '="([^"]*)"').exec(attrs); return m ? m[1] : ''; };
const textRuns = xml => { let out = ''; const re = /<(?:[\w]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?t>/g; let m; while ((m = re.exec(xml))) out += unescXml(m[1]); return out; };
function parseShared(xml) {
  const list = []; const re = /<(?:[\w]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?si>/g; let m;
  while ((m = re.exec(xml))) list.push(textRuns(m[1]));
  return list;
}
function colIndex(ref) { const m = /^([A-Z]+)/i.exec(ref || ''); if (!m) return -1; let n = 0; for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
function readXlsx(buf) {
  const files = unzip(buf);
  const text = name => { const b = files[name]; return b ? b.toString('utf8') : ''; };
  let sheetPath = '';
  const wb = text('xl/workbook.xml');
  if (wb) {
    const sheetTag = /<(?:[\w]+:)?sheet\b([^>]*)\/?>/.exec(wb);
    const wbRels = text('xl/_rels/workbook.xml.rels');
    if (sheetTag) {
      const rid = attr(sheetTag[1], 'r:id') || attr(sheetTag[1], 'id');
      const relRe = /<(?:[\w]+:)?Relationship\b([^>]*)\/?>/g; let m, target = '';
      while ((m = relRe.exec(wbRels))) if (attr(m[1], 'Id') === rid) target = attr(m[1], 'Target');
      if (target) sheetPath = target.startsWith('/') ? target.slice(1) : ('xl/' + target.replace(/^\.\//, ''));
    }
  }
  if (!sheetPath) sheetPath = 'xl/worksheets/sheet1.xml';
  const sheetXml = text(sheetPath);
  if (!sheetXml) throw Error('文件中没有可读取的工作表');
  const shared = parseShared(text('xl/sharedStrings.xml'));
  const rows = [];
  const rowRe = /<(?:[\w]+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w]+:)?row>)/g; let rm;
  while ((rm = rowRe.exec(sheetXml))) {
    if (rm[2] === undefined) continue;
    const rowIdx = rm[1] && /\br="(\d+)"/.exec(rm[1]) ? Number(/\br="(\d+)"/.exec(rm[1])[1]) - 1 : rows.length;
    const row = [];
    const cellRe = /<(?:[\w]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w]+:)?c>)/g; let cm, seq = 0;
    while ((cm = cellRe.exec(rm[2]))) {
      const attrs = cm[1], inner = cm[2] || '';
      const ref = attr(attrs, 'r'); let ci = ref ? colIndex(ref) : seq; if (ci < 0 || ci > 16383) ci = seq; seq = ci + 1;
      const t = attr(attrs, 't') || 'n';
      let val = '';
      if (t === 'inlineStr') val = textRuns(inner);
      else {
        const vm = /<(?:[\w]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?v>/.exec(inner);
        const raw = vm ? unescXml(vm[1]) : '';
        if (t === 's') val = shared[Number(raw)] ?? '';
        else if (t === 'b') val = raw === '1' ? 'TRUE' : 'FALSE';
        else val = raw;
      }
      row[ci] = val;
    }
    for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
    rows[rowIdx] = row;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}

module.exports = { buildTemplate, readXlsx, unzip, zip, excelSerial, serialToIso, HINT, HEADERS };
