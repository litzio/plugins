import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { evaluateSheet, resultText } from '../calc/evaluate.mjs';
import { authoringFor, authoringImages } from '../document-model.mjs';
import { createDraft, saveBlocks, sheetItems, tableCode, tableItem } from '../draft.mjs';
import { bmpToPng } from '../mcdx/bitmap.mjs';
import { ImportError, importMcdx, orderRegions, resolveTarget } from '../mcdx/import.mjs';
import { compareValues, readResults, linkParents } from '../mcdx/results.mjs';
import { parseXml, XmlError } from '../mcdx/xml.mjs';
import { readZip, ZipError } from '../mcdx/zip.mjs';
import { calculationSettings, greenhouse, math, mcdx, ml, region, results, rs, tinyPng, worksheet, writeZip, xamlPackage } from './mcdx-synth.mjs';

// 모든 표본은 test/mcdx-synth.mjs가 코드로 짓는 합성 MCDX다(실제 파일·공개 XML을 쓰지 않는다).

const XAML = 'http://schemas.microsoft.com/winfx/2006/xaml/presentation';

function load(regions, { results: resultXml = null, origin = null, rels = [], extra = {} } = {}) {
  return importMcdx(mcdx({ worksheet: worksheet(regions), results: resultXml, calculation: origin === null ? null : calculationSettings(origin), rels, extra }), { fileName: '시험.mcdx' });
}

// 가져온 블록을 계산서처럼 계산한다. 결과: [{ text, result }]
function compute(blocks) {
  const items = sheetItems(createDraft({ blocks }));
  const out = evaluateSheet(items.map((item) => (item.kind === 'calc' ? item.text : tableItem(item.block))));
  return items.map((item, index) => ({ text: item.kind === 'calc' ? item.text : tableCode(item.block), result: out[index] }));
}

function shown(list, prefix) {
  const hit = list.find((entry) => entry.text.startsWith(prefix));
  assert.ok(hit, `줄 없음: ${prefix}`);
  const { result } = hit;
  if (result.status === 'error') return `오류: ${result.message}`;
  if (result.status === 'table') return Object.fromEntries(result.columns.map((column) => [column.name, column.status === 'ok' ? resultText(column.shown) : column.status]));
  return result.shown ? resultText(result.shown) : null;
}

const calcLines = (blocks) => blocks.filter((block) => block.kind === 'calc').flatMap((block) => block.code.split('\n'));
const checkOf = (report, ref) => report.checks.find((check) => check.resultRef === ref);

// ── 합성 작업지 전체

test('MCDX: 합성 작업지의 구역·글·수식·표·그림·판정을 고칠 수 있는 블록으로 옮기고 원본 결과와 맞춰 본다', () => {
  const { title, blocks, report } = importMcdx(greenhouse(), { fileName: '환기 팬.mcdx' });
  assert.equal(title, '환기 팬');
  assert.deepEqual(blocks.slice(0, 3).map((block) => [block.kind, block.text ?? null]), [['heading', '환기 팬 점검'], ['paragraph', '세 팬의 풍량 Q 을 기준과 견준다.'], ['heading', '입력']]);
  // 길이가 다른 표의 열은 표를 나눈다. 글자의 앞뒤 공백은 따옴표로 지킨다.
  const tables = blocks.filter((block) => block.kind === 'table');
  assert.match(tables[0].code, /^\| 팬 \| Q \[m\^3\/h\] \| 길이 \[m\] \|/u);
  assert.match(tables[0].code, /\| " 다 " \| 90 \| 2\.5 \|/u);
  assert.equal(tables[1].code, '| 계수 |\n| --- |\n| 0.8 |\n| 0.9 |');
  // 같은 줄(위 끝 차이 0.5 이내)은 왼쪽부터: 외기가 ΔT보다 먼저다.
  const lines = calcLines(blocks);
  assert.ok(lines.indexOf('외기 := 18 °C') < lines.indexOf('ΔT := 온도 - 외기 = ? K'));
  assert.ok(lines.includes('q := vec(Q / 길이) = ? m^2/h'));
  assert.ok(lines.includes('판정(x) := (값 := x; 결과 := if(값 < 기준, "부족", "충분"); 결과)'));
  assert.ok(lines.includes('판정(Q[3]) = ?'), 'ORIGIN 0의 [2]는 [3]');
  assert.ok(lines.includes('각 := ⟪함수 sin⟫'));
  assert.ok(blocks.some((block) => block.kind === 'figure' && block.image.mime === 'image/png'));
  assert.ok(blocks.some((block) => block.kind === 'paragraph' && block.text === '수식(계산하지 않음): Q'), '이름만 쓴 수식은 대입·계산으로 바꾸지 않는다');

  const { summary } = report;
  assert.deepEqual(summary.verified, { match: 9, mismatch: 0, unsupported: 2, incomparable: 2 });
  assert.equal(summary.figures, 1);
  assert.equal(summary.sections, 1);
  // 반환값: resultRef, 다시 계산한 값(모양·단위·전 정밀도 원소), 대조 상태
  const q = checkOf(report, 'r2');
  assert.equal(q.status, 'match');
  assert.deepEqual(q.computed.shape, [3]);
  assert.equal(q.computed.values[0], 120 / 3.5 / 3600);
  assert.equal(checkOf(report, 'r1').stored.warnings.length, 1, '경고 하나는 하나로 센다');
  assert.equal(checkOf(report, 'r8').reason, 'depends-unsupported');
  assert.equal(checkOf(report, 't1').reason, 'no-stored');
  // Excel: 실행하지 않고 입력 식만 판정 표로 다시 계산한다.
  assert.deepEqual(report.excel.map((entry) => [entry.cell, entry.recomputed]), [['B2', '정상'], ['B3', '팬 점검표'], ['B4', '100 m³/h']]);
  assert.ok(lines.includes('합계 := ⟪Excel 출력 C5⟫'));
});

