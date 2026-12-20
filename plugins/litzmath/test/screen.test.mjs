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
  assert.deepEqual(inputs.slice(0, 3), ['거리 := 120 m', 'v_기준 := 7 m/s', 'v := vec(거리 / t) = ? m/s']);
  let body = textOf(tree);
  assert.ok(body.includes('결과 [6, 5, 4] m/s'), body);
  assert.ok(body.includes('결과 [21.6, 18, 14.4] km/h'));
  assert.ok([...walk(tree)].some((node) => node.type === 'math'));
  assert.ok([...walk(tree)].some((node) => node.type === 'mtable'), '벡터는 열벡터로 그린다');
  assert.equal(unsaved.length, 0);

  // 계산 표: 머리의 이름·단위와 칸이 입력칸으로 보이고, 식 칸(= 0.5 min)은 계산한 값으로 보인다.
  const field = (label) => [...walk(render())].find((node) => node.type === 'input' && node.props['aria-label'] === label);
  assert.equal(field('1열 이름').props.value, '구간');
  assert.equal(field('t 열 단위').props.value, 's');
  assert.equal(field('t 2행').props.value, '24');
  assert.equal(field('t 3행').props.value, '30 s');
  const verdict = () => [...walk(render())].filter((node) => node.props?.['aria-label']?.startsWith('결과 ') && node.props['aria-label'].endsWith('(수식 결과)')).map(textOf);
  assert.deepEqual(verdict(), ['적합', '적합', '적합']);

  // 가운데 시간을 15 s로 고치면 연관된 계산과 판정 표가 바로 바뀐다.
  field('t 2행').props.onChange({ target: { value: '15', selectionStart: 2, selectionEnd: 2 } });
  tree = render();
  body = textOf(tree);
  assert.ok(body.includes('결과 [6, 8, 4] m/s'), body);
  assert.ok(body.includes('결과 [21.6, 28.8, 14.4] km/h'));
  assert.deepEqual(verdict(), ['적합', '초과', '적합']);

  // 잘못된 입력은 그 칸과 그 값을 쓰는 계산에 오류로 보이고, 이전 판정이 남지 않는다.
  field('t 2행').props.onChange({ target: { value: '15 kg', selectionStart: 5, selectionEnd: 5 } });
  tree = render();
  assert.deepEqual(verdict(), ['오류', '오류', '오류']);
  const labels = [...walk([...walk(tree)].find((node) => node.type === 'ScreenLayout').props.status)].filter((node) => node.type === 'Status').map((node) => node.props.label);
  assert.equal(labels[0], '계산 오류 6곳');
  const errors = [...walk(tree)].filter((node) => node.type === 'p' && node.props.className === 'lm-error').map(textOf);
  assert.match(errors[0], /위의 ‘t’ 정의에 오류/u);

  // 거리 단위를 틀리게 고치면 그 줄과 그 값을 쓰는 줄에 오류가 나오고 머리에 오류 수가 보인다.
  field('t 2행').props.onChange({ target: { value: '15', selectionStart: 2, selectionEnd: 2 } });
  const distance = [...walk(render())].find((node) => node.type === 'input' && node.props.value === '거리 := 120 m');
  distance.props.onChange({ target: { value: '거리 := 120 kg', selectionStart: 0, selectionEnd: 0 } });
  tree = render();
  const after = [...walk(tree)].find((node) => node.type === 'ScreenLayout');
  const counts = [...walk(after.props.status)].filter((node) => node.type === 'Status').map((node) => node.props.label);
  assert.deepEqual(counts, ['계산 오류 5곳', '저장 안 한 새 계산서']);
});

test('화면: 새 계산서에 넣은 계산 표에 값 없이 첫 열 이름만 써도 화면이 유지되고, 그 열을 쓰는 줄은 아직 계산할 수 없다고 보인다', async () => {
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  const props = {
    React,
    ui,
    invoke: async () => { throw new Error('호출하지 않아야 합니다.'); },
    pickPath: async () => null,
    saveDocument: async () => { throw new Error('호출하지 않아야 합니다.'); },
    openDocument: async () => ({ status: 'opened' }),
    confirm: async () => true,
    setCurrentFile: () => {},
    setUnsaved: () => {},
    language: 'ko',
  };
  const render = () => { reset(); return expand(Screen(props)); };
  const all = () => [...walk(render())];
  const field = (label) => all().find((node) => node.type === 'input' && node.props['aria-label'] === label);
  const type = (node, value) => node.props.onChange({ target: { value, selectionStart: value.length, selectionEnd: value.length } });

  const empty = all().find((node) => node.type === 'EmptyState');
  await button(empty.props.action, '새 계산서').props.onClick();
  type(field('계산식'), '한도 := 2 W');
  button(render(), '계산 표 넣기').props.onClick();
  type(field('1열 이름'), '전압');
  let tree = render();
  assert.equal(field('1열 이름').props.value, '전압');
  const status = () => [...walk([...walk(render())].find((node) => node.type === 'ScreenLayout').props.status)].filter((node) => node.type === 'Status').map((node) => node.props.label);
  assert.deepEqual(status(), ['저장 안 한 새 계산서'], '값이 아직 없는 열은 오류가 아니다');

  // 표 아래에서 그 열을 쓰면 아직 계산할 수 없다고 보인다.
  button(render(), '계산식 넣기').props.onClick();
  const lineAfter = all().filter((node) => node.type === 'input' && node.props['aria-label'] === '계산식').at(-1);
  assert.equal(lineAfter.props.value, '');
  type(lineAfter, '전류 := sum(전압) * 2 A = ? A');
  tree = render();
  const errors = [...walk(tree)].filter((node) => node.type === 'p' && node.props.className === 'lm-error').map(textOf);
  assert.ok(errors.some((text) => /‘전압’에 아직 값이 없어 계산할 수 없습니다/u.test(text)), errors.join(' | '));

  // 값을 쓰면 계산되고, 칸을 모두 비우면 다시 아직 계산할 수 없는 상태로 돌아간다.
  type(field('전압 1행'), '3');
  type(field('전압 2행'), '4');
  assert.ok(textOf(render()).includes('결과 14 A'));
  type(field('전압 1행'), '');
  type(field('전압 2행'), '');
  assert.ok(!textOf(render()).includes('결과 14 A'));
  assert.ok([...walk(render())].some((node) => node.type === 'p' && /아직 값이 없어/u.test(textOf(node))));
});

