function check(ok) {
  if (!ok) throw new Error('DBC');
}

// Precompute bit positions, least significant first. Motorola crosses bit 0 to
// bit 7 of the next byte, and its DBC start bit is the most significant one.
function decoder({ start, width, intel, signed, factor, bias, type }, length) {
  check(width >= 1 && width <= 64 && Number.isFinite(factor) && Number.isFinite(bias));
  check(!type || (type === 1 && width === 32) || (type === 2 && width === 64));
  const bits = [];
  let bit = start;
  for (let i = 0; i < width; i++) {
    check(bit >= 0 && bit < length * 8);
    bits.push(bit);
    bit += intel ? 1 : bit % 8 ? -1 : 15;
  }
  if (!intel) bits.reverse();
  const scratch = type ? Buffer.alloc(8) : null;
  return (data, offset) => {
    if (intel && width === 16 && start % 8 === 0) {
      const p = offset + start / 8;
      return (signed ? data.readInt16LE(p) : data.readUInt16LE(p)) * factor + bias;
    }
    let raw = 0;
    for (let i = width - 1; i >= 0; i--) {
      const pos = bits[i];
      const value = (data[offset + (pos >> 3)] >> (pos & 7)) & 1;
      if (type) {
        if (i % 8 === 7) scratch[i >> 3] = 0;
        scratch[i >> 3] |= value << (i & 7);
      } else {
        raw = raw * 2 + (signed && i === width - 1 ? -value : value);
      }
    }
    if (type) raw = type === 1 ? scratch.readFloatLE() : scratch.readDoubleLE();
    return raw * factor + bias;
  };
}

// Named values mark a state signal when the field is narrow, they cover every raw
// value, or an unscaled, unitless field names both 0 and 1. Wide measurements
// often name just an invalid or error code at the end of the range.
function signalKind({ width, signed, type, factor, bias, unit }, named) {
  if (type) return 'analog';
  if (width === 1) return 'digital';
  if (!named?.size) return 'analog';
  if (!unit.trim() && factor === 1 && bias === 0 && named.has(0) && named.has(1)) return 'step';
  const min = signed ? -(2 ** (width - 1)) : 0;
  const covered = [...named].filter(raw => raw >= min && raw < min + 2 ** width).length;
  return width <= 4 || covered === 2 ** width ? 'step' : 'analog';
}

export function parseDbc(text) {
  const messages = new Map();
  const types = new Map();
  const names = new Set();
  let skippedMessages = 0;
  let skippedSignals = 0;
  let independent = false;
  let message;
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (/^BO_\b/.test(line)) {
      message = undefined;
      const match = /^BO_\s+(\d+)\s+(\w+)\s*:\s*(\d+)(?:\s|$)/.exec(line);
      independent = match?.[2] === 'VECTOR__INDEPENDENT_SIG_MSG';
      if (independent) continue;
      if (!match) { skippedMessages++; continue; }
      const [, raw, name, length] = match;
      const id = +raw;
      if ((id > 2047 && (id < 0x80000000 || id > 0x9fffffff)) ||
          +length > 64 || messages.has(id) || names.has(name)) {
        skippedMessages++;
        continue;
      }
      names.add(name);
      message = { id, name, length: +length, fields: [] };
      messages.set(id, message);
    } else if (/^SG_\b/.test(line)) {
      if (independent) continue;
      const match = /^SG_\s+(\w+)\s*(M|m\d+M?)?\s*:\s*(\d+)\|(\d+)@([01])([+-])\s*\(\s*([^,]+),([^)]+)\)(.*)$/.exec(line);
      if (!message || !match) { skippedSignals++; continue; }
      const [, name, mux, start, width, order, sign, factor, bias, tail] = match;
      if (mux) message.mux = true;
      if (!factor.trim() || !bias.trim()) { skippedSignals++; continue; }
      const unit = /^\s*(?:\[[^\]]*\]\s*)?"([^"]*)"/.exec(tail)?.[1] ?? '';
      message.fields.push({ name, start: +start, width: +width, intel: order === '1',
        signed: sign === '-', factor: Number(factor), bias: Number(bias), unit });
    } else if (/^SIG_VALTYPE_\s/.test(line)) {
      const match = /^SIG_VALTYPE_\s+(\d+)\s+(\w+)\s*:\s*(\d+)\s*;/.exec(line);
      if (match) types.set(+match[1] + '.' + match[2], +match[3]);
    }
  }
  // VAL_ may span lines. An incomplete one is ignored without affecting the next.
  const named = new Map();
  for (const [, id, name, values] of text.matchAll(/^[ \t]*VAL_\s+(\d+)\s+(\w+)((?:\s+-?\d+\s+"[^"]*")*)\s*;/gm)) {
    named.set(+id + '.' + name, new Set(Array.from(values.matchAll(/(-?\d+)\s+"[^"]*"/g), match => +match[1])));
  }
  const groups = [];
  for (const m of messages.values()) {
    if (m.mux) continue;
    const seen = new Set();
    m.fields = m.fields.filter(field => {
      if (seen.has(field.name)) { skippedSignals++; return false; }
      field.type = types.get(m.id + '.' + field.name);
      try { field.read = decoder(field, m.length); }
      catch { skippedSignals++; return false; }
      seen.add(field.name);
      return true;
    });
    if (!m.fields.length) { skippedMessages++; continue; }
    const signals = m.fields.map(field => ({
      name: m.name + '.' + field.name, kind: signalKind(field, named.get(m.id + '.' + field.name)), unit: field.unit,
    }));
    m.group = groups.length;
    groups.push({ name: m.name, axis: { kind: 'explicit', name: 't' }, signals });
  }
  check(groups.length);
  return { messages, groups, skippedMessages, skippedSignals };
}