test('MCDX: 일부러 틀린 저장값은 다름으로 잡고, 다른 식으로 옮겨 갈 첫 원인을 짚는다', () => {
  const { report } = importMcdx(greenhouse({ wrong: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r9'] }));
  for (const ref of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r9']) assert.equal(checkOf(report, ref).status, 'mismatch', ref);
  assert.equal(report.summary.verified.match, 1);
  const r7 = checkOf(report, 'r7');
  assert.deepEqual(r7.cause.location, checkOf(report, 'r6').location, '비의 첫 원인은 압력');
  const alone = checkOf(importMcdx(greenhouse({ wrong: ['r7'] })).report, 'r7');
  assert.deepEqual(alone.cause.location, alone.location, '앞에 다른 곳이 없으면 자기 자신');
});

test('MCDX: result.xml이 없어도 가져와 계산하고, 대조는 일치로 세지 않는다', () => {
  const { blocks, report } = importMcdx(greenhouse({ withResults: false }));
  assert.equal(report.summary.verified.match, 0);
  assert.equal(report.summary.verified.mismatch, 0);
  assert.ok(report.events.some((event) => /result\.xml/u.test(event.message)));
  assert.equal(shown(compute(blocks), '총 :='), '360 m³/h');
});

test('MCDX: 저장할 calc·calc-table 블록만으로 다시 읽어도 같은 값이 나온다(.mcdx 없이)', () => {
  const { title, blocks } = importMcdx(greenhouse());
  const before = compute(blocks).map((entry) => shown([entry], entry.text));
  const authoring = authoringFor({ title, blocks: saveBlocks(createDraft({ title, blocks })) });
  const reread = authoring.inputs[0].blocks.flatMap((block) => {
    if (block.kind !== 'code') return [];
    return [{ origin: null, kind: block.language === 'calc-table' ? 'table' : 'calc', code: block.code }];
  });
  const after = compute(reread).map((entry) => shown([entry], entry.text));
  assert.deepEqual(after, before);
  const figure = authoring.inputs[0].blocks.find((block) => block.kind === 'figure');
  assert.deepEqual(figure.caption, []);
  const images = authoringImages(saveBlocks(createDraft({ title, blocks })));
  assert.equal(images.length, 1);
  assert.equal(images[0].key, figure.imageAsset);
  assert.match(images[0].key, /그림/u, '한글 key');
});

// ── 패키지·XML 안전

test('MCDX: 깨진 입력·위험한 경로·압축 폭탄·암호화·중복 이름은 읽지 않는다', () => {
  assert.throws(() => importMcdx(new Uint8Array([1, 2, 3])), (error) => error instanceof ImportError && error.code === 'not_mcdx');
  assert.throws(() => readZip(writeZip({ '../밖.xml': 'x' })), ZipError);
  assert.throws(() => readZip(writeZip({ 'C:/a.xml': 'x' })), ZipError);
  assert.throws(() => readZip(writeZip({ 'a.xml': 'x', 'A.XML': 'y' })), ZipError);
  const bomb = writeZip({ 'big.xml': 'a'.repeat(4 * 1024 * 1024) }, { deflate: true });
  assert.throws(() => readZip(bomb).read('big.xml'), /압축/u);
  const encrypted = writeZip({ 'a.xml': 'x' });
  encrypted[6] |= 1;
  const central = Buffer.from(encrypted).indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  encrypted[central + 8] |= 1; // 중앙 디렉터리의 암호화 표시
  assert.throws(() => readZip(encrypted), ZipError);
  assert.throws(() => importMcdx(writeZip({ 'other.xml': '<a/>' })), (error) => error.code === 'no_worksheet');
  // 작업지 XML이 깨졌으면 broken_mcdx
  assert.throws(() => importMcdx(mcdx({ worksheet: '<worksheet><regions>' })), (error) => error.code === 'broken_mcdx');
});

test('MCDX: XML의 DTD·엔티티 선언은 거절하고 기본 엔티티와 숫자 참조만 푼다', () => {
  assert.throws(() => parseXml('<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'), XmlError);
  const node = parseXml('<a b="&lt;&#x41;">&amp;&#66;</a>');
  assert.equal(node.attrs.b, '<A');
  assert.equal(node.children[0], '&B');
});

test('MCDX: 관계 대상은 상대 경로와 / 뿌리를 가르고, 외부·밖으로 나가는 경로는 따라가지 않는다', () => {
  assert.equal(resolveTarget('mathcad/worksheet.xml', 'media/a.png'), 'mathcad/media/a.png');
  assert.equal(resolveTarget('mathcad/worksheet.xml', '/mathcad/media/a.png'), 'mathcad/media/a.png');
  assert.equal(resolveTarget('mathcad/worksheet.xml', '../x.png'), 'x.png');
  assert.equal(resolveTarget('mathcad/worksheet.xml', '../../x.png'), null);
  assert.equal(resolveTarget('mathcad/worksheet.xml', 'https://example.invalid/a.png'), null);
  const { blocks, report } = load([region('<picture><png item-idref="P1"/></picture>', { top: 0 })], { rels: [['P1', 'https://example.invalid/a.png', undefined, 'External']] });
  assert.ok(!blocks.some((block) => block.kind === 'figure'));
  assert.ok(report.events.some((event) => /외부 링크/u.test(event.message)));
});

test('MCDX: 영역은 위에서 아래, 같은 줄은 왼쪽부터 읽고 같은 자리는 원래 차례를 지킨다', () => {
  const nodes = [['a', 10, 50], ['b', 10.4, 5], ['c', 0, 80], ['d', 10, 50], ['e', 11, 0]].map(([name, top, left]) => ({ local: 'region', attrs: { top: String(top), left: String(left) }, children: [], name }));
  assert.deepEqual(orderRegions(nodes).map((node) => node.name), ['c', 'b', 'a', 'd', 'e']);
});

test('MCDX: 대문자 Area도 구역이고 이름 없는 구역은 문서 차례대로 영역 1, 영역 2다', () => {
  const area = (name, inner, top) => region(`<Area${name ? ` name="${name}"` : ''}><regions>${inner}</regions></Area>`, { top });
  const { blocks } = load([
    area('', region(math(ml.define(ml.id('a'), ml.real(1))), { top: 0 }), 0),
    area('설정', region(math(ml.define(ml.id('b'), ml.real(2))), { top: 0 }), 20),
    area('', region(math(ml.define(ml.id('c'), ml.real(3))), { top: 0 }), 40),
  ]);
  assert.deepEqual(blocks.filter((block) => block.kind === 'heading').map((block) => block.text).filter((text) => !/이어서/u.test(text)), ['영역 1', '설정', '영역 2']);
});

// ── 수식

test('MCDX: 배열 시작 번호(ORIGIN)를 1부터 세는 번호로 바꾸고 작업지 안의 ORIGIN 재정의도 따른다', () => {
  const regions = [
    region(math(ml.define(ml.id('v'), ml.scale(ml.matrix([ml.real(1), ml.real(2), ml.real(3)]), ml.unit('m')))), { top: 0 }),
    region(math(ml.eval(ml.index(ml.id('v'), ml.real(1)))), { top: 10 }),
    region(math(ml.define(ml.id('ORIGIN'), ml.real(1))), { top: 20 }),
    region(math(ml.eval(ml.index(ml.id('v'), ml.real(1)))), { top: 30 }),
  ];
  const lines = calcLines(load(regions, { origin: 0 }).blocks);
  assert.deepEqual(lines.filter((line) => line.startsWith('v[')), ['v[2] = ?', 'v[1] = ?']);
  const one = calcLines(load(regions.slice(0, 2), { origin: 1 }).blocks);
  assert.ok(one.includes('v[1] = ?'));
});

test('MCDX: 단위·온도·%·μ/µ·지수 표기·사용자 단위와 함수를 옮기고 계산한다', () => {
  const regions = [
    region(math(ml.define(ml.id('d'), ml.q('2.5e-3', ml.unit('µm')))), { top: 0 }),
    region(math(ml.define(ml.id('T'), ml.q(30, ml.unit('°C')))), { top: 10 }),
    region(math(ml.define(ml.id('dT'), ml.eval(ml.op('minus', ml.id('T'), ml.q(20, ml.unit('°C'))), ml.unit('K')))), { top: 20 }),
    region(math(ml.define(ml.id('p'), ml.eval(ml.op('percent', ml.real(15)), ml.unit('%')))), { top: 30 }),
    region(math(ml.fn('넓이', ['a', 'b'], ml.op('mult', ml.id('a'), ml.id('b')))), { top: 40 }),
    region(math(ml.eval(ml.call('넓이', ml.q(2, ml.unit('m')), ml.q(3, ml.unit('m'))), ml.op('pow', ml.unit('m'), ml.real(2)))), { top: 50 }),
  ];
  const list = compute(load(regions).blocks);
  assert.equal(shown(list, 'dT :='), '10 K');
  assert.equal(shown(list, 'p :='), '15 %');
  assert.equal(shown(list, '넓이(2 m, 3 m)'), '6 m²');
  assert.match(list[0].text, /^d := 2\.5e-3 μm/u);
});

test('MCDX: 아래첨자 이름과 밑줄 이름을 가르고, 리츠매스에서 같은 이름이 되면 합치지 않고 알린다', () => {
  const { blocks, report } = load([
    region(math(ml.define(ml.id('road_A'), ml.q(3, ml.unit('m')))), { top: 0 }),
    region(math(ml.define(ml.sub('road', 'A'), ml.q(5, ml.unit('m')))), { top: 10 }),
    region(math(ml.define(ml.sub('T', '1.5'), ml.q(2, ml.unit('s')))), { top: 20 }),
  ]);
  const lines = calcLines(blocks);
  assert.equal(lines[0], 'road_A := 3 m');
  assert.match(lines[1], /^⟪이름 ‘road_A’\(아래첨자\)가 다른 이름 ‘road_A’\(밑줄\)/u);
  assert.equal(lines[2], 'T_1.5 := 2 s');
  assert.ok(report.checks.some((check) => check.status === 'unsupported'));
});

test('MCDX: 한 식짜리 program과, 두 갈래가 같은 지역 이름에 대입하고 그 이름을 돌려주는 program을 옮긴다', () => {
  const choose = ml.program(
    ml.local('시간값', ml.index(ml.id('초'), ml.real(2))),
    ml.ifElse(ml.op('lessThan', ml.id('시간값'), ml.id('한계')), ml.program(ml.local('선택', ml.str('빠름'))), ml.program(ml.local('선택', ml.str('늦음')))),
    ml.id('선택'),
  );
  const make = (values) => load([
    region(math(ml.define(ml.id('초'), ml.scale(ml.matrix(values.map((value) => ml.real(value))), ml.unit('s')))), { top: 0 }),
    region(math(ml.define(ml.id('한계'), ml.q(13, ml.unit('s')))), { top: 10 }),
    region(math(ml.define(ml.id('결과'), ml.eval(choose))), { top: 20 }),
    region(math(ml.define(ml.id('단식'), ml.eval(ml.program(ml.ifElse(ml.op('greaterThan', ml.id('한계'), ml.q(1, ml.unit('s'))), ml.str('예'), ml.str('아니오')))))), { top: 30 }),
  ], { origin: 1 });
  const { blocks } = make([15, 12, 13]);
  assert.ok(calcLines(blocks).includes('결과 := (시간값 := 초[2]; 선택 := if(시간값 < 한계, "빠름", "늦음"); 선택) = ?'));
  for (const [values, expected] of [[[15, 15, 13], '늦음'], [[15, 12, 13], '빠름'], [[15, 13, 13], '늦음']]) {
    assert.equal(shown(compute(make(values).blocks), '결과 :='), expected);
  }
  assert.equal(shown(compute(blocks), '단식 :='), '예');
  // 두 갈래의 대상이 다르거나 돌려주는 이름이 다르면 조용히 바꾸지 않는다.
  const other = load([region(math(ml.define(ml.id('x'), ml.program(
    ml.ifElse(ml.op('lessThan', ml.real(1), ml.real(2)), ml.program(ml.local('a', ml.real(1))), ml.program(ml.local('b', ml.real(2)))),
    ml.id('a'),
  ))), { top: 0 })]);
  assert.match(calcLines(other.blocks)[0], /⟪두 갈래가 서로 다른 이름에 대입하는 조건⟫/u);
});

test('MCDX: 비교로 정한 지역 이름을 1·0과 견주는 판정은 참/거짓으로 옮기고, 같은 이름에 다시 대입해도 앞 값을 본다', () => {
  const regions = (inner) => load([
    region(math(ml.define(ml.id('t'), ml.scale(ml.matrix([ml.real(1), ml.real(3)]), ml.unit('s')))), { top: 0 }),
    region(math(ml.define(ml.id('판'), ml.eval(inner))), { top: 10 }),
  ], { origin: 1 });
  const one = regions(ml.program(ml.local('f', ml.op('lessThan', ml.index(ml.id('t'), ml.real(1)), ml.q(2, ml.unit('s')))), ml.ifElse(ml.op('equal', ml.id('f'), ml.real(1)), ml.str('빠름'), ml.str('늦음'))));
  assert.ok(calcLines(one.blocks).includes('판 := (f := t[1] < 2 s; if(f, "빠름", "늦음")) = ?'));
  assert.equal(shown(compute(one.blocks), '판 :='), '빠름');
  const zero = regions(ml.program(ml.local('f', ml.op('lessThan', ml.index(ml.id('t'), ml.real(2)), ml.q(2, ml.unit('s')))), ml.ifElse(ml.op('equal', ml.id('f'), ml.real(0)), ml.str('늦음'), ml.str('빠름'))));
  assert.equal(shown(compute(zero.blocks), '판 :='), '늦음');
  // 판정값을 두 갈래에서 같은 지역 이름에 넣고 마지막에 돌려준다. 결과 이름이 비교 이름과 같아도 된다.
  const same = regions(ml.program(
    ml.local('f', ml.op('lessThan', ml.real(1), ml.real(3))),
    ml.ifElse(ml.op('equal', ml.id('f'), ml.real(1)), ml.program(ml.local('f', ml.str('yes'))), ml.program(ml.local('f', ml.str('no')))),
    ml.id('f'),
  ));
  assert.ok(calcLines(same.blocks).includes('판 := (f := 1 < 3; f := if(f, "yes", "no"); f) = ?'));
  assert.equal(shown(compute(same.blocks), '판 :='), 'yes');
  // 일반 수식의 0·1 비교는 바꾸지 않는다.
  const plain = load([region(math(ml.define(ml.id('k'), ml.real(1))), { top: 0 }), region(math(ml.eval(ml.op('equal', ml.id('k'), ml.real(1)))), { top: 10 })]);
  assert.ok(calcLines(plain.blocks).includes('k == 1 = ?'));
});

test('MCDX: 한 행 입력 표의 열은 벡터로 두고, 열을 통째로 받는 정의는 행이 하나일 때만 첫 원소를 쓴다', () => {
  const table = (heights) => region(`<spec-table><math>${ml.define(ml.id('지점'), ml.matrix(heights.map((_, at) => ml.str(`곳${at + 1}`))))}</math>`
    + `<math>${ml.define(ml.id('고도'), ml.scale(ml.matrix(heights.map((value) => ml.real(value))), ml.unit('m')))}</math></spec-table>`, { top: 0 });
  const rest = [
    region(math(ml.define(ml.id('h'), ml.id('고도'))), { top: 10 }),
    region(math(ml.define(ml.id('d'), ml.eval(ml.op('sqrt', ml.op('plus', ml.op('pow', ml.id('h'), ml.real(2)), ml.op('pow', ml.parens(ml.q(3, ml.unit('m'))), ml.real(2)))), ml.unit('m')))), { top: 20 }),
    region(math(ml.eval(ml.index(ml.id('고도'), ml.real(0)))), { top: 30 }),
  ];
  const { blocks, report } = load([table([4]), ...rest], { origin: 0 });
  const lines = calcLines(blocks);
  assert.ok(lines.includes('h := if(length(고도) == 1, 고도[1], 고도)'));
  assert.ok(lines.includes('고도[1] = ?'), '명시 원소 번호');
  const list = compute(blocks);
  assert.equal(shown(list, 'd :='), '5 m');
  assert.equal(shown(list, '고도[1]'), '4 m');
  assert.ok(report.events.some((event) => /한 행 입력 표/u.test(event.message)));
  // 표에 행을 늘리면 첫 행으로 고정하지 않는다(h는 벡터가 되고 sqrt는 오류로 알린다).
  const grown = blocks.map((block) => (block.kind === 'table' ? { ...block, code: `${block.code}\n| 곳2 | 6 |` } : block));
  assert.match(shown(compute(grown), 'd :='), /^오류/u);
  // 여러 행 표, 같은 이름의 재정의 뒤에는 감싸지 않는다.
  assert.ok(calcLines(load([table([4, 6]), rest[0]]).blocks).includes('h := 고도'));
  const redefined = load([table([4]), region(math(ml.define(ml.id('고도'), ml.q(7, ml.unit('m')))), { top: 5 }), rest[0]]);
  assert.ok(calcLines(redefined.blocks).includes('h := 고도'));
});

test('MCDX: Excel 입력의 좌변(셀 글자, Excel[셀] 색인)과 구성 요소·입력 식의 resultRef를 따로 두고 캐시값과 견주지 않는다', () => {
  const { blocks, report } = load([
    region(math(ml.define(ml.id('기준'), ml.q(10, ml.unit('m')))), { top: 0 }),
    region(`<excelComponent resultRef="x0"><regions>
      ${region(math(`<ml:define><ml:apply><ml:indexer/>${ml.id('Excel')}${ml.str('기록!C3')}</ml:apply>${ml.program(ml.ifElse(ml.op('lessThan', ml.id('기준'), ml.q(5, ml.unit('m'))), ml.program(ml.local('표시', ml.str('짧음'))), ml.program(ml.local('표시', ml.str('긺')))), ml.id('표시'))}</ml:define>`, 'x1'), { top: 0 })}
      ${region(math(ml.define(ml.str('D4'), ml.id('기준')), 'x2'), { top: 10 })}
    </regions></excelComponent>`, { top: 10 }),
  ], { results: results([rs.data('x0', rs.real(99)), rs.data('x1', rs.str('짧음'))]) });
  assert.deepEqual(report.excel.map((entry) => [entry.component, entry.componentResultRef, entry.inputResultRef, entry.cell, entry.recomputed]), [
    [1, 'x0', 'x1', '기록!C3', '긺'],
    [1, 'x0', 'x2', 'D4', '10 m'],
  ]);
  assert.ok(!report.checks.some((check) => check.resultRef === 'x0'), 'Excel 캐시 수와 견주지 않는다');
  assert.ok(blocks.filter((block) => block.kind === 'table').length === 2);
});

test('MCDX: 글 속 수식은 text-caret-position으로 문장 안에 넣고, 자리를 모르면 문단 옆에 남긴다', () => {
  const para = '<Paragraph><Run>물탱크 높이는 </Run><Run> </Run><Run> 로 둔다.</Run></Paragraph>';
  // 위치: 문단 시작 1, Run 시작 1 → 본문 8글자 → Run 끝 1 = 10 (공백 Run 바로 앞)
  const make = (position) => load([region(`<text item-idref="X1"><regions><region region-id="9" text-caret-position="${position}">${math(ml.id('높이'))}</region></regions></text>`, { top: 0 })], {
    rels: [['X1', 'xaml/a.XamlPackage']],
    extra: { 'mathcad/xaml/a.XamlPackage': xamlPackage(para) },
  });
  assert.ok(make(11).blocks.some((block) => block.kind === 'paragraph' && block.text === '물탱크 높이는 높이  로 둔다.'));
  const lost = make(999).blocks;
  assert.ok(lost.some((block) => block.kind === 'paragraph' && /글 속 수식\(자리를 정하지 못함\): 높이/u.test(block.text)));
  assert.ok(!calcLines(lost).length, '이름만 쓴 글 속 수식은 계산 줄이 아니다');
});

test('MCDX: 입력 표의 글자·공백·따옴표·빈 자리를 지키고 표 단위 자리의 빈 placeholder는 오류가 아니다', () => {
  const { blocks } = load([region(`<spec-table><math>${ml.define(ml.id('라벨'), ml.matrix([ml.str('a "b"'), ml.str('  둘 '), ml.str('12')]))}</math>`
    + `<math>${ml.define(ml.id('수'), ml.scale(ml.matrix([ml.real(1), ml.real(2), ml.real(3)]), ml.ph))}</math></spec-table>`, { top: 0 })]);
  const table = blocks.find((block) => block.kind === 'table');
  const list = compute(blocks);
  assert.deepEqual(shown(list, table.code.split('\n')[0]), { 라벨: '[a "b",   둘 , 12]', 수: '[1, 2, 3]' });
});

// ── 저장된 결과와의 대조

const M = [0, 1, 0, 0, 0, 0, 0]; // 차원 차례: kg, m, s, A, K, mol, cd
const resultOf = (xml) => {
  const root = parseXml(results([xml]));
  linkParents(root);
  return readResults(root).get('a');
};

test('MCDX 대조: 표시 단위로 저장된 단위 없는 값, SI 이름·분수 지수 단위, 모르는 단위를 가른다', () => {
  const computed = (value, d = M) => ({ kind: 'number', values: [value], d, shape: [] });
  const cm = { f: 0.01, d: M, scale: null, text: 'cm' };
  assert.equal(compareValues(resultOf(rs.data('a', rs.real(200))), computed(2), { display: cm }).status, 'match');
  assert.equal(compareValues(resultOf(rs.data('a', rs.vec([200, 300]))), { kind: 'vector', values: [2, 3], d: cm.d, shape: [2] }, { display: cm }).status, 'match');
  const celsius = { f: 1, d: [0, 0, 0, 0, 1, 0, 0], scale: '°C', text: '°C' };
  assert.equal(compareValues(resultOf(rs.data('a', rs.real(25))), computed(298.15, celsius.d), { display: celsius }).status, 'match');
  // unitMonomial이 있으면 표시 단위를 다시 쓰지 않는다.
  assert.equal(compareValues(resultOf(rs.data('a', rs.united(rs.real(2), [['meter', 1, 1]]))), computed(2), { display: cm }).status, 'match');
  const sqrtM = resultOf(rs.data('a', rs.united(rs.real(4), [['metre', 1, 2]])));
  assert.equal(compareValues(sqrtM, computed(4, [0, 0.5, 0, 0, 0, 0, 0])).status, 'match');
  assert.equal(compareValues(resultOf(rs.data('a', rs.united(rs.real(1), [['furlong', 1]]))), computed(1)).status, 'incomparable');
  assert.equal(compareValues(resultOf(rs.data('a', rs.united(rs.real(1), [['meter', 1, 0]]))), computed(1)).status, 'incomparable');
});

test('MCDX 대조: 차원을 알 수 없는 값, 원본 오류, 계산 상태 없음, 무한대는 일치로 세지 않는다', () => {
  const twoM = { kind: 'number', values: [2], d: M, shape: [] };
  assert.equal(compareValues(resultOf(rs.data('a', rs.real(2))), twoM).status, 'incomparable');
  const errored = compareValues(resultOf(rs.data('a', rs.real(2), { extra: '<Error>계산 오류</Error>' })), { ...twoM, d: [0, 0, 0, 0, 0, 0, 0] });
  assert.equal(errored.reason, 'stored-error');
  const unknown = compareValues(resultOf(rs.data('a', rs.real(2), { status: null })), { ...twoM, d: [0, 0, 0, 0, 0, 0, 0] });
  assert.equal(unknown.reason, 'unknown-state');
  const huge = compareValues(resultOf(rs.data('a', rs.united(rs.real(1e308), [['kilometer', 1]]))), twoM);
  assert.notEqual(huge.status, 'match');
  // 경고가 있어도 Synchronized면 최신이다(경고 하나는 하나). 다른 상태 값은 오래된 결과로 본다.
  const warnedRecord = resultOf(rs.data('a', rs.united(rs.real(2), [['meter', 1]]), { extra: '<Warnings><Warning>문구</Warning></Warnings>' }));
  assert.equal(warnedRecord.warnings.length, 1);
  assert.equal(compareValues(warnedRecord, twoM).status, 'match');
  assert.equal(compareValues(resultOf(rs.data('a', rs.united(rs.real(2), [['meter', 1]]), { status: 'Dirty' })), twoM).reason, 'stale');
});

// ── 그림

function bmp(width, height, pixels, { offBits = 66, trailing = 0 } = {}) {
  const size = width * height * 4;
  const bytes = new Uint8Array(66 + size + trailing);
  const view = new DataView(bytes.buffer);
  bytes[0] = 0x42;
  bytes[1] = 0x4d;
  view.setUint32(2, bytes.length, true);
  view.setUint32(10, offBits, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true);
  view.setUint32(30, 3, true);
  view.setUint32(34, size, true);
  view.setUint32(54, 0x00ff0000, true);
  view.setUint32(58, 0x0000ff00, true);
  view.setUint32(62, 0x000000ff, true);
  // pixels[y][x] = [r, g, b] (위 줄부터). BMP는 아래 줄부터 BGRA로 쓴다.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixels[y][x];
      bytes.set([b, g, r, 255], 66 + ((height - 1 - y) * width + x) * 4);
    }
  }
  return bytes;
}

function decodePng(png) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let at = 8;
  let width = 0;
  let height = 0;
  const data = [];
  while (at < png.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      assert.deepEqual([...png.subarray(at + 16, at + 21)], [8, 2, 0, 0, 0]);
    }
    if (type === 'IDAT') data.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    assert.equal(raw[y * (width * 3 + 1)], 0);
    rows.push(Array.from({ length: width }, (_, x) => [...raw.subarray(y * (width * 3 + 1) + 1 + x * 3, y * (width * 3 + 1) + 4 + x * 3)]));
  }
  return { width, height, rows };
}

