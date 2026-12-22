// 튜토리얼(빈 계산서에 한 줄씩 써 보기)과 ‘쓰는 법’의 내용. 화면과 검사가 함께 쓰며 React에 기대지 않는다.
// 글 속의 `…`는 그대로 치는 글자, [[…]]는 누르는 키다.

import { freeNames, resultText } from './calc/evaluate.mjs';
import { parseUnitText } from './calc/parse.mjs';
import { sameDims } from './calc/units.mjs';
import { asDefinition, withResultUnit } from './entry.mjs';
import { insertAfter, remove, rows, setCell, setColumn, setColumnFormula, setText } from './draft.mjs';

export const LESSON_SHEET = Object.freeze({ title: '속력 구하기', blocks: [{ origin: null, kind: 'calc', code: '' }] });

// ── 지금 계산서에서 찾기. state: { rows, results, active, path, base }
const lineOf = ({ rows: list, results }, name) => {
  const row = list.findLast((item) => item.kind === 'calc' && results.get(item.key)?.parsed?.name === name);
  return row ? { row, result: results.get(row.key) } : null;
};
const amountOf = (state, name) => lineOf(state, name)?.result.value?.v ?? null;
const tableOf = (state) => state.rows.findLast((row) => row.kind === 'table' && !row.block.broken)?.block ?? null;
const isTime = (unit) => {
  try { return sameDims(parseUnitText(unit).d, parseUnitText('s').d); } catch { return false; }
};
const okCells = (state, table, at) => (state.results.get(table.id)?.columns?.[at]?.cells ?? []).filter((cell) => cell?.status === 'ok' && cell.shown).length;

// ── 할 일: check(state) → { done, hint? }
const typed = (code, { unit = null, uses = [] } = {}) => {
  const [name, example] = code.split(' = ');
  return {
    code,
    enter: true,
    check(state) {
      const found = lineOf(state, name);
      if (!found) return { done: false };
      const { row, result } = found;
      const editing = state.active === row.key;
      if (result.status !== 'ok' || !result.value) return { done: false, hint: editing ? null : '줄 아래에 적힌 이유를 보고 고쳐 보세요.' };
      const names = freeNames(result.parsed.expr).map((use) => use.name);
      if (uses.some((item) => !names.includes(item))) return { done: false, hint: editing ? null : `숫자 대신 위에서 적은 이름을 써 보세요: \`${uses.join('`, `')}\`` };
      if (unit && !(result.value.d && sameDims(result.value.d, parseUnitText(unit).d))) return { done: false, hint: editing ? null : `단위까지 적어 주세요. 예: \`${example}\`` };
      return editing ? { done: false, hint: '맞습니다. [[Enter]]를 누르면 완성됩니다.' } : { done: true };
    },
  };
};

// ── 대신 입력
const lastOf = (draft) => rows(draft).at(-1);
const put = (draft, kind, change = (next) => next) => {
  const last = lastOf(draft);
  const spare = last?.kind === 'calc' && !last.text.trim() ? last.key : null;
  if (kind === 'calc' && spare) return change(draft, spare);
  const added = insertAfter(draft, last?.key ?? null, kind);
  return change(spare ? remove(added.draft, spare).draft : added.draft, added.focus);
};
const typeLine = (draft, code) => {
  const text = asDefinition(code);
  const name = text.split(' :=')[0];
  const written = rows(draft).find((row) => row.kind === 'calc' && asDefinition(row.text).split(' :=')[0].trim() === name);
  return written ? setText(draft, written.key, text) : put(draft, 'calc', (next, key) => setText(next, key, text));
};
const typeLines = (...codes) => (draft) => codes.reduce(typeLine, draft);
const rewrite = (draft, name, change) => {
  const row = rows(draft).findLast((item) => item.kind === 'calc' && asDefinition(item.text).startsWith(`${name} :=`));
  return row ? setText(draft, row.key, change(asDefinition(row.text))) : draft;
};
const lastTable = (draft) => draft.blocks.findLast((block) => block.kind === 'table' && !block.broken);
const fillValues = (draft) => {
  let next = lastTable(draft) ? draft : put(draft, 'table');
  const { id, columns: [first], rows: lines } = lastTable(next);
  next = setColumn(setColumn(next, id, first.id, 'name', '주행시간'), id, first.id, 'unit', 's');
  return lines.slice(0, 3).reduce((current, line, at) => setCell(current, id, line.id, first.id, ['10', '15', '20'][at]), next);
};
const fillFormula = (draft) => {
  let next = lastTable(draft) ? draft : fillValues(draft);
  const { id, columns } = lastTable(next);
  const [first, second] = columns;
  if (!second) return next;
  next = setColumnFormula(next, id, second.id, `거리 / ${first.name.trim() || '주행시간'}`);
  return setColumn(setColumn(next, id, second.id, 'name', '평균속력'), id, second.id, 'unit', 'km/h');
};

