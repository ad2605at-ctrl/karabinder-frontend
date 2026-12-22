// PC（ブラウザ）用の保存層のテスト。
// expo-file-system / expo-secure-store は web では空のスタブなので、
// src/fileStore.web.ts と src/secureStore.web.ts で置き換えている。
// ここでは localStorage を差し替えて、その振る舞いを確かめる。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(file) {
  const source = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const output = {};
  new Function('exports', 'require', js)(output, () => ({}));
  return output;
}

/** ブラウザの localStorage の代わり。 */
function fakeWindow() {
  const items = new Map();
  const storage = {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, String(value)); },
    removeItem: key => { items.delete(key); },
  };
  // 端末内の保存は localStorage、トークンは sessionStorage を使う
  global.window = { localStorage: storage, sessionStorage: storage };
  return items;
}

test('ディレクトリは途中の階層ごと作られ、一覧に出る', () => {
  fakeWindow();
  const { Directory, File, Paths } = load('fileStore.web.ts');
  const account = new Directory(Paths.document, 'karabinder-accounts', 'me');
  assert.equal(account.exists, false);
  account.create();
  assert.equal(account.exists, true);
  // 途中の階層も作られている
  assert.equal(new Directory(Paths.document, 'karabinder-accounts').exists, true);

  const drafts = new Directory(account, 'drafts');
  drafts.create();
  assert.deepEqual(account.list().map(entry => entry.name), ['drafts']);
  assert.equal(account.list()[0] instanceof Directory, true);
});

test('ファイルの書き込み・読み出し・大きさ・削除', async () => {
  fakeWindow();
  const { Directory, File, Paths } = load('fileStore.web.ts');
  const directory = new Directory(Paths.document, 'a');
  directory.create();
  const file = new File(directory, 'note.json');
  await file.write('{"note":"あ"}');
  assert.equal(file.exists, true);
  assert.equal(await file.text(), '{"note":"あ"}');
  // UTF-8 のバイト数（「あ」は 3 バイト）
  assert.equal(file.size, 14);
  assert.equal(file.name, 'note.json');
  file.delete();
  assert.equal(file.exists, false);
});

test('ディレクトリを消すと、その下のファイルも消える', async () => {
  fakeWindow();
  const { Directory, File, Paths } = load('fileStore.web.ts');
  const directory = new Directory(Paths.document, 'b');
  directory.create();
  const file = new File(directory, 'x.txt');
  await file.write('x');
  directory.delete();
  assert.equal(file.exists, false);
  assert.equal(directory.exists, false);
});

test('move はディレクトリの中身ごと移し、元は残らない', async () => {
  fakeWindow();
  const { Directory, File, Paths } = load('fileStore.web.ts');
  const pending = new Directory(Paths.document, '.pending-1');
  pending.create();
  await new File(pending, 'record.json').write('{}');
  await pending.move(new Directory(Paths.document, '1'));
  assert.equal(pending.exists, false);
  assert.equal(new File(Paths.document, '1', 'record.json').exists, true);
});

test('move の行き先は、File と Directory で同じ規則になる', async () => {
  fakeWindow();
  const { Directory, File, Paths } = load('fileStore.web.ts');
  const box = new Directory(Paths.document, 'box');
  box.create();

  // 相手が「既にあるディレクトリ」なら、その下に同じ名前で入る
  const file = new File(Paths.document, 'note.json');
  await file.write('{}');
  await file.move(box);
  assert.equal(new File(box, 'note.json').exists, true);
  assert.equal(file.exists, false);

  const folder = new Directory(Paths.document, 'folder');
  folder.create();
  await new File(folder, 'a.json').write('a');
  await folder.move(box);
  assert.equal(new File(box, 'folder', 'a.json').exists, true, 'ディレクトリも下に入る');
  assert.equal(folder.exists, false);
});

test('move の行き先が無ければ、名前を変える', async () => {
  fakeWindow();
  const { Directory, File, Paths } = load('fileStore.web.ts');
  const pending = new Directory(Paths.document, '.pending-1');
  pending.create();
  await new File(pending, 'record.json').write('{}');
  // records.ts の使い方。行き先はまだ無いので「名前を変える」になる
  await pending.move(new Directory(Paths.document, '1'));
  assert.equal(new File(Paths.document, '1', 'record.json').exists, true);
  assert.equal(new Directory(Paths.document, '1', '.pending-1').exists, false, '下に入ってはいけない');
  assert.equal(pending.exists, false);
});

test('別のタブが書き換えたら、次に読むときに気づく', async () => {
  const items = fakeWindow();
  const { Directory, Paths } = load('fileStore.web.ts');
  const directory = new Directory(Paths.document, 'g');
  assert.equal(directory.exists, false);
  // 別のタブが直接書き換えた状況
  items.set('karabinder-files', JSON.stringify({ '/document': { kind: 'dir' }, '/document/g': { kind: 'dir' } }));
  assert.equal(directory.exists, true, 'キャッシュが残っていると false のままになる');
});