test('MCDX 그림: 32비트 BI_BITFIELDS 비트맵은 색·위치를 지켜 PNG로 바꾸고, bfOffBits 54 예외는 길이가 꼭 맞을 때만 받는다', () => {
  const pixels = [
    [[255, 0, 0], [0, 255, 0], [0, 0, 255]],
    [[255, 255, 0], [0, 255, 255], [20, 40, 60]],
  ];
  for (const offBits of [66, 54]) {
    const png = bmpToPng(bmp(3, 2, pixels, { offBits }));
    assert.ok(png, `bfOffBits ${offBits}`);
    assert.deepEqual(decodePng(png), { width: 3, height: 2, rows: pixels });
  }
  const tall = [[[1, 2, 3], [4, 5, 6]], [[7, 8, 9], [10, 11, 12]], [[13, 14, 15], [16, 17, 18]]];
  assert.deepEqual(decodePng(bmpToPng(bmp(2, 3, tall))).rows, tall);
  // 54인데 뒤에 바이트가 더 있으면 픽셀 자리를 단정할 수 없다. 마스크가 다르거나 24비트면 받지 않는다.
  assert.equal(bmpToPng(bmp(3, 2, pixels, { offBits: 54, trailing: 4 })), null);
  const masked = bmp(3, 2, pixels);
  masked[54] = 0xff;
  assert.equal(bmpToPng(masked), null);
  const shallow = bmp(3, 2, pixels);
  shallow[28] = 24;
  assert.equal(bmpToPng(shallow), null);
});

