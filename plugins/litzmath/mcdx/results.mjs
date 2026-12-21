// 저장된 결과(result.xml)를 읽고 다시 계산한 값과 견준다.
// math/@resultRef ↔ resultData/@result-id. 값은 SI 일관 단위로 바꿔(온도는 K) 표시 전 정밀도로 원소마다 견준다.

import { BASE, ZERO, fromKelvin, isDimensionless, lookupUnit, sameDims } from '../calc/units.mjs';
import { attr, descendants, elements, textContent } from './xml.mjs';
import { engineUnit } from './math.mjs';

export const RELATIVE_TOLERANCE = 1e-9;
export const ABSOLUTE_TOLERANCE = 1e-12;

const VALUE_TAGS = new Set(['unitedValue', 'real', 'matrix', 'str', 'complex', 'imag']);

// 저장 결과에 SI 이름으로 적힌 단위
const SI_NAMES = new Map([
  ['meter', 'm'], ['metre', 'm'], ['kilogram', 'kg'], ['gram', 'g'], ['second', 's'], ['ampere', 'A'], ['kelvin', 'K'],
  ['mole', 'mol'], ['candela', 'cd'], ['newton', 'N'], ['pascal', 'Pa'], ['joule', 'J'], ['watt', 'W'], ['coulomb', 'C'],
  ['volt', 'V'], ['farad', 'F'], ['ohm', 'Ω'], ['siemens', 'S'], ['weber', 'Wb'], ['tesla', 'T'], ['henry', 'H'],
  ['hertz', 'Hz'], ['radian', 'rad'], ['liter', 'L'], ['litre', 'L'],
]);

function unitOf(name) {
  const text = String(name ?? '').trim();
  const known = engineUnit(SI_NAMES.get(text.toLowerCase()) ?? text);
  if (!known || known.unit.scale) return null; // °C 같은 눈금 단위는 곱으로 바꿀 수 없다
  return known.unit;
}

function power(reference) {
  const numerator = attr(reference, 'power-numerator');
  const denominator = attr(reference, 'power-denominator');
  if (numerator !== undefined || denominator !== undefined) {
    const top = Number(numerator ?? 1);
    const bottom = Number(denominator ?? 1);
    return bottom === 0 ? NaN : top / bottom;
  }
  return Number(attr(reference, 'power') ?? attr(reference, 'exponent') ?? 1);
}

// unitMonomial → { f, d } 또는 { error }
function monomial(node) {
  let f = 1;
  let d = ZERO.slice();
  const references = descendants(node, (item) => item.local === 'unitReference');
  for (const reference of references) {
    const name = attr(reference, 'unit') ?? attr(reference, 'name') ?? textContent(reference).trim();
    const exp = power(reference);
    const unit = unitOf(name);
    if (!unit) return { error: `알 수 없는 저장 단위 ${name}` };
    if (!Number.isFinite(exp)) return { error: `저장 단위 ${name}의 지수` };
    f *= unit.f ** exp;
    d = d.map((value, index) => value + unit.d[index] * exp);
  }
  return { f, d };
}

