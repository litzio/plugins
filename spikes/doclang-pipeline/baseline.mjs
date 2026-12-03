// Use the shipping conversion entry points and keep all outputs in the caller's local directory.
import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { extract } from '../../plugins/document-import/pdf/extract.mjs';
import { convert, suggestExcludedPages } from '../../plugins/document-import/pdf/rules.mjs';
import { readDocx } from '../../plugins/document-import/word/docx.mjs';
import { convert as convertWord } from '../../plugins/document-import/word/rules.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Usage: node baseline.mjs input output-prefix');
const save = (suffix, data) => writeFile(output + suffix + '.json', JSON.stringify(data));
const start = performance.now();
if (/\.docx$/i.test(input)) {
  const doc = readDocx(await readFile(input));
  const result = convertWord(doc, {
    limits: { tableRows: 500, tableColumns: 32, tableCells: 8000, blocks: 5000 },
    complexTables: true,
    noteAdmonitions: true,
  });
  await save('-a', result);
  await save('-word-source-summary', {
    definitions: Object.fromEntries(['footnote', 'endnote'].map(type => [
      type, [...doc.definitions.values()].filter(note => note.type === type).length,
    ])),
    references: Object.fromEntries(['footnote', 'endnote'].map(type => [
      type, doc.noteRefs.filter(note => note.type === type).length,
    ])),
  });
} else {
  const raw = await extract(input);
  await save('-a', convert(raw, suggestExcludedPages(raw)));
  await save('-source', {
    toc: raw.toc,
    pages: raw.pages.map(({ width, height, raw, tables }) => ({ width, height, raw, tables })),
  });
}
await save('-a-time', { seconds: (performance.now() - start) / 1000 });
