import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild-wasm';
import { evaluateSheet } from '../calc/evaluate.mjs';
import { EXAMPLE, EXAMPLES } from '../example.mjs';
import { STEPS } from '../lesson.mjs';
import { createDraft, sheetItems, tableItem } from '../draft.mjs';
import { SPEED_SHEET } from './fixtures/speed-sheet.mjs';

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

// 조판한 HTML을 모은 글자
const markup = (tree) => [...walk(tree)].map((node) => node.props?.dangerouslySetInnerHTML?.__html ?? '').join('');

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
const button = (tree, label) => [...walk(tree)].find((node) => (node.type === 'Button' || node.type === 'button') && textOf(node).includes(label));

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
  const empty = [...walk(tree)].find((node) => node.props?.className === 'lm-start');
  assert.ok(empty);
  assert.ok(textOf(empty).includes('문서처럼 쓰는 계산서'));
  // 견본의 전압을 올리면 결과와 판정이 바뀐다.
  const sample = () => textOf([...walk(render())].find((node) => node.props?.className === 'lm-start-sheet'));
  assert.ok(sample().includes('적합'));
  const volts = [...walk(tree)].find((node) => node.props?.role === 'slider' && node.props['aria-label'] === 'V 값');
  volts.props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
  volts.props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
  const next = [...walk(render())].find((node) => node.props?.role === 'slider' && node.props['aria-label'] === 'V 값');
  next.props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(sample().includes('초과'), true);

  await button(empty, '전원 배선의 전압 강하 검토').props.onClick();
  tree = render();
  const layout = [...walk(tree)].find((node) => node.type === 'ScreenLayout');
  assert.equal(layout.props.details, '새 계산서');
  assert.match(textOf(layout.props.status), /^$|/u);
  const statuses = [...walk(layout.props.status)].filter((node) => node.type === 'Status').map((node) => node.props.label);
  assert.deepEqual(statuses, ['저장 안 한 새 계산서']);

  const inputs = [...walk(tree)].filter((node) => node.type === 'input' && node.props['aria-label'] === '계산식').map((node) => node.props.value);
  assert.deepEqual(inputs, EXAMPLE.blocks.filter((block) => block.kind === 'calc').flatMap((block) => block.code.split('\n')));
  const body = textOf(tree);
  assert.ok(body.includes('결과 0.01995 Ω·mm²/m'), body);
  assert.ok(body.includes('결과 23.521 V'), '= ?를 쓰지 않은 정의도 계산한 값을 보인다');
  assert.ok(body.includes('결과 적합'));
  assert.ok(!body.includes('결과 24 V'), '적어 넣은 값을 결과로 되풀이하지 않는다');
  assert.equal([...walk(tree)].filter((node) => node.props?.className === 'lm-error').length, 0);
  assert.equal(unsaved.length, 0);
});

test('화면: 계산서를 열어 칸과 식을 고치면 결과·판정·오류가 함께 바뀐다', async () => {
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  const props = {
    React,
    ui,
    invoke: async (op) => { assert.equal(op, 'open'); return { path: '속력.md', name: '속력.md', revision: 'v1', title: SPEED_SHEET.title, blocks: SPEED_SHEET.blocks.map((block, origin) => ({ ...block, origin })) }; },
    pickPath: async () => ({ path: '속력.md' }),
    saveDocument: async () => { throw new Error('호출하지 않아야 합니다.'); },
    openDocument: async () => ({ status: 'opened' }),
    confirm: async () => true,
    setCurrentFile: () => {},
    setUnsaved: () => {},
    language: 'ko',
  };
  const render = () => { reset(); return expand(Screen(props)); };
  await button([...walk(render())].find((node) => node.props?.className === 'lm-start'), '문서 열기').props.onClick();

  let tree = render();
  const inputs = [...walk(tree)].filter((node) => node.type === 'input' && node.props['aria-label'] === '계산식').map((node) => node.props.value);
  assert.deepEqual(inputs.slice(0, 3), ['거리 := 120 m', 'v_기준 := 7 m/s', 'v := vec(거리 / t) = ? m/s']);
  let body = textOf(tree);
  assert.ok(body.includes('결과 [6, 5, 4] m/s'), body);
  assert.ok(body.includes('결과 [21.6, 18, 14.4] km/h'));
  assert.ok(markup(tree).includes('class="katex"'));
  assert.ok(markup(tree).includes('mtable'), '벡터는 열벡터로 그린다');

  // 계산 표: 머리의 이름·단위와 칸이 입력칸으로 보이고, 식 칸(= 0.5 min)은 계산한 값으로 보인다.
  const field = (label) => [...walk(render())].find((node) => node.type === 'input' && node.props['aria-label'] === label);
  assert.equal(field('1열 이름').props.value, '구간');
  assert.equal(field('t 열 단위').props.value, 's');
  assert.equal(field('t 2행').props.value, '24');
  assert.equal(field('t 3행').props.value, '30');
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
  assert.deepEqual(counts, ['계산 오류 5곳', '저장 안 됨']);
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

  const empty = all().find((node) => node.props?.className === 'lm-start');
  await button(empty, '새 계산서').props.onClick();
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
  await button(all().find((node) => node.props?.className === 'lm-start'), '문서 열기').props.onClick();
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
  await button(all().find((node) => node.props?.className === 'lm-start'), '전원 배선의 전압 강하 검토').props.onClick();
  const field = (label) => all().find((node) => node.type === 'input' && node.props['aria-label'] === label);
  field('2열 이름').props.onChange({ target: { value: 't = 거리 / 6 m', selectionStart: 3, selectionEnd: 3 } });
  const saveButton = all().find((node) => node.type === 'Button' && textOf(node).trim() === '저장');
  assert.equal(await saveButton.props.onClick(), false);
  assert.equal(picked, 0, '폴더를 묻기 전에 멈춘다');
  const notices = all().find((node) => node.type === 'Notifications').props.items.map((item) => item.message ?? item.title ?? JSON.stringify(item));
  assert.ok(notices.some((text) => /저장하지 않았습니다\. ‘t = 거리 \/ 6 m’ 열 이름에/u.test(text)), notices.join(' | '));
  assert.equal(field('2열 이름').props.value, 't = 거리 / 6 m');
});