test('화면: 목차에서 고른 절은 자신과 조상만 펴고, 같은 단계의 앞 절과 무관한 절은 접힌 채 둔다', async () => {
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  const opened = {
    path: '합성.md', name: '합성', revision: 'r1', title: '합성',
    blocks: [
      { origin: 'b1', kind: 'heading', level: 1, text: '가' },
      { origin: 'b2', kind: 'heading', level: 2, text: '가1' },
      { origin: 'b3', kind: 'calc', code: 'a := 1' },
      { origin: 'b4', kind: 'heading', level: 1, text: '나' },
      { origin: 'b5', kind: 'heading', level: 2, text: '나1' },
      { origin: 'b6', kind: 'calc', code: 'c := 2' },
      { origin: 'b7', kind: 'heading', level: 2, text: '나2' },
      { origin: 'b8', kind: 'calc', code: 'a := c + 1' },
    ],
  };
  const props = {
    React,
    ui,
    invoke: async (name) => { if (name === 'open') return opened; throw new Error(name); },
    pickPath: async () => '합성.md',
    saveDocument: async () => { throw new Error('호출하지 않아야 합니다.'); },
    openDocument: async () => ({ status: 'opened' }),
    confirm: async () => true,
    setCurrentFile: () => {},
    setUnsaved: () => {},
    language: 'ko',
  };
  const render = () => { reset(); return expand(Screen(props)); };
  const all = () => [...walk(render())];
  await button(all().find((node) => node.type === 'EmptyState').props.action, '문서 열기').props.onClick();
  const fold = (title) => all().find((node) => node.type === 'Button' && /^‘.+’ (접기|펼치기)$/u.test(node.props['aria-label'] ?? '') && node.props['aria-label'].startsWith(`‘${title}’`));
  const isOpen = (title) => fold(title)?.props['aria-expanded'];
  const toc = (title) => [...walk(all().find((node) => node.type === 'nav' && node.props['aria-label'] === '목차'))].find((node) => node.type === 'Button' && textOf(node).trim() === title);

  // 같은 단계의 형제 둘을 접고 뒤 절을 고르면 그 절만 펴진다.
  fold('나1').props.onClick();
  fold('나2').props.onClick();
  toc('나2').props.onClick();
  assert.equal(isOpen('나2'), true);
  assert.equal(isOpen('나1'), false, '앞 형제 절을 잘못 펴지 않는다');

  // 부모와 그 절을 함께 접어 두면 조상과 자신을 펴고 무관한 형제는 그대로다.
  fold('나2').props.onClick();
  fold('나').props.onClick();
  toc('나2').props.onClick();
  assert.equal(isOpen('나'), true);
  assert.equal(isOpen('나2'), true);
  assert.equal(isOpen('나1'), false);

  // 정의로 옮겨 가면 그 정의를 숨긴 조상만 펴고 고른 절과 무관한 절은 접힌 채 둔다.
  fold('가1').props.onClick();
  fold('가').props.onClick();
  const jump = all().find((node) => node.type === 'Button' && textOf(node).includes('앞선 정의로 이동'));
  jump.props.onClick();
  assert.equal(isOpen('가'), true);
  assert.equal(isOpen('가1'), true);
  assert.equal(isOpen('나1'), false);
});

test('화면: 저장하면 뜻이 바뀌는 열 이름이 있으면 쓰지 않고 그 열을 알리며 초안은 그대로다', async () => {
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  let picked = 0;
  const props = {
    React,
    ui,
    invoke: async () => { throw new Error('호출하지 않아야 합니다.'); },
    pickPath: async () => { picked += 1; return null; },
    saveDocument: async () => { throw new Error('호출하지 않아야 합니다.'); },
    openDocument: async () => ({ status: 'opened' }),
    confirm: async () => true,
    setCurrentFile: () => {},
    setUnsaved: () => {},
    language: 'ko',
  };
  const render = () => { reset(); return expand(Screen(props)); };
  const all = () => [...walk(render())];
  await button(all().find((node) => node.type === 'EmptyState').props.action, '예제로 시작').props.onClick();
  const field = (label) => all().find((node) => node.type === 'input' && node.props['aria-label'] === label);
  field('2열 이름').props.onChange({ target: { value: 't = 거리 / 6 m', selectionStart: 3, selectionEnd: 3 } });
  const saveButton = all().find((node) => node.type === 'Button' && textOf(node).trim() === '저장');
  assert.equal(await saveButton.props.onClick(), false);
  assert.equal(picked, 0, '폴더를 묻기 전에 멈춘다');
  const notices = all().find((node) => node.type === 'Notifications').props.items.map((item) => item.message ?? item.title ?? JSON.stringify(item));
  assert.ok(notices.some((text) => /저장하지 않았습니다\. ‘t = 거리 \/ 6 m’ 열 이름에/u.test(text)), notices.join(' | '));
  assert.equal(field('2열 이름').props.value, 't = 거리 / 6 m');
});