test('MCDX 그림: picture/png 안의 비트맵은 PNG 그림으로 옮기고, 정상 PNG는 바이트를 그대로 두며, 읽지 못한 그림은 안내한다', () => {
  const pixels = [[[200, 10, 10], [10, 200, 10]], [[10, 10, 200], [90, 90, 90]]];
  const original = tinyPng();
  const { blocks, report } = load([
    region('<picture><png item-idref="B1"/></picture>', { top: 0 }),
    region('<png item-idref="P1"/>', { top: 10 }),
    region('<picture><png item-idref="B2"/></picture>', { top: 20 }),
  ], {
    rels: [['B1', 'media/a.png'], ['P1', 'media/b.png'], ['B2', 'media/c.png']],
    extra: { 'mathcad/media/a.png': bmp(2, 2, pixels), 'mathcad/media/b.png': original, 'mathcad/media/c.png': bmp(2, 2, pixels, { offBits: 54, trailing: 8 }) },
  });
  const figures = blocks.filter((block) => block.kind === 'figure');
  assert.equal(figures.length, 2);
  assert.deepEqual(decodePng(new Uint8Array(Buffer.from(figures[0].image.base64, 'base64'))).rows, pixels);
  assert.equal(figures[1].image.base64, Buffer.from(original).toString('base64'));
  assert.ok(report.events.some((event) => /비트맵을 PNG로 무손실 변환/u.test(event.message)));
  assert.ok(blocks.some((block) => block.kind === 'paragraph' && /읽을 수 없는 비트맵 그림/u.test(block.text)));
});

