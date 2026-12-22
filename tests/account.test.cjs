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
  const searches = [];
  let searchStatus = 200, searchRows = [], waitSearch;
  let industry = '製造';
  const server = {id: 4, name: '過去の氏名', company: '以前の会社', phone:'03-0000-0000', created_at: '2026-11-01T08:00:00Z'};
  const conversations = [
    {id: 21, card_id: 4, tags:[], met_at: '2026-11-01T08:00:00Z', event_name: '展示会', summary: '初回の要約',
      audio_url:'/conversations/21/audio', pain_points:['二重入力', '二重入力', '在庫不足']},
    {id: 22, card_id: 4, tags:[], met_at: '2026-10-10T08:00:00Z', summary: '他の要約'},
  ];
  const notes = [{id:31, card_id:4, body:'初回のメモ'}, {id:32, card_id:4, body:'別のメモ'}];
  const linked = {id:2, name:'確定済み', created_at:'2026-12-10T09:00:00Z'};
  let dropResponse = false;
  let conversationPosts = 0;
  const edits = [];
  const conversationTags = new Map();
  const tagWrites = [];
  let tagSequence=100;
  const personLinks = new Map();
  const personCards = [], moves = [];
  let sharedMeeting;
  const deletes = [];
  let deletionStatus;
  let missingLinked = false;
  const registrations = [], participantPuts = [];
  const actionStore = new Map();
  let failActionSave = false;
  let linkFailure, linkWrites = 0;
  const cardTags = [{id:1,name:'名刺の候補',source:'auto'}];
  let failTagSave = false;
  const scopeReads = [];
  const modules = new Map();
  const stateListeners = new Set();
  const native = { StyleSheet: {create: value => value}, useWindowDimensions: () => ({ width: 390, height: 844 }), AppState: {addEventListener: (_, fn) => {
    stateListeners.add(fn);
    return { remove: () => stateListeners.delete(fn) };
  }} };
  const players = [], files = [], reads = [];
  let delayTranscript, delayAudio, invalidCard = false, aiComplete = false;
  const audio = {
    setAudioModeAsync: async () => {},
    createAudioPlayer(uri) {
      const player = {
        uri, released:false, playing:false,
        addListener(_, listener) { this.emit = listener; return {remove() {}}; },
        play() { this.playing = true; this.emit({playing:true, isLoaded:true, currentTime:1, duration:6}); },
        pause() { this.playing = false; this.emit({playing:false, isLoaded:true, currentTime:2, duration:6}); },
        release() { assert(!this.released); this.released = true; },
      };
      players.push(player);
      return player;
    },
  };
  const exportsShared = [];
  const mailRequests = [], clipboard = [];
  let mailStatus = 200, waitForMail, invalidMail = false, failCopy = false;
  let shareAction = 'dismissedAction', exportStatus = 200;
  native.Platform = {OS:'ios'};
  native.Share = {dismissedAction:'dismissedAction', share:async ({url}) => {
    const file = files.findLast(item => item.uri === url && item.exists);
    exportsShared.push(file.csv);
    if (shareAction === 'error') throw Error();
    return {action:shareAction};
  }};
  class CacheFile {
    constructor(dir, name) { this.uri = dir + name; files.push(this); }
    create() { this.exists = true; }
    async write(csv) { await Promise.resolve(); this.csv = csv; }
    delete() { this.exists = false; }
    writableStream() { return new WritableStream({write: bytes => { this.size = bytes.length; }}); }
  }
  for (const name of ['Text', 'TextInput', 'Pressable', 'ScrollView', 'View', 'StatusBar', 'FlatList', 'Modal', 'Image']) native[name] = name;
  const reply = (status, data) => ({status, ok: status >= 200 && status < 300, json: async () => data});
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
    if (pathname === '/teams/me') return reply(404,{detail:'チームに入っていません'});
    if (pathname.endsWith('/sharing')) return reply(200,{share_scope:'private',recording_share_scope:'private'});
    if (pathname.startsWith('/people/')) {
      const id = Number(pathname.split('/')[2]);
      const cards = personCards.filter(card => card.person_id === id);
      return cards.length ? reply(200, structuredClone({id,cards})) : reply(404);
    }
    const moving = personCards.find(card => pathname === '/cards/' + card.id + '/person');
    if (moving) {
      assert.equal(options.method,'PATCH');
      const body = JSON.parse(options.body);
      moves.push([moving.id,body]);
      if (moving.person_id !== body.expected_person_id) return reply(409);
      moving.person_id = body.person_id ?? 303;
      return reply(200,{...moving});
    }
    const personCard = personCards.find(card => pathname === '/cards/' + card.id);
    if (personCard && options.method === 'DELETE') {
      deletes.push([personCard.id,searchParams.get('keep_unassigned')]);
      if (deletionStatus) return reply(deletionStatus,{code:'last_participant',conversation_ids:[0]});
      if (sharedMeeting?.participant_card_ids.includes(personCard.id)) {
        if (searchParams.get('keep_unassigned') !== 'true') {
          return reply(409,{code:'last_participant',conversation_ids:[sharedMeeting.id]});
        }
        sharedMeeting.participant_card_ids = [];
        sharedMeeting.card_id = null;
      }
      personCards.splice(personCards.indexOf(personCard),1);
      return reply(204);
    }
    if (personCard) {
      const history = sharedMeeting?.participant_card_ids.includes(personCard.id)
        ? [{...sharedMeeting,card_id:personCard.id}] : [];
      return reply(200,structuredClone({...personCard,conversations:history,notes:[]}));
    }
    if (pathname === '/conversations') {
      if (!options.method && searchParams.get('unassigned') === 'true') {
        return reply(200,sharedMeeting?.card_id === null ? [structuredClone(sharedMeeting)] : []);
      }
      assert.equal(options.method,'POST');
      const body = JSON.parse(options.body);
      registrations.push([options.headers['Idempotency-Key'],body]);
      sharedMeeting ??= {id:812,card_id:11,tags:[],...body};
      if (dropResponse) throw new TypeError('response lost');
      return reply(201,structuredClone(sharedMeeting));
    }
    if (pathname === '/conversations/812/participants') {
      if (!options.method) return reply(200,{conversation_id:812,card_ids:[...sharedMeeting.participant_card_ids]});
      assert.equal(options.method,'PUT');
      const body = JSON.parse(options.body);
      participantPuts.push(body);
      if (body.expected_card_ids.join() !== sharedMeeting.participant_card_ids.join()) return reply(409);
      sharedMeeting.participant_card_ids = body.card_ids;
      sharedMeeting.card_id = body.card_ids[0];
      return reply(200,structuredClone(sharedMeeting));
    }
    if (pathname === '/conversations/812') {
      if (options.method === 'PATCH') sharedMeeting.summary = JSON.parse(options.body).summary;
      return reply(200,structuredClone({...sharedMeeting,transcript:'原文20'}));
    }
    if (pathname === '/tags') return reply(200, structuredClone(conversations.flatMap(row=>row.tags)));
    const route = /^\/conversations\/(\d+)\/tags(?:\/(\d+))?$/.exec(pathname);
    if (route) {
      assert.equal(who,'a');
      const row=conversations.find(item=>item.id===Number(route[1]));
      tagWrites.push([options.method,pathname]);
      if (options.method==='POST') {
        const {name}=JSON.parse(options.body);
        const known=row.tags.find(tag=>tag.name===name);
        if (known) return reply(200, known);
        const tag={id:++tagSequence,name};
        row.tags.push(tag);
        if (dropResponse) throw new TypeError('response lost');
        return reply(201,tag);
      }
      assert.equal(options.method,'DELETE');
      const position=row.tags.findIndex(tag=>tag.id===Number(route[2]));
      if (position<0) return reply(404);
      row.tags.splice(position,1);
      if (dropResponse) throw new TypeError('response lost');
      return new Response(null,{status:204});
    }
    if (pathname === '/search') {
      assert.equal(who, 'a');
      assert.equal(searchParams.get('limit'), '50');
      searches.push({query:searchParams.get('q'), signal:options.signal});
      const response = reply(searchStatus, searchRows);
      if (waitSearch) await waitSearch;
      return response;
    }
    if (pathname.endsWith('/draft-message')) {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers['Content-Type'], 'application/json');
      assert.equal(who, 'a');
      mailRequests.push({pathname, payload:JSON.parse(options.body), signal:options.signal});
      if (waitForMail) await waitForMail;
      return reply(mailStatus, {subject:invalidMail ? '' : '面談のお礼', body:'ご担当者様\nありがとうございました。'});
    }
    if (pathname === '/exports/cards.csv') {
      assert.equal(who, 'a');
      assert.equal(options.headers.Accept,'text/csv');
      return new Response('\uFEFFID,氏名,会社名,部署,役職,業界,電話番号,メールアドレス,最後に会った日時,最新の会話の要約\r\n' +
        '4,過去の氏名,以前の会社,営業部,部長,製造,0123,test@example.com,2026-11-01 17:00,初回の要約\r\n' +
        '9,過去の氏名,以前の会社,,,,,,2026-11-01 17:00,選択していない会話\r\n',
        {status:exportStatus,headers:{'Content-Type':'text/csv; charset=utf-8'}});
    }
    if (pathname.endsWith('/processing')) {
      const steps = Object.fromEntries(['transcription','summary','pain_points','classification']
        .map(key => [key, {status:'skipped',attempt:0,retryable:false}]));
      if (aiComplete) {
        steps.transcription = steps.summary = steps.classification = {status:'done',attempt:1,retryable:false};
      }
      return reply(200, {conversation_id:Number(pathname.split('/')[2]),steps});
    }
    if (pathname.startsWith('/conversations/') && !options.method) {
      reads.push({url, signal: options.signal});
      if (pathname === '/conversations/21/audio') {
        if (delayAudio) await delayAudio;
        return new Response('test', {headers:{'Content-Type':'audio/wav'}});
      }
      if (delayTranscript) await delayTranscript;
      const id = Number(pathname.split('/').pop());
      if (aiComplete && id === 21) return reply(200,{...conversations[0],summary:'完了した要約33',transcript:'確定した原文33'});
      return reply(200, {id, card_id:invalidCard ? 3 : 4, transcript:id === 21 ? '展示会の原文' : null});
    }
    if (pathname === '/users/me') return rejectMe ? reply(401) : reply(200, {id: who === 'a' ? 1 : 2, email: who + '@example.test'});
    if (pathname === '/cards/2/ocr') {
      return reply(200,{status:'done',draft:{name:'候補の氏名',company:'候補の会社'}});
    }
    if (pathname === '/cards/2') {
      if (options.method === 'PATCH') {
        const changes = JSON.parse(options.body);
        edits.push(changes);
        Object.assign(linked, changes);
      }
      return reply(200, {...linked, conversations:[], notes:[]});
    }
    if (pathname === '/cards/4/tags') {
      assert.equal(options.method,'POST');
      assert.equal(who,'a');
      const {name} = JSON.parse(options.body);
      const attached = cardTags.find(tag => tag.name === name);
      if (attached) return reply(200,attached);
      const tag = {id:cardTags.length+1,name,source:'manual'};
      cardTags.push(tag);
      if (dropResponse) throw new TypeError('connection lost');
      return reply(201,tag);
    }
    if (pathname === '/cards/4') {
      assert.equal(who, 'a');
      if (options.method === 'PATCH') {
        const body = JSON.parse(options.body);
        edits.push(body);
        if ('industry' in body) industry = body.industry;
        Object.assign(server, body);
        return reply(200, {...server, industry});
      }
      return reply(200, structuredClone({...server, industry, conversations, notes, tags:cardTags}));
    }
    if (pathname === '/cards/4/conversations') {
      assert.equal(who,'a');
      if (options.method !== 'POST') return reply(200, structuredClone(conversations));
      const body = JSON.parse(options.body);
      assert.deepEqual(Object.keys(body).sort(), ['event_name','met_at','summary']);
      const added = {id:100 + ++conversationPosts, card_id:4, tags:[], ...body};
      conversations.unshift(added);
      if (dropResponse) throw new TypeError('connection lost');
      return reply(201, structuredClone(added));
    }
    if (pathname === '/conversations/21' || pathname === '/notes/32') {
      assert.equal(options.method, 'PATCH');
      assert.equal(who, 'a');
      const body = JSON.parse(options.body);
      edits.push(body);
      const target = pathname === '/notes/32' ? notes[1] : conversations[0];
      Object.assign(target, body);
      if (dropResponse) throw new TypeError('connection lost');
      return reply(200, {...target});
    }
    assert.equal(pathname, '/cards');
    assert.equal(searchParams.get('limit'), '100');
    if (rejectCards) return reply(401);
    return reply(200, [
      ...structuredClone(personCards),
      {id: 1, name: who + '-server', company: null, created_at: '2026-12-10T09:00:00Z',
        industry:'建設',tags:[{name:'名刺の候補'}]},
      ...(!missingLinked ? [{...linked, name: who === 'a' ? linked.name : '確定済み'}] : []),
      {id: 3, name: '読み取り下書き-12345678-1234-1234-1234-123456789abc', created_at: '2026-12-10T09:00:00Z'},
      ...(who === 'a' ? [{...server,industry,tags:structuredClone(cardTags),last_met_at:conversations[0].met_at}] : []),
    ]);
  }

  function load(file) {
    file = path.normalize(file);
    if (modules.has(file)) return modules.get(file);
    const output = {};
    modules.set(file, output);
    const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
      compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX},
    }).outputText;
    function resolve(name) {
      if (name === 'expo-sharing') return {};
      if (name === 'expo-clipboard') return {setStringAsync:async text => {
        if (failCopy) return false;
        clipboard.push(text);
        return true;
      }};
      if (name === 'csv-parse/browser/esm/sync') return require(name);
      if (name === 'react' || name === 'react/jsx-runtime') return require(name);
      if (name.endsWith('/secureStore')) return {
        saveSecret: (key, value) => store.setItemAsync(key, value),
        readSecret: key => store.getItemAsync(key),
        removeSecret: key => store.deleteItemAsync(key),
      };
      if (name === 'expo-audio') return audio;
      if (name.endsWith('/fileStore')) return {File:CacheFile, Paths:{cache:'cache/'}};
      if (name === 'expo/fetch') return {fetch:fetchApi};
      if (name === 'expo-crypto') return {randomUUID:() => 'uuid', CryptoDigestAlgorithm: {SHA256: 'sha256'},
        digestStringAsync: async (algorithm, value) => createHash(algorithm).update(value).digest('hex')};
      if (name === 'react-native') return native;
      if (name === 'react-native-svg') return { Svg: 'Svg', Path: 'Path' };
      if (name === 'react-native-safe-area-context') return {SafeAreaView: 'SafeAreaView', SafeAreaProvider: 'SafeAreaProvider'};
      if (name.endsWith('/records')) return {
        detachedRecord: record => ({...record,cardDeleted:true,serverCardId:undefined,cardInfo:undefined,photo:null}),
        PersonLinksChanged: class extends Error {},
        loadNextActions: async account => ({items:actionStore.get(account) ?? [], unreadable:false}),
        saveNextActions: async (account,key,expected,items) => {
          if (failActionSave) throw Error('disk full');
          const current = actionStore.get(account) ?? [];
          assert.equal(JSON.stringify(current.filter(row=>row.cardKey===key)),JSON.stringify(expected));
          actionStore.set(account,[...current.filter(row=>row.cardKey!==key),...items]);
        },
        loadPersonLinks: async account => personLinks.get(account) ?? new Map(),
        savePersonLink: async (account,id,link,expected) => {
          linkWrites++;
          if (linkFailure) throw linkFailure;
          const next = new Map(expected).set(id, link);
          personLinks.set(account, next);
          return next;
        },
        loadTagIndex: async account => {
          const tags = new Map();
          for (const [key,names] of conversationTags) {
            const [owner,card,id] = key.split('/');
            if (owner !== account) continue;
            if (!tags.has(card)) tags.set(card,new Map());
            tags.get(card).set(Number(id),names);
          }
          return tags;
        },
        loadConversationTags: async (account,card,id) => conversationTags.get([account,card,id].join('/')) ?? [],
        saveConversationTags: async (account,card,id,names) => {
          if (failTagSave) throw Error();
          conversationTags.set([account,card,id].join('/'),names);
        },
        savedMediaUri: (key, record, file) => 'file:///' + record.id + '/' + file,
        updateLocalRecord: async (key, id, edit) => {
          assert(key.endsWith('-1'));
          if (id === 'linked') {
            assert.equal(edit.kind,'note');
            return {id, serverCardId:2, lastMetOn:'2026-12-10', note:edit.text,
              cardInfo:{name:'確定済み',company:''}};
          }
          assert.equal(id, 'second');
          if (edit.kind === 'conversation') return {
            id,personId:'server-4',lastMetOn:'2026-12-14',note:'端末の追記',
            cardInfo:{name:'現在の氏名',company:'新会社'}, conversations:[{...edit.value,id:1}],
          };
          return {id, personId:'server-4', lastMetOn:'2026-12-14', note:edit.text,
            cardInfo:{name:'現在の氏名', company:'新会社', industry:'教育'}};
        },
        updateLocalIndustry: async (key, id, value) => {
          assert(key.endsWith('-1'));
          assert.equal(id, 'second');
          return {id, personId: 'server-4', lastMetOn: '2026-12-14', note: '再会のメモ',
            cardInfo: {name: '現在の氏名', company: '新会社', industry: value}};
        },
        loadRecords: async key => {
        scopeReads.push(key);
        return {records: [
          {id: 'local', lastMetOn: '2026-12-10', note: key.endsWith('-1') ? 'Aの記録' : 'Bの記録'},
          {id: 'linked', serverCardId: 2, photo:'sample.jpg', photoUploaded:true, lastMetOn: '2026-12-10', cardInfo: {name: '確定済み', company: ''},
            note: missingLinked ? '残した端末メモ' : undefined},
          ...(key.endsWith('-1') ? [{id: 'second', personId: 'server-4', lastMetOn: '2026-12-14', note: '再会のメモ',
            audio: ['one.m4a','two.m4a'].map(file => ({file,durationMillis:6000})),
            cardInfo: {name: '現在の氏名', company: '新会社'}}] : []),
        ], unreadable: 0};
      }};
      if (name.endsWith('RegistrationScreen')) return {RegistrationScreen: 'RegistrationScreen'};
      if (name.endsWith('.png')) return 1;
      const relative = path.join(path.dirname(file), name);
      return load(relative + (fs.existsSync(path.join(__dirname, '..', relative + '.tsx')) ? '.tsx' : '.ts'));
    }
    vm.runInNewContext(js, {exports: output, require: resolve, fetch: fetchApi, process: {env}, __DEV__: true,
      URL, TypeError, Error, FormData, AbortController, setTimeout, clearTimeout});
    return output;
  }
  const App = load('App.tsx').default;
  let ui;
  const scrolls = [];
  async function restart() {
    if (ui) await act(async () => ui.unmount());
    await act(async () => {
      ui = create(React.createElement(App), {
        createNodeMock: node => node.type === 'FlatList' ? {scrollToOffset: options => scrolls.push(options.offset)} : null,
      });
    });
  }
  t.after(async () => { if (ui) await act(async () => ui.unmount()); });
  const hasText = value => ui.root.findAllByType('Text').some(node => node.children.includes(value));
  const cards = () => ui.root.findByType('FlatList').props.data;
  const input = label => ui.root.findByProps({accessibilityLabel:label}).props;
  const type = (label, text) => act(async () => { input(label).onChangeText(text); });
  async function press(label) {
    const button = ui.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel === label ||
      node.findAllByType('Text').some(text => text.children.includes(label)));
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
  await t.test('sort by the displayed last meeting even when it belongs to an older card', async () => {
    const first = personCards.length;
    personCards.push(
      {id:81,person_id:801,name:'並び替えA',created_at:'2026-12-01T09:00:00Z',last_met_at:'2026-12-22T09:00:00Z'},
      {id:82,person_id:801,name:'並び替えA',created_at:'2026-12-05T09:00:00Z'},
      {id:83,person_id:802,name:'並び替えB',created_at:'2026-12-10T09:00:00Z'});
    const order = () => Array.from(cards().filter(c => c.name.startsWith('並び替え')), c => [c.name, c.lastMetOn]);
    const newest = [['並び替えA','2026-12-22'], ['並び替えB','2026-12-10']];
    try {
      await restart();
      assert.deepEqual(order(),newest);
      await press('新しい順');
      assert.deepEqual(order(),[...newest].reverse());
      await press('古い順');
      assert.deepEqual(order(),newest);
    } finally {
      personCards.splice(first);
      await restart();
    }
  });
  await t.test('team screen distinguishes nonmembers and returns to the same account', async () => {
    await press('社内共有');
    assert(hasText('チームに所属していません') && hasText('チームを作成'));
    await press('戻る');
    assert(cards().some(card => card.note === 'Aの記録'));
  });
  const keyword = '氏名・会社名・会話で検索';
  const hit = (id, conversation_id, text, kind='summary') => ({
    card:{id}, similarity:0.8, match:{kind,text,conversation_id},
  });
  await t.test('typing stays local, semantic results open the matched historical meeting and clear restores all', async () => {
    const count = cards().length;
    await type(keyword,'再会のメモ');
    assert.equal(cards().length,1);
    assert.equal(cards()[0].id,'server-4');
    await type(keyword,'  棚卸し & 発注+入庫  ');
    assert.equal(cards().length,0);
    assert.equal(searches.length,0);
    searchRows = [hit(4,22,'過去の発注課題','pain_point'),hit(2,33,'別企業の在庫'),hit(3,54,'下書き'),hit(999,67,'不明')];
    await press('会話を検索');
    assert.equal(searches[0].query,'棚卸し & 発注+入庫');
    assert.equal(cards().map(c=>c.id).join(','),'server-4,linked');
    const row=ui.root.findByType('FlatList').props.renderItem({item:cards()[0],index:0});
    assert.equal(row.props.excerpt,'関連する課題　過去の発注課題');
    await act(async()=>row.props.onPress());
    assert(hasText('他の要約') && !hasText('初回の要約'));
    await press('戻る');
    assert.equal(cards().length,2);
    await type(keyword,'');
    assert.equal(cards().length,count);
  });
  await t.test('semantic results must match the date of the actual meeting, not a different meeting', async () => {
    searchRows = [hit(4,22,'他の要約')];
    await type(keyword,'棚卸し');
    await press('会話を検索');
    await press('絞込');
    await type('開始日','20261101');
    await press('適用する');
    assert.equal(cards().length,0);
    await press('絞込');
    await type('開始日','20261010');
    await press('適用する');
    assert.equal(cards().length,1);
    assert.equal(cards()[0].lastMetOn,'2026-10-10');
    await press('絞込解除');
    await type(keyword,'');
  });
  await t.test('failed search retains local results, retry and late responses cannot replace a new query', async () => {
    await type(keyword,'再会のメモ');
    searchStatus=503;
    await press('会話を検索');
    assert(hasText('再試行') && cards().length===1);
    searchStatus=200;
    searchRows=[hit(2,0,'不正なID')];
    await press('再試行');
    assert(hasText('再試行') && cards().length===1);
    searchRows=[hit(2,45,'別企業')];
    await press('再試行');
    assert.equal(cards().length,2);
    let finish;
    waitSearch = new Promise(resolve=>{finish=resolve;});
    let pending;
    await act(async()=>{pending=input(keyword).onSubmitEditing();});
    assert(hasText('中止'));
    await type(keyword,'在庫確認');
    assert(searches.at(-1).signal.aborted);
    waitSearch=undefined;
    searchRows=[];
    await press('会話を検索');
    await act(async()=>{finish();await pending;});
    assert.equal(cards().length,0);
    assert.equal(ui.root.findByType('FlatList').props.ListEmptyComponent.props.children,'一致する名刺がありません');
    const before=searches.length;
    await type(keyword,'あ'.repeat(201));
    await press('会話を検索');
    assert.equal(searches.length,before);
    await type(keyword,'');
  });
  await t.test('pending actions open the exact older card and conversation, retain completion and allow retry', async () => {
    const openGroup = async () => {
      const item=cards().find(card=>card.id==='server-4');
      const row=ui.root.findByType('FlatList').props.renderItem({item});
      await act(async()=>row.props.onPress());
    };
    await openGroup();
    await press('＋ 追加');
    await press('アクションを保存');
    assert(hasText('アクションの内容を入力してください。'));
    await type('アクションの内容','来週電話');
    await type('アクションの期限','20260230');
    await press('アクションを保存');
    assert(hasText('期限を実在する日付で入力してください（例 20261225）。'));
    await press('1週間後');
    failActionSave=true;
    await press('アクションを保存');
    assert.equal(input('アクションの内容').value,'来週電話');
    assert(hasText('保存できませんでした。入力内容を確認して再度保存してください。'));
    failActionSave=false;
    await press('アクションを保存');
    assert(hasText('来週電話'));
    await press('開く');
    assert(!hasText('来週電話'));
    await press('表示する');
    assert(hasText('他の要約'));
    await press('＋ 追加');
    await type('アクションの内容','古い会話の見積書');
    await type('アクションの期限','２００１０１０１');
    const submit=ui.root.findAllByType('Pressable').find(b=>b.findAllByType('Text')
      .some(text=>text.children.includes('アクションを保存'))).props.onPress;
    await act(async()=>{await Promise.all([submit(),submit()]);});
    assert(hasText('期限切れ'));
    const rows=[...actionStore.values()][0];
    assert.equal(rows.length,2);
    assert.equal(rows[0].cardKey,'local-second');
    assert.equal(rows[1].cardKey,'server-4');
    assert.equal(rows[1].meetingId,22);
    await restart();
    await press('未対応 2件');
    const labels=ui.root.findAllByType('Text').map(n=>n.children.join(''));
    assert(labels.indexOf('古い会話の見積書')<labels.indexOf('来週電話'));
    await press('会話を開く');
    assert(hasText('他の要約') && hasText('古い会話の見積書'));
    assert(!hasText('初回の要約'));
    await press('完了にする');
    assert(hasText('完了済み'));
    await press('戻る');
    assert(!hasText('古い会話の見積書') && hasText('来週電話'));
    await press('会話を開く');
    assert(hasText('再会のメモ'));
    await press('戻る');
    await press('完了にする');
    assert(hasText('未対応のアクションはありません。'));
    await restart();
    assert(ui.root.findByProps({accessibilityLabel:'未対応 0件'}));
    await openGroup();
    assert(hasText('来週電話') && hasText('完了済み'));
    await press('開く'); await press('表示する');
    assert(hasText('完了済み') && hasText('2001/01/01'));
    await press('未対応に戻す');
    await press('戻る');
    assert(ui.root.findByProps({accessibilityLabel:'未対応 1件'}));
    actionStore.clear();
    await restart();
  });
  await t.test('move only the displayed card, cancel, retry, restore after restart and rejoin after a name change', async () => {
    async function open(id) {
      const item = cards().find(card => card.id === id);
      const row = ui.root.findByType('FlatList').props.renderItem({item});
      await act(async () => row.props.onPress());
    }
    await open('server-4');
    await press('開く');
    await press('人物の整理');
    assert(hasText('以前の会社'));
    await press('この名刺を別人に分ける');
    await press('キャンセル');
    assert.equal(linkWrites,0);
    await press('この名刺を別人に分ける');
    linkFailure = Error('disk full');
    await press('分ける');
    assert(hasText('変更を保存できませんでした。内容を確認してもう一度お試しください。'));
    assert.equal(cards().find(c=>c.id==='server-4').history.length,2);
    linkFailure = undefined;
    const confirm = ui.root.findAllByType('Pressable').find(b => b.findAllByType('Text')
      .some(text => text.children.includes('分ける'))).props.onPress;
    await act(async () => { await Promise.all([confirm(),confirm()]); });
    assert.equal(linkWrites,2);
    assert(hasText('名刺を別人に分けました'));
    await restart();
    assert.equal(cards().find(c=>c.id==='server-4').history[0].note,'再会のメモ');
    const detached = cards().find(c=>c.history?.[0].serverCardId===4);
    assert.equal(detached.history.length,1);
    assert.notEqual(detached.id,'server-4');
    await open(detached.id);
    await press('人物の整理');
    assert(!hasText('この名刺を別人に分ける'));
    assert(hasText('変更前の人物'));
    await press('この人物に追加');
    await press('キャンセル');
    assert.equal(linkWrites,2);
    await press('この人物に追加');
    await press('追加する');
    assert(hasText('この人物に名刺を追加しました'));
    assert.equal(cards().find(c=>c.id==='server-4').history.length,2);
    assert.equal(edits.length,0);
    const {ApiError} = load('src/session.ts');
    for (const status of [404,409]) {
      await open('server-4');
      await press('人物の整理');
      await press('この名刺を別人に分ける');
      linkFailure = new ApiError(status);
      await press('分ける');
      assert(hasText(status === 404 ? '名刺または追加先が見つかりません。' :
        '人物の情報が変わりました。一覧を読み直して選び直してください。'));
      assert(!hasText('分ける'));
      await press('一覧を再読み込み');
      assert.equal(cards().find(c=>c.id==='server-4').history.length,2);
    }
    linkFailure = undefined;
    personLinks.clear();
    await restart();
  });
  await t.test('person_id on linked OCR cards and legacy local groups coexist', async () => {
    linked.person_id = 101;
    server.person_id = 102;
    await restart();
    assert.equal(cards().find(c=>c.id==='person-101').history[0].id,'linked');
    assert.equal(cards().find(c=>c.id==='person-101').history[0].serverPersonId,101);
    assert.equal(cards().find(c=>c.id==='server-4').history.length,2);
    // 既存の端末内の所属はサーバーの値で上書きしない。
    delete server.person_id;
    delete linked.person_id;
    await restart();
  });
  await t.test('server grouping needs confirmation and respects changes made by another device', async () => {
    personCards.push(
      {id:11,person_id:101,name:'山川',company:'旧会社',created_at:'2026-10-01T09:00:00Z'},
      {id:12,person_id:205,name:'山川',company:'新会社',created_at:'2026-11-01T09:00:00Z'});
    async function organize(id) {
      const item = cards().find(card => card.id === 'person-' + id);
      assert(item);
      const row = ui.root.findByType('FlatList').props.renderItem({item});
      await act(async () => row.props.onPress());
      await press('人物の整理');
    }
    await restart();
    await organize(205);
    await press('この人物に追加');
    assert(hasText('保存先　サーバー（同じアカウントの端末に反映）'));
    await press('キャンセル');
    assert.equal(moves.length,0);
    await press('この人物に追加');
    await press('追加する');
    assert.deepEqual(moves,[[12,{expected_person_id:205,person_id:101}]]);
    await restart();
    assert.equal(cards().find(c=>c.id==='person-101').history.length,2);
    await organize(101);
    await press('この名刺を別人に分ける');
    await press('分ける');
    assert.deepEqual(moves[1],[12,{expected_person_id:101,person_id:null}]);
    await restart();
    assert.equal(cards().find(c=>c.id==='person-101').history.length,1);
    await organize(303);
    await press('この人物に追加');
    personCards[1].person_id=404;
    await press('追加する');
    assert(hasText('人物の情報が変わりました。一覧を読み直して選び直してください。'));
    await press('一覧を再読み込み');
    await organize(404);
    await press('この人物に追加');
    personCards[0].person_id=505;
    await press('追加する');
    assert(hasText('名刺または追加先が見つかりません。'));
    assert.equal(moves.length,3);
    personCards.length=0;
    personLinks.clear();
    await restart();
  });
  await t.test('a confirmed namesake can join an existing group without moving the other cards', async () => {
    await press('＋ 登録');
    const registration = ui.root.findByType('RegistrationScreen').props;
    const record = {id:'new-19',lastMetOn:'2026-12-20',note:'本人確認',cardInfo:{name:'現在の氏名',company:'会社C'}};
    await act(async () => registration.onDone(record));
    const open = async id => {
      const item = cards().find(c=>c.id===id);
      const row = ui.root.findByType('FlatList').props.renderItem({item});
      await act(async () => row.props.onPress());
      await press('人物の整理');
    };
    await open(record.id);
    assert(hasText('新会社'));
    await press('この人物に追加');
    await press('追加する');
    const group = () => cards().find(c=>c.id==='server-4');
    assert.equal(group().history.length,3);
    assert.equal(group().history[0].note,'本人確認');
    await open('server-4');
    await press('この名刺を別人に分ける');
    await press('分ける');
    assert.deepEqual(Array.from(group().history,c=>c.id),['second','server-4']);
    assert(cards().some(c=>c.history?.length===1 && c.note==='本人確認'));
    personLinks.clear();
    await restart();
  });
  await t.test('filters combine industry, common tags, history and the existing keyword on one card', async () => {
    const all = cards().length;
    await press('絞込');
    await press('名刺の候補');
    await press('適用する');
    assert.equal(cards().length,2);
    assert(cards().every(card => !card.isSample && !card.isDraft));
    await press('絞込');
    await press('製造');
    await type('開始日','2026/02/30');
    await press('適用する');
    assert(hasText('日付は2026/12/01または20261201の形式で入力してください。'));
    await type('開始日','20261011');
    await type('終了日','20261010');
    await press('適用する');
    assert(hasText('終了日は開始日以降にしてください。'));
    await type('開始日','２０２６１０１０');
    offline = true;
    await press('適用する');
    assert(hasText('会話履歴を確認できませんでした。接続を確認して再度適用してください。'));
    assert.equal(cards().length,2);
    offline = false;
    await press('適用する');
    assert.equal(cards().length,1);
    assert.equal(cards()[0].lastMetOn,'2026-10-10');
    assert.equal(cards()[0].company,'以前の会社');
    await type('氏名・会社名・会話で検索','新会社');
    assert.equal(cards().length,0);
    assert.equal(ui.root.findByType('FlatList').props.ListEmptyComponent.props.children,'条件に一致する名刺がありません');
    await type('氏名・会社名・会話で検索','以前の会社');
    const row = ui.root.findByType('FlatList').props.renderItem({item:cards()[0],index:0});
    await act(async () => row.props.onPress());
    assert(hasText('過去の氏名') && hasText('他の要約') && !hasText('初回の要約'));
    await press('戻る');
    await press('絞込');
    await press('条件をクリア');
    await press('キャンセル');
    assert(hasText('絞込解除'));
    await press('絞込解除');
    assert.equal(input('氏名・会社名・会話で検索').value,'以前の会社');
    await type('氏名・会社名・会話で検索','');
    assert.equal(cards().length,all);
  });
  await t.test('a conversation tag must occur on the selected day and not on another meeting', async () => {
    const account=scopeReads.at(-1);
    conversationTags.set(account+'/server-4/22',['IT']);
    conversationTags.set(account+'/local-local/0',['IT']);
    await press('絞込');
    await type('課題タグで絞り込む',' ＩＴ ');
    await press('適用する');
    assert.equal(cards().length,2);
    // タグが一致した会話は10月。人物の最新の記録（12月14日）で並べない。
    await press('新しい順');
    assert.deepEqual(Array.from(cards(), c => c.lastMetOn), ['2026-10-10','2026-12-10']);
    await press('古い順');
    assert.deepEqual(Array.from(cards(), c => c.lastMetOn), ['2026-12-10','2026-10-10']);
    await press('絞込');
    await type('開始日','20261101');
    await type('終了日','20261101');
    await press('適用する');
    assert.equal(cards().length,0);
    await press('絞込');
    await type('終了日','');
    await press('適用する');
    assert.equal(cards().length,1);
    assert.equal(cards()[0].id,'local');
    await press('絞込');
    await press('条件をクリア');
    await press('適用する');
    assert(!hasText('絞込解除'));
    conversationTags.clear();
  });
  await t.test('server tags appear in filters without local data and open the tagged meeting only',async()=>{
    conversations[1].tags=[{id:93,name:'工場の課題'}];
    await press('絞込');
    await press('工場の課題');
    await type('開始日','20261101');
    await press('適用する');
    assert.equal(cards().length,0);
    await press('絞込');
    await press('日付をクリア');
    await press('適用する');
    assert.equal(cards().length,1);
    const row=ui.root.findByType('FlatList').props.renderItem({item:cards()[0],index:0});
    await act(async()=>row.props.onPress());
    assert(hasText('他の要約') && hasText('工場の課題'));
    await press('タグを編集');
    await press('工場の課題');
    await press('タグを保存');
    assert.deepEqual(tagWrites.pop(),['DELETE','/conversations/22/tags/93']);
    assert.equal(conversations[1].tags.length,0);
    await press('戻る');
    assert.equal(cards().length,0);
    await press('絞込解除');
  });
  assert(![...secure.values()].join('').includes(password));
  await t.test('saving a linked draft reveals it above same-day cards and opens the correct draft', async () => {
    const search = () => ui.root.findByProps({accessibilityLabel: '氏名・会社名・会話で検索'}).props;
    const registration = () => ui.root.findByType('RegistrationScreen').props;
    await act(async () => { search().onChangeText('新会社'); });
    await press('＋ 登録');
    const draft = { id: 'draft-b', status: 'draft', personId: 'server-4', lastMetOn: '2026-12-14',
      cardInfo: {name: '現在の氏名', company: 'テストB'}, note: '転職後に再会した' };
    await act(async () => { registration().onDone(draft); });
    assert.equal(search().value, '');
    assert.equal(scrolls.at(-1), 0);
    assert.equal(cards()[0].id, draft.id);
    assert(cards()[0].isDraft);
    assert.equal(cards().find(card => card.id === 'server-4').history.length, 2);
    await act(async () => { search().onChangeText('テストB'); });
    assert.equal(cards().length, 1);
    const row = ui.root.findByType('FlatList').props.renderItem({item: cards()[0]});
    await act(async () => { row.props.onPress(); });
    assert.equal(registration().draft, draft);
    await act(async () => { registration().onDone({...draft, status: undefined}); });
    assert(!cards().some(card => card.isDraft));
    assert.equal(cards()[0].history.length, 3);
  });
  await restart();
  await press('アカウント');
  assert(hasText('a@example.test'));
  await press('閉じる');
  offline = true;
  await restart();
  assert.equal(ui.root.findAllByType('FlatList').length, 0);
  assert.equal(secure.size, 1);
  offline = false;
  await press('もう一度確認');
  await press('アカウント');
  assert(hasText('a@example.test'));
  await press('閉じる');
  const group = cards().find(card => card.id === 'server-4');
  assert.equal(group.history.length, 2);
  assert.equal(group.name, '現在の氏名');
  const row = ui.root.findByType('FlatList').props.renderItem({item: group});
  await act(async () => { row.props.onPress(); });
  assert(hasText('再会のメモ'));
  await t.test('a local registration never sends a draft request', async () => {
    await press('その他の操作');
    assert(hasText('メールの下書きは、サーバーに保存した名刺の会話で作成できます。'));
    assert(!hasText('フォローメールの下書き'));
    assert.equal(mailRequests.length,0);
  });
  await t.test('manual tags work without suggestions, including retry and cancellation', async () => {
    await press('タグを編集');
    assert(hasText('候補がありません。手入力で追加できます。'));
    await type('課題タグ名',' ＶＩＰ ');
    await press('追加');
    await type('課題タグ名','VIP');
    await press('追加');
    assert(hasText('同じタグが選択されています。'));
    await type('課題タグ名','');
    failTagSave = true;
    await press('タグを保存');
    assert(hasText('保存できませんでした。もう一度「タグを保存」を押してください。'));
    failTagSave = false;
    await press('タグを保存');
    assert(hasText('VIP') && !hasText('名刺にも追加'));
    await press('タグを編集');
    await press('VIP');
    await press('編集をやめる');
    assert(hasText('VIP'));
  });
  await t.test('registration clips play one at a time, pause, resume and stop on leaving', async () => {
    await press('メモ');
    assert(!hasText('再会のメモ'));
    await press('メモ');
    await press('文字起こし原文');
    assert(hasText('文字起こしは未生成です。'));
    await press('録音');
    await press('再生');
    assert.equal(players[0].uri, 'file:///second/one.m4a');
    await press('一時停止');
    assert(!players[0].playing);
    await press('再開');
    assert(players[0].playing);
    await press('再生');
    assert(players[0].released && !players[0].playing);
    assert.equal(players[1].uri, 'file:///second/two.m4a');
    await act(async () => { for (const notify of stateListeners) notify('background'); });
    assert(players[1].released && !players[1].playing);
    await press('再生');
    await press('録音');
    assert(players[2].released && !players[2].playing);
    await press('録音');
    await press('再生');
    await press('基本情報');
    assert(players[3].released && !players[3].playing);
    assert.equal(reads.length, 0);
  });
  await t.test('local industry saves to the displayed card, not the person ID', async () => {
    await press('業界を変更');
    await press('教育');
    await press('業界を保存');
    assert(hasText('教育'));
    assert.equal(edits.length, 0);
    await press('会話履歴');
  });
  await press('開く');
  assert(hasText('初回のメモ') && hasText('初回の要約'));
  assert(hasText('自分のみ（録音・文字起こしも非公開）'));
  assert(!hasText('再会のメモ'));
  await t.test('draft the selected conversation only, edit and copy without saving or sending', async () => {
    await press('他の要約');
    await press('その他の操作');
    await press('フォローメールの下書き');
    assert(hasText('他の要約') && !hasText('初回の要約'));
    assert.equal(mailRequests.length,0);
    await press('下書きを作成');
    assert.equal(mailRequests[0].pathname,'/conversations/22/draft-message');
    assert.deepEqual(mailRequests[0].payload,{purpose:'thanks'});
    assert.equal(input('メールの件名').value,'面談のお礼');
    assert.equal(input('メールの本文').value,'ご担当者様\nありがとうございました。');
    await type('メールの件名','編集後の件名');
    await type('メールの本文','編集後\nの本文');
    await press('件名をコピー');
    assert(hasText('件名をコピーしました。'));
    failCopy = true;
    await press('本文をコピー');
    assert(hasText('コピーできませんでした。入力欄を長押ししてコピーしてください。'));
    failCopy = false;
    await press('本文をコピー');
    assert.deepEqual(clipboard,['編集後の件名','編集後\nの本文']);
    assert.equal(conversations[1].summary,'他の要約');
    assert.equal(edits.length,0);
    await press('詳細に戻る');
    assert(hasText('他の要約'));
    await press('展示会');
  });
  await t.test('handle model failure, missing summary and invalid response with purpose-preserving retry', async () => {
    await press('その他の操作');
    await press('フォローメールの下書き');
    await press('打ち合わせの依頼');
    mailStatus = 503;
    await press('下書きを作成');
    assert(hasText('メールを生成できませんでした。時間をおいて再試行してください。'));
    mailStatus = 404;
    await press('再試行');
    assert(hasText('会話または要約が見つかりません。詳細を開き直して確認してください。'));
    mailStatus = 200;
    invalidMail = true;
    await press('再試行');
    assert(hasText('再試行') && !hasText('本文をコピー'));
    invalidMail = false;
    await press('再試行');
    assert.equal(mailRequests.length,5);
    for (const req of mailRequests.slice(1)) {
      assert.equal(req.pathname,'/conversations/21/draft-message');
      assert.deepEqual(req.payload,{purpose:'meeting'});
    }
    assert.equal(input('メールの件名').value,'面談のお礼');
    await press('下書きを破棄して目的を選び直す');
    await press('資料の送付');
    await press('下書きを作成');
    assert.deepEqual(mailRequests.at(-1).payload,{purpose:'material'});
    await press('詳細に戻る');
  });
  await t.test('double taps, cancellation and leaving do not leak a draft to another meeting', async () => {
    await press('その他の操作');
    await press('フォローメールの下書き');
    let finish;
    waitForMail = new Promise(resolve => { finish = resolve; });
    const start = ui.root.findAllByType('Pressable').find(node =>
      node.findAllByType('Text').some(text => text.children.includes('下書きを作成'))).props.onPress;
    const before = mailRequests.length;
    await act(async () => { void start(); void start(); });
    assert.equal(mailRequests.length,before+1);
    assert(hasText('生成中… 1分以上かかる場合があります。'));
    await press('待機をやめる');
    assert(mailRequests.at(-1).signal.aborted && hasText('下書きを作成'));
    await act(async () => { void start(); });
    await press('詳細に戻る');
    assert(mailRequests.at(-1).signal.aborted);
    await press('他の要約');
    await act(async () => { finish(); });
    waitForMail = undefined;
    assert(!hasText('本文をコピー') && hasText('他の要約'));
    await press('展示会');
  });
  await t.test('per-meeting tags stay separate from card tags and survive a lost POST response', async () => {
    assert(!hasText('VIP'));
    assert(hasText('保存先　サーバー（この会話のみ）'));
    await press('タグを編集');
    assert(hasText('名刺の候補') && hasText('二重入力'));
    await press('二重入力');
    await press('在庫不足');
    await press('在庫不足');
    dropResponse=true;
    await press('タグを保存');
    assert(hasText('最新のタグを読み直す'));
    dropResponse=false;
    await press('タグを保存');
    assert.deepEqual(tagWrites.splice(0),[['POST','/conversations/21/tags']]);
    assert.equal(conversations[0].tags[0].name,'二重入力');
    assert(hasText('この会話の課題タグをサーバーに保存しました。'));
    assert(hasText('二重入力') && !hasText('在庫不足'));
    assert.equal(cardTags.length,1);
    await press('他の要約');
    assert(!hasText('二重入力'));
    await press('展示会');
    assert(hasText('二重入力'));
    dropResponse = true;
    await press('名刺にも追加');
    assert(hasText('名刺への追加を確認できませんでした。再度お試しください。'));
    dropResponse = false;
    await press('名刺にも追加');
    assert(hasText('名刺に追加済み'));
    assert.equal(cardTags.length,2);
    await press('タグを編集');
    await press('二重入力');
    dropResponse=true;
    await press('タグを保存');
    assert(hasText('最新のタグを読み直す'));
    dropResponse=false;
    await press('タグを保存');
    assert.deepEqual(tagWrites.splice(0),[['DELETE','/conversations/21/tags/101']]);
    assert.equal(conversations[0].tags.length,0);
    assert(!hasText('二重入力'));
    assert.equal(cardTags.length,2);
    await press('他の要約');
    await press('タグを編集');
    assert(hasText('二重入力'));
    assert(!hasText('在庫不足'));
    await press('編集をやめる');
    await press('展示会');
  });
  await t.test('legacy choices migrate only on confirmation, and preserve concurrent additions',async()=>{
    const key=scopeReads.at(-1)+'/server-4/22';
    conversationTags.set(key,['移行する','移行しない']);
    await press('他の要約');
    assert(hasText('（端末のみ）'));
    await press('タグを編集');
    await press('移行しない');
    assert.equal(tagWrites.length,0);
    conversations[1].tags.push({id:95,name:'他端末の選択'});
    offline=true;
    await press('タグを保存');
    assert.equal(conversationTags.get(key).length,2);
    offline=false;
    await press('タグを保存');
    assert.equal(conversationTags.get(key).length,0);
    assert.deepEqual(conversations[1].tags.map(tag=>tag.name),['他端末の選択','移行する']);
    assert.deepEqual(tagWrites.splice(0),[['POST','/conversations/22/tags']]);
    await press('展示会');
    await press('他の要約');
    assert(hasText('他端末の選択') && hasText('移行する') && !hasText('移行しない'));
    await press('展示会');
  });
  await t.test('a change from another device cannot silently restore a removed tag',async()=>{
    await press('他の要約');
    await press('タグを編集');
    conversations[1].tags=[];
    await press('タグを保存');
    assert(hasText('ほかの端末でタグが変更されました。「最新のタグを読み直す」で確認してください。'));
    assert.equal(tagWrites.length,0);
    await press('最新のタグを読み直す');
    assert(!hasText('他端末の選択') && !hasText('移行する'));
    await press('展示会');
  });
  await t.test('transcript is lazy, checks the card and ignores responses after switching', async () => {
    assert.equal(reads.length, 0);
    invalidCard = true;
    await press('文字起こし原文');
    assert(!hasText('展示会の原文'));
    invalidCard = false;
    await press('原文を取得できませんでした。再読み込み');
    assert(hasText('展示会の原文'));
    await press('文字起こし原文');
    assert(!hasText('展示会の原文'));
    let done;
    delayTranscript = new Promise(resolve => { done = resolve; });
    await press('文字起こし原文');
    assert(hasText('原文を読み込み中…'));
    await press('他の要約');
    assert(reads.at(-1).signal.aborted);
    await act(async () => { done(); });
    delayTranscript = null;
    await press('文字起こし原文');
    assert(hasText('文字起こしは未生成です。') && !hasText('展示会の原文'));
    await press('録音');
    assert(hasText('録音はありません。'));
    await press('展示会');
  });
  await t.test('remote audio loads on play, cancels pending work, clears cache and retries', async () => {
    let done;
    delayAudio = new Promise(resolve => { done = resolve; });
    await press('録音');
    assert.equal(files.length, 0);
    await press('再生');
    assert.equal(reads.at(-1).url, env.EXPO_PUBLIC_API_URL + '/conversations/21/audio');
    await press('他の要約');
    assert(reads.at(-1).signal.aborted);
    await act(async () => { done(); });
    delayAudio = null;
    assert.equal(files.length, 0);
    await press('展示会');
    await press('録音');
    await press('再生');
    assert.equal(players.at(-1).uri,'cache/playback-uuid.wav');
    assert(files.at(-1).exists);
    await act(async () => players.at(-1).emit({error:'decode failed'}));
    assert(!files.at(-1).exists && players.at(-1).released);
    await press('再生');
    await act(async () => players.at(-1).emit({didJustFinish:true}));
    assert(!files.at(-1).exists && players.at(-1).released);
    await press('再生');
    await press('他の要約');
    assert(!files.at(-1).exists && players.at(-1).released && !players.at(-1).playing);
    await press('展示会');
  });
  await t.test('AI completion updates the summary and already open transcript only on their meeting', async () => {
    await press('文字起こし原文');
    assert(hasText('展示会の原文'));
      await press('タグを編集');
      conversations[0].tags.push({id:901,name:'自動見積'});
      cardTags.push({id:901,name:'自動見積',source:'auto'});
    aiComplete = true;
    await press('状態を更新');
    assert(hasText('完了した要約33') && hasText('確定した原文33'));
      assert(hasText('名刺の自動タグ（全会話共通）　#名刺の候補　#自動見積'));
      await press('タグを保存');
      assert(hasText('自動見積'));
      assert.equal(tagWrites.length,0);
      await press('タグを編集');
      await press('自動見積');
      await press('タグを保存');
      assert.deepEqual(tagWrites.splice(0),[['DELETE','/conversations/21/tags/901']]);
      assert(!conversations[0].tags.some(tag=>tag.name==='自動見積'));
      assert(cardTags.some(tag=>tag.name==='自動見積'));
    await press('他の要約');
    assert(!hasText('完了した要約33') && !hasText('確定した原文33'));
    aiComplete = false;
    await press('開く');
    await press('開く');
  });
  await t.test('industry changes only the selected server card, supports cancel, retry and clearing', async () => {
    assert(hasText('製造'));
    await press('業界を変更');
    await press('金融・保険');
    await press('キャンセル');
    assert(hasText('製造'));
    assert.equal(edits.length, 0);
    await press('業界を変更');
    await press('IT・通信');
    offline = true;
    await press('業界を保存');
    assert(hasText('業界を保存できませんでした。もう一度「業界を保存」を押してください。'));
    assert.equal(ui.root.findByProps({accessibilityLabel:'業界名'}).props.value, 'IT・通信');
    offline = false;
    await press('業界を保存');
    assert.deepEqual(edits, [{industry: 'IT・通信'}]);
    assert(hasText('IT・通信') && hasText('初回の要約'));
    await press('開く');
    assert(hasText('教育'));
    await press('開く');
    assert(hasText('IT・通信'));
    await press('業界を変更');
    await press('未設定');
    await press('業界を保存');
    assert.deepEqual(edits.at(-1), {industry: null});
    assert(hasText('未設定'));
  });
  await t.test('edit only changed card fields, preserve newer values, cancel and retry offline', async () => {
    await press('編集');
    await press('名刺情報');
    await type('氏名', 'キャンセル');
    await press('キャンセル');
    assert(hasText('過去の氏名'));
    await press('編集');
    await press('名刺情報');
    await type('氏名', '  ');
    await press('保存');
    assert(hasText('氏名を入力してください。'));
    await type('氏名', '訂正した氏名');
    await type('電話番号', '');
    server.company = '他端末から変更';
    offline = true;
    await press('保存');
    assert.equal(input('氏名').value,'訂正した氏名');
    offline = false;
    await press('保存');
    assert.deepEqual(edits.at(-1), {name:'訂正した氏名',phone:null});
    assert(hasText('変更を保存しました') && hasText('他端末から変更'));
    assert.equal(cards().find(c => c.id === 'server-4').history[1].name,'訂正した氏名');
  });
  await t.test('summary sends no transcript, lost response retries without a second write', async () => {
    const count = edits.length;
    await press('編集');
    await press('会話の要約 1　' + load('src/conversations.ts').conversationDate(conversations[0].met_at) + ' 展示会');
    await type('会話の要約','更新した要約');
    dropResponse = true;
    await press('保存');
    assert.equal(input('会話の要約').value,'更新した要約');
    dropResponse = false;
    await press('保存');
    assert.deepEqual(edits.slice(count),[{summary:'更新した要約'}]);
    assert(hasText('更新した要約') && hasText('他の要約'));
  });
  await t.test('changing a specific note keeps sibling notes and detects a concurrent edit', async () => {
    await press('編集');
    await press('名刺のメモ 2');
    await type('名刺のメモ','   ');
    await press('保存');
    assert(hasText('名刺のメモを入力してください。'));
    await type('名刺のメモ','追記あり');
    await press('保存');
    assert.deepEqual(edits.at(-1), {body:'追記あり'});
    assert(hasText('初回のメモ') && hasText('追記あり'));
    const count = edits.length;
    await press('編集');
    await press('名刺のメモ 2');
    await type('名刺のメモ','競合した下書き');
    notes[1].body = '他端末のメモ';
    await press('保存');
    assert.equal(input('名刺のメモ').value, '競合した下書き');
    assert.equal(edits.length, count);
    await press('キャンセル');
  });
  await press('開く');
  assert(hasText('再会のメモ') && !hasText('初回のメモ'));
  await t.test('local memo stays on selected local record and reopening keeps server changes', async () => {
    const count = edits.length;
    await press('編集');
    await press('自分のメモ');
    await type('自分のメモ', '端末の追記');
    await press('保存');
    assert(hasText('端末の追記'));
    assert.equal(edits.length,count);
    await press('開く');
    assert(hasText('訂正した氏名') && hasText('更新した要約') && hasText('他端末のメモ'));
  });
  await t.test('add to a particular server card, recover after a lost response and switch between dates', async () => {
    await press('＋ 会話を追加');
    assert(hasText('この名刺の会話をサーバーに保存'));
    await type('会った日','2026/02/30');
    await type('会話の要約','保存しない');
    await press('保存');
    assert.equal(conversationPosts,0);
    await press('キャンセル');
    assert(!hasText('保存しない'));
    await press('＋ 会話を追加');
    await type('会った日','20261217');
    await type('時刻','0030');
    await type('イベント名','商談');
    await type('会話の要約','二回目の相談');
    dropResponse = true;
    await press('保存');
    assert.equal(input('会話の要約').value,'二回目の相談');
    assert.equal(conversationPosts,1);
    dropResponse = false;
    await press('保存');
    assert.equal(conversationPosts,1);
    assert(hasText('会話を追加しました') && hasText('二回目の相談'));
    assert.equal(conversations[0].met_at,new Date(2026,11,17,0,30).toISOString());
    assert.equal(cards().find(c=>c.id==='server-4').lastMetOn,'2026-12-17');
    await press('展示会');
    assert(hasText('更新した要約') && !hasText('二回目の相談'));
    await press('2026/12/17 00:30');
    assert(hasText('二回目の相談') && !hasText('更新した要約'));
    await press('＋ 会話を追加');
    await type('会った日','2026/12/17');
    await type('時刻','14:30');
    await type('イベント名','再訪');
    await type('会話の要約','見積を渡した');
    await press('保存');
    assert(hasText('見積を渡した'));
    assert.equal(conversationPosts,2);
    assert.equal(conversations.length,4);
    assert(hasText('他端末のメモ'));
  });
  await t.test('local conversations stay separate from original notes and remote card on the same person', async () => {
    await press('開く');
    assert(!hasText('見積を渡した'));
    await press('＋ 会話を追加');
    assert(hasText('この名刺の会話を端末に保存'));
    await type('会った日','2026/12/18');
    await type('時刻','18:00');
    await type('イベント名','端末の商談');
    await type('会話の要約','端末の再会');
    await press('保存');
    assert(hasText('端末の再会') && !hasText('端末の追記'));
    await press('その他の操作');
    assert(!hasText('フォローメールの下書き'));
    await press('メモ');
    await press('録音');
    assert(hasText('メモはありません。') && hasText('録音はありません。'));
    await press('登録時の記録');
    assert(hasText('端末の追記') && !hasText('端末の再会'));
    assert.equal(cards().find(c=>c.id==='server-4').history.length,2);
    assert.equal(conversationPosts,2);
    await press('開く');
    assert(hasText('見積を渡した') && !hasText('端末の再会'));
    await press('2026/12/17 00:30');
    assert(hasText('二回目の相談'));
  });
  await press('戻る');
  await t.test('linked OCR edits survive local memo edits and restart, and samples have no edit action', async () => {
    async function openRow(item) {
      const row = ui.root.findByType('FlatList').props.renderItem({item});
      await act(async () => { row.props.onPress(); });
    }
    await openRow(cards().find(c => c.id === 'linked'));
    assert(hasText('まだ会話がありません。'));
    const beforeReview = edits.length;
    await press('名刺・OCR');
    await press('空欄に反映して確認');
    assert.equal(input('氏名').value,'確定済み');
    assert.equal(input('会社名').value,'候補の会社');
    await press('キャンセル');
    assert.equal(edits.length,beforeReview);
    await press('会話履歴');
    await press('その他の操作');
    assert(!hasText('フォローメールの下書き'));
    await press('文字起こし原文');
    await press('メモ');
    await press('録音');
    assert(hasText('文字起こしは未生成です。') && hasText('メモはありません。') && hasText('録音はありません。'));
    await press('編集');
    await press('名刺情報');
    await type('氏名', 'OCR訂正後');
    await press('保存');
    assert.deepEqual(edits.at(-1),{name:'OCR訂正後'});
    const count = edits.length;
    await press('編集');
    await press('自分のメモ');
    await type('自分のメモ', '端末メモ');
    await press('保存');
    assert(hasText('端末メモ') && hasText('OCR訂正後'));
    assert.equal(edits.length,count);
    await press('戻る');
    await restart();
    await type('氏名・会社名・会話で検索','OCR訂正後');
    assert.equal(cards().length,1);
    assert.equal(cards()[0].id,'linked');
    await type('氏名・会社名・会話で検索','');
    await openRow(cards().find(c=>c.isSample));
    assert(!hasText('編集'));
    assert(!hasText('その他の操作'));
    assert(!hasText('＋ 会話を追加'));
    await press('戻る');
  });
  await t.test('a server meeting without a summary explains how to enable drafts', async () => {
    const before = mailRequests.length;
    const saved = conversations[0].summary;
    conversations[0].summary = null;
    try {
      const row = ui.root.findByType('FlatList').props.renderItem({item:cards().find(c=>c.id==='server-4')});
      await act(async () => { row.props.onPress(); });
      await press('開く');
      await press('その他の操作');
      assert(hasText('メールの下書きには会話の要約が必要です。「編集」で要約を入力してください。'));
      assert(!hasText('フォローメールの下書き'));
      assert.equal(mailRequests.length,before);
      await press('戻る');
    } finally {
      conversations[0].summary = saved;
    }
  });
  await t.test('shared server conversation survives retry, participant changes, conflict and removal from this card', async () => {
    personCards.push(...[11,12,13].map(id=>({id,person_id:id+100,name:'参加者'+id,company:'会社'+id,
      created_at:'2026-10-01T00:00:00Z'})));
    async function open(id) {
      const item = cards().find(c=>c.id==='person-'+(id+100));
      const row = ui.root.findByType('FlatList').props.renderItem({item});
      await act(async()=>row.props.onPress());
    }
    await restart();
    await open(12);
    await press('＋ 会話を追加');
    await type('イベント名','確認20');
    await type('会話の要約','共同相談20');
    await press('参加者11');
    dropResponse = true;
    await press('保存');
    dropResponse = false;
    await press('保存');
    assert.equal(registrations.length,2);
    assert(registrations[0][0]);
    assert.deepEqual(registrations[0],registrations[1]);
    assert.deepEqual(registrations[0][1].participant_card_ids,[11,12]);
    assert(hasText('参加者11　会社11') && hasText('参加者12　会社12'));
    await press('文字起こし原文');
    assert(hasText('原文20'));
    await press('その他の操作');
    await press('フォローメールの下書き');
    await press('下書きを作成');
    assert.deepEqual(mailRequests.at(-1).payload,{purpose:'thanks',recipient_card_id:12});
    await press('詳細に戻る');
    await press('編集');
    await press('会話の要約 1　' + load('src/conversations.ts').conversationDate(sharedMeeting.met_at) + ' 確認20');
    await type('会話の要約','共同相談20・変更済み');
    await press('保存');
    assert(hasText('共同相談20・変更済み'));
    await press('参加者を変更');
    await press('参加者13');
    await press('キャンセル');
    assert.equal(participantPuts.length,0);
    await press('参加者を変更');
    await press('参加者13');
    await press('参加者を保存');
    assert.deepEqual(participantPuts[0],{expected_card_ids:[11,12],card_ids:[11,12,13],keep_unassigned:false});
    assert(hasText('参加者をサーバーに保存しました'));
    await press('戻る');
    await restart();
    await open(13);
    assert(hasText('共同相談20・変更済み'));
    await press('参加者を変更');
    await press('参加者11');
    sharedMeeting.participant_card_ids=[11,13];
    await press('参加者を保存');
    assert(hasText('参加者が変更されました。会話を読み直して選び直してください。'));
    await press('会話を再読み込み');
    assert(!hasText('参加者12　会社12'));
    await press('参加者を変更');
    await press('参加者11');
    await press('参加者13');
    await press('参加者を保存');
    assert(hasText('参加者を1人以上選んでください。'));
    assert.equal(participantPuts.length,2);
    await press('参加者11');
    await press('参加者を保存');
    assert(hasText('まだ会話がありません。'));
    assert.deepEqual(sharedMeeting.participant_card_ids,[11]);
    await press('戻る');
    await open(11);
    assert(hasText('共同相談20・変更済み'));
    const api = load('src/session.ts');
    const auth = {token:'test-a'};
    await assert.rejects(api.loadTranscript(auth,12,812),/原文/);
    await assert.rejects(api.updateServerParticipants(auth,812,[11],[11,11]),/参加者/);
    await assert.rejects(api.updateServerParticipants(auth,812,[11],[]),/参加者/);
    assert.equal(participantPuts.length,3);
    assert.equal(registrations.length,2);
    sharedMeeting=undefined;
    personCards.length=0;
    await restart();
  });
  await t.test('server deletion targets only the selected card, requires explicit consent and allows reassignment', async () => {
    personCards.push(
      {id:11,person_id:101,name:'削除対象',company:'旧会社',created_at:'2026-10-01T09:00:00Z'},
      {id:12,person_id:101,name:'残す名刺',company:'新会社',created_at:'2026-11-01T09:00:00Z'});
    sharedMeeting = {id:812,card_id:11,participant_card_ids:[11],event_name:'削除確認',summary:'相談メモ',
      met_at:'2026-12-20T09:00:00Z'};
    await restart();
    const person = () => cards().find(c=>c.id==='person-101');
    async function open() {
      const row = ui.root.findByType('FlatList').props.renderItem({item:person()});
      await act(async()=>row.props.onPress());
      if (person().history.length > 1) await press('開く');
      await press('サーバーの名刺を削除');
    }
    await open();
    assert(hasText('削除対象'));
    await press('キャンセル');
    assert.equal(deletes.length,0);
    for (const status of [409,503,404]) {
      deletionStatus=status;
      await press('サーバーの名刺を削除');
      await press('この1枚を削除');
      assert(!hasText('未割当で残して削除'));
      if (status !== 404) await press('詳細へ戻る');
    }
    deletionStatus=undefined;
    assert.equal(person().history.length,2);
    await open();
    await press('この1枚を削除');
    assert(hasText('未割当で残して削除'));
    assert(hasText('削除確認'));
    await press('キャンセル');
    assert.equal(personCards.length,2);
    await press('サーバーの名刺を削除');
    await press('この1枚を削除');
    const submit = ui.root.findAllByType('Pressable').find(node =>
      node.findAllByType('Text').some(text=>text.children.includes('未割当で残して削除'))).props.onPress;
    await act(async()=>{ await Promise.all([submit(),submit()]); });
    assert.deepEqual(deletes,[...Array(5).fill([11,null]),[11,'true']]);
    assert.equal(person().history.length,1);
    assert.equal(person().name,'残す名刺');
    await restart();
    await press('未割当');
    assert(hasText('相談メモ'));
    await press('共有範囲を確認');
    assert(hasText('自分のみ（録音・文字起こしも非公開）'));
    await press('共有範囲を閉じる');
    await press('参加者を割り当てる');
    await press('残す名刺');
    await press('参加者を保存');
    assert.deepEqual(participantPuts.at(-1).expected_card_ids,[]);
    assert.deepEqual(sharedMeeting.participant_card_ids,[12]);
    assert(hasText('サーバーに未割当の会話はありません。'));
    await press('戻る');
    sharedMeeting=undefined;
    await open();
    await press('この1枚を削除');
    assert.equal(person(),undefined);
    assert.deepEqual(deletes.at(-1),[12,null]);
    await restart();
  });
  await t.test('a remote deletion hides the linked OCR card but keeps the local note accessible', async () => {
    missingLinked=true;
    await restart();
    assert(!cards().some(card=>card.id==='linked'));
    await press('未割当');
    assert(hasText('残した端末メモ'));
    assert(!hasText('参加者を割り当てる'));
    missingLinked=false;
    await restart();
  });
  await t.test('export a local card without network and retain the original on cancel', async () => {
    await press('その他');
    await press('CSV出力');
    const data = ui.root.findAllByType('FlatList').at(-1).props.data;
    assert(!data.some(card => card.isSample || card.isDraft));
    await type('出力する名刺を検索','新会社');
    await press('表示分をすべて選択');
    offline = true;
    await press('出力内容を確認');
    await press('会話日時（日本時間）・会話の要約');
    await press('CSVを保存・共有（1行）');
    assert.equal(exportsShared.at(-1), '\uFEFF"氏名","会社名"\r\n"現在の氏名","新会社"\r\n');
    assert(!files.at(-1).exists && hasText('共有をキャンセルしました。選択内容はそのままです。'));
    await press('戻る');
    await press('キャンセル');
    assert(cards().some(card => card.name === '現在の氏名'));
    offline = false;
  });
  await t.test('CSV preserves quotes, line breaks and Japanese dates, and escapes formulas', async () => {
    const {makeCsv,prepareExport,defaultFields} = load('src/csvExport.ts');
    const card = {id:'a', name:'=1+2', company:'テスト,"商事"', phone:'+81',
      conversations:[{id:1,met_at:'2026-12-17T15:30:00Z',summary:' 資料\r\nを送る'}]};
    const [row] = await prepareExport([card], {}, new AbortController().signal);
    const csv = makeCsv([row],{...defaultFields,contact:true});
    assert.equal(csv.charCodeAt(0),0xfeff);
    const data = require('csv-parse/browser/esm/sync').parse(csv,{bom:true});
    assert.deepEqual(data[1],["'=1+2",card.company,"'+81",'','2026-12-18 00:30',card.conversations[0].summary]);
    assert.throws(() => makeCsv([row],{...defaultFields,identity:false,meeting:false}));
    await assert.rejects(prepareExport([{...card,isDraft:true}], {},new AbortController().signal));
    await assert.rejects(prepareExport([{...card,isSample:true}], {},new AbortController().signal));
  });
  await t.test('an incomplete export or expired session cannot share a partial file', async () => {
    const {prepareExport} = load('src/csvExport.ts');
    const {Unauthorized} = load('src/session.ts');
    const opts = [{id:'server-2',serverCardId:2},{id:'server-4',serverCardId:4}];
    const attempt = () => prepareExport(opts, {token:'test-a'}, new AbortController().signal);
    await assert.rejects(attempt, /対象の名刺/);
    exportStatus = 401;
    try { await assert.rejects(attempt, Unauthorized); } finally { exportStatus = 200; }
  });
  await t.test('CSV preview filters server IDs, selects individual meetings, and retries after failure', async () => {
    await press('その他');
    await press('CSV出力');
    await type('出力する名刺を検索', server.name);
    await press('表示分をすべて選択');
    exportStatus = 404;
    await press('出力内容を確認');
    assert(hasText('CSV出力APIが見つかりません。バックエンドを更新してください。'));
    exportStatus = 200;
    await press('出力内容を確認');
    assert(hasText('会話を選び直す'));
    shareAction = 'error';
    await press('CSVを保存・共有（1行）');
    assert(!files.at(-1).exists && hasText('CSVを出力できませんでした。元の記録は残っています。もう一度お試しください。'));
    assert(exportsShared.at(-1).includes('初回の要約'));
    assert(!/選択していない会話|test@example.com/.test(exportsShared.at(-1)));
    shareAction = 'sharedAction';
    await press('会話を選び直す');
    await press('他の要約');
    await press('電話番号・メールアドレス');
    await press('CSVを保存・共有（2行）');
    assert(hasText('CSVを共有先に渡しました。'));
    assert(exportsShared.at(-1).includes('他の要約') && exportsShared.at(-1).includes('test@example.com'));
    assert(!files.at(-1).exists);
    await press('閉じる');
  });
  await press('アカウント');
  await press('サインアウト');
  assert.equal(secure.size, 0);
  assert.equal(ui.root.findAllByType('FlatList').length, 0);
  await login('b@example.test', password);
  assert(cards().some(card => card.name === 'b-server'));
  assert(cards().some(card => card.note === 'Bの記録'));
  assert(!cards().some(card => card.id === 'server-4'));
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