// line: 다음 단계로 오면 이어서 칠 빈 줄에 커서를 둔다. point: 본문에서 가리킬 곳
export const STEPS = Object.freeze([
  {
    id: 'value',
    title: '값 적기',
    body: '커서가 있는 빈 줄에 이름, `=`, 값과 단위를 차례로 칩니다. 한 줄을 다 치면 [[Enter]]를 누릅니다.',
    tasks: [typed('거리 = 120 m', { unit: 'm' }), typed('시간 = 15 s', { unit: 's' })],
    after: '이름은 한글, 영문 모두 됩니다. 줄을 누르면 언제든 다시 고칠 수 있습니다.',
    fill: typeLines('거리 = 120 m', '시간 = 15 s'),
    line: true,
  },
  {
    id: 'formula',
    title: '식 쓰기',
    body: '숫자 대신 위에서 적은 이름으로 식을 씁니다. 나누기는 `/`, 곱하기는 `*`입니다. 이름을 치는 동안 나오는 목록에서 [[Tab]]으로 고를 수 있습니다.',
    tasks: [typed('속력 = 거리 / 시간', { unit: 'm/s', uses: ['거리', '시간'] })],
    after: '`/`는 분수로 그려지고, 결과는 단위까지 맞춰 저절로 붙습니다.',
    fill: typeLines('속력 = 거리 / 시간'),
    line: true,
  },
  {
    id: 'unit',
    title: '결과의 단위 바꾸기',
    body: '색이 있는 결과를 누르면 다른 단위로 본 값이 나옵니다. 속력을 `km/h`로 바꿔 보세요.',
    tasks: [{
      label: '속력의 결과를 눌러 `km/h` 고르기',
      check(state) {
        const { result } = lineOf(state, '속력') ?? {};
        const shown = result?.status === 'ok' ? result.shown ?? result.implied : null;
        return { done: Boolean(shown && resultText(shown).endsWith('km/h')) };
      },
    }],
    after: '식 끝에 `= ? km/h`를 직접 쳐도 똑같습니다.',
    fill: (draft) => rewrite(draft, '속력', (text) => withResultUnit(text, 'km/h')),
    point: { name: '속력', part: 'value' },
  },
  {
    id: 'verdict',
    title: '판정하기',
    body: '`if(조건, "맞을 때", "아닐 때")`로 씁니다. ‘이하’는 `<=`, ‘이상’은 `>=`로 칩니다.',
    tasks: [typed('판정 = if(속력 <= 30 km/h, "적합", "초과")', { uses: ['속력'] })],
    after: '적합, 초과처럼 판정으로 읽히는 말에는 색과 표시가 붙습니다.',
    fill: typeLines('판정 = if(속력 <= 30 km/h, "적합", "초과")'),
    line: true,
  },
  {
    id: 'change',
    title: '값을 바꿔 보기',
    body: '맨 위 거리의 값을 좌우로 끌어 보세요. 끌지 않고 누르면 숫자를 직접 고칠 수 있습니다.',
    tasks: [{
      label: '거리의 값 바꾸기',
      check(state) {
        const now = amountOf(state, '거리');
        return { done: now !== null && state.base !== null && now !== state.base };
      },
    }],
    after: '속력과 판정이 함께 바뀝니다. 125 m를 넘기면 판정이 초과로 바뀝니다. [[Ctrl+Z]]로 되돌립니다.',
    fill: (draft, base) => rewrite(draft, '거리', () => `거리 := ${base === 200 ? 120 : 200} m`),
    point: { name: '거리', part: 'literal' },
  },
  {
    id: 'text',
    title: '소제목과 설명 넣기',
    body: '빈 줄에서 `#`과 띄어쓰기를 치면 소제목이 됩니다. `/`를 치면 설명, 계산 표처럼 넣을 것을 고르는 목록이 나옵니다.',
    tasks: [
      { code: '# 주행 시간별 속력', enter: true, check: (state) => ({ done: state.rows.some((row) => row.kind === 'heading' && row.block.text.trim() && row.key !== state.active) }) },
      { label: '`/`를 치고 **설명**을 골라 한 문장 쓰기', check: (state) => ({ done: state.rows.some((row) => row.kind === 'paragraph' && row.block.text.trim().length > 1) }) },
    ],
    after: '설명에서도 [[Enter]]를 누르면 아래에 새 계산식 줄이 생깁니다. 설명 안에서 줄을 바꿀 때는 [[Shift+Enter]]입니다.',
    fill(draft) {
      const has = (kind) => rows(draft).some((row) => row.kind === kind && row.block.text.trim());
      let next = draft;
      if (!has('heading')) next = put(next, 'heading', (current, key) => setText(current, key, '주행 시간별 속력'));
      if (!has('paragraph')) next = put(next, 'paragraph', (current, key) => setText(current, key, '같은 거리를 가는 시간만 바꿔 본다.'));
      return next;
    },
    line: true,
  },
  {
    id: 'table',
    title: '표에 값 적기',
    body: '여러 경우를 한 번에 계산할 때는 표를 씁니다. 열 하나가 이름 하나입니다. [[Enter]]를 누르면 이름, 단위, 첫 칸, 다음 칸으로 내려갑니다.',
    tasks: [
      { label: '빈 줄에서 `/`를 치고 **계산 표** 고르기', check: (state) => ({ done: Boolean(tableOf(state)) }) },
      {
        label: '첫 열의 이름 `주행시간`, 단위 `s`',
        check(state) {
          const [first] = tableOf(state)?.columns ?? [];
          if (!first?.name.trim()) return { done: false };
          return isTime(first.unit.trim()) ? { done: true } : { done: false, hint: first.unit.trim() ? '시간의 단위를 씁니다. 예: `s`' : null };
        },
      },
      { label: '그 아래 칸에 `10`, `15`, `20`', check: (state) => ({ done: Boolean(tableOf(state)) && okCells(state, tableOf(state), 0) >= 3 }) },
    ],
    after: '단위를 머리에 적었으니 칸에는 숫자만 씁니다. 마지막 칸에서 [[Enter]]를 누르면 행이 늘어납니다.',
    fill: fillValues,
    line: true,
  },
  {
    id: 'column',
    title: '표에서 계산하기',
    body: '둘째 열의 머리를 누르고 **수식 열로 바꾸기**를 누릅니다. 식은 한 번만 쓰면 모든 행에 적용됩니다.',
    tasks: [
      { label: '둘째 열을 수식 열로 바꾸기', check: (state) => ({ done: Boolean(tableOf(state)?.columns.some((column) => column.formula !== null)) }) },
      {
        label: '이름 `평균속력`, 단위 `km/h`',
        check: (state) => ({ done: Boolean(tableOf(state)?.columns.some((column) => column.formula !== null && column.name.trim() && column.unit.trim())) }),
      },
      {
        label: '수식 `거리 / 주행시간`',
        check(state) {
          const table = tableOf(state);
          const at = table?.columns.findIndex((column) => column.formula?.trim()) ?? -1;
          return { done: at >= 0 && okCells(state, table, at) >= 1 };
        },
      },
    ],
    after: '표 아래의 식에서는 `평균속력[1]`처럼 한 칸을 꺼내 쓰고, `max(평균속력)`처럼 열 전체를 씁니다. 판정 열도 `if( )`로 똑같이 만듭니다.',
    fill: fillFormula,
    point: { part: 'head' },
  },
  {
    id: 'save',
    title: '저장하기',
    body: '**저장** 또는 [[Ctrl+S]]를 누르고 폴더를 고르면 리치오 문서(.md)로 남습니다. 연습이니 저장하지 않고 마쳐도 됩니다.',
    tasks: [{ label: '저장할 폴더 고르기 (선택)', optional: true, check: (state) => ({ done: state.path !== null }) }],
    after: '탐색기에서 이 문서를 우클릭해 **계산서로 열기**를 고르면 다시 이어서 쓸 수 있습니다.',
    fill: null,
  },
]);

