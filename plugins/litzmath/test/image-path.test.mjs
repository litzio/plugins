import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { imageFile } from '../image-path.mjs';

// 파일 대신 표로 답하는 fs. files: 경로 → 'file' | 'dir' | { link }. 부른 경로를 모두 적는다.
function fakeFs(files) {
  const calls = [];
  const find = (name, target) => {
    calls.push(`${name} ${target}`);
    const entry = files[target];
    if (!entry) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return entry;
  };
  return {
    calls,
    lstatSync: (target) => { const entry = find('lstat', target); return { isSymbolicLink: () => typeof entry === 'object' }; },
    readlinkSync: (target) => find('readlink', target).link,
    realpathSync: (target) => { find('realpath', target); return target; },
  };
}
const windows = (documentPath, url, files) => {
  const fs = fakeFs(files);
  return { file: imageFile(documentPath, url, { fs, path: path.win32 }), calls: fs.calls };
};

test('그림 주소: 네트워크, 장치, 드라이브, 상위 폴더, 인코딩한 구분자는 파일을 찾아보기 전에 거부한다', () => {
  const refused = [
    '\\\\files.example.invalid\\share\\a.png', '//files.example.invalid/share/a.png', '%5C%5Cfiles.example.invalid%5Cshare%5Ca.png',
    '%2F%2Ffiles.example.invalid%2Fshare%2Fa.png', '%5c/files.example.invalid/share/a.png', '/%5Cfiles.example.invalid/share/a.png',
    '%255C%255Cfiles.example.invalid%255Cshare%255Ca.png', '%252F%252Ffiles.example.invalid/a.png',
    '\\\\?\\C:\\a.png', '\\\\.\\pipe\\a.png', '%5C%5C%3F%5CUNC%5Cfiles.example.invalid%5Cshare%5Ca.png', '\\??\\C:\\a.png',
    'C:\\a.png', 'C:a.png', 'C%3A%5Ca.png', 'c%3Aa.png', '/a.png', '\\a.png', 'file:///C:/a.png', 'https://example.invalid/a.png', 'a.png:stream.png',
    '../a.png', '..\\a.png', '%2e%2e/a.png', '.%2E/a.png', 'b/../../a.png', 'b/../a.png', 'b%2F..%2F..%2Fa.png', '.. /a.png', '.../a.png', 'b/..',
    'NUL', 'con.png', 'b/COM1.png', 'a%00.png', '%', '%E0%A4%A.png', '', '?a.png', '.', './',
  ];
  for (const url of refused) assert.deepEqual(windows('C:\\문서\\메모.md', url, {}), { file: null, calls: [] }, url);
  for (const url of [null, undefined, 3, {}]) assert.equal(windows('C:\\문서\\메모.md', url, {}).file, null);
});

test('그림 주소: 문서가 있는 폴더 안의 상대 경로는 네트워크 폴더에서도 보인다', () => {
  for (const folder of ['C:\\문서', 'Z:\\', 'Z:\\업무', '\\\\server.example.invalid\\share', '\\\\server.example.invalid\\share\\업무', '\\\\?\\C:\\문서']) {
    const inside = (...names) => path.win32.join(folder, ...names);
    const files = { [folder]: 'dir', [path.win32.dirname(inside('메모.md'))]: 'dir', [inside('그림')]: 'dir', [inside('그림', 'a b.png')]: 'file', [inside('100% 측정.png')]: 'file', [inside('..a.png')]: 'file' };
    for (const url of ['그림/a%20b.png', './그림/a b.png', '그림\\a b.png', '그림/a%20b.png?v=2#x']) {
      const { file, calls } = windows(inside('메모.md'), url, files);
      assert.equal(file, inside('그림', 'a b.png'), `${folder} ${url}`);
      assert.ok(calls.every((call) => call.includes(folder)), calls.join('\n'));
    }
    assert.equal(windows(inside('메모.md'), '100%25%20측정.png', files).file, inside('100% 측정.png'));
    assert.equal(windows(inside('메모.md'), '..a.png', files).file, inside('..a.png'));
    assert.equal(windows(inside('메모.md'), '없음.png', files).file, null);
  }
});

test('그림 주소: 연결은 따라가지 않고 읽어, 폴더 안을 가리킬 때만 받는다', () => {
  const base = { 'C:\\문서': 'dir', 'C:\\문서\\그림': 'dir', 'C:\\문서\\그림\\a.png': 'file' };
  const link = (to, url = '연결/a.png') => windows('C:\\문서\\메모.md', url, { ...base, 'C:\\문서\\연결': { link: to } });
  for (const to of ['그림', '.\\그림', 'C:\\문서\\그림', 'C:\\문서\\그림\\']) assert.equal(link(to).file, 'C:\\문서\\그림\\a.png', to);
  assert.equal(link('그림\\a.png', '연결').file, 'C:\\문서\\그림\\a.png');
  for (const to of ['..\\바깥', 'C:\\바깥', 'C:\\문서2', 'D:\\', '\\\\files.example.invalid\\share', '\\\\?\\UNC\\files.example.invalid\\share', '..', 'C:\\문서', '연결']) {
    const { file, calls } = link(to);
    assert.equal(file, null, to);
    assert.ok(calls.every((call) => /^\w+ C:\\문서(?:$|\\)/u.test(call)), `${to}: ${calls.join(', ')}`);
  }
});

test('그림 주소: 확인하는 사이 실제 경로가 폴더 밖이면 읽지 않는다', () => {
  const fs = fakeFs({ 'C:\\문서': 'dir', 'C:\\문서\\a.png': 'file' });
  fs.realpathSync = (target) => (target.endsWith('a.png') ? 'C:\\바깥\\a.png' : target);
  assert.equal(imageFile('C:\\문서\\메모.md', 'a.png', { fs, path: path.win32 }), null);
});