test('MCDX: 인라인 XAML(FlowDocument) 글도 문단으로 옮긴다', () => {
  const { blocks } = load([region(`<text><FlowDocument xmlns="${XAML}"><Paragraph><Run>측정은 하루 두 번 한다.</Run><LineBreak/><Run>둘째 줄</Run></Paragraph></FlowDocument></text>`, { top: 0 })]);
  assert.ok(blocks.some((block) => block.kind === 'paragraph' && block.text === '측정은 하루 두 번 한다.\n둘째 줄'));
});

// ── 첫 검토 반영: 입력 오류·미지원에서 예전 정상값을 흘리지 않는다

const at = (list) => list.map((inner, index) => region(inner, { top: index * 10 }));

test('MCDX 검토: scale로 단위 없는 식에 °C·°F를 붙이면 온도로 옮기고(배율이 아님), 숫자 하나·온도차·복합 단위를 가른다', () => {
  const U = ml.unit;
  const { blocks } = load(at([
    math(ml.define(ml.id('a'), ml.scale(ml.op('plus', ml.real(7), ml.real(15)), U('°C')))),
    math(ml.define(ml.id('b'), ml.eval(ml.scale(ml.parens(ml.real(27)), U('°C')), U('°C')))),
    math(ml.define(ml.id('z'), ml.real(32))),
    math(ml.define(ml.id('c'), ml.eval(ml.scale(ml.id('z'), U('°F')), U('°C')))),
    math(ml.define(ml.id('n'), ml.eval(ml.scale(ml.op('neg', ml.id('z')), U('°F')), U('°C')))),
    math(ml.define(ml.id('v'), ml.matrix([ml.real(1), ml.real(2)]))),
    math(ml.define(ml.id('w'), ml.eval(ml.scale(ml.op('mult', ml.id('v'), ml.real(10)), U('°C')), U('°C')))),
    math(ml.define(ml.id('k'), ml.eval(ml.scale(ml.real(7), U('°C')), U('K')))),
    math(ml.define(ml.id('d'), ml.eval(ml.scale(ml.id('z'), U('Δ°C')), U('K')))),
    math(ml.define(ml.id('r'), ml.scale(ml.id('z'), ml.op('div', U('°C'), U('s'))))),
  ]));
  const list = compute(blocks);
  assert.equal(calcLines(blocks)[0], 'a := 0 °C + (7 + 15) * 1 Δ°C');
  assert.equal(shown(list, 'b :='), '27 °C');
  assert.equal(shown(list, 'c :='), '0 °C');
  assert.equal(shown(list, 'n :='), '−35.556 °C');
  assert.equal(shown(list, 'w :='), '[10, 20] °C');
  assert.equal(shown(list, 'k :='), '280.15 K');
  assert.equal(shown(list, 'd :='), '32 K');
  assert.match(shown(list, 'r :='), /^오류: 가져오지 못한 부분/u, '°C가 든 복합 단위는 숫자를 만들지 않는다');
});

