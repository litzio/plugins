const entities = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: "\u00a0" };

// Decode once, without parsing markup or treating the result as HTML.
function plain(value) {
  if (typeof value !== "string") return "";
  return value.replace(/&(amp|quot|apos|lt|gt|nbsp|#\d+|#[xX][\da-fA-F]+);/g, (match, key) => {
    if (key in entities) return entities[key];
    const n = Number(key.slice(1).replace(/^x/i, "0x"));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : match;
  });
}

function collection(value) {
  const rows = Array.isArray(value) ? value : value?.results ?? value?.value;
  return Array.isArray(rows) ? rows : null;
}

export function comment(row, fallback = "") {
  const mentions = collection(row?.mentions);
  const text = plain(row?.text).replace(/@mention\{(\d+)\}/g, (token, i) => {
    const person = mentions?.[Number(i)];
    const name = plain(person?.name || person?.title || person?.displayName);
    return name ? "@" + name : token;
  });
  const created = typeof row?.createdDate === "string" ? Date.parse(row.createdDate) : NaN;
  return {
    id: typeof row?.id === "string" || Number.isInteger(row?.id) ? String(row.id) : "",
    author: plain(row?.author?.name || row?.author?.title),
    created: Number.isFinite(created) ? created : null,
    text: text || fallback,
  };
}

export function commentRows(data) {
  return collection(data)?.filter(Boolean).map(row => {
    const replies = (collection(row.replies) || []).filter(Boolean).map(reply => comment(reply));
    const missingReplies = Number.isSafeInteger(row.replyCount) && row.replyCount > replies.length
      ? row.replyCount - replies.length : 0;
    return { ...comment(row), replies, missingReplies };
  }) ?? null;
}

export function mergeComments(previous, page) {
  const known = new Set(previous.map(row => row.id).filter(Boolean));
  return previous.concat(page.filter(row => !known.has(row.id)))
    .sort((a,b) => (b.created ?? -Infinity) - (a.created ?? -Infinity));
}
