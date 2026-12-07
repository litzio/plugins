import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NORMATIVE_EXPRESSION, splitSentences } from '../candidates.mjs';
import { readSpec } from './spec-reader.mjs';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const sample = (name) => readFileSync(new URL(`../samples/${name}`, import.meta.url), 'utf8');
const spec = readSpec(sample('obc-customer-spec.md'));
const answers = JSON.parse(fixture('obc-customer-spec.answers.json'));

// 사양의 모든 문장을 문서 순서로 늘어놓는다.
const sentences = spec.blocks.flatMap((block) =>
  splitSentences(block.text).map((quote) => ({ clause: block.clause, location: block.kind, quote })),
);
const key = (entry) => `${entry.clause} ${entry.location} ${entry.quote}`;

test('정답표의 인용문은 사양의 한 문장과 글자 그대로 같고, 조항과 놓인 곳도 같다', () => {
  let next = 0;
  for (const entry of answers.sentences) {
    const found = sentences.findIndex((sentence, index) => index >= next && key(sentence) === key(entry));
    assert.notEqual(found, -1, `사양에서 찾지 못함(또는 순서가 다름): ${key(entry)}`);
    next = found + 1;
  }
});

test('정답표의 조항 번호는 사양의 제목에 있다', () => {
  const clauses = spec.headings.map((heading) => heading.clause);
  assert.equal(new Set(clauses).size, clauses.length, '제목의 조항 번호가 겹친다');
  for (const entry of answers.sentences) {
    assert.ok(clauses.includes(entry.clause), `제목에 없는 조항 ${entry.clause}: ${entry.quote}`);
  }
});

test('규범 표현이 든 사양의 문장은 모두 정답표에 있다', () => {
  const listed = new Map();
  for (const entry of answers.sentences) listed.set(key(entry), (listed.get(key(entry)) ?? 0) + 1);
  for (const sentence of sentences.filter((sentence) => NORMATIVE_EXPRESSION.test(sentence.quote))) {
    const left = listed.get(key(sentence)) ?? 0;
    assert.ok(left > 0, `정답표에 없음: ${key(sentence)}`);
    listed.set(key(sentence), left - 1);
  }
  assert.deepEqual([...listed].filter(([, left]) => left !== 0), []);
});

test('합성 사양은 계획의 규모와 어려운 경우를 갖춘다', () => {
  const chapters = spec.headings.filter((heading) => /^\d+$/.test(heading.clause));
  assert.ok(chapters.length >= 6 && chapters.length <= 8, `장 ${chapters.length}개`);

  const normative = answers.sentences.filter((entry) => entry.normative);
  assert.ok(normative.length >= 60 && normative.length <= 80, `규범 문장 ${normative.length}개`);

  const has = (predicate, what) => assert.ok(answers.sentences.some(predicate), `없음: ${what}`);
  has((e) => e.normative && e.location === 'table-cell', '표 칸의 규범 문장');
  has((e) => e.normative && e.location === 'list-item', '목록 항목의 규범 문장');
  has((e) => e.normative && e.splittable, '나뉠 수 있는 복합 문장');
  has((e) => !e.normative && e.location === 'admonition', '참고 상자의 정보성 문장');
  has((e) => !e.normative && e.location === 'table-note', '표 주석의 정보성 문장');
  has((e) => !e.normative && e.quote.startsWith('예:'), '예시의 정보성 문장');
  has((e) => !e.normative && /^[A-Z]/.test(e.clause), '정보성 부록의 문장');
  has((e) => e.crossReference && /Table \d/.test(e.quote), '표 참조');
  has((e) => e.crossReference && /§\d/.test(e.quote), '조항 참조');
  has((e) => e.mixedLanguage, '한국어와 영어가 섞인 문장');
  has((e) => e.normative && /\b(?:shall|must|should|may)\b/.test(e.quote) && !/[가-힣]/.test(e.quote), '영어 규범 문장');
  has((e) => e.normative && /하여야 한다/.test(e.quote), '"하여야 한다"');
  has((e) => e.normative && /해야 한다/.test(e.quote), '"해야 한다"');
  has((e) => e.location === 'table-caption', '표 캡션');
  has((e) => e.location === 'figure-caption', '그림 캡션');
  has((e) => e.normative && e.location === 'endnote', '미주의 규범 문장');
  has((e) => !e.normative && e.location === 'endnote', '미주의 정보성 문장');
});
