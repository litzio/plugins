// 시험용 합성 MCDX를 코드로 만든다. 실제 파일이나 공개 자료의 XML을 옮기지 않고, 공개된 형식 설명의 요소 이름만 써서 짓는다.
// 주제: 온실 환기 팬 세 대의 풍량 점검(시험용으로 지은 값).

import { deflateRawSync, deflateSync } from 'node:zlib';
import { crc32 } from '../mcdx/zip.mjs';

const WS = 'http://schemas.mathsoft.com/worksheet50';
const ML = 'http://schemas.mathsoft.com/math50';
const RS = 'http://schemas.mathsoft.com/result10';
const XAML = 'http://schemas.microsoft.com/winfx/2006/xaml/presentation';

const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

// ZIP 묶기. deflate: true면 deflate로 압축한다.
export function writeZip(files, { deflate = false } = {}) {
  const encoder = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const body = typeof content === 'string' ? encoder.encode(content) : content;
    const stored = deflate ? new Uint8Array(deflateRawSync(body)) : body;
    const nameBytes = encoder.encode(name);
    const crc = crc32(body);
    const header = new Uint8Array(30 + nameBytes.length);
    const h = view(header);
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true);
    h.setUint16(8, deflate ? 8 : 0, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, stored.length, true);
    h.setUint32(22, body.length, true);
    h.setUint16(26, nameBytes.length, true);
    header.set(nameBytes, 30);
    const entry = new Uint8Array(46 + nameBytes.length);
    const c = view(entry);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, deflate ? 8 : 0, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, stored.length, true);
    c.setUint32(24, body.length, true);
    c.setUint16(28, nameBytes.length, true);
    c.setUint32(42, offset, true);
    entry.set(nameBytes, 46);
    chunks.push(header, stored);
    central.push(entry);
    offset += header.length + stored.length;
  }
  const centralSize = central.reduce((sum, item) => sum + item.length, 0);
  const end = new Uint8Array(22);
  const e = view(end);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, central.length, true);
  e.setUint16(10, central.length, true);
  e.setUint32(12, centralSize, true);
  e.setUint32(16, offset, true);
  const all = [...chunks, ...central, end];
  const out = new Uint8Array(all.reduce((sum, item) => sum + item.length, 0));
  let at = 0;
  for (const item of all) {
    out.set(item, at);
    at += item.length;
  }
  return out;
}

// 단색 PNG
export function tinyPng(width = 4, height = 3, rgb = [40, 120, 200]) {
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length);
    const v = view(out);
    v.setUint32(0, data.length);
    const typed = new TextEncoder().encode(type);
    out.set(typed, 4);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const iv = view(ihdr);
  iv.setUint32(0, width);
  iv.setUint32(4, height);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) raw.set(rgb, y * (1 + width * 3) + 1 + x * 3);
  }
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', new Uint8Array(deflateSync(raw))), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((sum, item) => sum + item.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const esc = (text) => String(text).replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

