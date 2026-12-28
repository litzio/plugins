import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { frames } from './blf.mjs';
import { parseDbc } from './dbc.mjs';
import { readText, TextLogError } from './text.mjs';

export async function convert(context, { id, path, definition }) {
  const bytes = await readFile(definition);
  const text = bytes.toString('utf8');
  const { messages, groups, skippedMessages, skippedSignals } = parseDbc(text.includes('\uFFFD') ? bytes.toString('latin1') : text);
  const skipped = {};
  function skip(reason) { skipped[reason] = (skipped[reason] ?? 0) + 1; }
  const log = ['.csv', '.txt', '.log'].includes(extname(path).toLowerCase())
    ? await readText(path, messages, groups, skip) : undefined;
  let first = true;
  let channel;
  for (const m of messages.values()) {
    if (m.group === undefined) continue;
    m.rows = [];
    m.last = -Infinity;
    // Bound pending rows across all groups, including infrequent messages.
    m.limit = Math.min(log ? 8192 : 65536, Math.floor(1048576 / m.fields.length),
      Math.max(1, Math.floor(1000000 / groups.length / (1 + m.fields.length))));
  }
  async function flush(m) {
    await context.appendTimeseries(id, { ...(first ? { groups } : {}), group: m.group, rows: m.rows });
    first = false;
    m.rows = [];
  }
  let total = 0;
  let matched = 0;
  let decoded = false;
  let last;
  let start;
  for await (const frame of log?.frames ?? frames(path, skip)) {
    total++;
    if (log?.group) {
      if (last?.index !== frame.index) {
        start = frame.time;
        log.group.rows.push(log.row(frame));
        if (log.group.rows.length >= log.group.limit) await flush(log.group);
      }
      last = frame;
    }
    const m = messages.get(frame.id);
    if (!m) { skip('미등록'); continue; }
    matched++;
    if (m.mux) { skip('멀티플렉스'); continue; }
    if (!m.rows || frame.length < m.length) { skip('길이·신호 오류'); continue; }
    channel ??= frame.channel;
    if (channel !== frame.channel) { skip('다른 채널'); continue; }
    if (frame.time <= m.last) { skip('중복·역행 시각'); continue; }
    const row = [frame.time];
    for (const field of m.fields) {
      const value = field.read(frame.data, frame.offset);
      row.push(Number.isFinite(value) ? value : null);
    }
    m.last = frame.time;
    decoded = true;
    m.rows.push(row);
    if (m.rows.length >= m.limit || (first && m.rows.length >= 128)) await flush(m);
  }
  for (const m of messages.values()) if (m.rows?.length) await flush(m);
  if (last && last.time > start) log.group.rows.push(log.row(last));
  if (!first && log?.group?.rows.length) await flush(log.group);
  const count = n => log ? n.toLocaleString('ko-KR') : String(n);
  const parts = Object.entries(skipped).map(([key, n]) => key + ' ' + count(n) + '건');
  if (skippedSignals || skippedMessages) {
    parts.push('정의에서 읽지 못한 신호 ' + count(skippedSignals) + '개');
    if (skippedMessages) parts.push('메시지 ' + count(skippedMessages) + '개');
  }
  const summary = parts.join(', ');
  if (log) {
    const warnings = [summary && '건너뜀: ' + summary, log.empty, log.aliases].filter(Boolean);
    const sentences = [log.summary(total, matched), ...warnings];
    await context.notify({
      id, severity: warnings.length ? 'warning' : 'info',
      message: basename(path) + ' ' + sentences.join('. ') + '.',
    });
  } else if (summary) {
    await context.notify({ id, severity: 'warning', message: basename(path) + ' 건너뜀 — ' + summary });
  }
  if (!decoded) throw Object.assign(new Error('empty'), { summary });
}

function failureMessage(error) {
  if (error instanceof TextLogError) return error.message;
  if (error.message === 'BLF') return 'BLF 컨테이너를 읽을 수 없습니다.';
  if (error.message === 'DBC') return '정의 파일에서 읽을 수 있는 메시지가 없습니다.';
  if (error.message === 'empty') return error.summary
    ? '모든 프레임을 건너뛰었습니다(' + error.summary + ').'
    : '로그에 읽을 수 있는 프레임이 없습니다.';
  return 'CAN 로그를 변환할 수 없습니다.';
}

export function activate(context) {
  const jobs = new Map();
  const expiry = new Set();
  function finish(id, state, message) {
    if (!jobs.has(id)) return;
    const result = { id, state, message };
    jobs.set(id, result);
    const timer = setTimeout(() => {
      jobs.delete(id);
      expiry.delete(timer);
    }, 300000).unref();
    expiry.add(timer);
  }
  return {
    operations: {
      read(input) {
        const { id } = input;
        if (jobs.has(id)) throw new Error('이미 등록된 변환입니다.');
        jobs.set(id, { id, state: 'running', message: 'CAN 로그를 읽고 있습니다.' });
        setImmediate(() => convert(context, input).then(
          () => finish(id, 'succeeded', 'CAN 로그를 읽었습니다.'),
          async error => {
            const message = failureMessage(error);
            if (error instanceof TextLogError) {
              try { await context.notify({ id, severity: 'error', message: basename(input.path) + ' — ' + message }); }
              catch { /* Keep the original reason in the job status. */ }
            }
            finish(id, 'failed', message);
          }));
        return { id };
      },
      poll({ id }) {
        return jobs.get(id) ?? { id, state: 'not_found', message: '변환 기록이 없습니다.' };
      },
    },
    status() { return { available: true, message: 'CAN 로그 읽기 준비 완료' }; },
    dispose() {
      for (const timer of expiry) clearTimeout(timer);
      expiry.clear();
      jobs.clear();
    },
  };
}