// ── MCDX 가져오기와 저장 경계

// saveDocument의 작성 입력을 다시 읽은 문서처럼 돌려준다(그림은 고정 블록이 된다).
function reopened(request, path) {
  const blocks = request.authoring.inputs[0].blocks.map((block, index) => {
    const origin = `o${index}`;
    if (block.kind === 'heading') return { origin, kind: 'heading', level: block.level, text: block.text };
    if (block.kind === 'paragraph') return { origin, kind: 'paragraph', text: block.content.map((item) => item.text ?? '').join('') };
    if (block.kind === 'figure') return { origin, kind: 'fixed', type: 'figure', label: '그림', text: block.imageAlt };
    return { origin, kind: block.language === 'calc-table' ? 'table' : 'calc', code: block.code };
  });
  return { path, name: path.replace(/\.md$/u, ''), revision: 'v1', title: request.authoring.title ?? '', blocks };
}

test('화면: MCDX를 가져오면 저장 안 한 새 계산서로 열리고, 확인이 필요한 대조를 먼저 보이며 저장하면 그림과 함께 새 문서가 된다', async () => {
  const { importMcdx } = await import('../mcdx/import.mjs');
  const { greenhouse } = await import('./mcdx-synth.mjs');
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  const calls = [];
  let request = null;
  const props = {
    React,
    ui,
    invoke: async (op, input) => {
      calls.push(op);
      if (op === 'import') return { name: '환기 팬.mcdx', ...importMcdx(greenhouse({ wrong: ['r6'] }), { fileName: '환기 팬.mcdx' }) };
      if (op === 'name') return { name: '환기 팬.md' };
      if (op === 'open') return reopened(request, input.path);
      throw new Error(`예상하지 못한 호출 ${op}`);
    },
    pickPath: async (options) => (options.kind === 'file' ? { path: '환기 팬.mcdx' } : { path: '보관' }),
    saveDocument: async (input) => { request = input; return { path: '환기 팬.md' }; },
    openDocument: async () => ({ status: 'opened' }),
    confirm: async () => true,
    setCurrentFile: () => {},
    setUnsaved: () => {},
    language: 'ko',
  };
  const render = () => { reset(); return expand(Screen(props)); };
  const all = () => [...walk(render())];
  await button(all().find((node) => node.props?.className === 'lm-start'), 'MCDX 가져오기').props.onClick();
  assert.deepEqual(calls, ['import']);
  const statuses = () => [...walk(all().find((node) => node.type === 'ScreenLayout').props.status)].filter((node) => node.type === 'Status').map((node) => node.props.label);
  assert.ok(statuses().includes('저장 안 한 새 계산서'));

  const section = () => all().find((node) => node.type === 'section' && node.props['aria-label'] === 'MCDX 가져오기 결과');
  assert.ok(textOf(section()).includes('‘환기 팬.mcdx’에서 가져옴'));
  assert.ok(textOf(section()).includes('Excel 입력 3'));
  const list = [...walk(section())].find((node) => node.type === 'ul' && node.props['aria-label'] === '원본과 맞춰 보지 못했거나 다른 곳');
  const tags = list.props.children.flat().map((item) => textOf(item).split(' ')[0].trim() || textOf(item));
  assert.match(textOf(list.props.children.flat()[0]), /^ ?원본과 다름/u, '다름이 먼저');
  assert.ok(!tags.some((text) => /저장된 결과가 없습니다/u.test(text)));
  const quiet = [...walk(section())].find((node) => node.type === 'details' && /저장된 결과가 없어 대조하지 않은 정의/u.test(textOf(node)));
  assert.ok(quiet, '결과가 없는 정의는 접어 둔다');
  // 줄 아래 대조 표시와 그림
  assert.ok(all().some((node) => node.type === 'p' && node.props['data-status'] === 'mismatch'));
  assert.ok(all().some((node) => node.type === 'img' && node.props.src.startsWith('data:image/png;base64,')));

  // 계산 내용을 고치면 줄 표시를 떼고 가져올 때의 대조라고 알린다.
  const line = all().find((node) => node.type === 'input' && node.props.value === '기준 := 100 m^3/h');
  line.props.onChange({ target: { value: '기준 := 110 m^3/h', selectionStart: 3, selectionEnd: 3 } });
  assert.ok(!all().some((node) => node.type === 'p' && node.props['data-status'] === 'mismatch'));
  assert.ok(all().some((node) => node.props?.className === 'lm-import-stale'));

  const saveButton = all().find((node) => node.type === 'Button' && textOf(node).trim() === '저장');
  assert.equal(await saveButton.props.onClick(), true);
  assert.equal(request.images.length, 1);
  const figure = request.authoring.inputs[0].blocks.find((block) => block.kind === 'figure');
  assert.deepEqual([figure.imageAsset, figure.imageAlt, figure.caption], [request.images[0].key, '', []]);
  assert.ok(!statuses().includes('저장 안 한 새 계산서'));
  assert.ok(!all().some((node) => node.type === 'img'), '저장 뒤 그림은 문서의 고정 블록');
});