// 단계에 들어설 때의 값. ‘값을 바꿔 보기’에서 바뀌었는지 견준다.
export const lessonBase = (state) => amountOf(state, '거리');

// ── 쓰는 법: 치는 글자와 그려지는 모습
export const GUIDE = Object.freeze([
  {
    title: '값과 이름',
    rows: [
      { text: '거리 = 120 m', note: '이름 = 숫자와 단위' },
      { text: 'V_전원 = 24 V', note: '_ 뒤는 아래첨자' },
      { text: 'ρ_20 = 0.0172 Ω*mm^2/m', note: 'rho를 치고 Tab → ρ, ohm → Ω' },
      { text: '온도 = 60 °C', note: 'degC를 치고 Tab → °C' },
    ],
  },
  {
    title: '식',
    rows: [
      { text: '속력 = 거리 / 시간', note: '/ 는 분수' },
      { text: 'x = (a + b) / (2 * c)', note: '분자, 분모가 길면 괄호로 묶기' },
      { text: 'A = pi * r^2', note: '^ 는 거듭제곱, pi → π' },
      { text: 'c = sqrt(a^2 + b^2)', note: 'sqrt( ) 는 제곱근' },
      { text: 'f(x) = 3 * x + 1', note: '함수 만들기. f(2)로 씁니다' },
    ],
  },
  {
    title: '결과와 판정',
    rows: [
      { text: '속력 = 거리 / 시간 = ? km/h', note: '= ? 뒤에 보고 싶은 단위' },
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
    title: '빈 줄에서',
    rows: [
      { text: '/', note: '설명, 계산 표, 판정, 함수, 소제목 넣기' },
      { text: '# 소제목', note: '# 과 띄어쓰기 → 소제목' },
    ],
    plain: true,
  },
]);