test('MCDX 검토: ORIGIN을 식으로 다시 정하거나 식에서 ORIGIN을 쓰면 계산서의 ORIGIN으로 원소 번호를 바꾸고, 계산할 수 없으면 그 원소 번호가 오류다', () => {
  const { blocks } = load(at([
    math(ml.define(ml.id('p'), ml.matrix([ml.real(8), ml.real(12)]))),
    math(ml.define(ml.id('첫'), ml.eval(ml.index(ml.id('p'), ml.id('ORIGIN'))))),
    math(ml.define(ml.id('ORIGIN'), ml.parens(ml.real(1)))),
    math(ml.define(ml.id('둘'), ml.eval(ml.index(ml.id('p'), ml.real(1))))),
    math(ml.define(ml.id('ORIGIN'), ml.op('plus', ml.real(0), ml.real(1)))),
    math(ml.define(ml.id('셋'), ml.eval(ml.index(ml.id('p'), ml.real(1))))),
    math(ml.define(ml.id('start'), ml.real(1))),
    math(ml.define(ml.id('ORIGIN'), ml.id('start'))),
    math(ml.define(ml.id('넷'), ml.eval(ml.index(ml.id('p'), ml.real(2))))),
    math(ml.define(ml.id('ORIGIN'), ml.id('없는값'))),
    math(ml.define(ml.id('다섯'), ml.eval(ml.index(ml.id('p'), ml.real(1))))),
  ]), { origin: 0 });
  const list = compute(blocks);
  assert.equal(calcLines(blocks)[0], 'ORIGIN := 0', '식에서 쓴 ORIGIN은 처음 설정을 맨 앞에 둔다');
  assert.deepEqual(['첫 :=', '둘 :=', '셋 :=', '넷 :='].map((prefix) => shown(list, prefix)), ['8', '8', '8', '12']);
  assert.ok(calcLines(blocks).includes('넷 := p[2 - ORIGIN + 1] = ?'));
  assert.match(shown(list, '다섯 :='), /^오류: .*ORIGIN/u, '이전 번호를 쓰지 않는다');
});

