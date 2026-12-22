// 튜토리얼(빈 계산서에 한 줄씩 써 보기)과 ‘쓰는 법’의 내용. 화면과 검사가 함께 쓰며 React에 기대지 않는다.
// 글 속의 `…`는 그대로 치는 글자, [[…]]는 누르는 키, **…**는 화면에 보이는 이름이다.

import { evaluateSheet, freeNames, resultText } from './calc/evaluate.mjs';
import { parseUnitText } from './calc/parse.mjs';
import { sameDims } from './calc/units.mjs';
import { asDefinition, withResultUnit } from './entry.mjs';
import { insertAfter, insertTableColumn, remove, rows, setCell, setColumn, setColumnFormula, setText, sheetItems, tableItem } from './draft.mjs';

export const LESSON_SHEET = Object.freeze({ title: 'RC 지연 회로의 최악 조건 검토', blocks: [{ origin: null, kind: 'calc', code: '' }] });

// ── 지금 계산서에서 찾기. state: { rows, results, active, path, base }
export function lessonState(draft, extra = {}) {
  const items = sheetItems(draft);
  const results = evaluateSheet(items.map((item) => (item.kind === 'calc' ? item.text : tableItem(item.block))));
  return { rows: rows(draft), results: new Map(items.map((item, at) => [item.key, results[at]])), active: null, path: null, base: null, ...extra };
}
const lineOf = ({ rows: list, results }, name) => {
  const row = list.findLast((item) => item.kind === 'calc' && results.get(item.key)?.parsed?.name === name);
  return row ? { row, result: results.get(row.key) } : null;
};
const amountOf = (state, name) => lineOf(state, name)?.result.value?.v ?? null;
const tableOf = (state) => state.rows.findLast((row) => row.kind === 'table' && !row.block.broken)?.block ?? null;
const dimsOf = (unit) => { try { return parseUnitText(unit).d; } catch { return null; } };
const hasDims = (dims, unit) => Boolean(dims && dimsOf(unit) && sameDims(dims, dimsOf(unit)));
const columnResult = (state, table, at) => state.results.get(table.id)?.columns?.[at];
const okCells = (state, table, at) => (columnResult(state, table, at)?.cells ?? []).filter((cell) => cell?.status === 'ok' && cell.shown).length;
// 수식 열 가운데 식이 test에 맞는 열의 자리
const formulaAt = (table, test) => table?.columns.findIndex((column) => column.formula !== null && test(column.formula)) ?? -1;

// ── 할 일: check(state) → { done, hint? }
const typed = (code, { unit = null, uses = [], keys = null, preview = false, vector = null } = {}) => {
  const [name, ...rest] = code.split(' = ');
  return {
    code,
    keys,
    preview,
    check(state) {
      const found = lineOf(state, name);
      if (!found) return { done: false };
      const { row, result } = found;
      const editing = state.active === row.key;
      const say = (hint) => ({ done: false, hint: editing ? null : hint });
      if (result.status !== 'ok' || !result.value) return say('그 줄을 눌러, 아래에 적힌 이유를 보고 고쳐 보세요.');
      const names = freeNames(result.parsed.expr).map((use) => use.name);
      const missing = uses.filter((item) => !names.includes(item));
      if (missing.length) return say(`숫자 대신 위에서 적은 이름을 써 보세요: \`${missing.join('`, `')}\``);
      if (vector && result.value.type !== 'vec') return say(vector);
      if (unit && !hasDims((result.value.type === 'vec' ? result.value.items[0] : result.value).d, unit)) return say(uses.length ? `단위가 \`${unit}\`로 나와야 합니다. 식을 견주어 보세요.` : `단위까지 적어 주세요. 예: \`${rest[0]}\``);
      return editing ? { done: false, hint: '맞습니다. [[Enter]]를 누르면 완성됩니다.' } : { done: true };
    },
  };
};

