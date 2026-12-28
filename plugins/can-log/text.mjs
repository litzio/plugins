import { createReadStream } from 'node:fs';

export class TextLogError extends Error {}

const byte = /^[\da-f]{2}$/i;
const packed = /^(?:[\da-f]{2}){1,64}$/i;
const separated = /^[\da-f]{2}(?:(?:-| +)[\da-f]{2}){1,63}$/i;
const number = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;

// Decode across chunks. Never retain an unbounded line from a non-log file.
async function* lines(path) {
  let tail = '';
  for await (const chunk of createReadStream(path, { encoding: 'utf8' })) {
    const parts = (tail + chunk).split('\n');
    tail = parts.pop();
    if (tail.length > 65536) throw new TextLogError('ID·데이터 열을 찾기에는 한 줄이 너무 깁니다.');
    for (const part of parts) {
      const line = part.trim();
      if (line) yield line;
    }
  }
  if (tail.trim()) yield tail.trim();
}

function section(line) {
  const mark = line[0];
  if (!'=-*#'.includes(mark) || !line.startsWith(mark.repeat(3)) || !line.endsWith(mark.repeat(3))) return;
  let start = 3, end = line.length - 3;
  while (line[start] === mark) start++;
  while (line[end - 1] === mark) end--;
  const name = line.slice(start, end).trim();
  // A retained substring could otherwise keep a whole input chunk alive.
  if (/[\p{L}\p{N}]/u.test(name)) return Buffer.from(name).toString();
}

function split(line, delimiter) {
  return line.split(delimiter, 257).map(cell => cell.trim());
}

function canId(cell, base) {
  if (base === 16 ? !/^(?:0x)?[\da-f]{1,8}$/i.test(cell) : !/^\d{1,9}$/.test(cell)) return;
  const n = parseInt(cell, base);
  if (n > 0x1fffffff) return;
  return n > 2047 || (base === 16 && cell.replace(/^0x/i, '').length > 4) ? n + 0x80000000 : n;
}

// Count a run of byte columns as one field, so columns after a variable FD
// payload still have stable indices. Never take a matching prefix of a run.
function payload(cells, at, suffix) {
  const cell = cells[at];
  if (!cell) return;
  if (byte.test(cell)) {
    let end = at + 1;
    if (suffix === undefined) {
      while (byte.test(cells[end])) end++;
    } else {
      end = cells.length - suffix;
      if (end <= at) return;
      for (let i = at + 1; i < end; i++) if (!byte.test(cells[i])) return;
    }
    if (end - at <= 64) return { hex: cells.slice(at, end).join(''), end };
  } else if (packed.test(cell)) return { hex: cell, end: at + 1 };
  else if (separated.test(cell)) return { hex: cell.replace(/[- ]/g, ''), end: at + 1 };
}

function candidates(cells, messages, scores, delimiter) {
  let hit = false;
  for (let i = 0; i < cells.length; i++) {
    for (const base of [16, 10]) {
      const m = messages.get(canId(cells[i], base));
      if (!m) continue;
      for (let data = 0; data < cells.length; data++) {
        if (data === i || (data && byte.test(cells[data - 1]) && byte.test(cells[data]) && data - 1 !== i)) continue;
        const value = payload(cells, data);
        if (!value || (i >= data && i < value.end) || value.hex.length !== 2 * m.length) continue;
        const id = i < data ? i : i - (value.end - data - 1);
        const suffix = value.end > data + 1 ? cells.length - value.end : undefined;
        const key = [delimiter, id, base, data, suffix].join(':');
        let pair = scores.get(key);
        if (!pair) {
          pair = { delimiter, id, base, data, suffix, hits: 0 };
          scores.set(key, pair);
        }
        pair.hits++;
        hit = true;
      }
    }
  }
  return hit;
}

function unpack(cells, { data, suffix }) {
  const value = payload(cells, data, suffix);
  if (!value) return;
  if (value.end > data + 1) cells.splice(data, value.end - data, value.hex);
  return value.hex;
}

function unitOf(header) {
  if (/(?:^|[^a-z])ms(?:$|[^a-z])|milliseconds?|밀리초/i.test(header)) return ['ms', 1000];
  if (/(?:^|[^a-z])[uµμ]s(?:$|[^a-z])|microseconds?|마이크로초/i.test(header)) return ['us', 1000000];
  return ['초', 1];
}

function counter(values) {
  return values.length > 1 && values.every((v, i) => Number.isInteger(v) && (!i || v === values[i - 1] + 1));
}