test('화면: 저장을 보낸 뒤 이어 친 글자는 되돌리기 한 번에 저장 전 입력과 묶이지 않는다(새 문서와 있는 문서)', async () => {
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  let request = null;
  let saves = 0;
  const props = {
    React,
    ui,
    invoke: async (op, input) => {
      if (op === 'name') return { name: '유량.md' };
      if (op === 'open') return reopened(request, input.path);
      if (op === 'save') {
        saves += 1;
        return { path: input.path, name: '유량', revision: `v${saves + 1}`, title: input.title, blocks: input.blocks.map((block, index) => ({ ...block, origin: block.origin ?? `n${saves}-${index}` })) };
      }
      throw new Error(`예상하지 못한 호출 ${op}`);
    },
    pickPath: async () => ({ path: '보관' }),
    saveDocument: async (input) => { request = input; return { path: '유량.md' }; },
    openDocument: async () => ({ status: 'opened' }),
    confirm: async () => true,
    setCurrentFile: () => {},
    setUnsaved: () => {},
    language: 'ko',
  };
  const render = () => { reset(); return expand(Screen(props)); };
  const all = () => [...walk(render())];
  const calc = () => all().find((node) => node.type === 'input' && node.props['aria-label'] === '계산식');
  const type = (value) => calc().props.onChange({ target: { value, selectionStart: value.length, selectionEnd: value.length } });
  const undo = () => all().find((node) => node.type === 'Button' && node.props['aria-label'] === '되돌리기 (Ctrl+Z)').props.onClick();
  const save = () => all().find((node) => node.type === 'Button' && textOf(node).trim() === '저장').props.onClick();

  await button(all().find((node) => node.props?.className === 'lm-start'), '새 계산서').props.onClick();
  type('유량 := 30 mL/s');
  type('유량 := 40 mL/s');
  assert.equal(await save(), true, '새 문서 첫 저장');
  type('유량 := 400 mL/s');
  undo();
  assert.equal(calc().props.value, '유량 := 40 mL/s', '저장한 값으로 돌아간다');

  // 있는 문서를 고쳐 저장한 뒤에도 같다.
  type('유량 := 50 mL/s');
  assert.equal(await save(), true);
  assert.equal(saves, 1);
  type('유량 := 500 mL/s');
  undo();
  assert.equal(calc().props.value, '유량 := 50 mL/s');
});

// 효과(useEffect)까지 돌리는 가짜 React. 바뀐 의존값의 효과만 그린 뒤에 돌린다.
function effectReact() {
  const base = fakeReact();
  const effects = [];
  const pending = [];
  let effectIndex = 0;
  const React = {
    ...base.React,
    useEffect(callback, deps) {
      const index = effectIndex++;
      const previous = effects[index];
      if (previous && deps && deps.length === previous.deps.length && deps.every((value, at) => Object.is(value, previous.deps[at]))) return;
      pending.push(() => {
        previous?.cleanup?.();
        const cleanup = callback();
        effects[index] = { deps: deps ?? [], cleanup: typeof cleanup === 'function' ? cleanup : null };
      });
      effects[index] = { deps: deps ?? [], cleanup: previous?.cleanup ?? null };
    },
  };
  const reset = () => { base.reset(); effectIndex = 0; };
  const flush = () => { for (const run of pending.splice(0)) run(); };
  return { React, reset, flush };
}