function number(node) {
  const text = textContent(node).trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

// 값 요소 하나 → { kind: 'number'|'vector'|'text', values, d } 또는 { kind: 'none', why }
function storedValue(node, scale = { f: 1, d: ZERO, known: false }) {
  switch (node.local) {
    case 'real': {
      const value = number(node);
      if (value === null) return { kind: 'none', why: '숫자가 없는 저장값' };
      return { kind: 'number', values: [value * scale.f], d: scale.d, unitKnown: scale.known };
    }
    case 'str':
      return { kind: 'text', values: [textContent(node)], d: ZERO };
    case 'unitedValue': {
      const unitNode = elements(node).find((item) => item.local === 'unitMonomial');
      const valueNode = elements(node).find((item) => item.local !== 'unitMonomial' && VALUE_TAGS.has(item.local));
      if (!valueNode) return { kind: 'none', why: '숫자가 없는 저장값' };
      const unit = unitNode ? monomial(unitNode) : { f: 1, d: ZERO };
      if (unit.error) return { kind: 'none', why: unit.error };
      return storedValue(valueNode, { f: scale.f * unit.f, d: scale.d.map((value, index) => value + unit.d[index]), known: Boolean(unitNode) || scale.known });
    }
    case 'matrix': {
      const rows = Number(attr(node, 'rows'));
      const cols = Number(attr(node, 'cols'));
      const items = elements(node).filter((item) => VALUE_TAGS.has(item.local));
      if (!Number.isInteger(rows) || !Number.isInteger(cols) || items.length !== rows * cols) return { kind: 'none', why: '크기가 맞지 않는 저장 행렬' };
      if (cols !== 1) return { kind: 'none', why: `${rows}×${cols} 저장 행렬` };
      const parts = items.map((item) => storedValue(item, scale));
      if (parts.some((part) => part.kind === 'none')) return parts.find((part) => part.kind === 'none');
      if (parts.some((part) => part.kind !== 'number')) return { kind: 'none', why: '숫자가 아닌 원소가 있는 저장 행렬' };
      const d = parts[0]?.d ?? ZERO;
      if (parts.some((part) => !sameDims(part.d, d))) return { kind: 'none', why: '원소마다 단위가 다른 저장 행렬' };
      return { kind: 'vector', values: parts.map((part) => part.values[0]), d, unitKnown: parts.every((part) => part.unitKnown) };
    }
    default:
      return { kind: 'none', why: '복소수 저장값' };
  }
}

// 상태 속성: Synchronized면 최신이다. 다른 값이면 오래된 저장값으로 본다. 상태 속성이 없으면 알 수 없음(null).
function syncState(node) {
  for (let item = node; item; item = item.parent) {
    for (const [key, value] of Object.entries(item.attrs ?? {})) {
      if (/state|status|sync/iu.test(key)) return String(value);
    }
  }
  return null;
}

// result.xml → Map(result-id → 저장 결과)
export function readResults(root) {
  const results = new Map();
  if (!root) return results;
  for (const data of descendants(root, (item) => item.local === 'resultData')) {
    const id = attr(data, 'result-id') ?? attr(data, 'resultId') ?? attr(data, 'id');
    if (id === undefined) continue;
    const state = syncState(data);
    // 경고 묶음(<Warnings>) 안의 낱개 경고만 센다.
    const isWarning = (item) => /warning/iu.test(item.local);
    const warnings = descendants(data, (item) => isWarning(item) && !descendants(item, isWarning).length)
      .map((item) => textContent(item).trim() || attr(item, 'message') || item.local);
    for (const [key, value] of Object.entries(data.attrs)) if (/warning/iu.test(key) && value) warnings.push(String(value));
    const errors = descendants(data, (item) => /^(error|errorResult|calculationError)$/iu.test(item.local)).map((item) => textContent(item).trim() || attr(item, 'message') || '오류');
    const valueNode = descendants(data, (item) => VALUE_TAGS.has(item.local) && !hasValueAncestor(item, data))[0];
    const value = valueNode ? storedValue(valueNode) : { kind: 'none', why: errors.length ? '원래 계산이 오류인 저장값' : '숫자가 없는 저장값' };
    results.set(String(id), {
      id: String(id),
      state,
      fresh: state === null ? null : /^synchronized$/iu.test(state),
      warnings,
      errors,
      ...value,
      dims: value.d ? [...value.d] : null,
    });
  }
  return results;
}

function hasValueAncestor(node, stop) {
  for (let item = node.parent; item && item !== stop; item = item.parent) if (VALUE_TAGS.has(item.local)) return true;
  return false;
}

// 나무의 부모 연결(descendants로 위를 볼 때 쓴다)
export function linkParents(node, parent = null) {
  if (typeof node === 'string') return;
  Object.defineProperty(node, 'parent', { value: parent, enumerable: false, configurable: true });
  for (const childNode of node.children) linkParents(childNode, node);
}

// 계산한 값 → { kind, values(SI), d, shape }
export function computedValue(value) {
  if (!value) return null;
  if (value.type === 'vec') {
    const items = value.items.map(computedValue);
    if (items.some((item) => item.kind !== 'number')) return { kind: 'other', shape: [items.length] };
    const d = items[0]?.d ?? ZERO;
    return { kind: 'vector', values: items.map((item) => item.values[0]), d, dimsPerItem: items.map((item) => item.d), shape: [items.length] };
  }
  if (value.type === 'str') return { kind: 'text', values: [value.v], d: ZERO, shape: [] };
  if (value.type === 'bool') return { kind: 'number', values: [value.v ? 1 : 0], d: ZERO, shape: [], bool: true };
  return { kind: 'number', values: [value.v], d: value.d, shape: [] };
}

export function close(a, b) {
  return Math.abs(a - b) <= Math.max(ABSOLUTE_TOLERANCE, RELATIVE_TOLERANCE * Math.max(Math.abs(a), Math.abs(b)));
}

const shapeText = (kind, length) => (kind === 'vector' ? `원소 ${length}개 벡터` : kind === 'text' ? '글자' : '수');

export function dimsText(d) {
  if (!d || isDimensionless(d)) return '단위 없음';
  return BASE.map((symbol, index) => (d[index] ? `${symbol}${d[index] === 1 ? '' : `^${Number(d[index].toPrecision(6))}`}` : '')).filter(Boolean).join('·');
}

// 저장값과 계산값을 견준다. 결과: { status: 'match'|'mismatch'|'incomparable', reason, message, index?, basis }
// trusted: 결과 보기(eval)가 있는 식이면 참이다. 없는 정의의 저장 기록은 종류·차원·모양이 다르면 믿지 않는다.
// display: 식이 요청한 표시 단위 { f, d, scale, text }. 저장값에 단위 정보가 없으면 그 단위의 숫자로 보고 그 단위에서 견준다.
export function compareValues(stored, computed, { trusted = true, display = null } = {}) {
  if (!stored) return { status: 'incomparable', reason: 'no-stored', message: '저장된 결과가 없습니다.' };
  if (stored.kind === 'none') return { status: 'incomparable', reason: 'no-stored', message: `${stored.why}이라 대조하지 않았습니다.` };
  if (stored.errors?.length) return { status: 'incomparable', reason: 'stored-error', message: `원래 계산이 오류로 저장되어(${stored.errors[0]}) 남은 숫자로 대조하지 않았습니다.` };
  if (stored.fresh === false) return { status: 'incomparable', reason: 'stale', message: `저장된 결과가 최신 계산이 아닙니다(${stored.state}).` };
  if (stored.fresh === null) return { status: 'incomparable', reason: 'unknown-state', message: '저장된 결과에 계산 상태가 없어 최신인지 확인할 수 없습니다.' };
  const storedShape = stored.kind === 'vector' ? stored.values.length : null;
  const computedShape = computed.kind === 'vector' ? computed.values.length : null;
  const distrust = (reason, message) => (trusted
    ? { status: 'mismatch', reason, message }
    : { status: 'incomparable', reason: 'record-kind', message: `저장 기록이 이 정의의 값과 ${message} 다시 계산한 값을 그대로 씁니다.` });
  if (computed.kind === 'other') return { status: 'incomparable', reason: 'kind', message: '다시 계산한 값을 견줄 수 있는 꼴이 아닙니다.' };
  if (stored.kind === 'text' || computed.kind === 'text') {
    if (stored.kind !== computed.kind) return distrust('kind', `종류가 다릅니다(원본 ${shapeText(stored.kind, storedShape)}, 계산 ${shapeText(computed.kind, computedShape)}).`);
    return stored.values[0] === computed.values[0]
      ? { status: 'match', reason: 'equal', message: '원본과 같은 글자입니다.', basis: 'text' }
      : { status: 'mismatch', reason: 'value', message: `글자가 다릅니다(원본 "${stored.values[0]}", 계산 "${computed.values[0]}").` };
  }
  if (storedShape !== computedShape) return distrust('shape', `모양이 다릅니다(원본 ${shapeText(stored.kind, storedShape)}, 계산 ${shapeText(computed.kind, computedShape)}).`);
  const itemDims = computed.dimsPerItem ?? [computed.d];
  // 단위 정보가 없는 저장 숫자: 표시 단위가 있으면 그 단위의 숫자, 없으면 기본 SI 숫자다.
  const inDisplay = !stored.unitKnown && display;
  const expected = inDisplay ? display.d : stored.unitKnown ? stored.d : null;
  if (expected) {
    const wrong = itemDims.find((d) => !sameDims(d, expected));
    if (wrong) return distrust('unit', `차원이 다릅니다(원본 ${dimsText(expected)}, 계산 ${dimsText(wrong)}).`);
  } else if (itemDims.some((d) => !isDimensionless(d))) {
    // 단위 정보도 표시 단위도 없는 저장 숫자로는 차원을 확인할 수 없다. 크기가 같아도 일치로 보지 않는다.
    return { status: 'incomparable', reason: 'unit-unknown', message: `저장값에 단위가 없어 계산값(${dimsText(itemDims.find((d) => !isDimensionless(d)))})과 차원이 같은지 확인할 수 없습니다.` };
  }
  const toDisplay = (value) => (display.scale ? fromKelvin(display.scale, value) : value / display.f);
  const ours = inDisplay ? computed.values.map(toDisplay) : computed.values;
  const basis = inDisplay ? display.text : 'SI';
  if (![...stored.values, ...ours].every(Number.isFinite)) {
    return { status: 'incomparable', reason: 'not-finite', message: '저장값이나 계산값을 유한한 수로 나타낼 수 없어 대조하지 않았습니다.' };
  }
  for (let index = 0; index < stored.values.length; index += 1) {
    if (!close(stored.values[index], ours[index])) {
      const where = storedShape === null ? '' : `${index + 1}번째 원소 `;
      return {
        status: 'mismatch',
        reason: 'value',
        index,
        basis,
        message: `${where}값이 다릅니다(${basis} 기준 원본 ${stored.values[index]}, 계산 ${ours[index]}).`,
      };
    }
  }
  return { status: 'match', reason: 'equal', message: '원본 결과와 같습니다.', basis };
}
