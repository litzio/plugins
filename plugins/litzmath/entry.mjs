// 계산식 줄의 입력을 돕는 글자 처리. 화면과 검사가 함께 쓰며 React에 기대지 않는다.

import { isWritten, present, resultText } from './calc/evaluate.mjs';
import { NAME_PATTERN, parseLine, parseUnitText } from './calc/parse.mjs';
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

// ── 처음 쓰는 사람이 흔히 하는 실수: 뜻이 하나로 읽히면 고친 꼴을 권한다.
const KEYS = Object.fromEntries([...'ㅂqㅈwㄷeㄱrㅅtㅛyㅕuㅑiㅐoㅔpㅁaㄴsㅇdㄹfㅎgㅗhㅓjㅏkㅣlㅋzㅌxㅊcㅍvㅠbㅜnㅡmㅃQㅉWㄸEㄲRㅆTㅒOㅖP'.matchAll(/(.)([A-Za-z])/gu)].map(([, jamo, key]) => [jamo, key]));
const KOREAN_UNITS = {
  킬로미터: 'km', 센티미터: 'cm', 밀리미터: 'mm', 미터: 'm', 밀리초: 'ms', 초: 's', 분: 'min', 시간: 'h', 킬로그램: 'kg', 그램: 'g', 톤: 't', 리터: 'L',
  밀리볼트: 'mV', 킬로볼트: 'kV', 볼트: 'V', 밀리암페어: 'mA', 암페어: 'A', 킬로옴: 'kΩ', 옴: 'Ω', 킬로와트: 'kW', 와트: 'W', 뉴턴: 'N', 파스칼: 'Pa', 줄: 'J', 헤르츠: 'Hz', 퍼센트: '%', 프로: '%',
};
const KOREAN_UNIT = new RegExp(`(\\d\\s*)(${Object.keys(KOREAN_UNITS).join('|')})(?![\\p{L}\\d])`, 'gu');
const readable = (text) => parseLine(asDefinition(text)).kind !== 'error';
// 한글 상태로 친 단위는 대소문자를 알 수 없다. 아는 단위에서 찾는다.
const unitCase = (typed) => [...TYPED_UNITS, ...UNIT_CHOICES].find((unit) => unit === typed) ?? [...TYPED_UNITS, ...UNIT_CHOICES].find((unit) => unit.toLowerCase() === typed.toLowerCase()) ?? typed;