test('화면: 같은 파일을 다시 열거나 revision 알림이 늦어도 되풀이해 다시 읽지 않고, 읽는 사이 고친 초안은 덮지 않는다', async () => {
  const Screen = await loadScreen();
  const { React, reset, flush } = effectReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  const file = { revision: 'v1', value: '15' };
  const doc = () => ({ path: '물.md', name: '물', revision: file.revision, title: '물', blocks: [{ origin: 'b1', kind: 'calc', code: `양 := ${file.value} L` }] });
  let opens = 0;
  let hold = null; // 다음 open 응답을 붙잡아 둘 때
  const props = {
    React,
    ui,
    invoke: async (op, input) => {
      if (op === 'open') {
        opens += 1;
        const response = doc();
        if (hold) await hold;
        return response;
      }
      if (op === 'save') {
        file.revision = `v${Number(file.revision.slice(1)) + 1}`;
        file.value = input.blocks[0].code.match(/양 := (\S+)/u)[1];
        return { ...doc(), blocks: input.blocks.map((block) => ({ ...block, origin: 'b1' })) };
      }
      throw new Error(`예상하지 못한 호출 ${op}`);
    },
    pickPath: async () => ({ path: '물.md' }),
    saveDocument: async () => { throw new Error('호출하지 않아야 합니다.'); },
    openDocument: async () => ({ status: 'opened' }),
    confirm: async () => true,
    setCurrentFile: () => {},
    setUnsaved: () => {},
    fileOpen: { path: '물.md', request: 1 },
    currentFileRevision: null,
    language: 'ko',
  };
  const render = () => { reset(); const tree = expand(Screen(props)); flush(); return tree; };
  const settle = async () => { for (let i = 0; i < 8; i += 1) { render(); await new Promise((resolve) => setTimeout(resolve, 0)); } return render(); };
  const all = () => [...walk(render())];
  const calc = () => all().find((node) => node.type === 'input' && node.props['aria-label'] === '계산식');
  const type = (value) => calc().props.onChange({ target: { value, selectionStart: value.length, selectionEnd: value.length } });
  const statuses = () => [...walk(all().find((node) => node.type === 'ScreenLayout').props.status)].filter((node) => node.type === 'Status').map((node) => node.props.label);

  // 처음 열기(파일 동작)
  await settle();
  assert.equal(opens, 1);
  assert.equal(calc().props.value, '양 := 15 L');
  props.currentFileRevision = { path: '물.md', revision: 'v1' };
  await settle();

  // 15 → 12로 고쳐 저장한 뒤, 알림이 아직 v1인 동안 같은 파일을 다시 연다.
  type('양 := 12 L');
  assert.equal(await all().find((node) => node.type === 'Button' && textOf(node).trim() === '저장').props.onClick(), true);
  // 응답을 잠시 붙잡아 '여는 중'이 한 번 그려지게 한다(실제 Host처럼 busy가 바뀌는 사이에 그린다).
  let releaseOpen;
  hold = new Promise((resolve) => { releaseOpen = resolve; });
  const reopening = all().find((node) => node.type === 'Button' && textOf(node).trim() === '문서 열기').props.onClick();
  await settle();
  releaseOpen();
  hold = null;
  await reopening;
  await settle();
  assert.equal(opens, 2);
  type('양 := 13 L');
  await settle();
  assert.equal(opens, 2, '늦은 v1 알림으로 되풀이해 다시 읽지 않는다');
  assert.equal(calc().props.value, '양 := 13 L', '이어 친 입력이 남는다');
  type('양 := 12 L'); // 저장된 내용으로 되돌려 깨끗한 상태
  props.currentFileRevision = { path: '물.md', revision: 'v2' };
  await settle();
  assert.equal(opens, 2);

  // 고친 것이 없을 때 바깥 변경은 한 번만 다시 읽는다.
  file.revision = 'v3';
  file.value = '22';
  props.currentFileRevision = { path: '물.md', revision: 'v3' };
  await settle();
  assert.equal(opens, 3);
  assert.equal(calc().props.value, '양 := 22 L');

  // 읽는 사이 고친 초안은 늦게 온 응답으로 덮지 않고 바깥 변경으로 알린다.
  let release;
  hold = new Promise((resolve) => { release = resolve; });
  file.revision = 'v4';
  file.value = '30';
  props.currentFileRevision = { path: '물.md', revision: 'v4' };
  render();
  await new Promise((resolve) => setTimeout(resolve, 0));
  type('양 := 19 L');
  release();
  hold = null;
  await settle();
  assert.equal(calc().props.value, '양 := 19 L');
  assert.ok(statuses().includes('다른 곳에서 바뀜'), statuses().join(', '));
  assert.equal(opens, 4);

  // 앞서 알던 revision으로 되돌린 바깥 수정도, 지금 revision의 알림을 본 뒤라면 변경으로 다시 읽는다.
  await all().find((node) => node.type === 'Button' && textOf(node).trim() === '다시 읽기').props.onClick();
  await settle();
  assert.equal(calc().props.value, '양 := 30 L');
  file.revision = 'v4';
  await settle();
  file.revision = 'v3';
  file.value = '22';
  props.currentFileRevision = { path: '물.md', revision: 'v3' };
  await settle();
  assert.equal(calc().props.value, '양 := 22 L');
});

