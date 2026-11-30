import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withSourceEndnotes, supportsSourceEndnotes } from "../../shared/endnote-numbering.mjs";
import { authoring } from "../authoring.mjs";
import { extract } from "../extract.mjs";
import { convert } from "../rules.mjs";

test("SDK integration: plain PDF keeps the public sample's saved SHA-256 with source numbering available",
  { skip: !process.env.PDF_IMPORT_TEST_CLI_ARGS }, async t => {
    const { documentAuthoringSchema } = await import("@litzio/plugin-sdk");
    const run = promisify(execFile);
    const cli = JSON.parse(process.env.PDF_IMPORT_TEST_CLI_ARGS);
    const dir = await mkdtemp(join(tmpdir(), "pdf-endnote-numbering-"));
    const doc = join(dir, "sample.md"), input = join(dir, "input.json");
    t.after(async () => {
      await rm(doc, { force: true });
      await rm(input, { force: true });
      await rmdir(dir);
    });
    const supported = supportsSourceEndnotes(documentAuthoringSchema);
    assert.equal(supported, true);
    const raw = await extract(new URL("./fixtures/clause-links.pdf", import.meta.url));
    const plan = authoring(convert(raw), undefined, supported);
    assert.equal(Object.hasOwn(plan.authoring, "endnoteNumbering"), false);
    await writeFile(input, JSON.stringify({ authoring: { ...plan.authoring, status: "draft" } }));
    await run(process.execPath, [...cli, "create", doc, "--input", input, "--format", "json"]);
    assert.equal(createHash("sha256").update(await readFile(doc)).digest("hex"),
      "9fde9b0f38d240d2d58d660c577cd6db42c504831d3c9e6e8a4c8b5387c820df");
    const noteInput = { inputs: [{ key: "probe", blocks: [
      { kind: "paragraph", content: [{ kind: "text", text: "Body" }, { kind: "footnote", label: "19" }] },
      { kind: "footnote", label: "19", text: "Note" },
    ] }] };
    assert.equal(documentAuthoringSchema.safeParse(withSourceEndnotes(noteInput, supported)).success, true);
  });
