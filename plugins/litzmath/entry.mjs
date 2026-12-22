// 계산식 줄의 입력을 돕는 글자 처리. 화면과 검사가 함께 쓰며 React에 기대지 않는다.

import { present, resultText } from './calc/evaluate.mjs';
import { NAME_PATTERN, parseUnitText } from './calc/parse.mjs';
import { lookupUnit, sameDims, KELVIN, normalizeSymbols } from './calc/units.mjs';

const DEFINE = new RegExp(`^(\\s*${NAME_PATTERN.source.slice(1)}(?:\\([^()]*\\))?\\s*)=(?![=?])(\\s*[^\\s?=].*)$`, 'su');
// 줄 끝의 결과 자리(= 또는 = ? 단위). :=, <=, >=, ==, != 는 아니다.
const RESULT_TAIL = /\s*(?<![:<>=!])=(?!=)\s*(?:\?[^=]*)?$/u;

// ‘이름 = 식’으로 친 줄은 정의다. 계산식의 정의 기호(:=)로 바꾼다.
export function asDefinition(text) {
  return text.replace(DEFINE, '$1:=$2');
}

// 정의를 치는 그대로(‘이름 = 식’) 보인다. 다시 읽어 같은 정의가 되지 않는 줄은 그대로 둔다.
export function asTyped(text) {
  const typed = text.replace(':=', '=');
  return asDefinition(typed) === text ? typed : text;
}

// 결과를 볼 단위를 바꾼다. unit이 비면 기본 단위로 둔다.
export function withResultUnit(text, unit) {
  const base = text.replace(RESULT_TAIL, '').trimEnd();
  return unit ? `${base} = ? ${unit}` : `${base} = ?`;
}

const UNIT_CHOICES = [
  'mm', 'cm', 'm', 'km', 'μm', 'in', 'mm^2', 'cm^2', 'm^2', 'mm^3', 'cm^3', 'L', 'm^3',
  'μs', 'ms', 's', 'min', 'h', 'm/s', 'km/h', 'mm/s', 'm/s^2', 'Hz', 'kHz', 'MHz',
  'g', 'kg', 't', 'N', 'kN', 'N*m', 'Pa', 'kPa', 'MPa', 'bar', 'psi', 'mJ', 'J', 'kJ', 'Wh', 'kWh', 'mW', 'W', 'kW',
  'μV', 'mV', 'V', 'kV', 'μA', 'mA', 'A', 'mΩ', 'Ω', 'kΩ', 'MΩ', 'pF', 'nF', 'μF', 'mF', 'nH', 'μH', 'mH', 'H', 'C', 'mAh', 'Ah',
  'Ω*m', 'Ω*mm^2/m', 'W/K', 'K/W', 'W/(m*K)', 'J/(kg*K)', 'kg/m^3', 'g/cm^3', 'kg/s', 'L/min', 'm^3/h', 'L/s', 'V/m', '1/K', 'ppm/K', 'A/mm^2',
  '%', 'ppm',
];
const TEMPERATURES = ['°C', 'K', '°F'];
const DIFFERENCES = ['K', 'Δ°C', 'Δ°F'];

const units = new Map();
function unitOf(text) {
  if (!units.has(text)) {
    let unit = null;
    try { unit = parseUnitText(text); } catch { /* 목록의 단위만 쓴다 */ }
    units.set(text, unit);
  }
  return units.get(text);
}

const sample = (value) => (value?.type === 'vec' ? value.items[0] : value);

// 값에 맞는 단위와 그 단위로 본 결과. 결과: [{ unit, text }]
export function unitChoices(value) {
  const first = sample(value);
  if (!first?.d) return [];
  const temperature = first.scale ? TEMPERATURES : sameDims(first.d, KELVIN) ? DIFFERENCES : null;
  const list = temperature ?? UNIT_CHOICES.filter((text) => unitOf(text)?.d && sameDims(unitOf(text).d, first.d));
  const choices = [];
  for (const text of list) {
    try {
      const unit = unitOf(text);
      if (unit) choices.push({ unit: text, text: resultText(present(value, unit)) });
    } catch { /* 나타낼 수 없는 단위는 보이지 않는다 */ }
  }
  return choices;
}