test('화면: 가져온 Excel 판정 칸(= if(…))은 고르지 않았을 때 계산한 글자 하나만 보이고, 고른 동안만 식을 보인다(다른 칸 편집·저장 뒤 다시 열기 포함)', async () => {
  const { importMcdx } = await import('../mcdx/import.mjs');
  const { greenhouse } = await import('./mcdx-synth.mjs');
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  let request = null;
  const props = {
    React,
    ui,
    invoke: async (op, input) => {
      if (op === 'import') return { name: '환기 팬.mcdx', ...importMcdx(greenhouse(), { fileName: '환기 팬.mcdx' }) };
      if (op === 'name') return { name: '환기 팬.md' };
      if (op === 'open') return reopened(request, input.path);
      throw new Error(`예상하지 못한 호출 ${op}`);
    },
    pickPath: async (options) => (options.kind === 'file' ? { path: '환기 팬.mcdx' } : { path: '보관' }),
    saveDocument: async (input) => { request = input; return { path: '환기 팬.md' }; },
    openDocument: async () => ({ status: 'opened' }),
    confirm: async () => true,
    setCurrentFile: () => {},
    setUnsaved: () => {},
    language: 'ko',
  };
  const render = () => { reset(); return expand(Screen(props)); };
  const all = () => [...walk(render())];
  const field = (label) => all().find((node) => node.type === 'input' && node.props['aria-label'] === label);
  const focus = (label) => { const node = field(label); const element = { value: node.props.value, selectionStart: 0, selectionEnd: 0 }; node.props.onFocus({ type: 'focus', target: element, currentTarget: element }); };
  const judged = () => field('엑셀1_문구 1행').props.value;

  await button(all().find((node) => node.props?.className === 'lm-start'), 'MCDX 가져오기').props.onClick();
  assert.equal(judged(), '정상', '고르기 전');
  focus('엑셀1_문구 1행');
  assert.equal(judged(), '= if(Q[1] < 기준, "점검", "정상")', '고른 동안만 식');
  // 판정 칸을 고른 채 본문의 계산식·설명으로 바로 옮기면 결과 글자 하나만 보인다.
  const onFocusOf = (node) => { const element = { value: node.props.value, selectionStart: 0, selectionEnd: 0 }; node.props.onFocus({ type: 'focus', target: element, currentTarget: element }); };
  onFocusOf(all().find((node) => node.type === 'input' && node.props.value === '기준 := 100 m^3/h'));
  assert.equal(judged(), '정상', '본문 계산식으로 옮긴 뒤');
  focus('엑셀1_문구 1행');
  const description = all().find((node) => (node.type === 'textarea' || node.type === 'input') && node.props['aria-label'] === '설명');
  onFocusOf(description);
  description.props.onChange({ target: { value: `${description.props.value} 메모`, selectionStart: 0, selectionEnd: 0 } });
  assert.equal(judged(), '정상', '본문 설명을 고치는 동안');
  focus('엑셀1_문구 1행');
  focus('엑셀1_셀 2행');
  field('엑셀1_셀 2행').props.onChange({ target: { value: 'B3 ', selectionStart: 3, selectionEnd: 3 } });
  assert.equal(judged(), '정상', '다른 칸을 고치는 동안');
  const line = all().find((node) => node.type === 'input' && node.props.value === '기준 := 100 m^3/h');
  const element = { value: line.props.value, selectionStart: 0, selectionEnd: 0 };
  focus('엑셀1_문구 1행');
  line.props.onFocus({ type: 'focus', target: element, currentTarget: element });
  line.props.onChange({ target: { value: '기준 := 130 m^3/h', selectionStart: 3, selectionEnd: 3 } });
  assert.equal(judged(), '점검', '다른 식으로 옮겨 고친 뒤');
  assert.equal(await all().find((node) => node.type === 'Button' && textOf(node).trim() === '저장').props.onClick(), true);
  assert.equal(judged(), '점검', '저장하고 다시 연 뒤');
});

test('화면: 직접 문서를 열거나 MCDX를 가져오는 응답을 기다리는 사이 고친 입력은 덮지 않고 알린다(확인을 두 번 묻지 않는다)', async () => {
  const { importMcdx } = await import('../mcdx/import.mjs');
  const { greenhouse } = await import('./mcdx-synth.mjs');
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  let hold = null;
  let confirms = 0;
  const props = {
    React,
    ui,
    invoke: async (op, input) => {
      if (hold) await hold;
      if (op === 'open') return { path: input.path, name: '다른', revision: 'v1', title: '다른', blocks: [{ origin: 'b1', kind: 'calc', code: '양 := 99 L' }] };
      if (op === 'import') return { name: '환기 팬.mcdx', ...importMcdx(greenhouse(), { fileName: '환기 팬.mcdx' }) };
      throw new Error(`예상하지 못한 호출 ${op}`);
    },
    pickPath: async (options) => ({ path: options.kind === 'file' && options.extensions?.includes('mcdx') ? '환기 팬.mcdx' : '다른.md' }),
    saveDocument: async () => { throw new Error('호출하지 않아야 합니다.'); },
    openDocument: async () => ({ status: 'opened' }),
    confirm: async () => { confirms += 1; return true; },
    setCurrentFile: () => {},
    setUnsaved: () => {},
    language: 'ko',
  };
  const render = () => { reset(); return expand(Screen(props)); };
  const all = () => [...walk(render())];
  const calc = () => all().find((node) => node.type === 'input' && node.props['aria-label'] === '계산식');
  const type = (value) => calc().props.onChange({ target: { value, selectionStart: value.length, selectionEnd: value.length } });
  const notices = () => all().filter((node) => node.type === 'Notifications').flatMap((node) => node.props.items.map((item) => item.message)).join(' | ');

  await button(all().find((node) => node.props?.className === 'lm-start'), '새 계산서').props.onClick();
  type('양 := 15 L');

  for (const label of ['문서 열기', 'MCDX 가져오기']) {
    const before = confirms;
    let release;
    hold = new Promise((resolve) => { release = resolve; });
    const pending = button(render(), label).props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    render();
    type(label === '문서 열기' ? '양 := 19 L' : '양 := 21 L');
    release();
    hold = null;
    await pending;
    assert.equal(calc().props.value, label === '문서 열기' ? '양 := 19 L' : '양 := 21 L', `${label}: 고친 입력이 남는다`);
    assert.match(notices(), /사이 계산서를 고쳐서/u, label);
    assert.equal(confirms - before, 1, `${label}: 바꿀지 한 번만 묻는다`);
  }

  // 고치지 않았으면 그대로 연다.
  await button(render(), '문서 열기').props.onClick();
  assert.equal(calc().props.value, '양 := 99 L');
});