// ── math50 조각
export const ml = {
  id: (name, labels = 'VARIABLE') => `<ml:id xml:space="preserve"${labels ? ` labels="${labels}"` : ''}>${esc(name)}</ml:id>`,
  sub: (main, sub, labels = 'VARIABLE') => `<ml:id xml:space="preserve" labels="${labels}"><Span xmlns="${XAML}">${esc(main)}<Span Typography.Variants="Subscript">${esc(sub)}</Span></Span></ml:id>`,
  unit: (name) => ml.id(name, 'UNIT'),
  real: (value) => `<ml:real>${value}</ml:real>`,
  str: (text) => `<ml:str>${esc(text)}</ml:str>`,
  ph: '<ml:placeholder/>',
  op: (op, ...args) => `<ml:apply><ml:${op}/>${args.join('')}</ml:apply>`,
  call: (fn, ...args) => `<ml:apply>${ml.id(fn, 'FUNCTION')}${args.length > 1 ? `<ml:sequence>${args.join('')}</ml:sequence>` : args[0]}</ml:apply>`,
  callVar: (fn, ...args) => `<ml:apply>${ml.id(fn, 'VARIABLE')}${`<ml:sequence>${args.join('')}</ml:sequence>`}</ml:apply>`,
  parens: (inner) => `<ml:parens>${inner}</ml:parens>`,
  define: (lhs, rhs) => `<ml:define>${lhs}${rhs}</ml:define>`,
  fn: (name, params, body) => `<ml:define><ml:function>${ml.id(name, 'FUNCTION')}<ml:boundVars>${params.map((param) => ml.id(param)).join('')}</ml:boundVars></ml:function>${body}</ml:define>`,
  eval: (expr, unit) => `<ml:eval>${expr}${unit === undefined ? '' : `<ml:unitOverride>${unit}</ml:unitOverride>`}<ml:resultFormat><ml:matrix display-style="auto"/></ml:resultFormat></ml:eval>`,
  matrix: (items) => `<ml:matrix rows="${items.length}" cols="1">${items.join('')}</ml:matrix>`,
  index: (base, index) => `<ml:indexer>${base}${index}</ml:indexer>`,
  scale: (value, unit) => ml.op('scale', value, unit),
  q: (value, unit) => ml.op('mult', ml.real(value), unit),
  per: (a, b) => ml.op('div', ml.unit(a), ml.unit(b)),
  program: (...statements) => `<ml:program>${statements.join('')}</ml:program>`,
  local: (name, value) => `<ml:localDefine>${ml.id(name)}${value}</ml:localDefine>`,
  ifElse: (test, then, otherwise) => `<ml:ifThen><ml:test>${test}</ml:test><ml:then>${then}</ml:then><ml:else>${otherwise}</ml:else></ml:ifThen>`,
};

export const region = (inner, { top, left = 20, id, extra = '' } = {}) => `<region region-id="${id ?? Math.round((top ?? 0) * 10 + left)}" top="${top}" left="${left}" width="100" height="20"${extra}>${inner}</region>`;
export const math = (inner, resultRef) => `<math${resultRef ? ` resultRef="${resultRef}"` : ''}>${inner}</math>`;

export function worksheet(regions) {
  return `<?xml version="1.0" encoding="utf-8"?>
<worksheet xmlns="${WS}" xmlns:ml="${ML}" version="3">
  <settings><presentation><resultFormat><matrix display-style="table"/></resultFormat></presentation></settings>
  <regions>${regions.join('\n')}</regions>
</worksheet>`;
}

// ── 결과
export const rs = {
  real: (value) => `<ml:real>${value}</ml:real>`,
  str: (text) => `<ml:str>${esc(text)}</ml:str>`,
  vec: (values) => `<ml:matrix rows="${values.length}" cols="1">${values.map((value) => `<ml:real>${value}</ml:real>`).join('')}</ml:matrix>`,
  united: (value, units) => `<unitedValue>${value}<unitMonomial>${units.map(([unit, power, denominator]) => (denominator === undefined
    ? `<unitReference unit="${unit}" power="${power}"/>`
    : `<unitReference unit="${unit}" power-numerator="${power}" power-denominator="${denominator}"/>`)).join('')}</unitMonomial></unitedValue>`,
  data: (id, value, { status = 'Synchronized', extra = '' } = {}) => `<resultData result-id="${id}"${status === null ? '' : ` calculation-status="${status}"`}><result>${value}</result>${extra}</resultData>`,
};

export function results(entries) {
  return `<?xml version="1.0" encoding="utf-8"?>
<regionResults xmlns="${RS}" xmlns:ml="${ML}"><results>${entries.join('')}</results></regionResults>`;
}

export function xamlPackage(sectionInner) {
  return writeZip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xaml" ContentType="application/xaml+xml"/></Types>',
    'Xaml/Document.xaml': `<Section xmlns="${XAML}" xml:space="preserve">${sectionInner}</Section>`,
  });
}

// MCDX 묶기. parts: { worksheet, results?, calculation?, rels: [[id, target, type?, mode?]], extra: { 경로: 내용 } }
export function mcdx({ worksheet: sheet, results: resultXml = null, calculation = null, rels = [], extra = {}, deflate = true }) {
  const files = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>',
    '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="R1" Type="http://schemas.mathsoft.com/worksheet" Target="/mathcad/worksheet.xml"/></Relationships>',
    'mathcad/worksheet.xml': sheet,
    'mathcad/_rels/worksheet.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map(([id, target, type = 'http://schemas.mathsoft.com/part', mode]) => `<Relationship Id="${id}" Type="${type}" Target="${esc(target)}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`,
    ...(resultXml ? { 'mathcad/result.xml': resultXml } : {}),
    ...(calculation ? { 'mathcad/settings/calculation.xml': calculation } : {}),
    ...extra,
  };
  return writeZip(files, { deflate });
}

