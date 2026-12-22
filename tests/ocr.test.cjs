const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { create, act } = require('react-test-renderer');

global.IS_REACT_ACT_ENVIRONMENT = true;

// Run the installed Expo serializer. A plain {uri, name, type} used to pass
// our fetch stub even though Expo could not encode it on the phone.
function loadExpoModule(file) {
  const root = path.dirname(require.resolve('expo/package.json'));
  const source = fs.readFileSync(path.join(root, 'src/winter', file), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  }}).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, Blob, TextEncoder, Uint8Array, require: () => ({}) });
  return exports;
}
class FormData { _parts = []; }
loadExpoModule('FormData.ts').installFormDataPatch(FormData);
const { convertFormDataAsync } = loadExpoModule('fetch/convertFormData.ts');
const imageBytes = Uint8Array.from([0xff, 0xd8, 0xff, 0x00, 0x80, 0xff, 0xd9]);
class File {
  constructor(uri) {
    this.uri = uri;
    this.name = path.basename(uri);
    this.type = 'image/jpeg';
  }
  async bytes() { return imageBytes; }
}

// Exercise the registration screen and HTTP adapter together. Stub only native bridges and I/O.
async function setup(t, responses, draft, people = []) {
  const calls = [], snapshots = [], saved = [];
  const native = { StyleSheet: { create: value => value }, useWindowDimensions: () => ({ width: 390, height: 844 }), Platform: { OS: 'ios' } };
  for (const tag of ['Text', 'TextInput', 'View', 'Image', 'StatusBar', 'Modal', 'Pressable', 'ScrollView', 'KeyboardAvoidingView']) {
    native[tag] = tag;
  }
  const mocks = {
    'react-native-svg': {Svg: 'Svg', Path: 'Path'},
    './fileStore': { File },
    react: React, 'react/jsx-runtime': require('react/jsx-runtime'), 'react-native': native,
    'react-native-safe-area-context': { SafeAreaProvider: 'Provider', SafeAreaView: 'Area' },
    'expo-camera': {}, './secureStore': {}, 'expo-crypto': { randomUUID: () => 'new-id' },
    './useCardCamera': { useCardCamera: () => ({ photoUri: 'file:///card.jpg', phase: 'idle', message: '', cancel() {} }) },
    './useConversationRecording': { useConversationRecording: save => ({
      savedClips: { current: [] }, message: '', durationMillis: null,
      finish: () => save([], 'done'), saveDraft: () => save([], 'draft'),
    }) },
    './records': {
      savedMediaUri: () => 'file:///card.jpg',
      saveDraft: async (key, id, date, photo, audio, note, cardInfo, serverCardId, photoUploaded, personId, participantIds, reservedPersonId) => {
        const record = { id, capturedAt: date.toISOString(), photo, audio, note, cardInfo, serverCardId, photoUploaded, personId, participantIds, reservedPersonId };
        snapshots.push(record);
        return record;
      },
      saveRecord: async (...args) => args,
    },
  };
  async function fetch(url, options) {
    calls.push({ path: new URL(url).pathname, ...options });
    const response = responses.shift();
    if (typeof response === 'function') return response(options);
    const status = typeof response === 'number' ? response : 200;
    return { status, ok: status === 200, json: async () => response };
  }
  for (const file of ['cardInfo.ts', 'conversations.ts', 'session.ts', 'processing.ts', 'cardOcr.ts', 'people.ts', 'PersonCandidates.tsx',
    'Design.tsx', 'ParticipantPicker.tsx', 'IndustryChoices.tsx', 'CardInfoEditor.tsx', 'RegistrationScreen.tsx']) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');
    const js = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
    }}).outputText;
    const exports = {};
    mocks['./' + file.split('.')[0]] = exports;
    vm.runInNewContext(js, {
      exports, require: key => mocks[key], URL, fetch, FormData, AbortController, TypeError, Error, clearTimeout,
      setTimeout: (fn, ms) => setTimeout(fn, ms === 2000 ? 0 : ms),
      process: { env: { EXPO_PUBLIC_API_URL: 'https://api.example.test' } }, __DEV__: true,
    });
  }
  let ui;
  await act(async () => {
    ui = create(React.createElement(mocks['./RegistrationScreen'].RegistrationScreen, {
      session: { token: 'test', accountKey: 'test-1' }, draft, people, onDone: record => saved.push(record),
    }));
  });
  t.after(async () => { await act(async () => ui.unmount()); });
  const button = (label, role) => ui.root.findAllByType('Pressable').find(node =>
    (!role || node.props.accessibilityRole === role) &&
    node.findAllByType('Text').some(text => text.children.includes(label)));
  const press = async label => {
    const node = button(label);
    assert(node && !node.props.disabled, label);
    await act(async () => { await node.props.onPress(); });
  };
  const field = label => ui.root.findByProps({ accessibilityLabel: label }).props;
  const type = async (label, value) => act(async () => { field(label).onChangeText(value); });
  assert(button('写真','tab').props.accessibilityState.selected);
  assert(button('写真から読み取る'));
  await press('名刺情報');
  assert.equal(ui.root.findByType('Image').props.source.uri, 'file:///card.jpg');
  return { press, field, type, calls, saved, snapshots, button };
}