test('バイト列の書き込みは、理由の分かる例外にする', async () => {
  fakeWindow();
  const { Directory, File, Paths } = load('fileStore.web.ts');
  const directory = new Directory(Paths.document, 'c');
  directory.create();
  await assert.rejects(() => new File(directory, 'photo.jpg').write(new Uint8Array([1, 2])),
    /対応していません/);
});

test('localStorage が使えないときは、読み書きで落ちない', () => {
  global.window = undefined;
  const { Directory, Paths } = load('fileStore.web.ts');
  const directory = new Directory(Paths.document, 'd');
  assert.equal(directory.exists, false);
  assert.deepEqual(directory.list(), []);
});

test('容量を超えたら、保存できなかったことを呼び出し側に伝える', async () => {
  fakeWindow();
  // ブラウザが容量超過で投げる状況を作る
  global.window.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  const { Directory, File, Paths } = load('fileStore.web.ts');
  const directory = new Directory(Paths.document, 'e');
  // 黙って成功したことにせず、理由の分かる例外にする
  assert.throws(() => directory.create(), /これ以上保存できません/);
  await assert.rejects(() => new File(Paths.document, 'e', 'x.json').write('{}'),
    /これ以上保存できません/);
});

test('localStorage が使えないブラウザでは、保存しようとすると落ちる', () => {
  global.window = undefined;
  const { Directory, Paths } = load('fileStore.web.ts');
  assert.throws(() => new Directory(Paths.document, 'f').create(), /これ以上保存できません/);
});

test('トークンは sessionStorage に置き、保存・読み出し・削除ができる', async () => {
  fakeWindow();
  const store = load('secureStore.web.ts');
  assert.equal(await store.readSecret('token'), null);
  await store.saveSecret('token', 'abc');
  assert.equal(await store.readSecret('token'), 'abc');
  await store.removeSecret('token');
  assert.equal(await store.readSecret('token'), null);
});

test('トークンは localStorage には残さない（閉じたら消える）', async () => {
  const items = fakeWindow();
  // sessionStorage だけ別物にして、どちらに書かれるかを見る
  const session = new Map();
  global.window.sessionStorage = {
    getItem: key => session.get(key) ?? null,
    setItem: (key, value) => { session.set(key, String(value)); },
    removeItem: key => { session.delete(key); },
  };
  const store = load('secureStore.web.ts');
  await store.saveSecret('karabinder.session.x', '{"token":"abc"}');
  assert.equal(session.get('karabinder.session.x'), '{"token":"abc"}');
  assert.equal(items.has('karabinder.session.x'), false, 'localStorage に残ってはいけない');
});

test('localStorage が使えないブラウザでは、理由の分かる例外にする', async () => {
  global.window = undefined;
  const store = load('secureStore.web.ts');
  await assert.rejects(() => store.saveSecret('token', 'abc'), /保存できません/);
  assert.equal(await store.readSecret('token'), null);
});

// --- CSV の書き出し（PC） ---

/** <a download> と Blob を見張る、最小限のブラウザの代わり。 */
function fakeDocument() {
  const clicks = [], revoked = [], created = [];
  const body = { appendChild() {}, removeChild() {} };
  global.document = {
    body,
    createElement: () => {
      const link = { href: '', download: '', click() { clicks.push({ href: this.href, download: this.download }); }, remove() {} };
      return link;
    },
  };
  global.Blob = class { constructor(parts, options) { this.parts = parts; this.type = options?.type; created.push(this); } };
  global.URL = { createObjectURL: blob => { return 'blob:' + blob.parts[0].length; }, revokeObjectURL: url => revoked.push(url) };
  return { clicks, revoked, created };
}

test('CSV はブラウザのダウンロードとして保存される', async () => {
  const seen = fakeDocument();
  const { shareCsv } = load('csvFile.web.ts');
  const message = await shareCsv('\uFEFFa,b\r\n1,2\r\n', new AbortController().signal);
  assert.match(message, /ダウンロード/);
  assert.equal(seen.clicks.length, 1);
  assert.match(seen.clicks[0].download, /^karabinder-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.equal(seen.created[0].type, 'text/csv;charset=utf-8');
});

test('BOM は makeCsv が付けたものだけで、二重に付かない', async () => {
  const seen = fakeDocument();
  const { shareCsv } = load('csvFile.web.ts');
  await shareCsv('\uFEFFa,b\r\n', new AbortController().signal);
  const text = seen.created[0].parts[0];
  assert.equal(text.startsWith('\uFEFF'), true);
  assert.equal(text.startsWith('\uFEFF\uFEFF'), false);
});

test('取り消し済みなら、保存を始めない', async () => {
  const seen = fakeDocument();
  const { shareCsv } = load('csvFile.web.ts');
  const controller = new AbortController();
  controller.abort();
  assert.equal(await shareCsv('a,b\r\n', controller.signal), '');
  assert.equal(seen.clicks.length, 0);
});