test('MCDX 검토: 원소 대입(<apply><indexer/>)·우변 없는 정의·여러 이름 좌변은 알아볼 수 있는 이름을 막아 아래 판정이 예전 값으로 통과하지 않는다', () => {
  const { blocks, report } = load(at([
    math(ml.define(ml.id('p'), ml.matrix([ml.real(8), ml.real(12)]))),
    math(`<ml:define><ml:apply><ml:indexer/>${ml.id('p')}${ml.real(0)}</ml:apply>${ml.real(5)}</ml:define>`),
    math(ml.eval(ml.index(ml.id('p'), ml.real(0)))),
    math(ml.define(ml.id('q'), ml.real(9))),
    math(`<ml:define>${ml.id('q')}</ml:define>`),
    math(ml.eval(ml.id('q'))),
    math(ml.define(ml.id('a'), ml.real(1))),
    math(`<ml:define><ml:matrix rows="2" cols="1">${ml.id('a')}${ml.id('b')}</ml:matrix>${ml.matrix([ml.real(3), ml.real(4)])}</ml:define>`),
    math(ml.eval(ml.callVar('if', ml.op('lessThan', ml.id('a'), ml.real(2)), ml.str('작음'), ml.str('큼')))),
  ]));
  const list = compute(blocks);
  assert.match(shown(list, 'p[1]'), /^오류: 위의 ‘p’ 정의에 오류/u);
  assert.match(shown(list, 'q = ?'), /^오류: 위의 ‘q’ 정의에 오류/u);
  assert.match(shown(list, 'if(a < 2'), /^오류: 위의 ‘a’ 정의에 오류/u);
  assert.ok(calcLines(blocks).includes('b := ⟪여러 이름에 한꺼번에 대입하는 정의⟫'));
  assert.equal(report.checks.filter((check) => check.status === 'unsupported').length, 4);
});

test('MCDX 검토: 가리키는 곳을 읽을 수 없는 글은 사유와 함께 검토 안내를 남기고, 비어 있는 글은 조용히 넘어간다', () => {
  const { blocks, report } = load(at(['<text item-idref="lost"/>', '<text item-idref="X2"/>', '<text item-idref="X3"/>', '<text/>']), {
    rels: [['X2', 'xaml/없음.XamlPackage'], ['X3', 'https://example.invalid/a.xaml', undefined, 'External']],
  });
  const notes = blocks.filter((block) => block.kind === 'paragraph').map((block) => block.text);
  assert.deepEqual(notes, [
    '검토 필요: 글 영역 하나를 읽지 못했습니다(관계 lost가 없음). 원본에서 확인하세요.',
    '검토 필요: 글 영역 하나를 읽지 못했습니다(가리키는 글 파일이 패키지에 없음). 원본에서 확인하세요.',
    '검토 필요: 글 영역 하나를 읽지 못했습니다(외부 링크를 가리켜 따라가지 않음). 원본에서 확인하세요.',
  ]);
  assert.equal(report.summary.unsupported, 3);
});

test('MCDX 검토: 입력 표의 식 칸은 열 단위(%, s, °C, 사용자 단위, 모르는 단위)와 함께 옮기고, 우변 없는 열은 그 이름을 막는다', () => {
  const U = ml.unit;
  const plus = (a, b) => ml.op('plus', ml.real(a), ml.real(b));
  const { blocks, report } = load(at([
    math(ml.define(ml.id('step'), ml.q(3, U('m')))),
    math(ml.define(ml.id('old'), ml.matrix([ml.real(11), ml.real(13)]))),
    `<spec-table><math>${ml.define(ml.id('p'), ml.scale(ml.matrix([ml.real(15), ml.parens(plus(9, 11))]), U('%')))}</math>`
      + `<math>${ml.define(ml.id('t'), ml.scale(ml.matrix([ml.real(15), plus(9, 11)]), U('s')))}</math>`
      + `<math>${ml.define(ml.id('T'), ml.scale(ml.matrix([ml.real(15), plus(9, 11)]), U('°C')))}</math>`
      + `<math>${ml.define(ml.id('L'), ml.scale(ml.matrix([plus(9, 11), plus(4, 6)]), ml.id('step', 'UNIT')))}</math>`
      + `<math>${ml.define(ml.id('X'), ml.scale(ml.matrix([ml.real(1), plus(1, 1)]), U('furlong')))}</math>`
      + `<math><ml:define>${ml.id('old')}</ml:define></math></spec-table>`,
    math(ml.define(ml.id('o'), ml.eval(ml.index(ml.id('old'), ml.real(1))))),
  ]));
  const list = compute(blocks);
  const table = blocks.find((block) => block.kind === 'table');
  assert.deepEqual(shown(list, table.code.split('\n')[0]), { p: '[15, 20] %', t: '[15, 20] s', T: '[15, 20] °C', L: '[60, 30] m', X: 'error' });
  assert.match(table.code, /\| = \(9 \+ 11\) \* 1 % \|/u);
  assert.match(shown(list, 'o :='), /^오류: 위의 ‘old’ 정의에 오류/u, '우변 없는 열이 예전 13을 흘리지 않는다');
  assert.ok(report.checks.some((check) => check.status === 'unsupported' && /비어 있는 열 정의/u.test(check.message)));
  assert.ok(report.checks.some((check) => check.status === 'unsupported' && /furlong/u.test(check.message)));
});

test('MCDX 검토: <eval><define/>…</eval>의 바깥 표시 단위로 값을 보인다', () => {
  const { blocks, report } = load(at([`<math resultRef="w1"><ml:eval><ml:define>${ml.id('w')}${ml.q(2, ml.unit('m'))}</ml:define><ml:unitOverride>${ml.unit('cm')}</ml:unitOverride></ml:eval></math>`]),
    { results: results([rs.data('w1', rs.real(200))]) });
  assert.equal(calcLines(blocks)[0], 'w := 2 m = ? cm');
  assert.equal(shown(compute(blocks), 'w :='), '200 cm');
  assert.equal(checkOf(report, 'w1').status, 'match');
});

test('MCDX 검토: Mathcad의 단위 g는 중력 가속도, gm은 그램으로 옮기고, 작업지가 g를 정의했으면 단위 g를 단정하지 않는다', () => {
  const U = ml.unit;
  const { blocks } = load(at([
    math(ml.define(ml.id('W'), ml.eval(ml.op('mult', ml.scale(ml.real(80), U('kg')), U('g')), U('N')))),
    math(ml.define(ml.id('m'), ml.eval(ml.scale(ml.real(500), U('gm')), U('kg')))),
    math(ml.define(ml.id('s'), ml.eval(ml.scale(ml.real(500), U('mg')), U('g')))),
  ]));
  const list = compute(blocks);
  assert.equal(shown(list, 'W :='), '784.53 N');
  assert.equal(shown(list, 'm :='), '0.5 kg');
  assert.ok(calcLines(blocks).includes('g := 9.80665 m/s^2'));
  const own = load(at([
    math(ml.define(ml.id('g'), ml.real(3))),
    math(ml.define(ml.id('W'), ml.op('mult', ml.scale(ml.real(80), U('kg')), U('g')))),
    math(ml.eval(ml.op('mult', ml.id('g'), ml.real(2)))),
  ]));
  const ownList = compute(own.blocks);
  assert.match(shown(ownList, 'W :='), /^오류: 가져오지 못한 부분.*중력 가속도/u);
  assert.equal(shown(ownList, 'g * 2'), '6');
  // 저장 기록의 gram·kilogram은 질량이다.
  assert.equal(compareValues(resultOf(rs.data('a', rs.united(rs.real(0.5), [['kilogram', 1]]))), { kind: 'number', values: [0.5], d: [1, 0, 0, 0, 0, 0, 0], shape: [] }).status, 'match');
  assert.equal(compareValues(resultOf(rs.data('a', rs.united(rs.real(500), [['gram', 1]]))), { kind: 'number', values: [0.5], d: [1, 0, 0, 0, 0, 0, 0], shape: [] }).status, 'match');
});