// ── 대신 입력
const put = (draft, kind, change = (next) => next) => {
  const last = rows(draft).at(-1);
  const spare = last?.kind === 'calc' && !last.text.trim() ? last.key : null;
  if (kind === 'calc' && spare) return change(draft, spare);
  const added = insertAfter(draft, last?.key ?? null, kind);
  return change(spare ? remove(added.draft, spare).draft : added.draft, added.focus);
};
const nameOf = (text) => asDefinition(text).split(':=')[0].trim();
const typeLine = (draft, code) => {
  const text = asDefinition(code);
  const written = rows(draft).find((row) => row.kind === 'calc' && row.text.trim() && nameOf(row.text) === nameOf(text));
  return written ? setText(draft, written.key, text) : put(draft, 'calc', (next, key) => setText(next, key, text));
};
const typeLines = (...codes) => (draft) => codes.reduce(typeLine, draft);
const rewrite = (draft, name, change) => {
  const row = rows(draft).findLast((item) => item.kind === 'calc' && nameOf(item.text) === name);
  return row ? setText(draft, row.key, change(asDefinition(row.text))) : draft;
};
const lastTable = (draft) => draft.blocks.findLast((block) => block.kind === 'table' && !block.broken);
const setHead = (draft, id, column, { name, unit, formula }) => {
  let next = formula === undefined ? draft : setColumnFormula(draft, id, column.id, formula);
  if (name !== undefined) next = setColumn(next, id, column.id, 'name', name);
  return unit === undefined ? next : setColumn(next, id, column.id, 'unit', unit);
};
const CANDIDATES = ['8.2', '10', '12'];
const fillValues = (draft) => {
  let next = lastTable(draft) ? draft : put(draft, 'table');
  const { id, columns: [first], rows: lines } = lastTable(next);
  next = setHead(next, id, first, { name: 'R_x', unit: 'kΩ' });
  return lines.slice(0, 3).reduce((current, line, at) => setCell(current, id, line.id, first.id, CANDIDATES[at]), next);
};
// 식이 있는 열이 없으면 비어 있는 값 열을, 그것도 없으면 새 열을 쓴다.
const fillColumn = (draft, head) => {
  const { id, columns } = lastTable(draft);
  const written = columns.find((column) => column.formula !== null);
  const spare = written ?? columns.find((column, index) => index > 0 && !column.name.trim());
  if (spare) return setHead(draft, id, spare, head);
  const { draft: next } = insertTableColumn(draft, id, columns.length, '');
  return setHead(next, id, lastTable(next).columns.at(-1), head);
};

export const CHAPTERS = Object.freeze([
  { id: 'first', title: '첫 계산' },
  { id: 'worst', title: '최악 조건' },
  { id: 'table', title: '표와 저장' },
]);