const people = [{id: 'server-7', cards: [
  {id: 'server-7', name: '見本 太郎', company: '旧会社', email: 'a@example.com', lastMetOn: '2026-11-30'},
]}];

test('server OCR links only on confirmation, checks the draft owner and tolerates a lost reply', async t => {
  const group = [{id:'person-101',cards:[{...people[0].cards[0], serverCardId:7, serverPersonId:101}]}];
  const first = await setup(t, [[], {id:8,person_id:201}, {}, {status:'done',draft:{name:'見本太郎'}}], undefined, group);
  await first.press('写真から読み取る');
  await first.press('この人物に追加');
  await first.press('下書き保存して戻る');
  assert(!first.calls.some(call => call.method === 'PATCH'));
  const draft = first.saved[0];
  assert.equal(draft.reservedPersonId, 201);
  const stale = await setup(t, [{id:8,person_id:999}, {id:8,person_id:999}], draft, group);
  await stale.press('完了');
  assert.equal(stale.calls.length,1);
  assert.equal(stale.saved.length,0);
  await stale.press('現在の所属を使う');
  await stale.press('完了');
  assert.equal(stale.saved.length,1);
  assert(!stale.calls.some(call=>call.path.endsWith('/person')));
  const next = await setup(t, [{id:8,person_id:201}, {id:101,cards:[{id:7,person_id:101}]},
    503, {id:8,person_id:101}], draft, group);
  await next.press('完了');
  assert.deepEqual(next.calls.map(call=>call.path), ['/cards/8','/people/101','/cards/8/person']);
  assert.deepEqual(JSON.parse(next.calls[2].body), {expected_person_id:201, person_id:101});
  assert.equal(next.saved.length,0);
  await next.press('完了');
  assert.equal(next.calls.length,4);
  assert.equal(next.saved[0][8],undefined);
  const separate = await setup(t, [{id:8,person_id:201}], draft, group);
  await separate.press('別人として登録');
  await separate.press('完了');
  assert.deepEqual(separate.calls.map(call=>call.path), ['/cards/8']);
  assert.equal(separate.saved[0][8],undefined);
});

test('matching OCR requires a decision, resumes the choice and patches only the new card', async t => {
  const first = await setup(t, [[], {id: 8}, {}, {status: 'done', draft: {name: '見本太郎'}}], undefined, people);
  await first.press('写真から読み取る');
  await first.press('完了');
  assert.equal(first.saved.length, 0);
  assert(!first.calls.some(call => call.method === 'PATCH'));
  await first.press('この人物に追加');
  await first.type('会社名', '新会社');
  await first.press('下書き保存して戻る');
  const next = await setup(t, [{}], first.saved[0], people);
  assert(next.button('追加先に選択済み').props.accessibilityState.checked);
  await next.press('完了');
  assert.deepEqual(next.calls.map(call => call.path), ['/cards/8']);
  assert.equal(next.saved[0][8], 'server-7');
  assert.equal(JSON.parse(next.calls[0].body).personId, undefined);
});

