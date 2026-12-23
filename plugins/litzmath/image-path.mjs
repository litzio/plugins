// 문서가 가리키는 그림의 실제 경로. 받은 문서의 주소는 믿지 않는다.
// 네트워크 경로는 존재만 확인해도 접속이 나가므로, 파일을 찾기 전에 글자로 먼저 거른다.

import nodeFs from 'node:fs';
import nodePath from 'node:path';

const LINK_LIMIT = 16;
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³])\s*(?:\.|$)/iu;

// 주소를 풀어 문서 폴더 아래의 경로 조각으로 나눈다. 절대·드라이브·네트워크·장치 경로, 웹 주소, ‘..’, 인코딩한 구분자, 두 번 인코딩한 값은 null이다.
function segmentsOf(url) {
  const raw = url.split(/[?#]/u)[0];
  if (!raw || /%(?:2f|5c|3a|00)/iu.test(raw)) return null;
  let text;
  try {
    text = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (/%[\da-f]{2}/iu.test(text) || /[:\u0000-\u001f]/u.test(text) || /^[\\/]/u.test(text)) return null;
  const segments = text.split(/[\\/]+/u).filter((segment) => segment && segment !== '.');
  // Windows는 이름 끝의 점과 빈칸을 뗀다. ‘.. ’, ‘...’처럼 쓴 것도 받지 않는다.
  if (!segments.length || segments.some((segment) => /^[. ]+$/u.test(segment) || DEVICE.test(segment))) return null;
  return segments;
}

// 문서 폴더 안에 실제로 있는 그림 파일의 경로. 없거나 밖을 가리키면 null이다.
export function imageFile(documentPath, url, { fs = nodeFs, path = nodePath } = {}) {
  const segments = typeof url === 'string' ? segmentsOf(url) : null;
  if (!segments) return null;
  const folder = path.dirname(documentPath);
  const within = (root, target) => {
    const from = path.relative(root, target);
    return from !== '' && from !== '..' && !from.startsWith(`..${path.sep}`) && !path.isAbsolute(from);
  };
  try {
    const home = fs.realpathSync(folder); // 문서를 이미 읽은 폴더다
    let rest = segments;
    let at = folder;
    // 연결(심볼릭 링크, 정션)은 따라가지 않고 가리키는 곳을 글자로 읽어, 폴더 안일 때만 그 자리에서 다시 걷는다.
    for (let links = 0; rest.length;) {
      const next = path.join(at, rest[0]);
      if (!within(folder, next)) return null;
      if (!fs.lstatSync(next).isSymbolicLink()) {
        at = next;
        rest = rest.slice(1);
        continue;
      }
      if ((links += 1) > LINK_LIMIT) return null;
      const target = path.resolve(at, fs.readlinkSync(next));
      const root = [folder, home].find((item) => within(item, target));
      if (!root) return null;
      rest = [...path.relative(root, target).split(path.sep), ...rest.slice(1)];
      at = folder;
    }
    const file = fs.realpathSync(at);
    return within(home, file) ? file : null;
  } catch {
    return null;
  }
}
