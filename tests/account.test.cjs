const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const React = require('react');
const { create, act } = require('react-test-renderer');
const ts = require('typescript');

global.IS_REACT_ACT_ENVIRONMENT = true;

test('sign-in, session restore, sign-out, account switching and invalid sessions', async t => {
  const secure = new Map();
  const store = {
    getItemAsync: async key => secure.get(key) ?? null,
    setItemAsync: async (key, value) => secure.set(key, value),
    deleteItemAsync: async key => secure.delete(key),
  };
  const env = { EXPO_PUBLIC_API_URL: 'https://api.example.test' };
  const password = 'テスト +&=pass';
  let offline = false, rejectMe = false, rejectCards = false;
  const scopeReads = [];
  const modules = new Map();
  const native = { StyleSheet: {create: value => value}, AppState: {addEventListener: () => ({remove() {}})} };
  for (const name of ['Text', 'TextInput', 'Pressable', 'ScrollView', 'View', 'StatusBar', 'FlatList']) native[name] = name;
  const reply = (status, data) => ({status, ok: status === 200, json: async () => data});
  async function fetchApi(url, options) {
    const {pathname, searchParams} = new URL(url);
    if (offline) throw new TypeError('offline');
    if (pathname === '/auth/login') {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers['Content-Type'], 'application/x-www-form-urlencoded');
      const form = new URLSearchParams(options.body);
      const email = form.get('username');
      if (form.get('password') !== password) return reply(401);
      assert(['a@example.test', 'b@example.test'].includes(email));
      return reply(200, {access_token: 'test-' + email[0], token_type: 'bearer', expires_in: 3600});
    }
    const header = options.headers.Authorization;
    assert(['Bearer test-a', 'Bearer test-b'].includes(header));
    const who = header.slice(-1);
    if (pathname === '/users/me') return rejectMe ? reply(401) : reply(200, {id: who === 'a' ? 1 : 2, email: who + '@example.test'});
    assert.equal(pathname, '/cards');
    assert.equal(searchParams.get('limit'), '100');
    if (rejectCards) return reply(401);
    return reply(200, [
      {id: 1, name: who + '-server', company: null, created_at: '2026-12-10T09:00:00Z'},
      {id: 2, name: '確定済み', created_at: '2026-12-10T09:00:00Z'},
      {id: 3, name: '読み取り下書き-12345678-1234-1234-1234-123456789abc', created_at: '2026-12-10T09:00:00Z'},
    ]);
  }

  function load(file) {
    if (modules.has(file)) return modules.get(file);
    const output = {};
    modules.set(file, output);
    const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
      compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX},
    }).outputText;
    function resolve(name) {
      if (name === 'react' || name === 'react/jsx-runtime') return require(name);
      if (name === 'expo-secure-store') return store;
      if (name === 'expo-crypto') return {CryptoDigestAlgorithm: {SHA256: 'sha256'},
        digestStringAsync: async (algorithm, value) => createHash(algorithm).update(value).digest('hex')};
      if (name === 'react-native') return native;
      if (name === 'react-native-safe-area-context') return {SafeAreaView: 'SafeAreaView', SafeAreaProvider: 'SafeAreaProvider'};
      if (name.endsWith('/records')) return {loadRecords: async key => {
        scopeReads.push(key);
        return {records: [
          {id: 'local', lastMetOn: '2026-12-10', note: key.endsWith('-1') ? 'Aの記録' : 'Bの記録'},
          {id: 'linked', serverCardId: 2, lastMetOn: '2026-12-10', cardInfo: {name: '確定済み', company: ''}},
        ], unreadable: 0};
      }};
      if (name.endsWith('Screen')) return {};
      if (name.endsWith('.png')) return 1;
      const relative = path.join(path.dirname(file), name);
      return load(relative + (name.endsWith('AccountGate') ? '.tsx' : '.ts'));
    }
    vm.runInNewContext(js, {exports: output, require: resolve, fetch: fetchApi, process: {env}, __DEV__: true,
      URL, TypeError, Error, FormData, AbortController, setTimeout, clearTimeout});
    return output;
  }
  const App = load('App.tsx').default;
  let ui;
  async function restart() {
    if (ui) await act(async () => ui.unmount());
    await act(async () => { ui = create(React.createElement(App)); });
  }
  t.after(async () => { if (ui) await act(async () => ui.unmount()); });
  const hasText = value => ui.root.findAllByType('Text').some(node => node.children.includes(value));
  const cards = () => ui.root.findByType('FlatList').props.data;
  async function press(label) {
    const button = ui.root.findAllByType('Pressable').find(node => node.findAllByType('Text').some(text => text.children.includes(label)));
    assert(button && !button.props.disabled, label);
    await act(async () => { await button.props.onPress(); });
  }
  async function login(email, secret) {
    const field = label => ui.root.findByProps({accessibilityLabel: label});
    await act(async () => {
      field('メールアドレス').props.onChangeText(email);
      field('パスワード').props.onChangeText(secret);
    });
    await press('サインイン');
  }
  await restart();
  assert(hasText('サインイン'));
  assert.equal(scopeReads.length, 0);
  await login('a@example.test', 'wrong');
  assert(hasText('メールアドレスまたはパスワードが違います。'));
  await login('a@example.test', password);
  assert(cards().some(card => card.name === 'a-server'));
  assert.equal(cards().filter(card => card.name === '確定済み').length, 1);
  assert(!cards().some(card => card.name.startsWith('読み取り下書き-')));
  assert(cards().some(card => card.note === 'Aの記録'));
  assert(![...secure.values()].join('').includes(password));
  await restart();
  assert(hasText('a@example.test'));
  offline = true;
  await restart();
  assert.equal(ui.root.findAllByType('FlatList').length, 0);
  assert.equal(secure.size, 1);
  offline = false;
  await press('もう一度確認');
  assert(hasText('a@example.test'));
  await press('サインアウト');
  assert.equal(secure.size, 0);
  assert.equal(ui.root.findAllByType('FlatList').length, 0);
  await login('b@example.test', password);
  assert(cards().some(card => card.name === 'b-server'));
  assert(cards().some(card => card.note === 'Bの記録'));
  assert(!cards().some(card => card.note === 'Aの記録' || card.name === 'a-server'));
  rejectMe = true;
  await restart();
  assert(hasText('セッションが無効です。もう一度サインインしてください。'));
  assert.equal(secure.size, 0);
  rejectMe = false;
  rejectCards = true;
  await login('b@example.test', password);
  assert(hasText('サインイン'));
  assert.equal(secure.size, 0);
  rejectCards = false;
  await login('b@example.test', password);
  const [key, raw] = [...secure.entries()][0];
  secure.set(key, JSON.stringify({...JSON.parse(raw), expiresAt: Date.now() - 1}));
  await restart();
  assert(hasText('サインイン'));
  assert.equal(secure.size, 0);
});
