// KaTeX의 CSS와 이 화면이 쓰는 글꼴을 typeset-style.mjs 하나로 묶는다. KaTeX 버전을 올렸을 때만 다시 돌린다.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const USED = new Set(['Main-Regular', 'Main-Bold', 'Main-Italic', 'Math-Italic', 'AMS-Regular', 'Size1-Regular', 'Size2-Regular', 'Size3-Regular', 'Size4-Regular']);
const css = readFileSync(at('../node_modules/katex/dist/katex.min.css'), 'utf8').replace(/@font-face\{[^}]*\}/gu, (rule) => {
  const name = /KaTeX_([\w-]+)\.woff2/u.exec(rule)?.[1];
  if (!USED.has(name)) return '';
  const data = readFileSync(at(`../node_modules/katex/dist/fonts/KaTeX_${name}.woff2`)).toString('base64');
  return rule.replace(/src:[^}]*/u, `src:url(data:font/woff2;base64,${data}) format("woff2")`).replace('font-display:block', 'font-display:swap');
});
writeFileSync(at('../typeset-style.mjs'), `// scripts/build-typeset-style.mjs가 만든 파일. KaTeX(MIT)의 CSS와 글꼴이다.\nexport default ${JSON.stringify(css)};\n`);