// ── 두 번째 검토 반영

test('MCDX 검토 2: 가리키는 곳이 없는 글 영역 안에 따로 든 수식은 안내 하나와 함께 차례대로 살린다', () => {
  const inner = region(math(ml.define(ml.id('h'), ml.real(40))), { top: 0 }).replace(' top="0"', '');
  const { blocks, report } = load(at([
    math(ml.define(ml.id('h'), ml.real(4))),
    `<text item-idref="lost"><regions>${inner}</regions></text>`,
    math(ml.eval(ml.op('mult', ml.id('h'), ml.real(2)))),
  ]));
  const notes = blocks.filter((block) => block.kind === 'paragraph').map((block) => block.text);
  assert.equal(notes.filter((text) => text.startsWith('검토 필요:')).length, 1);
  assert.ok(notes.includes('글 속 수식(자리를 정하지 못함): h'));
  assert.equal(shown(compute(blocks), 'h * 2'), '80');
  assert.equal(report.summary.unsupported, 1);
});

test('MCDX 검토 2: 우변 없는 정의는 함수 이름·배열 이름·여러 이름도 막고, 매개변수·원소 번호의 이름과 다른 정상 이름은 그대로 둔다', () => {
  const { blocks } = load(at([
    math(ml.fn('quad', ['x'], ml.op('mult', ml.id('x'), ml.real(4)))),
    math(ml.define(ml.id('x'), ml.real(2))),
    math(ml.define(ml.id('k'), ml.real(0))),
    math(ml.define(ml.id('v'), ml.matrix([ml.real(8), ml.real(12)]))),
    math(ml.define(ml.id('w'), ml.matrix([ml.real(8), ml.real(12)]))),
    math(ml.define(ml.id('first'), ml.real(8))),
    math(ml.define(ml.id('second'), ml.real(7))),
    math(`<ml:define><ml:function>${ml.id('quad', 'FUNCTION')}<ml:boundVars>${ml.id('x')}</ml:boundVars></ml:function></ml:define>`),
    math(`<ml:define><ml:apply><ml:indexer/>${ml.id('v')}${ml.id('k')}</ml:apply></ml:define>`),
    math(`<ml:define>${ml.index(ml.id('w'), ml.real(0))}</ml:define>`),
    math(`<ml:define><ml:matrix rows="2" cols="1">${ml.id('first')}${ml.id('second')}</ml:matrix></ml:define>`),
    math('<ml:define></ml:define>'),
    math(ml.eval(ml.call('quad', ml.real(3)))),
    math(ml.eval(ml.index(ml.id('v'), ml.real(0)))),
    math(ml.eval(ml.index(ml.id('w'), ml.real(0)))),
    math(ml.eval(ml.op('plus', ml.id('first'), ml.id('second')))),
    math(ml.eval(ml.op('plus', ml.id('x'), ml.id('k')))),
  ]), { origin: 0 });
  const list = compute(blocks);
  for (const prefix of ['quad(3)', 'v[1]', 'w[1]', 'first + second']) assert.match(shown(list, prefix), /^오류: 위의 ‘\w+’ 정의에 오류/u, prefix);
  assert.equal(shown(list, 'x + k'), '2', '매개변수·원소 번호에 쓴 이름은 막지 않는다');
  const lines = calcLines(blocks);
  assert.ok(['quad', 'v', 'w', 'first', 'second'].every((name) => lines.includes(`${name} := ⟪비어 있는 정의⟫`)));
  assert.ok(lines.includes('⟪비어 있는 정의⟫'), '완전히 빈 정의는 그대로 안내');
});

test('MCDX 검토 2: 숫자가 아닌 식에 곱한 맨 °C·°F는 ⟪…⟫로 남겨 아래 값과 판정도 막고, scale·숫자·온도차·K·정상 곱은 그대로다', () => {
  const U = ml.unit;
  const { blocks } = load(at([
    math(ml.define(ml.id('a'), ml.op('mult', ml.parens(ml.op('plus', ml.real(7), ml.real(15))), U('°C')))),
    math(ml.define(ml.id('z'), ml.real(22))),
    math(ml.define(ml.id('b'), ml.op('mult', ml.id('z'), U('°C')))),
    math(ml.define(ml.id('c'), ml.op('mult', U('°F'), ml.id('z')))),
    math(ml.eval(ml.callVar('if', ml.op('lessThan', ml.id('b'), ml.scale(ml.real(30), U('°C'))), ml.str('적합'), ml.str('초과')))),
    math(ml.define(ml.id('d'), ml.eval(ml.q(22, U('°C')), U('°C')))),
    math(ml.define(ml.id('e'), ml.eval(ml.scale(ml.id('z'), U('°C')), U('°C')))),
    math(ml.define(ml.id('f'), ml.eval(ml.op('mult', ml.id('z'), U('Δ°C')), U('K')))),
    math(ml.define(ml.id('g2'), ml.eval(ml.op('mult', ml.id('z'), U('K')), U('K')))),
    math(ml.define(ml.id('t'), ml.eval(ml.op('mult', ml.id('d'), ml.real(2)), U('K')))),
    math(ml.define(ml.id('s'), ml.eval(ml.op('div', ml.id('z'), U('s')), U('Hz')))),
    math(ml.define(ml.id('n'), ml.eval(ml.op('mult', ml.matrix([ml.real(1), ml.real(2)]), U('°C')), U('°C')))),
  ]));
  const list = compute(blocks);
  for (const prefix of ['a :=', 'b :=', 'c :=']) assert.match(shown(list, prefix), /^오류: 가져오지 못한 부분.*온도 단위/u, prefix);
  assert.match(shown(list, 'if(b <'), /^오류: 위의 ‘b’ 정의에 오류/u);
  assert.deepEqual(['d :=', 'e :=', 'f :=', 'g2 :=', 't :=', 's :=', 'n :='].map((prefix) => shown(list, prefix)),
    ['22 °C', '22 °C', '22 K', '22 K', '590.3 K', '22 Hz', '[1, 2] °C']);
});