test('예제: 진입 화면의 모든 예제가 오류와 이름 경고 없이 계산되고 적합과 초과가 함께 나온다', () => {
  for (const { id, sheet } of EXAMPLES) {
    const results = evaluateSheet(sheetItems(createDraft(sheet)).map((item) => (item.kind === 'calc' ? item.text : tableItem(item.block))));
    const verdicts = [];
    for (const result of results) {
      assert.ok(result.status === 'ok' || (result.status === 'table' && !result.errors), `${id}: ${JSON.stringify(result.message ?? result)}`);
      for (const column of result.columns ?? []) for (const cell of column.cells) if (cell.shown?.text) verdicts.push(cell.shown.text);
    }
    assert.ok(verdicts.includes('적합') && verdicts.includes('초과'), id);
  }
});

test('넓게 보기: 누르면 종이가 넓어지고 이 PC에 기억하며, 문서는 바꾸지 않는다', async () => {
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  const stored = [];
  const props = {
    React, ui, invoke: async () => {}, pickPath: async () => null, saveDocument: async () => {}, openDocument: async () => ({}),
    confirm: async () => true, setCurrentFile: () => {}, setUnsaved: () => {}, language: 'ko',
    storage: { get: async () => undefined, set: async (...entry) => { stored.push(entry); } },
  };
  const render = () => { reset(); return expand(Screen(props)); };
  const root = () => [...walk(render())].find((node) => node.props?.className === 'lm-root');
  const toggle = () => [...walk(render())].find((node) => node.props?.['aria-label'] === '넓게 보기');
  await button(render(), '새 계산서').props.onClick();
  assert.equal(root().props['data-wide'], undefined);
  toggle().props.onClick();
  assert.equal(root().props['data-wide'], 'true');
  assert.equal(toggle().props['aria-pressed'], true);
  assert.equal([...walk(render())].find((node) => node.props?.['aria-label']?.startsWith('되돌리기')).props.disabled, true);
  toggle().props.onClick();
  assert.equal(root().props['data-wide'], undefined);
  assert.deepEqual(stored, [['wide', true], ['wide', false]]);
});

test('튜토리얼: 진입 화면에서 시작해 단계마다 대신 입력하면 할 일이 끝나고 다음으로 넘어간다', async () => {
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  const props = {
    React, ui, invoke: async () => {}, pickPath: async () => null, saveDocument: async () => {}, openDocument: async () => ({}),
    confirm: async () => true, setCurrentFile: () => {}, setUnsaved: () => {}, language: 'ko',
  };
  const render = () => { reset(); return expand(Screen(props)); };
  const panel = (tree, label) => [...walk(tree)].find((node) => node.type === 'aside' && node.props['aria-label'] === label);
  await button(render(), '튜토리얼: 한 줄씩 써 보기').props.onClick();
  for (const [at, step] of STEPS.entries()) {
    let aside = panel(render(), '튜토리얼');
    assert.ok(textOf(aside).includes(step.title), step.id);
    assert.ok(textOf(aside).includes(`${at + 1} / ${STEPS.length}`));
    if (step.fill) {
      assert.ok(button(aside, '건너뛰기'), `${step.id}: 하기 전에는 끝나지 않은 단계다`);
      button(aside, '대신 입력').props.onClick();
      aside = panel(render(), '튜토리얼');
      assert.ok(button(aside, '다음'), `${step.id}: ${textOf(aside)}`);
      button(aside, '다음').props.onClick();
    } else button(aside, '마치기').props.onClick();
  }
  assert.ok(textOf(panel(render(), '튜토리얼')).includes('끝까지 해 봤습니다'));
  button(panel(render(), '튜토리얼'), '이 계산서 계속 쓰기').props.onClick();
  const tree = render();
  assert.equal(panel(tree, '튜토리얼'), undefined);
  assert.ok(textOf(tree).includes('결과 OK'));
  assert.equal([...walk(tree)].filter((node) => node.props?.className === 'lm-error' || node.props?.className === 'lm-cell-error').length, 0);

  // 쓰는 법을 열면 본문에 친 글자가 함께 보이고, 닫으면 사라진다.
  const sources = () => [...walk(render())].filter((node) => node.props?.className === 'lm-source').map(textOf);
  assert.deepEqual(sources(), []);
  button(render(), '쓰는 법').props.onClick();
  assert.ok(sources().some((text) => text.includes('t_wc = vec(t_d * k_R * k_C) = ? ms')));
  assert.ok(sources().some((text) => text.includes('t_x [ms] = t_wc[1] * R_x / R_1')));
  button(render(), '쓰는 법').props.onClick();
  assert.deepEqual(sources(), []);

  // 파일 메뉴의 처음 화면으로 돌아간다.
  await button(render(), '처음 화면').props.onClick();
  assert.ok([...walk(render())].some((node) => node.props?.className === 'lm-start'));
});