function chooseTime(rows, pair, header) {
  const choices = [];
  for (let col = 0; col < rows[0].length; col++) {
    if (col === pair.data || col === pair.id) continue;
    const values = rows.map(row => row[col]).filter(s => number.test(s)).map(Number);
    if (values.length < 2 || rows.length - values.length > Math.max(1, rows.length / 10)) continue;
    if (!values.every(Number.isFinite)) continue;
    if (values.some((v, i) => i && v < values[i - 1])) continue;
    const label = header?.[col] ?? '';
    const [unit, divisor] = unitOf(label);
    if (counter(values.slice(0, 1024)) && divisor === 1 && !/time|시각|초/i.test(label)) continue;
    choices.push({ time: col, unit, divisor, count: new Set(values).size });
  }
  choices.sort((a, b) => b.count - a.count);
  if (!choices.length || choices[0].count === choices[1]?.count)
    throw new TextLogError('줄어들지 않는 시각 열을 하나로 정할 수 없습니다.');
  return choices[0];
}

function isHeader(cells) {
  return cells.some(s => /^(?:(?:(?:can[ _-]?)?id|data|payload|time(?:stamp)?|elapsed)(?:\b|_)|시각|시간|데이터|바이트)/i.test(s)) &&
    !cells.some(s => /^0x[\da-f]+$/i.test(s) || number.test(s));
}

// Check syntax on unknown traffic too. A few integer timestamps or line
// numbers can hit DBC IDs by chance. Allow one bad field even in a small log.
function evidence(pair, sample, messages, names) {
  const rows = [];
  const nameCols = new Set();
  const ids = [];
  let invalid = 0;
  let explicit = false;
  let strongData = false;
  let conflict = false;
  let extra;
  for (const line of sample) {
    const cells = split(line, pair.delimiter);
    const width = cells.length;
    const hex = unpack(cells, pair);
    if (!hex) continue;
    const id = canId(cells[pair.id], pair.base);
    if (id === undefined) { invalid++; continue; }
    const m = messages.get(id);
    if (m && hex.length !== m.length * 2) continue;
    extra ??= width - cells.length;
    cells.forEach((s, i) => {
      if (!names.has(s)) return;
      if (s !== m?.name) conflict = true;
      else nameCols.add(i);
    });
    if (m) {
      explicit ||= /^0x/i.test(cells[pair.id]);
      strongData ||= hex.length >= 8 || /[a-f -]/i.test(cells[pair.data]) || width > cells.length;
    }
    ids.push(id);
    rows.push(cells);
  }
  if (invalid > Math.max(1, (invalid + rows.length) / 10)) return;
  if (!explicit && !nameCols.size && ids.length >= 3 && counter(ids.slice(0, 1024))) return;
  if (!rows.length) return;
  return { ...pair, rows, ids, nameCols, explicit, strongData, conflict, extra };
}

async function detect(path, messages) {
  const scores = new Map();
  const sample = [];
  const headers = new Map();
  let hits = 0;
  for await (const line of lines(path)) {
    if (section(line)) continue;
    const delimiter = line.includes(',') ? ',' : line.includes(';') ? ';' : line.includes('\t') ? '\t' : / +/;
    const cells = split(line, delimiter);
    if (cells.length < 3 || cells.length > 256) continue;
    if (isHeader(cells)) { headers.set(String(delimiter), cells); continue; }
    const hit = candidates(cells, messages, scores, delimiter);
    if (sample.length < 1024 || hit) sample.push(Buffer.from(line).toString());
    if (hit) hits++;
    if (hits >= 1024) break;
  }
  const ranked = [...scores.values()].sort((a, b) => b.hits - a.hits);
  if (!ranked.length) throw new TextLogError('DBC와 ID·데이터 길이가 맞는 프레임이 없습니다.');
  const names = new Set([...messages.values()].map(m => m.name));
  const best = [];
  for (const pair of ranked) {
    if (best.length && pair.hits < best[0].hits) break;
    const candidate = evidence(pair, sample, messages, names);
    if (candidate) best.push(candidate);
  }
  const options = best.filter(p => !p.conflict);
  if (best.length && !options.length) throw new TextLogError('ID와 DBC 메시지 이름이 일치하지 않습니다.');
  const top = options[0];
  if (!top || top.hits < (top.explicit || top.nameCols.size ? 2 : 3) ||
      (!top.explicit && !top.nameCols.size && !top.strongData))
    throw new TextLogError('ID·데이터 열을 확인할 근거가 부족합니다.');
  // Two bases are equivalent only while they yield the same keys on every row.
  const { rows, ids, ...pair } = top;
  if (options.some(p => p.id !== pair.id || p.data !== pair.data || p.suffix !== pair.suffix ||
      String(p.delimiter) !== String(pair.delimiter) || p.ids.length !== ids.length || p.ids.some((id, i) => id !== ids[i])))
    throw new TextLogError('DBC와 맞는 ID·데이터 열이나 ID 진법을 하나로 정할 수 없습니다.');
  const header = headers.get(String(pair.delimiter));
  if (header && header.length > rows[0].length) header.splice(pair.data + 1, header.length - rows[0].length);
  const clock = chooseTime(rows, pair, header);
  return { ...pair, ...clock, names, tied: options.length > 1 };
}