test('editing identity invalidates stale choice and namesakes can be saved separately', async t => {
  const screen = await setup(t, [], undefined, people);
  await screen.type('氏名', '見本 太郎');
  await screen.press('この人物に追加');
  await screen.type('メールアドレス', 'another@example.com');
  assert(!screen.button('追加先に選択済み'));
  await screen.press('別人として登録');
  await screen.press('完了');
  assert.equal(screen.saved[0][8], 'new-id');
  assert.equal(screen.calls.length, 0);
});

test('missing draft target cannot silently relink to a namesake or create a new person', async t => {
  const draft = { id: 'draft', capturedAt: new Date().toISOString(), photo: 'photo.jpg', audio: [],
    cardInfo: {name: '見本太郎', company: '', email: '', phone: '', job_title: ''}, personId: 'server-8' };
  const screen = await setup(t, [], draft, people);
  await screen.press('完了');
  assert.equal(screen.saved.length, 0);
  await screen.press('別人として登録');
  await screen.press('下書き保存して戻る');
  const next = await setup(t, [], screen.saved[0], people);
  assert(next.button('別人として登録（選択中）').props.accessibilityState.checked);
  await next.press('完了');
  assert.equal(next.saved[0][8], 'draft');
});

test('industry survives OCR and draft resumption, and can be cleared before confirmation', async t => {
  const first = await setup(t, [[], {id: 7}, {}, {status: 'done', draft: {name: '見本'}}]);
  await first.press('業界を選択');
  await first.press('製造');
  await first.press('写真から読み取る');
  await first.press('下書き保存して戻る');
  assert.equal(first.saved[0].cardInfo.industry, '製造');
  const resumed = await setup(t, [{}], first.saved[0]);
  await resumed.press('業界を選択');
  assert(resumed.button('製造', 'radio').props.accessibilityState.checked);
  await resumed.type('業界名', '  農林水産  ');
  await resumed.press('完了');
  assert.equal(JSON.parse(resumed.calls.at(-1).body).industry, '農林水産');
  const cleared = await setup(t, [{}], first.saved[0]);
  await cleared.press('業界を選択');
  await cleared.press('未設定');
  await cleared.press('完了');
  assert.equal(JSON.parse(cleared.calls.at(-1).body).industry, null);
});

test('OCR fills empty fields, preserves manual edits and saves the resumed draft to the same card', async t => {
  const first = await setup(t, [[], {id: 7}, {}, {status: 'queued'}, {status: 'running'},
    {status: 'done', draft: {name: '読み取り', company: '会社', department: '営業部', phone: null}}]);
  await first.type('会社名', '入力済み');
  await first.press('写真から読み取る');
  assert(first.calls.every(call => call.headers.Authorization === 'Bearer test'));
  assert.equal(first.calls[2].path, '/cards/7/image');
  assert.equal(first.calls[2].body.get('file').uri, 'file:///card.jpg');
  assert.equal(first.calls[2].headers['Content-Type'], undefined);
  assert.equal(first.field('氏名').value, '読み取り');
  assert.equal(first.field('会社名').value, '入力済み');
  assert.equal(first.field('部署').value, '営業部');
  assert.equal(first.field('電話番号').value, '');
  await first.type('氏名', '訂正後');
  await first.press('下書き保存して戻る');
  assert.equal(first.saved[0].serverCardId, 7);
  const next = await setup(t, [503, {}], first.saved[0]);
  assert.equal(next.field('氏名').value, '訂正後');
  await next.press('完了');
  assert.equal(next.saved.length, 0);
  assert.equal(next.snapshots.at(-1).cardInfo.name, '訂正後');
  await next.press('完了');
  assert.deepEqual(next.calls.map(call => [call.method, call.path]), [['PATCH', '/cards/7'], ['PATCH', '/cards/7']]);
  assert.deepEqual(JSON.parse(next.calls[1].body), {
    name: '訂正後', company: '入力済み', department: '営業部', email: null, phone: null, job_title: null,
  });
  assert.equal(next.saved.length, 1);
});

