// Probe the public authoring contract of the SDK supplied by this Host.
export function supportsSourceEndnotes(schema) {
  const result = schema.safeParse({
    endnoteNumbering: "label",
    inputs: [{ key: "probe", blocks: [{ kind: "paragraph", text: "probe" }] }],
  });
  return result.success && result.data.endnoteNumbering === "label";
}

export function supportsFootnoteEdits(sdk) {
  return typeof sdk.insertFootnote === "function" && typeof sdk.removeFootnote === "function";
}

export function withSourceEndnotes(authoring, supported) {
  if (!supported || !authoring.inputs.some(input => input.blocks.some(block => block.kind === "footnote")))
    return authoring;
  return { ...authoring, endnoteNumbering: "label" };
}