// 줄에서 바로 고칠 수 있는 수 하나의 자리: ‘이름 := 수 단위’. 결과: { start, end, raw } 또는 null
export function literalSpan(text, parsed) {
  if (parsed?.kind !== 'def' || parsed.show) return null;
  const node = parsed.expr.t === 'neg' ? parsed.expr.x : parsed.expr;
  const raw = node.t === 'num' ? node.raw : node.t === 'qty' ? node.num.raw : null;
  if (raw === null || /[eE]/u.test(raw)) return null;
  const from = text.indexOf(':=');
  const start = text.indexOf(raw, from < 0 ? text.indexOf('=') + 1 : from + 2);
  if (start < 0) return null;
  const sign = /[-−]\s*$/u.exec(text.slice(0, start));
  return { start: sign ? start - sign[0].length : start, end: start + raw.length, raw: `${sign ? '-' : ''}${raw}` };
}

// 끌어서 고칠 때 한 칸의 크기: 쓰여 있는 자릿수를 따르되 값의 1/100보다 잘게 나누지 않는다.
export function scrubStep(raw) {
  const decimals = /\.(\d+)$/u.exec(raw)?.[1].length ?? 0;
  const magnitude = Math.abs(Number(raw));
  const natural = magnitude > 0 ? 10 ** (Math.floor(Math.log10(magnitude)) - 1) : 1;
  return Math.max(10 ** -Math.max(decimals, natural < 1 ? Math.ceil(-Math.log10(natural)) : 0), decimals ? 0 : Math.min(natural, 10 ** Math.max(0, Math.floor(Math.log10(magnitude || 1)) - 1)));
}

export function scrubbed(raw, steps) {
  const step = scrubStep(raw);
  const decimals = Math.max(/\.(\d+)$/u.exec(raw)?.[1].length ?? 0, step < 1 ? Math.ceil(-Math.log10(step) - 1e-9) : 0);
  const next = Math.round(Number(raw) / step + steps) * step;
  const positive = Number(raw) > 0 ? Math.max(next, step) : next;
  return positive.toFixed(decimals);
}

const FUNCTIONS = [
  { name: 'sqrt', insert: 'sqrt(', after: ')', hint: '제곱근' },
  { name: 'ln', insert: 'ln(', after: ')', hint: '자연로그' },
  { name: 'abs', insert: 'abs(', after: ')', hint: '절댓값' },
  { name: 'min', insert: 'min(', after: ')', hint: '최소' },
  { name: 'max', insert: 'max(', after: ')', hint: '최대' },
  { name: 'sum', insert: 'sum(', after: ')', hint: '합' },
  { name: 'length', insert: 'length(', after: ')', hint: '원소 수' },
  { name: 'vec', insert: 'vec(', after: ')', hint: '원소별 계산' },
  { name: 'if', insert: 'if(', after: ', "적합", "초과")', hint: '조건에 따라 고르기' },
  { name: 'pi', insert: 'π', after: '', hint: '원주율 π' },
];
const TYPED_UNITS = ['m', 'mm', 'cm', 'km', 'μm', 's', 'ms', 'μs', 'min', 'h', 'kg', 'g', 'N', 'N*m', 'kN', 'Pa', 'kPa', 'MPa', 'bar', 'J', 'kJ', 'W', 'mW', 'kW', 'V', 'mV', 'kV', 'A', 'mA', 'μA', 'Ω', 'mΩ', 'kΩ', 'MΩ',
  'F', 'μF', 'nF', 'pF', 'H', 'mH', 'μH', 'Hz', 'kHz', 'MHz', '°C', 'K', 'L', 'L/min', '%', 'ppm', 'm/s', 'km/h', 'm^2', 'mm^2', 'm^3', 'Wh', 'kWh', 'Ah'];
const UNIT_KEYS = { ohm: 'Ω', kohm: 'kΩ', mohm: 'mΩ', degc: '°C', c: '°C', um: 'μm', us: 'μs', ua: 'μA', uf: 'μF', uh: 'μH' };

// 그리스 글자는 영문 이름으로 쳐서 넣는다. 첫 글자가 대문자면 대문자다.
const GREEK = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', lambda: 'λ', mu: 'μ', nu: 'ν',
  rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};
const LATIN = new Map(Object.entries(GREEK).map(([latin, letter]) => [letter, latin]));
const romanized = (name) => [...name].map((letter) => LATIN.get(letter) ?? letter).join('');

