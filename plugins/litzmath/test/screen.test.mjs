import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild-wasm';

// 리치오 Host처럼 화면을 묶어 불러오고, JSX를 객체로 받아 그린다(실제 화면 확인은 따로 한다).
async function loadScreen() {
  const { outputFiles: [bundle] } = await build({
    entryPoints: [fileURLToPath(new URL('../screen.jsx', import.meta.url))],
    bundle: true,
    format: 'esm',
    write: false,
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(bundle.contents).toString('base64')}`)).default;
}

function fakeReact() {
  const states = [];
  const refs = [];
  let stateIndex = 0;
  let refIndex = 0;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children } }),
    Fragment: 'Fragment',
    useState(initial) {
      const index = stateIndex++;
      if (index === states.length) states.push(typeof initial === 'function' ? initial() : initial);
      return [states[index], (next) => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
    },
    useRef(initial) {
      const index = refIndex++;
      return (refs[index] ??= { current: initial });
    },
    useMemo: (compute) => compute(),
    useCallback: (callback) => callback,
    useEffect: () => {},
    useLayoutEffect: () => {},
    useId: () => 'lm-test',
  };
  const reset = () => { stateIndex = 0; refIndex = 0; };
  return { React, reset };
}

// 함수 부품을 풀어 문자열·태그만 남긴다.
function expand(node) {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== 'object') return node;
  if (typeof node.type === 'function') return expand(node.type(node.props));
  return { ...node, props: { ...node.props, children: expand(node.props.children) } };
}

function* walk(node) {
  if (Array.isArray(node)) {
    for (const child of node) yield* walk(child);
  } else if (node && typeof node === 'object') {
    yield node;
    for (const value of Object.values(node.props ?? {})) {
      if (value && typeof value === 'object') yield* walk(value);
    }
  }
}

const textOf = (node) => [...walk(node)].flatMap((item) => (item.props?.children ?? []).flat(Infinity)).filter((child) => typeof child === 'string' || typeof child === 'number').join(' ').replace(/\s+/gu, ' ');
const button = (tree, label) => [...walk(tree)].find((node) => node.type === 'Button' && textOf(node).includes(label));

test('화면: 빈 상태에서 예제로 시작하면 계산식과 결과가 그려지고, 저장 안 한 새 계산서로 표시된다', async () => {
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  const unsaved = [];
  const props = {
    React,
    ui,
    invoke: async () => { throw new Error('호출하지 않아야 합니다.'); },
    pickPath: async () => null,
    saveDocument: async () => { throw new Error('호출하지 않아야 합니다.'); },
    openDocument: async () => ({ status: 'opened' }),
    confirm: async () => true,
    setCurrentFile: () => {},
    setUnsaved: (value) => unsaved.push(value),
    language: 'ko',
  };
  const render = () => { reset(); return expand(Screen(props)); };

  let tree = render();
  const empty = [...walk(tree)].find((node) => node.type === 'EmptyState');
  assert.ok(empty);
  assert.equal(empty.props.title, '계산서를 새로 만들거나 문서를 여세요');

  await button(empty.props.action, '예제로 시작').props.onClick();
  tree = render();
  const layout = [...walk(tree)].find((node) => node.type === 'ScreenLayout');
  assert.equal(layout.props.details, '새 계산서');
  assert.match(textOf(layout.props.status), /^$|/u);
  const statuses = [...walk(layout.props.status)].filter((node) => node.type === 'Status').map((node) => node.props.label);
  assert.deepEqual(statuses, ['저장 안 한 새 계산서']);

  const inputs = [...walk(tree)].filter((node) => node.type === 'input' && node.props['aria-label'] === '계산식').map((node) => node.props.value);
  assert.deepEqual(inputs.slice(0, 3), ['거리 := 12.6 km', '소요_시간 := 38 min', 'v_평균 := 거리 / 소요_시간 = ? km/h']);
  const body = textOf(tree);
  assert.ok(body.includes('결과 19.895 km/h'));
  assert.ok(body.includes('결과 5.5263 m/s'));
  assert.ok([...walk(tree)].some((node) => node.type === 'math'));
  assert.equal(unsaved.length, 0);

  // 계산식 하나를 틀리게 고치면 그 줄과 그 값을 쓰는 줄에 오류가 나오고 머리에 오류 수가 보인다.
  const distance = [...walk(tree)].find((node) => node.type === 'input' && node.props.value === '거리 := 12.6 km');
  distance.props.onChange({ target: { value: '거리 := 12.6 kg', selectionStart: 0, selectionEnd: 0 } });
  tree = render();
  const after = [...walk(tree)].find((node) => node.type === 'ScreenLayout');
  const labels = [...walk(after.props.status)].filter((node) => node.type === 'Status').map((node) => node.props.label);
  assert.deepEqual(labels, ['계산 오류 3곳', '저장 안 한 새 계산서']);
  const errors = [...walk(tree)].filter((node) => node.type === 'p' && node.props.className === 'lm-error').map(textOf);
  assert.equal(errors.length, 3);
  assert.match(errors[0], /단위가 맞지 않아|나타낼 수 없습니다/u);
});
