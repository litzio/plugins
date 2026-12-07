import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { findCandidates, sourceBlocks } from '../candidates.mjs';
import { readSpec } from './spec-reader.mjs';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const nodes = JSON.parse(fixture('obc-customer-spec.inspect.json')).nodes;
const answers = JSON.parse(fixture('obc-customer-spec.answers.json')).sentences;

test('고정해 둔 inspect 결과는 지금의 합성 사양과 같은 블록을 낸다', () => {
  const fromSpec = readSpec(fixture('obc-customer-spec.md')).blocks
    .map(({ kind, clause, text }) => ({ location: kind, clause, text }));
  assert.deepEqual(sourceBlocks(nodes), fromSpec);
});

test('합성 사양의 후보는 정답표 81문장과 같다(문서 순서까지)', () => {
  const expected = answers.map(({ clause, location, quote }) => ({ clause, location, quote }));
  assert.equal(expected.length, 81);
  assert.deepEqual(findCandidates(nodes), expected);
});

const text = (value) => [{ kind: 'text', text: value }];
const heading = (at, value) => ({ path: [at], type: 'heading', level: 1, content: text(value) });
const paragraph = (at, content) => ({ path: [at], type: 'paragraph', content });

test('리치오가 보여 주는 글자로 문장을 찾는다', () => {
  const found = findCandidates([
    { path: [0], type: 'target', label: 'sec-b-1' },
    heading(1, 'Annex B 정보성'),
    paragraph(2, [
      { kind: 'strong', children: text('The OBC') },
      { kind: 'text', text: ' shall follow ' },
      { kind: 'reference', role: 'ref', label: 'sec-b-1' },
      { kind: 'text', text: ' and ' },
      { kind: 'link', url: '#x', children: [{ kind: 'emphasis', children: text('§1') }] },
      { kind: 'text', text: ' with ' },
      { kind: 'code', value: 'MODE_A' },
      { kind: 'footnote', label: 'n' },
      { kind: 'text', text: '. 다음 줄은' },
      { kind: 'break' },
      { kind: 'text', text: '그대로 두어야 한다.' },
    ]),
    { path: [3], type: 'list', items: [{ content: text('겉 항목'), list: { items: [{ content: text('안쪽 항목은 쓸 수 있다') }] } }] },
    { path: [4], type: 'footnote', label: 'n', content: text('미주는 부르는 곳의 조항을 따라야 한다.') },
  ].map((node) => node.type === 'heading' ? { ...node, referenceText: '§ B 정보성' } : node));
  assert.deepEqual(found, [
    { clause: 'B', location: 'paragraph', quote: 'The OBC shall follow § B 정보성 and §1 with MODE_A.' },
    { clause: 'B', location: 'paragraph', quote: '다음 줄은\n그대로 두어야 한다.' },
    { clause: 'B', location: 'list-item', quote: '안쪽 항목은 쓸 수 있다' },
    { clause: 'B', location: 'endnote', quote: '미주는 부르는 곳의 조항을 따라야 한다.' },
  ]);
});

test('번호 없는 제목 아래의 문장은 조항이 없다', () => {
  assert.deepEqual(findCandidates([heading(0, '개정 이력'), paragraph(1, text('공급자는 이력을 남겨야 한다.'))]),
    [{ clause: null, location: 'paragraph', quote: '공급자는 이력을 남겨야 한다.' }]);
});