test('retry from a draft sends the photo bytes in the Expo multipart file field', async t => {
  const draft = { id: 'draft', capturedAt: new Date().toISOString(), photo: 'photo.jpg',
    audio: [], serverCardId: 11, photoUploaded: false };
  const screen = await setup(t, [{}, {status: 'done', draft: {name: '見本'}}], draft);
  await screen.press('写真');
  await screen.press('写真から読み取る');
  assert(screen.button('名刺情報','tab').props.accessibilityState.selected);
  assert.equal(screen.calls[0].path, '/cards/11/image');
  const { body, boundary } = await convertFormDataAsync(screen.calls[0].body);
  const form = await new Response(body, {
    headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary },
  }).formData();
  const file = form.get('file');
  assert.equal(file.name, 'card.jpg');
  assert.equal(file.type, 'image/jpeg');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), imageBytes);
  assert.equal(screen.field('氏名').value, '見本');
});

test('save a draft while OCR runs, then retry the same image without uploading again', async t => {
  const screen = await setup(t, [[], {id: 7}, {}, ({signal}) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(Error('aborted')));
  })]);
  await screen.type('会社名', '手入力');
  await act(async () => { void screen.button('写真から読み取る').props.onPress(); });
  await screen.press('下書き保存して戻る');
  assert.equal(screen.saved[0].photoUploaded, true);
  const next = await setup(t, [{status:'failed'}, {status:'queued'},
    {status:'done',draft:{name:'再読込',company:'候補'}}],screen.saved[0]);
  await next.press('写真から読み取る');
  assert.deepEqual(next.calls.map(call=>call.path),['/cards/7/ocr','/cards/7/ocr/retry','/cards/7/ocr']);
  assert.equal(next.field('氏名').value,'再読込');
  assert.equal(next.field('会社名').value,'手入力');
});

test('failed OCR allows manual completion after checking the required name', async t => {
  const screen = await setup(t, [[], {id: 9}, {}, {status: 'failed'}, {}]);
  await screen.press('写真から読み取る');
  await screen.press('完了');
  assert.equal(screen.saved.length, 0);
  assert(screen.field('氏名').editable);
  await screen.type('氏名', '手入力');
  await screen.press('完了');
  assert.equal(JSON.parse(screen.calls.at(-1).body).name, '手入力');
  assert.equal(screen.saved.length, 1);
});

test('rejected photo can be kept locally while manually entered fields are saved', async t => {
  const screen = await setup(t, [[], {id: 8}, 413, {}]);
  await screen.press('写真から読み取る');
  await screen.type('氏名', '手入力');
  await screen.press('完了');
  assert.equal(screen.calls.filter(call => call.path.endsWith('/image')).length, 1);
  assert.equal(screen.calls.at(-1).method, 'PATCH');
  assert.equal(screen.saved[0][3], 'file:///card.jpg');
  assert.equal(screen.saved[0][10], false);
});

test('cancelling pending OCR releases the form and keeps typed values', async t => {
  const screen = await setup(t, [[], {id: 4}, {}, ({signal}) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(Error('aborted')));
  })]);
  await screen.type('氏名', '保持する');
  let read;
  await act(async () => { read = screen.button('写真から読み取る').props.onPress(); });
  assert(screen.button('完了').props.disabled);
  await screen.press('読み取り中… 中止する');
  await read;
  assert(screen.field('氏名').editable);
  assert.equal(screen.field('氏名').value, '保持する');
  assert(screen.calls.at(-1).signal.aborted);
});
