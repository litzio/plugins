// 리치오 공개 노드 투영(SDK machineNodes, CLI inspect --format json의 nodes)에서 리치오가 보여 주는 글자를 만든다.
// 입력 계약(contracts/requirements-input.md)의 "글자" 절을 따른다.

// 그림·표·수식 번호 참조와 조항 참조가 보여 주는 글자. 표는 "Table", NBSP, 번호다.
export function referenceTexts(nodes) {
  const texts = new Map();
  const pending = [];
  for (const node of nodes) {
    if (node.type === 'target') {
      pending.push(node.label);
      continue;
    }
    if (node.label && node.referenceText) texts.set(node.label, node.referenceText);
    if (node.type === 'heading' && node.referenceText) {
      for (const label of pending) texts.set(label, node.referenceText);
    }
    if (node.path.length === 1) pending.length = 0;
  }
  return texts;
}

export function visibleText(content, references) {
  return (content ?? []).map((item) => {
    switch (item.kind) {
      case 'text': return item.text;
      case 'code':
      case 'math': return item.value;
      case 'break': return '\n';
      case 'reference': return references.get(item.label) ?? item.label;
      case 'footnote':
      case 'citation': return '';
      default: return item.children ? visibleText(item.children, references) : '';
    }
  }).join('');
}

// 인라인 내용 안의 미주 호출 이름표를 차례로 낸다.
export function* footnoteCalls(content) {
  for (const item of content ?? []) {
    if (item.kind === 'footnote') yield item.label;
    else if (item.children) yield* footnoteCalls(item.children);
  }
}

// 조항 번호는 제목 글자의 맨 앞에 있고 빈칸 하나가 뒤따른다. 부록 제목은 "부록 A …"나 "Annex A …"다.
const HEADING_CLAUSE = /^(?:(?:부록|Annex) ([A-Z])(?=\s|$)|([A-Z](?:\.\d+)+|\d+(?:\.\d+)*)\s)/;
const CLAUSE = /^(?:[A-Z]|[A-Z](?:\.\d+)+|\d+(?:\.\d+)*)$/;

export function headingClause(text) {
  const match = HEADING_CLAUSE.exec(text);
  return match ? (match[1] ?? match[2]) : null;
}

export const isClause = (text) => CLAUSE.test(text);