// 결과: { why, lines: [고친 줄…] } 또는 null
export function repair(text) {
  // ‘ㅑㄹ(…)’처럼 한글 상태로 친 함수는 함수 부르기로 읽히므로 따로 본다.
  if (!text.trim() || (readable(text) && !/[ㄱ-ㅣ]\s*\(/u.test(text))) return null;
  const parts = text.split(/\s*[,;]\s*(?=\p{L}[^,;=()]*=)/u);
  if (parts.length > 1 && parts.every(readable)) return { why: '한 줄에 하나씩 씁니다.', lines: parts.map((part) => part.trim()) };
  let next = text;
  let why = null;
  const latin = next.replace(/(\d\s*)?([ㄱ-ㅣ]+(?:[*/^]?[ㄱ-ㅣ\d]+)*)/gu, (_, digits = '', word) => {
    const typed = [...word].map((letter) => KEYS[letter] ?? letter).join('');
    return digits + (digits ? unitCase(typed) : typed);
  });
  if (latin !== next) [next, why] = [latin, '한글 상태로 친 글자가 있습니다. 한/영 키를 누르고 칩니다.'];
  const units = next.replace(KOREAN_UNIT, (_, digits, unit) => digits + KOREAN_UNITS[unit]);
  if (units !== next) [next, why] = [units, why ?? '단위는 기호로 씁니다.'];
  if (!readable(next)) {
    const [, name, value] = new RegExp(`^\\s*(${NAME_PATTERN.source.slice(1)})\\s*(?:[:：]\\s*|\\s)(?=[-+\\d.])(.+)$`, 'su').exec(next) ?? [];
    if (name) [next, why] = [`${name} = ${value.trim()}`, why ?? '이름과 값 사이에 =를 씁니다.'];
  }
  if (!readable(next)) {
    // 벡터: 대괄호를 빠뜨렸거나, 대괄호 안의 수를 띄어쓰기로만 나누었다.
    const [, name, value] = /^([^=]*?):?=\s*([^=]+)$/su.exec(next) ?? [];
    const inner = /^\s*\[([^,[\]]+)\]\s*$/su.exec(value ?? '')?.[1].trim().split(/\s+/u);
    const list = inner?.length > 1 && inner.every((item) => /^[-+]?[\d.]+$/u.test(item)) ? inner.join(', ')
      : value?.includes(',') && !/[[\]"]/u.test(value) ? value.trim() : null;
    if (list) [next, why] = [`${name.trim()} = [${list}]`, why ?? '값 여러 개는 [ ] 안에 쉼표로 나누어 씁니다.'];
  }
  return why && readable(next) ? { why, lines: [next.trim()] } : null;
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

// 끌어서 고칠 때 한 칸의 자리(10의 거듭제곱): 쓰여 있는 자릿수를 따르되 값의 1/100보다 잘게 나누지 않는다.
function scrubPlace(whole, fraction) {
  const digits = whole.replace(/^0+/u, '');
  const lead = fraction.search(/[1-9]/u);
  const top = digits ? digits.length - 1 : lead >= 0 ? -lead - 1 : 1; // 가장 큰 자리. 0이면 1씩 바꾼다
  return fraction ? Math.min(-fraction.length, top - 1) : top - 1;
}

// 쓴 수에서 칸 수만큼 더하고 뺀 글자. 원래 값을 반올림하지 않고, 0칸이면 쓴 글자 그대로다.
export function scrubbed(raw, steps) {
  const [, sign, whole, fraction = '', exponent = ''] = /^(-?)(\d*)(?:\.(\d*))?([eE][-+]?\d+)?$/u.exec(raw) ?? [];
  if (!steps || whole === undefined || !(whole || fraction)) return raw;
  const place = scrubPlace(whole, fraction);
  const decimals = Math.max(fraction.length, -place, 0);
  const from = BigInt(`${sign}${whole || '0'}${fraction.padEnd(decimals, '0')}`);
  const step = 10n ** BigInt(place + decimals);
  let next = from + BigInt(steps) * step;
  if (from > 0n && next <= 0n) next = from % step || step; // 양수는 0 아래로 내려가지 않는다
  const text = String(next < 0n ? -next : next).padStart(decimals + 1, '0');
  const at = text.length - decimals;
  return `${next < 0n ? '-' : ''}${text.slice(0, at)}${decimals ? `.${text.slice(at)}` : ''}${exponent}`;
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
  { name: 'if', insert: 'if(', after: ', "OK", "NOK")', hint: '조건, OK, NOK' },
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
  if (!items.length || (items.length === 1 && items[0].insert === word)) return null; // if → if( )처럼 이름이 같아도 채울 것이 있으면 보인다
  return { from, items };
}

// ‘/’로 여는 넣기 목록
export const BLOCK_CHOICES = [
  { id: 'calc', kind: 'calc', label: '계산식', hint: '거리 = 120 m', text: '', keys: '계산식 수식 calc' },
  { id: 'judge', kind: 'calc', label: '판정', hint: '기준과 견주어 OK·NOK', text: '판정 := if(값 <= 기준, "OK", "NOK")', select: [9, 10], keys: '판정 조건 if' },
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

// 판정으로 아는 글자. 띄어쓰기와 대소문자만 빼고 똑같아야 한다. 낱말이 섞여 있다고 통과로 짐작하지 않는다(‘미충족’, ‘통과 보류’).
const words = (text) => new Set(text.split(/\s+/u).filter(Boolean));
const GOOD = words(`
  적합 합격 통과 만족 충족 충분 정상 양호 안전 가능 이내 기준이내 허용이내 기준만족 기준충족 조건만족 조건충족
  ok okay pass passed yes good satisfied`);
const BAD = words(`
  부적합 비적합 불합격 탈락 미통과 불통과 불만족 미충족 불충족 불충분 불안전 비정상 불량 불가 불가능 위험 위반 이탈 실패 부족
  초과 기준초과 허용초과 한계초과 미달 기준미달 기준이탈 기준위반
  적합하지않음 만족하지않음 충족하지않음 충분하지않음 안전하지않음 만족못함 충족못함 통과못함 기준이내아님 이내아님 정상아님 적합아님
  nok notok ng n.g n.g. nogood fail failed no notgood notpassed notsatisfied unsatisfied exceeded`);
// ‘안전율 부족’, ‘용량 초과’처럼 벗어남으로 끝나는 말. 잘못 읽어도 통과로 보이지는 않는 쪽이라 끝만 본다.
const BAD_END = /(?:부족|불가|초과|미달)$/u;

// 판정으로 읽히는 결과의 빛깔: 'ok' | 'bad' | null(처음 보는 글자)
export function verdictTone(shown) {
  if (!shown) return null;
  if ('bool' in shown) return shown.bool ? 'ok' : 'bad';
  if (typeof shown.text !== 'string') return null;
  const text = shown.text.normalize('NFC').replace(/\s+/gu, '').toLowerCase();
  return BAD.has(text) || BAD_END.test(text) ? 'bad' : GOOD.has(text) ? 'ok' : null;
}

// 보이는 값 하나에 든 글자와 참·거짓. 벡터는 원소마다 지난다.
const judgements = (shown) => (!shown ? [] : shown.items ? shown.items.flatMap(judgements) : 'text' in shown || 'bool' in shown ? [shown] : []);

// 결과 하나(계산식 줄 또는 계산 표)가 계산으로 낸 글자와 참·거짓을 빠짐없이 모은다: 단일 값, 벡터의 원소, 표의 수식 열, 값 열의 칸 수식.
// 적어 넣은 글자(재질, 품번)는 판정이 아니라 빼되, 벗어남으로 아는 글자는 적은 것이라도 둔다. 옆의 통과만 보고 모두 통과라고 하지 않게 한다.
export function computedJudgements(result) {
  const parts = result?.status === 'table'
    ? result.columns.flatMap((column) => column.cells.map((cell) => ({ shown: cell?.shown, written: column.formula === null && !cell?.formula })))
    : result?.status === 'ok' ? [{ shown: result.shown ?? result.implied, written: isWritten(result.parsed.expr) }] : [];
  return parts.flatMap(({ shown, written }) => judgements(shown).filter((item) => !written || verdictTone(item) === 'bad'));
}

// 모은 판정을 한 마디로: 벗어남이 하나라도 있으면 그 수, 전부 통과로 아는 글자면 모두 통과. 없거나 모르는 글자가 섞이면 null이다.
export function overallVerdict(list) {
  const tones = list.map(verdictTone);
  const bad = tones.filter((tone) => tone === 'bad').length;
  if (bad) return { tone: 'bad', text: `벗어남 ${bad}` };
  return tones.length && tones.every((tone) => tone === 'ok') ? { tone: 'ok', text: '모두 통과' } : null;
}