// 아래 검사들이 함께 쓰는 화면: 받은 문서를 열어 놓고 줄을 누르고, 끌고, 저장한다.
async function openScreen(sheet, { invoke = async () => { throw new Error('호출하지 않아야 합니다.'); }, ...rest } = {}) {
  const Screen = await loadScreen();
  const { React, reset } = fakeReact();
  const ui = new Proxy({}, { get: (_target, name) => name });
  const props = {
    React, ui,
    invoke: async (op, input) => (op === 'open' && input.path === sheet.path ? sheet : invoke(op, input)),
    pickPath: async () => ({ path: sheet.path }), saveDocument: async () => {}, openDocument: async () => ({}),
    confirm: async () => true, setCurrentFile: () => {}, setUnsaved: () => {}, language: 'ko', ...rest,
  };
  const render = () => { reset(); return expand(Screen(props)); };
  const all = () => [...walk(render())];
  const status = () => [...walk(all().find((node) => node.type === 'ScreenLayout').props.status)].filter((node) => node.type === 'Status').map((node) => node.props.label);
  const inputs = () => all().filter((node) => node.type === 'input' && node.props['aria-label'] === '계산식');
  const values = () => inputs().map((node) => node.props.value);
  const undoButton = () => all().find((node) => node.type === 'Button' && node.props['aria-label'] === '되돌리기 (Ctrl+Z)');
  await button(render(), '문서 열기').props.onClick();
  return { render, all, status, inputs, values, undoButton };
}
const calcSheet = (code, path = '메모.md') => ({ path, name: path, revision: 'v1', title: '메모', blocks: [{ origin: 1, kind: 'heading', level: 1, text: '검토' }, { origin: 2, kind: 'calc', code, meta: null }] });

test('목차: 벗어난 판정이나 처음 보는 판정이 섞인 절은 모두 통과라고 하지 않는다', async () => {
  const mark = async (code) => {
    const { all } = await openScreen({ ...calcSheet(code), blocks: [...calcSheet(code).blocks, { origin: 3, kind: 'heading', level: 1, text: '끝' }] });
    return all().find((node) => node.props?.className === 'lm-toc-mark')?.props.title ?? null;
  };
  const verdict = (good, bad, limit) => `하중 := 12 kN\n결과 := if(하중 <= ${limit} kN, "${good}", "${bad}")`;
  assert.equal(await mark(verdict('충족', '미충족', 20)), '모두 통과');
  assert.equal(await mark(verdict('충족', '미충족', 10)), '벗어남 1');
  assert.equal(await mark(`${verdict('충족', '미충족', 20)}\n둘째 := if(하중 <= 10 kN, "충족", "다시 볼 것")`), null);
  assert.equal(await mark(`재질 := "구리"\n${verdict('충족', '미충족', 20)}`), '모두 통과', '적어 넣은 글자는 판정이 아니다');
});

test('목차: 벡터 판정과 표의 칸 수식도 세어, 하나라도 통과가 아니면 모두 통과라고 하지 않는다', async () => {
  const mark = async (code, table) => {
    const sheet = calcSheet(code);
    if (table) sheet.blocks.push({ origin: 3, kind: 'table', code: table, meta: null });
    sheet.blocks.push({ origin: 4, kind: 'heading', level: 1, text: '끝' });
    const { all } = await openScreen(sheet);
    return all().find((node) => node.props?.className === 'lm-toc-mark')?.props.title ?? null;
  };
  // 튜토리얼의 최악 조건 식에 세 경우를 한 줄로 판정한 줄과 통과인 줄을 더한 것
  const worst = (limit, bad = 'NOK') => ['R_1 := 10 kΩ', 'C_1 := 1 μF', 't_d := R_1 * C_1 * ln(2)', 'k_R := [1 - 5 %, 1, 1 + 5 %]', 'k_C := [0.9, 1, 1.1]',
    't_wc := vec(t_d * k_R * k_C) = ? ms', `t_req := ${limit} ms`, `세경우 := vec(if(t_wc >= t_req, "OK", "${bad}"))`, '상한 := if(t_wc[3] <= 9 ms, "OK", "NOK")'].join('\n');
  assert.equal(await mark(worst(6)), '벗어남 1');
  assert.equal(await mark(worst(5)), '모두 통과');
  assert.equal(await mark(worst(6, '다시 볼 것')), null);
  const cells = (word) => `| 항목 | 판정 |\n| --- | --- |\n| "가" | = if(하중 <= 20 kN, "OK", "NG") |\n| "나" | = if(하중 <= 10 kN, "OK", "${word}") |`;
  assert.equal(await mark('하중 := 12 kN', cells('다시 볼 것')), null);
  assert.equal(await mark('하중 := 12 kN', cells('탈락')), '벗어남 1');
  assert.equal(await mark('하중 := 8 kN', cells('탈락')), '모두 통과');
});

