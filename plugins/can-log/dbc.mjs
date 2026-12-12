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

export function parseDbc(text) {
  const messages = new Map();
  const types = new Map();
  let message;
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (/^BO_\s/.test(line)) {
      const match = /^BO_\s+(\d+)\s+(\w+)\s*:\s*(\d+)\b/.exec(line);
      check(match);
      const [, id, name, length] = match;
      message = undefined;
      if (+id > 2047) continue;
      check(!messages.has(+id));
      message = { id: +id, name, length: +length, fields: [] };
      messages.set(+id, message);
    } else if (message && /^SG_\s/.test(line)) {
      const match = /^SG_\s+(\w+)\s*(M|m\d+M?)?\s*:\s*(\d+)\|(\d+)@([01])([+-])\s*\(\s*([^,]+),([^)]+)\)\s*\[[^\]]*\]\s*"([^"]*)"/.exec(line);
      check(match);
      const [, name, mux, start, width, order, sign, factor, bias, unit] = match;
      if (mux) message.mux = true;
      message.fields.push({ name, start: +start, width: +width, intel: order === '1',
        signed: sign === '-', factor: Number(factor), bias: Number(bias), unit });
    } else if (/^SIG_VALTYPE_\s/.test(line)) {
      const match = /^SIG_VALTYPE_\s+(\d+)\s+(\w+)\s*:\s*(\d+)\s*;/.exec(line);
      check(match);
      types.set(match[1] + '.' + match[2], +match[3]);
    }
  }
  const groups = [];
  const names = new Set();
  for (const m of messages.values()) {
    if (m.mux || m.length > 8 || !m.fields.length) continue;
    const signals = m.fields.map(field => {
      const name = m.name + '.' + field.name;
      check(!names.has(name));
      names.add(name);
      field.type = types.get(m.id + '.' + field.name);
      field.read = decoder(field, m.length);
      return { name, kind: 'analog', unit: field.unit };
    });
    m.group = groups.length;
    groups.push({ name: m.name, axis: { kind: 'explicit', name: 't' }, signals });
  }
  return { messages, groups };
}