// 커서 앞에 치고 있는 낱말에 맞는 이름·함수·단위. variables: [{ name, hint }] 위에서 정의한 것
// 결과: { from, items: [{ kind, label, insert, after?, hint }] } 또는 null
export function suggestions(text, caret, variables) {
  const before = text.slice(0, caret);
  if (/^[^"“]*["“][^"”]*$/u.test(before)) return null;
  const word = /[\p{L}°%][\p{L}\p{Nd}_.°]*$/u.exec(before)?.[0];
  if (!word) return null;
  const from = caret - word.length;
  const lead = before.slice(0, from);
  const greek = word.length < 2 ? [] : Object.entries(GREEK).filter(([latin]) => latin.startsWith(word))
    .map(([latin, letter]) => ({ kind: 'letter', label: letter, insert: letter, hint: latin }));
  // 줄 맨 앞의 이름은 새로 짓는 이름일 수 있어 그리스 글자만 권한다.
  if (!lead.trim()) return greek.length ? { from, items: greek.slice(0, 7) } : null;
  const lower = normalizeSymbols(word).toLowerCase();
  const starts = (name) => name.toLowerCase().startsWith(lower);
  const unitPlace = /(?:\d|\?|[\p{L}Ω%]\s*[*/])\s*$/u.test(lead) && (/\d\s*$/u.test(lead) || /\?/u.test(lead));
  const list = [];
  if (unitPlace) {
    const alias = Object.entries(UNIT_KEYS).filter(([key]) => key.startsWith(lower)).map(([, unit]) => unit);
    for (const unit of new Set([...TYPED_UNITS.filter(starts), ...alias])) if (lookupUnit(unit) || /[*/^]/u.test(unit)) list.push({ kind: 'unit', label: unit, insert: unit, hint: '단위' });
    list.sort((a, b) => a.label.length - b.label.length);
  } else {
    for (const item of variables) if (starts(item.name) || starts(romanized(item.name))) list.push({ kind: 'name', label: item.name, insert: item.name, hint: item.hint });
    for (const item of FUNCTIONS) if (starts(item.name)) list.push({ kind: 'function', label: item.name === 'pi' ? 'π' : item.name, insert: item.insert, after: item.after, hint: item.hint });
    list.push(...greek);
  }
  const items = list.slice(0, 7);
  if (!items.length || (items.length === 1 && items[0].label === word)) return null;
  return { from, items };
}

// ‘/’로 여는 넣기 목록
export const BLOCK_CHOICES = [
  { id: 'calc', kind: 'calc', label: '계산식', hint: '거리 = 120 m', text: '', keys: '계산식 수식 calc' },
  { id: 'judge', kind: 'calc', label: '판정', hint: '기준과 견주어 적합·초과', text: '판정 := if(값 <= 기준, "적합", "초과")', select: [9, 10], keys: '판정 조건 if' },
  { id: 'function', kind: 'calc', label: '함수', hint: 'f(x) = …', text: 'f(x) := x', select: [8, 9], keys: '함수 function' },
  { id: 'table', kind: 'table', label: '계산 표', hint: '열마다 값이나 수식', keys: '계산표 계산 표 table' },
  { id: 'paragraph', kind: 'paragraph', label: '설명', hint: '본문 글', keys: '설명 글 문단 text' },
  { id: 'heading', kind: 'heading', label: '소제목', hint: '절을 나눕니다', keys: '소제목 제목 heading' },
];

export function blockChoices(text) {
  if (!text.startsWith('/')) return null;
  const query = text.slice(1).replace(/\s+/gu, '').toLowerCase(); // ‘/계산 표’처럼 보이는 이름대로 쳐도 찾는다
  const items = BLOCK_CHOICES.filter((item) => !query || item.keys.split(' ').some((key) => key.toLowerCase().startsWith(query)));
  return items.length ? items : null;
}

const BAD = /부적합|불합격|초과|미달|부족|위반|불만족|이탈|위험|불가|비정상|실패|^(?:ng|fail|failed|no)$/iu;
const GOOD = /적합|합격|통과|만족|이내|정상|양호|안전|가능|충족|충분|^(?:ok|pass|passed|yes)$/iu;

// 판정으로 읽히는 결과의 빛깔: 'ok' | 'bad' | null
export function verdictTone(shown) {
  if (!shown) return null;
  if ('bool' in shown) return shown.bool ? 'ok' : 'bad';
  if (typeof shown.text !== 'string') return null;
  const text = shown.text.trim();
  if (BAD.test(text)) return 'bad';
  return GOOD.test(text) ? 'ok' : null;
}