test('끌기: 조금 움직인 것은 누르기이고, 제자리로 돌아오면 쓴 글자와 되돌리기 기록이 그대로다', async () => {
  const { all, values, status, undoButton } = await openScreen(calcSheet('E := 205 GPa'));
  const literal = () => all().find((node) => node.props?.className === 'lm-literal').props;
  const event = (clientX) => ({ button: 0, clientX, pointerId: 1, shiftKey: false, preventDefault() {}, stopPropagation() {}, currentTarget: { setPointerCapture() {} } });
  const drag = (...xs) => { literal().onPointerDown(event(100)); for (const x of xs) literal().onPointerMove(event(x)); literal().onPointerUp(event(xs.at(-1))); };
  drag(105, 100);
  assert.deepEqual([values(), status(), undoButton().props.disabled], [['E := 205 GPa'], ['저장됨'], true]);
  drag(105);
  assert.deepEqual(values(), ['E := 205 GPa']);
  drag(130, 100);
  assert.deepEqual([values(), status(), undoButton().props.disabled], [['E := 205 GPa'], ['저장됨'], true]);
  drag(112);
  assert.deepEqual([values(), status()], [['E := 225 GPa'], ['저장 안 됨']]);
  undoButton().props.onClick();
  assert.deepEqual([values(), status()], [['E := 205 GPa'], ['저장됨']]);
});

test('저장 중: 새 계산서, 예제, 튜토리얼로 넘어가지 않아 저장한 파일에 다른 내용이 묶이지 않는다', async () => {
  let finish;
  const saves = [];
  const screen = await openScreen(calcSheet('a := 1 m'), {
    invoke: async (op, input) => {
      assert.equal(op, 'save');
      saves.push(input);
      await new Promise((done) => { finish = done; });
      return { path: input.path, name: input.path, revision: 'v2', title: input.title, blocks: input.blocks.map((block, index) => ({ ...block, origin: index + 1 })) };
    },
  });
  const { render, all, inputs, values, status } = screen;
  button(render(), '쓰는 법').props.onClick();
  inputs()[0].props.onChange({ target: { value: 'a := 2 m', selectionStart: 8, selectionEnd: 8 } });
  const pending = all().find((node) => node.type === 'Button' && textOf(node).trim() === '저장').props.onClick();
  const jump = button(render(), '튜토리얼로 배우기');
  assert.equal(jump.props.disabled, true);
  await jump.props.onClick();
  finish();
  await pending;
  assert.deepEqual([values(), status()], [['a := 2 m'], ['저장됨']]);
  assert.equal(saves.length, 1);
});

test('저장 중에 다른 문서로 바뀌면 늦게 온 저장 응답을 새 내용에 묶지 않는다', async () => {
  let finish;
  const other = { ...calcSheet('b := 9 m', '다른.md') };
  let pick = '메모.md';
  const { render, all, inputs, values } = await openScreen(calcSheet('a := 1 m'), {
    pickPath: async () => ({ path: pick }),
    invoke: async (op, input) => {
      if (op === 'open') return other;
      await new Promise((done) => { finish = done; });
      return { path: input.path, name: input.path, revision: 'v2', title: input.title, blocks: input.blocks.map((block, index) => ({ ...block, origin: index + 1 })) };
    },
  });
  const open = button(render(), '문서 열기'); // 저장을 누르기 전에 연 목록
  inputs()[0].props.onChange({ target: { value: 'a := 2 m', selectionStart: 8, selectionEnd: 8 } });
  const pending = all().find((node) => node.type === 'Button' && textOf(node).trim() === '저장').props.onClick();
  pick = '다른.md';
  render();
  await open.props.onClick();
  finish();
  await pending;
  assert.deepEqual(values(), ['b := 9 m']);
  assert.equal(all().find((node) => node.type === 'ScreenLayout').props.details, '다른.md');
});

test('누르고 떠나기: 글자를 바꾸지 않은 줄은 문서도 저장 상태도 바꾸지 않고, 고친 줄만 정의로 읽는다', async () => {
  const { inputs, all, values, status } = await openScreen(calcSheet('a := 1 m\nb = 3 m'));
  const event = (element) => ({ type: 'focus', currentTarget: element, target: element });
  const element = { selectionStart: 0, selectionEnd: 0, contains: () => false };
  const visit = (at, value = null) => {
    inputs()[at].props.onFocus(event(element));
    if (value !== null) inputs()[at].props.onChange({ target: { value, selectionStart: value.length, selectionEnd: value.length } });
    all().filter((node) => /\blm-row-calc\b/u.test(node.props?.className ?? ''))[at].props.onBlur({ currentTarget: element, target: element, relatedTarget: null });
  };
  const { document } = globalThis;
  globalThis.document = { activeElement: null };
  try {
    visit(1);
    assert.deepEqual([values(), status()], [['a := 1 m', 'b = 3 m'], ['계산 오류 1곳', '저장됨']]);
    visit(1, 'b = 4 m');
    assert.deepEqual([values(), status()], [['a := 1 m', 'b := 4 m'], ['저장 안 됨']]);
  } finally {
    globalThis.document = document;
  }
});