async function* frames(path, messages, format, skip, sections) {
  const { delimiter, time, divisor, base, nameCols, names } = format;
  let index = 0;
  let name;
  let pending = false;
  let last = -Infinity;
  for await (const line of lines(path)) {
    const title = section(line);
    if (title) {
      if (pending) sections?.empty(name);
      name = title;
      pending = true;
      index++;
      continue;
    }
    const cells = split(line, delimiter);
    if (isHeader(cells)) continue;
    const hex = unpack(cells, format);
    const key = cells[format.id];
    const id = canId(key, base);
    if (!hex || cells.length > 256) { skip('데이터 형식'); continue; }
    if (id === undefined) { skip('ID 형식'); continue; }
    if (format.tied && canId(key, 10) !== id)
      throw new TextLogError('ID 진법을 하나로 정할 수 없습니다.');
    const m = messages.get(id);
    if (cells.some((s, i) => (names.has(s) || (m && s && nameCols.has(i))) && s !== m?.name))
      throw new TextLogError('ID와 DBC 메시지 이름이 일치하지 않습니다.');
    const length = hex.length / 2;
    if (m && length !== m.length) { skip('데이터 길이'); continue; }
    const seconds = Number(cells[time]) / divisor;
    if (!number.test(cells[time]) || !Number.isFinite(seconds)) { skip('시각 형식'); continue; }
    if (seconds < last) { skip('역행 시각'); continue; }
    if (pending && seconds === last) throw new TextLogError('시험 구간의 시작 시각을 구분할 수 없습니다.');
    last = seconds;
    // During discovery only the first frame of each section is needed.
    if (sections && !pending) continue;
    pending = false;
    yield { id, channel: 1, length, time: seconds, data: Buffer.from(hex, 'hex'), offset: 0, index, name };
  }
  if (pending) sections?.empty(name);
  if (sections) sections.count = index;
}

export async function readText(path, messages, groups, skip) {
  const format = await detect(path, messages);
  const emptyNames = [];
  let emptyCount = 0;
  const sections = {
    names: new Set(),
    empty(name) {
      if (++emptyCount <= 3) emptyNames.push(name);
    },
  };
  // Check the entire log before publishing the schema, without retaining frames.
  for await (const { name } of frames(path, messages, format, () => {}, sections)) sections.names.add(name);
  let group;
  if (sections.count) {
    const used = new Set(groups.flatMap(g => g.signals.map(s => s.name)));
    function signal(label, kind) {
      const prefix = '시험 구간.' + label;
      let name = prefix;
      for (let n = 2; used.has(name); n++) name = prefix + ' (' + n + ')';
      used.add(name);
      return { name, kind, unit: '' };
    }
    const signals = [signal('구간 번호', 'step'), ...Array.from(sections.names, name => signal(name, 'digital'))];
    group = { group: groups.length, rows: [], limit: Math.max(1, Math.min(65536, Math.floor(1048576 / signals.length))) };
    groups.push({ name: '시험 구간', axis: { kind: 'explicit', name: 't' }, signals });
  }
  return {
    frames: frames(path, messages, format, skip),
    group,
    row({ time, index, name }) {
      return [time, index, ...Array.from(sections.names, label => Number(label === name))];
    },
    empty: emptyCount ? '프레임 없는 시험 ' + emptyNames.join(', ') +
      (emptyCount > 3 ? ' 외 ' + (emptyCount - 3) + '개' : '') : '',
    summary(total, matched) {
      const { id, data, time, unit, base } = format;
      const column = i => i + 1 + (i > data ? format.extra : 0);
      return 'ID ' + column(id) + '열(' + base + '진수), 데이터 ' + (data + 1) + '열, 시각 ' +
        column(time) + '열(' + unit + ')로 읽음, 프레임 ' + total.toLocaleString('ko-KR') +
        '개 중 DBC와 맞은 것 ' + matched.toLocaleString('ko-KR') + '개';
    },
  };
}