export const calculationSettings = (origin) => `<?xml version="1.0"?><calculationSettings xmlns="${WS}"><calculation array-origin="${origin}" tolerance="0.001"/></calculationSettings>`;

// ── 기본 합성 작업지: 단위 둘 이상, 사용자 함수, 원소별 계산, 길이가 다른 표, 조건, 글, 그림, Excel, 옮기지 못하는 함수
// 원본 결과(올바른 값). wrong: 일부러 틀린 저장값을 넣을 result-id 목록
const H = 3600;
export function greenhouse({ wrong = [], withResults = true } = {}) {
  const intro = '<Paragraph Style="{StaticResource Heading1}"><Run>환기 팬 점검</Run></Paragraph>'
    + '<Paragraph><Run>세 팬의 풍량 </Run><Run> </Run><Run>을 기준과 견준다.</Run></Paragraph>';
  // WPF 위치: 첫 문단 1+1+7+1+1 = 11, 둘째 문단 시작 12, Run 13, 본문 8글자 → 21, Run 끝 22 → 공백 Run 바로 앞
  const regions = [
    region(`<text item-idref="X1"><regions>${region(math(ml.id('Q')), { top: 0, extra: ' text-caret-position="22"' }).replace(' top="0"', '')}</regions></text>`, { top: 10 }),
    region(`<area name="입력"><regions>
      ${region(`<spec-table><math resultRef="t1">${ml.define(ml.id('팬'), ml.matrix([ml.str('가'), ml.str('나'), ml.str(' 다 ')]))}</math>`
        + `<math resultRef="t2">${ml.define(ml.id('Q'), ml.scale(ml.matrix([ml.real(120), ml.real(150), ml.real(90)]), ml.op('div', ml.op('pow', ml.unit('m'), ml.real(3)), ml.unit('hr'))))}</math>`
        + `<math>${ml.define(ml.id('길이'), ml.scale(ml.matrix([ml.real(3.5), ml.real(4), ml.real(2.5)]), ml.unit('m')))}</math>`
        + `<math>${ml.define(ml.id('계수'), ml.scale(ml.matrix([ml.real(0.8), ml.real(0.9), ml.ph]), ml.ph))}</math></spec-table>`, { top: 0 })}
      ${region(math(ml.define(ml.id('기준'), ml.op('mult', ml.real(100), ml.op('div', ml.op('pow', ml.unit('m'), ml.real(3)), ml.unit('hr'))))), { top: 40 })}
      ${region(math(ml.define(ml.id('온도'), ml.q(24, ml.unit('°C')))), { top: 50 })}
      ${region(math(ml.define(ml.id('ΔT'), ml.eval(ml.op('minus', ml.id('온도'), ml.id('외기')), ml.unit('K'))), 'r1'), { top: 60, left: 200 })}
      ${region(math(ml.define(ml.id('외기'), ml.q(18, ml.unit('°C')))), { top: 60.3, left: 10 })}
    </regions></area>`, { top: 50 }),
    region(math(ml.fn('손실', ['L', 'k'], ml.op('mult', ml.op('mult', ml.id('k'), ml.id('L')), ml.per('Pa', 'm')))), { top: 100 }),
    region(math(ml.define(ml.id('q'), ml.eval(ml.op('vectorize', ml.op('div', ml.id('Q'), ml.id('길이'))), ml.op('div', ml.op('pow', ml.unit('m'), ml.real(2)), ml.unit('hr')))), 'r2'), { top: 110 }),
    region(math(ml.fn('판정', ['x'], ml.program(
      ml.local('값', ml.id('x')),
      ml.ifElse(ml.op('lessThan', ml.id('값'), ml.id('기준')), ml.program(ml.local('결과', ml.str('부족'))), ml.program(ml.local('결과', ml.str('충분')))),
      ml.id('결과'),
    ))), { top: 120 }),
    region(math(ml.eval(ml.call('판정', ml.index(ml.id('Q'), ml.real(2)))), 'r3'), { top: 130 }),
    region(math(ml.eval(ml.index(ml.id('Q'), ml.real(1)), ml.op('div', ml.op('pow', ml.unit('m'), ml.real(3)), ml.unit('hr'))), 'r4'), { top: 140 }),
    region(math(ml.define(ml.id('여유'), ml.eval(ml.op('div', ml.parens(ml.op('minus', ml.index(ml.id('Q'), ml.real(0)), ml.id('기준'))), ml.id('기준')), ml.unit('%'))), 'r5'), { top: 150 }),
    region(math(ml.define(ml.id('압력'), ml.eval(ml.call('손실', ml.index(ml.id('길이'), ml.real(1)), ml.real(2)), ml.unit('Pa'))), 'r6'), { top: 160 }),
    region(math(ml.define(ml.id('비'), ml.eval(ml.op('nthRoot', ml.ph, ml.op('div', ml.id('압력'), ml.q(2, ml.unit('Pa')))))), 'r7'), { top: 170 }),
    region(math(ml.define(ml.id('각'), ml.call('sin', ml.real(0.5)))), { top: 180 }),
    region(math(ml.define(ml.id('의존'), ml.eval(ml.op('mult', ml.id('각'), ml.real(2)))), 'r8'), { top: 185 }),
    region(math(ml.define(ml.sub('T', '1.5'), ml.q(2, ml.unit('s')))), { top: 190 }),
    region(`<excelComponent><regions>
      ${region(math(ml.define(ml.str('B2'), ml.callVar('if', ml.op('lessThan', ml.index(ml.id('Q'), ml.real(0)), ml.id('기준')), ml.str('점검'), ml.str('정상')))), { top: 0 })}
      ${region(math(ml.define(ml.str('B3'), ml.str('팬 점검표'))), { top: 10 })}
      ${region(math(ml.define(ml.str('B4'), ml.id('기준'))), { top: 20 })}
      ${region(math(ml.define(ml.id('합계'), ml.str('C5'))), { top: 30 })}
    </regions><excelTable rows="5" cols="3"/><InputSection visible="true"/><OutputSection visible="true"/></excelComponent>`, { top: 200 }),
    region('<picture><png item-idref="P1"/></picture>', { top: 220 }),
    region(math(ml.id('Q')), { top: 230 }),
    region(math(ml.define(ml.id('총'), ml.eval(ml.op('plus', ml.op('plus', ml.index(ml.id('Q'), ml.real(0)), ml.index(ml.id('Q'), ml.real(1))), ml.index(ml.id('Q'), ml.real(2))), ml.op('div', ml.op('pow', ml.unit('m'), ml.real(3)), ml.unit('hr')))), 'r9'), { top: 240 }),
  ];
  const pick = (id, right, bad) => (wrong.includes(id) ? bad : right);
  const flow = (m3h) => rs.united(rs.real(m3h / H), [['m', 3], ['s', -1]]);
  const resultXml = results([
    rs.data('t2', rs.united(rs.vec([120 / H, 150 / H, 90 / H]), [['m', 3], ['s', -1]])),
    rs.data('r1', rs.united(rs.real(pick('r1', 6, 7)), [['K', 1]]), { extra: '<Warnings><Warning>시험용 경고</Warning></Warnings>' }),
    rs.data('r2', rs.united(rs.vec([120 / 3.5 / H, 150 / 4 / H, pick('r2', 90 / 2.5, 40) / H]), [['meter', 2, 1], ['second', -1, 1]])),
    rs.data('r3', rs.str(pick('r3', '부족', '충분'))),
    rs.data('r4', rs.real(pick('r4', 150, 151))),
    rs.data('r5', rs.real(pick('r5', 20, 25))),
    rs.data('r6', rs.united(rs.real(pick('r6', 8, 9)), [['kilogram', 1, 1], ['meter', -1, 1], ['second', -2, 1]])),
    rs.data('r7', rs.real(pick('r7', 2, 3))),
    rs.data('r8', rs.real(0.958851077)),
    rs.data('r9', flow(pick('r9', 360, 350))),
  ]);
  return mcdx({
    worksheet: worksheet(regions),
    results: withResults ? resultXml : null,
    calculation: calculationSettings(0),
    rels: [['X1', 'xaml/FlowDocument0.XamlPackage'], ['P1', '/mathcad/media/image1.png']],
    extra: {
      'mathcad/xaml/FlowDocument0.XamlPackage': xamlPackage(intro),
      'mathcad/media/image1.png': tinyPng(),
    },
  });
}