// 저항과 축전기로 신호를 늦추는 회로가, 부품값이 흔들려도 정한 시간을 지키는지 본다(교과서 회로와 합성 값).
// 처음 쓰는 사람이 5~10분에 마칠 분량으로 둔다. 여기서 빠진 것은 ‘쓰는 법’에 싣는다.
// line: 이 단계로 오면 이어서 칠 빈 줄에 커서를 둔다. point: 본문에서 가리킬 곳
// free: 바꿔 보기만 하는 단계. 건너뛸 때 대신 채우지 않는다.
export const STEPS = Object.freeze([
  // ── 1장
  {
    id: 'value',
    chapter: 'first',
    title: '값 적기',
    body: '커서가 있는 줄에 이름, `=`, 숫자와 단위를 칩니다. 자판에 없는 단위는 `ko`, `uF`처럼 치면 목록에 나오고, [[Tab]]을 누르면 채워집니다.',
    tasks: [
      typed('R_1 = 10 kΩ', { unit: 'Ω', keys: '`R_1 = 10 ko` [[Tab]] [[Enter]]' }),
      typed('C_1 = 1 μF', { unit: 'F', keys: '`C_1 = 1 uF` [[Tab]] [[Enter]]' }),
    ],
    after: '저항과 축전기로 신호를 늦추는 회로의 부품값입니다. `_` 뒤는 아래첨자가 되고, 이름은 한글로 써도 됩니다.',
    fill: typeLines('R_1 = 10 kΩ', 'C_1 = 1 μF'),
    line: true,
  },
  {
    id: 'formula',
    chapter: 'first',
    title: '식 쓰기',
    body: '위에서 적은 이름으로 식을 씁니다. 신호가 절반까지 오르는 데 걸리는 시간입니다. 곱하기는 `*`, 자연로그는 `ln( )`입니다.',
    tasks: [typed('t_d = R_1 * C_1 * ln(2)', { unit: 's', uses: ['R_1', 'C_1'], preview: true })],
    after: '결과는 단위까지 맞춰 저절로 붙습니다. 나누기는 `/`, 거듭제곱은 `^`, 제곱근은 `sqrt( )`입니다.',
    fill: typeLines('t_d = R_1 * C_1 * ln(2)'),
    line: true,
  },
  {
    id: 'unit',
    chapter: 'first',
    title: '결과의 단위 바꾸기',
    body: '색이 칠해진 결과를 누르면 같은 값을 여러 단위로 보여 줍니다. 보고 싶은 것을 고릅니다.',
    tasks: [{
      label: '`t_d`의 결과를 누르고 `ms` 고르기',
      check(state) {
        const { result } = lineOf(state, 't_d') ?? {};
        const shown = result?.status === 'ok' ? result.shown ?? result.implied : null;
        return { done: Boolean(shown && resultText(shown).endsWith(' ms')) };
      },
    }],
    after: '식을 칠 때 끝에 `= ? ms`를 붙여도 똑같습니다.',
    fill: (draft) => rewrite(draft, 't_d', (text) => withResultUnit(text, 'ms')),
    point: { name: 't_d', part: 'value' },
  },
  // ── 2장
  {
    id: 'vector',
    chapter: 'worst',
    title: '최소, 공칭, 최대를 한 줄에',
    body: '부품값은 공차만큼 흔들립니다. 대괄호 안에 최소, 공칭, 최대 배율을 쉼표로 나누어 쓰면 한 묶음(벡터)이 됩니다.',
    tasks: [
      typed('k_R = [1 - 5 %, 1, 1 + 5 %]', { preview: true, vector: '값 세 개를 대괄호로 묶어 주세요. 예: `[0.95, 1, 1.05]`' }),
      typed('k_C = [0.9, 1, 1.1]', { preview: true, vector: '값 세 개를 대괄호로 묶어 주세요. 예: `[0.9, 1, 1.1]`' }),
    ],
    after: '공차로 써도, 배율로 바로 써도 됩니다. `k_R[1]`은 첫째 값인 최소, `k_R[3]`은 셋째 값인 최대입니다.',
    fill: typeLines('k_R = [1 - 5 %, 1, 1 + 5 %]', 'k_C = [0.9, 1, 1.1]'),
    line: true,
  },
  {
    id: 'vec',
    chapter: 'worst',
    title: '세 경우를 한 번에 계산하기',
    body: '묶음끼리 같은 자리의 값을 곱하려면 `vec( )`로 감쌉니다. 식 하나로 최소, 공칭, 최대가 함께 나옵니다.',
    tasks: [typed('t_wc = vec(t_d * k_R * k_C) = ? ms', { unit: 's', uses: ['t_d', 'k_R', 'k_C'], vector: '값이 하나만 나왔습니다. 식 전체를 `vec( )`로 감싸 보세요.', preview: true })],
    after: '`vec( )` 없이 묶음끼리 곱하면 하나의 값(내적)이 됩니다. Mathcad의 벡터화와 같습니다.',
    fill: typeLines('t_wc = vec(t_d * k_R * k_C) = ? ms'),
    line: true,
  },
  {
    id: 'verdict',
    chapter: 'worst',
    title: '기준과 견주기',
    body: '가장 짧은 `t_wc[1]`도 기준 이상이어야 합니다. `if`를 치고 [[Tab]]을 누르면 괄호와 `"OK"`, `"NOK"`가 채워지니, 커서가 있는 곳에 조건만 칩니다.',
    tasks: [
      typed('t_req = 6 ms', { unit: 's' }),
      typed('Result = if(t_wc[1] >= t_req, "OK", "NOK")', { uses: ['t_wc', 't_req'], keys: '`Result = if` [[Tab]] `t_wc[1] >= t_req` [[Enter]]', preview: true }),
    ],
    after: '공칭값은 기준을 넘지만 최소일 때는 모자라 NOK입니다. ‘이하’는 `<=`이고, 글자는 `"적합"`, `"초과"`처럼 바꿔 써도 됩니다.',
    fill: typeLines('t_req = 6 ms', 'Result = if(t_wc[1] >= t_req, "OK", "NOK")'),
    line: true,
  },
  {
    id: 'change',
    chapter: 'worst',
    title: '값을 바꿔 기준 맞추기',
    body: '`C_1`의 숫자를 누른 채 오른쪽으로 끌어 보세요. 아래 결과와 판정이 모두 따라 바뀝니다.',
    tasks: [{
      label: '`C_1`의 값을 끌어 판정을 **OK**로 만들기',
      check(state) {
        const { result } = lineOf(state, 'Result') ?? {};
        if ((result?.shown ?? result?.implied)?.text === 'OK') return { done: true };
        const now = amountOf(state, 'C_1');
        return { done: false, hint: state.base != null && now !== state.base ? '아직 NOK입니다. 오른쪽으로 더 끌어 보세요.' : null };
      },
    }],
    after: '최악의 경우에도 기준을 지키는 값을 찾았습니다. 줄을 눌러 글자로 고쳐도 됩니다. [[Ctrl+Z]]를 누르면 되돌아갑니다.',
    fill: (draft) => rewrite(draft, 'C_1', () => 'C_1 := 1.1 μF'),
    point: { name: 'C_1', part: 'literal' },
    free: true,
  },
  // ── 3장
  {
    id: 'table',
    chapter: 'table',
    title: '표에 값 적기',
    body: '같은 계산을 여러 값으로 되풀이할 때는 표를 씁니다. 이름을 치고 [[Enter]]를 누르면 단위, 첫 칸, 다음 칸으로 내려갑니다.',
    tasks: [
      { label: '빈 줄에서 `/`를 치고 **계산 표** 고르기', check: (state) => ({ done: Boolean(tableOf(state)) }) },
      {
        label: '첫 열의 이름 `R_x`, 단위 `kohm`',
        check(state) {
          const [first] = tableOf(state)?.columns ?? [];
          if (!first?.name.trim()) return { done: false };
          return hasDims(dimsOf(first.unit.trim() || '%'), 'Ω') ? { done: true } : { done: false, hint: first.unit.trim() ? '저항의 단위를 씁니다. 예: `kohm`' : '이름을 다 쳤으면 [[Enter]]를 누르고 단위를 칩니다.' };
        },
      },
      { label: `그 아래 칸에 ${CANDIDATES.map((value) => `\`${value}\``).join(', ')}`, check: (state) => ({ done: Boolean(tableOf(state)) && okCells(state, tableOf(state), 0) >= 3 }) },
    ],
    after: '단위를 머리에 적었으니 칸에는 숫자만 씁니다. 마지막 칸에서 [[Enter]]를 누르면 행이 늘어나고, 쓰지 않은 빈 행은 표를 떠날 때 사라집니다.',
    fill: fillValues,
    line: true,
  },
  {
    id: 'column',
    chapter: 'table',
    title: '표에서 계산하기',
    body: '둘째 열의 머리(이름 없음)를 누르고 **수식 열로 바꾸기**를 누릅니다. 식을 한 번만 쓰면 모든 행을 계산합니다.',
    tasks: [
      { label: '둘째 열을 수식 열로 바꾸기', check: (state) => ({ done: formulaAt(tableOf(state), () => true) >= 0 }) },
      { label: '이름 `t_x`, 단위 `ms`', check: (state) => ({ done: Boolean(tableOf(state)?.columns.some((column) => column.formula !== null && column.name.trim() && column.unit.trim())) }) },
      { label: '수식 `t_wc[1] * R_x / R_1`', check(state) {
        const table = tableOf(state);
        const at = formulaAt(table, (formula) => formula.trim());
        return { done: at >= 0 && okCells(state, table, at) >= 1 };
      } },
    ],
    after: '저항만 바꾸었을 때 가장 짧은 지연 시간입니다. **+ 수식 열**로 열을 더해 `if( )`를 쓰면 행마다 판정합니다.',
    fill: (draft) => fillColumn(lastTable(draft) ? draft : fillValues(draft), { name: 't_x', unit: 'ms', formula: 't_wc[1] * R_x / R_1' }),
    point: { part: 'head' },
  },
  {
    id: 'save',
    chapter: 'table',
    title: '저장하기',
    body: '**저장** 또는 [[Ctrl+S]]를 누르고 폴더를 고르면 리치오 문서(.md)로 남습니다. 연습이니 저장하지 않고 마쳐도 됩니다.',
    tasks: [{ label: '저장할 폴더 고르기 (선택)', optional: true, check: (state) => ({ done: state.path !== null }) }],
    after: '탐색기에서 이 문서를 우클릭해 **계산서로 열기**를 고르면 이어서 쓸 수 있습니다.',
    fill: null,
  },
]);

// 단계에 들어설 때의 값. 바꿔 보는 단계에서 바뀌었는지 견준다.
export const lessonBase = (state) => amountOf(state, 'C_1');

// at번째 단계를 할 수 있게, 앞 단계에서 빠진 것만 채운다(건너뛰기, 다른 장으로 가기).
export function lessonReady(draft, at) {
  return STEPS.slice(0, at).reduce((next, step) => {
    if (!step.fill || step.free) return next;
    const state = lessonState(next);
    return step.tasks.every((task) => task.check(state).done) ? next : step.fill(next, null);
  }, draft);
}

// ── 쓰는 법: 치는 글자와 그려지는 모습
export const GUIDE = Object.freeze([
  {
    title: '값과 이름',
    rows: [
      { text: '거리 = 120 m', note: '이름 = 숫자와 단위' },
      { text: 'V_전원 = 24 V', note: '_ 뒤는 아래첨자' },
      { text: 'ρ_20 = 0.0172 Ω*mm^2/m', note: 'rho를 치고 Tab → ρ, ohm → Ω' },
      { text: 'ΔT = 85 °C - 25 °C', note: 'Delta를 치고 Tab → Δ, degC → °C' },
      { text: 'α = 200 ppm/K', note: 'alpha를 치고 Tab → α' },
    ],
  },
  {
    title: '식',
    rows: [
      { text: '속력 = 거리 / 시간', note: '/ 는 분수' },
      { text: 'x = (a + b) / (2 * c)', note: '분자, 분모가 길면 괄호로 묶기' },
      { text: 'A = pi * r^2', note: '^ 는 거듭제곱, pi → π' },
      { text: 'c = sqrt(a^2 + b^2)', note: 'sqrt( ) 는 제곱근' },
      { text: 'par(a, b) = a * b / (a + b)', note: '함수 만들기. par(R_1, R_2)로 씁니다' },
    ],
  },
  {
    title: '결과와 판정',
    rows: [
      { text: '속력 = 거리 / 시간 = ? km/h', note: '= ? 뒤에 보고 싶은 단위' },
      { text: 'margin = 1 - P / (100 mW) = ? %', note: '여유율. %로 보기' },
      { text: '판정 = if(속력 <= 30 km/h, "적합", "초과")', note: '<= 이하, >= 이상' },
    ],
  },
  {
    title: '표의 값 쓰기',
    rows: [
      { text: '첫값 = 평균속력[1]', note: '[1] 은 첫 행' },
      { text: '최댓값 = max(평균속력)', note: 'min, max, sum 은 열 전체' },
    ],
  },
  {
    title: '최소, 공칭, 최대',
    rows: [
      { text: 'tol = sqrt((5 %)^2 + (1.2 %)^2) = ? %', note: '공차를 제곱합의 제곱근으로 묶기' },
      { text: 'k = [1 - tol, 1, 1 + tol]', note: '[ ] 안에 쉼표로 나눔' },
      { text: 't = vec(R_1 * k * C_1)', note: '같은 자리끼리 계산(벡터화)' },
      { text: 't_min = t[1]', note: '번호는 1부터' },
    ],
  },
  {
    title: 'Mathcad와 다른 점',
    rows: [
      { text: 'x = 3', note: '정의도 = 로 씁니다. := 로 쳐도 됩니다' },
      { text: 'R_1', note: '아래첨자 이름은 _ 로 씁니다' },
      { text: 'v[1]', note: '행렬 인덱스는 [ ] 안에 씁니다' },
      { text: 'vec( )', note: '벡터화 연산' },
      { text: '= ? ms', note: '결과 단위 자리. 결과를 눌러 골라도 됩니다' },
    ],
    plain: true,
  },
  {
    title: '빈 줄에서',
    rows: [
      { text: '/', note: '설명, 계산 표, 판정, 함수, 소제목 넣기' },
      { text: '# 소제목', note: '# 과 띄어쓰기 → 소제목' },
    ],
    plain: true,
  },
]);
