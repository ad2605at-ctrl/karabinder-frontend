const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');

// Run the production store against real temporary files, replacing only the
// Expo native bridge. Device integration is covered by the README checklist.
function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'karabinder-records-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  let failAt = '';
  class Entry {
    constructor(...parts) { this.uri = path.join(...parts.map(p => typeof p === 'string' ? p : p.uri)); }
    get exists() { return fs.existsSync(this.uri); }
    get name() { return path.basename(this.uri); }
    delete() {
      if (failAt === 'delete-' + this.name) throw Error('Simulated cleanup failure');
      fs.rmSync(this.uri, { recursive: true });
    }
    async move(to) {
      if (failAt === 'move') throw Error('Simulated move failure');
      fs.renameSync(this.uri, to.uri);
      this.uri = to.uri;
    }
  }
  class File extends Entry {
    async copy(to) {
      if (failAt === to.name) throw Error('Simulated copy failure');
      fs.copyFileSync(this.uri, to.uri);
    }
    async write(text) {
      if (failAt === 'write') throw Error('Simulated write failure');
      fs.writeFileSync(this.uri, text);
    }
    async text() { return fs.readFileSync(this.uri, 'utf8'); }
  }
  class Directory extends Entry {
    create() { fs.mkdirSync(this.uri, { recursive: true }); }
    list() {
      return fs.readdirSync(this.uri, { withFileTypes: true })
        .map(e => e.isDirectory() ? new Directory(this, e.name) : new File(this, e.name));
    }
  }
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '../src/records.ts'), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  function load(accountKey = 'test-1') {
    const output = {};
    const info = {};
    const infoSource = fs.readFileSync(path.join(__dirname, '../src/cardInfo.ts'), 'utf8');
    vm.runInNewContext(ts.transpileModule(infoSource, {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText, {exports:info});
    vm.runInNewContext(js, { exports: output, require: name => name === './cardInfo' ? info : ({ Directory, File, Paths: { document: base } }) });
    return {
      updateParticipants: (...args) => output.updateParticipants(accountKey, ...args),
      deleteCard: id => output.deleteCard(accountKey, id),
      loadRecords: () => output.loadRecords(accountKey),
      saveDraft: (...args) => output.saveDraft(accountKey, ...args),
      savedMediaUri: (...args) => output.savedMediaUri(accountKey, ...args),
      saveRecord: (...args) => output.saveRecord(accountKey, ...args),
      recordFileUri: (...args) => output.recordFileUri(accountKey, ...args),
    };
  }
  Object.assign(exports, load());
  const photo = path.join(base, 'source.jpg'), audio = path.join(base, 'source.m4a');
  fs.writeFileSync(photo, 'synthetic-photo');
  fs.writeFileSync(audio, 'synthetic-audio');
  return { store: exports, load, base, photo, clips: [{ uri: audio, durationMillis: 2500 }], fail: value => { failAt = value; } };
}

const date = new Date(2026, 11, 7, 23, 59);
function histories(records) {
  const { collectPeople, buildPersonCards } = require('../src/people.ts');
  const cards = records.map(record => ({
    id:record.id, personId:record.personId, capturedAt:record.capturedAt, lastMetOn:record.lastMetOn,
    isDraft: record.status === 'draft', note: record.note, ...record.cardInfo, record,
  }));
  return buildPersonCards(collectPeople(cards), cards);
}
test('deleting one registration removes its media and shadowed drafts across restarts', async t => {
  const {store, load, base, photo, clips, fail} = setup(t);
  await store.saveDraft('first', date, photo, clips, '下書き');
  await store.saveRecord('first', date, photo, clips, '初回');
  await store.saveRecord('second', date, null, [], '同じ人物の別の名刺', undefined, undefined, 'first');
  await store.saveDraft('other', date, null, [], '別の下書き');
  for (const id of ['../first', 'drafts']) await assert.rejects(store.deleteCard(id));
  fail('move');
  await assert.rejects(store.deleteCard('first'));
  assert.equal((await load().loadRecords()).records.find(record => record.id === 'first').note, '初回');
  fail('delete-.removed-first');
  await assert.rejects(store.deleteCard('first'));
  fail('');
  const fresh = load();
  const {records, unreadable} = await fresh.loadRecords();
  assert.equal(unreadable, 0);
  assert.deepEqual(Array.from(records, r => r.id).sort(), ['other', 'second']);
  assert.equal(histories(records)[0].history[0].id, 'second');
  for (const name of ['first', '.removed-first', 'drafts/first']) {
    assert(!fs.existsSync(path.join(base, 'karabinder-accounts','test-1','records', name)));
  }
  await fresh.deleteCard('first'); // retry after an interrupted success
});

test('deleting a shared card erases card data while other participants retain the same memo and audio', async t => {
  const {store, load, base, photo, clips, fail} = setup(t);
  const info = {name:'名刺の氏名', company:'勤務先', job_title:'', email:'', phone:''};
  await store.saveRecord('guest', date, null, [], '参加者の名刺');
  await store.saveDraft('owner', date, photo, clips, '以前の下書き');
  await store.saveRecord('owner', date, photo, clips, '共有メモ', info, undefined, undefined, ['guest']);
  fail('move');
  await assert.rejects(store.deleteCard('owner'));
  assert.equal((await store.loadRecords()).records.find(r => r.id === 'owner').cardInfo.name, info.name);
  fail('delete-photo.jpg');
  await assert.rejects(store.deleteCard('owner'));
  fail('');
  const {records, unreadable} = await load().loadRecords();
  assert.equal(unreadable, 0);
  const people = histories(records);
  assert.deepEqual(Array.from(people, person => person.id), ['guest']);
  const shared = people[0].history.find(r => r.id === 'owner').record;
  assert.equal(shared.note, '共有メモ');
  assert.equal(shared.cardInfo, undefined);
  assert.equal(shared.photo, null);
  assert.equal(fs.readFileSync(store.savedMediaUri(shared, shared.audio[0].file), 'utf8'), 'synthetic-audio');
  const root = path.join(base, 'karabinder-accounts','test-1','records');
  assert.deepEqual(fs.readdirSync(path.join(root, 'owner')).sort(), ['audio-0.m4a', 'conversation.json']);
  assert(!fs.existsSync(path.join(root, 'drafts/owner')));
  await store.deleteCard('guest');
  assert.equal((await load().loadRecords()).records.length, 0);
  assert(!fs.existsSync(path.join(root, 'owner')));
});

test('participants share one conversation and edits neither copy media nor lose prior data on failure', async t => {
  const {store,load,photo,clips,base,fail} = setup(t);
  const info = {name:'Aさん',company:'会社A',job_title:'',email:'a@example.com',phone:''};
  await store.saveRecord('person-b',date,null,[],'Bの初回',{...info,name:'Bさん'});
  await store.saveRecord('person-c',date,null,[],'Cの初回',{...info,name:'Cさん'});
  await store.saveDraft('shared',date,photo,clips,'全員の会話',info,undefined,undefined,undefined,['person-b']);
  assert.equal((await load().loadRecords()).records.find(r=>r.id==='shared').participantIds[0],'person-b');
  await store.saveRecord('shared',new Date(date.getTime()+1000),photo,clips,'全員の会話',info,undefined,undefined,['person-b']);
  let records = (await load().loadRecords()).records;
  let people = histories(records);
  const shared = records.find(r=>r.id==='shared');
  assert.equal(people.find(p=>p.id==='person-b').history[0].record, shared);
  assert.equal(people.find(p=>p.id==='person-b').name,'Bさん');
  assert.equal(people.find(p=>p.id==='shared').history[0].record, shared);
  fail('move');
  await assert.rejects(store.updateParticipants('shared',['person-c']));
  assert.equal((await load().loadRecords()).records.find(r=>r.id==='shared').participantIds[0],'person-b');
  fail('');
  await store.updateParticipants('shared',['person-c']);
  records = (await load().loadRecords()).records;
  people = histories(records);
  assert.equal(records.length,3);
  assert.equal(people.find(p=>p.id==='person-b').history.length,1);
  assert.equal(people.find(p=>p.id==='person-c').history[0].record.note,'全員の会話');
  assert.equal(people.find(p=>p.id==='person-c').history[0].record,people.find(p=>p.id==='shared').history[0].record);
  const folder = path.join(base,'karabinder-accounts','test-1','records','shared');
  assert.equal(fs.readdirSync(folder).filter(n=>n.endsWith('.jpg')||n.endsWith('.m4a')).length,2);
  assert.equal(fs.readFileSync(path.join(folder,'audio-0.m4a'),'utf8'),'synthetic-audio');
  await assert.rejects(store.updateParticipants('shared',['person-c','person-c']));
});

test('a memo and recording without a new card belong only to the selected people', async t => {
  const {store, load, clips} = setup(t);
  for (const name of ['A','B','C']) {
    await store.saveRecord(name, date, null, [], '', {name,company:'会社'+name,email:'',job_title:'',phone:''});
  }
  await store.saveRecord('meeting',new Date(date.getTime()+1000),null,clips,'共通の会話',undefined,undefined,undefined,['A','B']);
  let rows = histories((await load().loadRecords()).records);
  assert.equal(rows.length,3);
  assert.equal(rows[0].history[0].record,rows[1].history[0].record);
  assert.equal(rows[0].history[0].record.note,'共通の会話');
  assert.equal(rows[2].history.length,1);
  await assert.rejects(store.updateParticipants('meeting',[]));
  await assert.rejects(load('test-2').updateParticipants('meeting',['C']));
  await store.updateParticipants('meeting',['A','C']);
  rows = histories((await load().loadRecords()).records);
  assert.equal(rows.find(row=>row.id==='B').history.length,1);
  assert.equal(rows.find(row=>row.id==='C').history[0].record.audio.length,1);
  assert.equal(rows.find(row=>row.id==='C').history[0].company,'会社C');
});

test('a server participant stays linked across offline reloads without leaking the owner card', async t => {
  const {store,load,photo,clips} = setup(t);
  const {collectPeople,buildPersonCards} = require('../src/people.ts');
  await store.saveRecord('local',date,photo,clips,'共有メモ',undefined,undefined,undefined,['server-7']);
  await store.deleteCard('local');
  const [record] = (await load().loadRecords()).records;
  const card = {id:'server-7', name:'B', serverCardId:7, lastMetOn:'2026-12-01', email:'b@example.com'};
  const people = collectPeople([card]);
  const shared = buildPersonCards(people,[{record}])[0].history[0];
  assert.equal(shared.record.note,'共有メモ');
  assert.equal(shared.email,card.email);
  assert.equal(shared.serverCardId,undefined);
  assert.equal(shared.record.photo,null);
  assert.equal(shared.record.audio.length,1);
});

test('explicit same-person selection preserves histories and keeps namesakes separate', async t => {
  const {store,load,photo,clips} = setup(t);
  const {collectPeople,findCandidates} = require('../src/people.ts');
  const info = {name:'山田 太郎',company:'会社A',job_title:'担当',email:'a@example.com',phone:''};
  await store.saveRecord('first',date,photo,clips,'初回',info,10);
  await store.saveRecord('namesake',date,null,[],'別人',{...info,company:'会社B',email:'b@example.com'});
  const next = {...info,company:'新会社',name:'田中 太郎',email:'new@example.com'};
  await store.saveDraft('second',date,photo,[],'再会',next,11,true,'first');
  const draft = (await load().loadRecords()).records.find(r=>r.id==='second');
  assert.equal(draft.personId,'first');
  assert.equal(draft.serverCardId,11);
  await store.saveRecord('second',new Date(date.getTime()+1000),photo,[],'再会',next,11,draft.personId);
  const records = (await load().loadRecords()).records;
  const people = collectPeople(records.map(record => ({...record,...record.cardInfo})));
  assert.equal(people.length,2);
  assert.equal(findCandidates({name:'山田太郎',email:''},people).length,2);
  const byOldEmail = findCandidates({name:'',email:'Ａ@EXAMPLE.COM'},people);
  assert.equal(byOldEmail.length,1);
  assert.equal(byOldEmail[0].matched.company,'会社A');
  const person = people.find(p=>p.id==='first');
  assert.equal(person.cards[0].company,'新会社');
  assert.equal(person.cards.length,2);
  assert.equal(person.cards[1].note,'初回');
  assert.equal(person.cards[1].serverCardId,10);
  assert(fs.existsSync(store.recordFileUri('first','photo.jpg')));
  assert(fs.existsSync(store.recordFileUri('first','audio-0.m4a')));
  assert.equal((await load('test-2').loadRecords()).records.length,0);
  await assert.rejects(store.saveRecord('invalid',date,null,[],'memo',info,undefined,'../bad'));
});
test('corrected card information is preserved through draft and completion', async t => {
  const {store,load,photo} = setup(t);
  const info = {name:'訂正した氏名',company:'会社',department:'営業部',job_title:'役職',email:'test@example.com',phone:'000'};
  await store.saveDraft('info',date,photo,[],'',info,17,true);
  const draft = (await load().loadRecords()).records[0];
  assert.equal(draft.cardInfo.email,info.email);
  assert.equal(draft.serverCardId,17);
  assert.equal(draft.photoUploaded,true);
  const uri = store.savedMediaUri(draft, draft.photo);
  await store.saveRecord('info',date,uri,[],'',{...info,name:'確定した氏名'},draft.serverCardId);
  const [done] = (await load().loadRecords()).records;
  assert.equal(done.cardInfo.name,'確定した氏名');
  assert.equal(done.cardInfo.department,'営業部');
  assert.equal(done.serverCardId,17);
  assert(!fs.existsSync(uri));
  assert(fs.existsSync(store.savedMediaUri(done, done.photo)));
});
test('reopening puts the last edited draft first even if it was captured earlier', async t => {
  const { store, load } = setup(t);
  const older = new Date(date.getTime() - 86400000);
  await store.saveRecord('completed', date, null, [], '確定済み');
  await store.saveDraft('first', older, null, [], '初回');
  await store.saveDraft('second', date, null, [], '別の下書き');
  await store.saveDraft('first', older, null, [], '更新');
  const { records } = await load().loadRecords();
  assert.deepEqual(Array.from(records, record => record.id), ['first', 'second', 'completed']);
  assert.equal(records[0].note, '更新');
  assert.equal(records[0].capturedAt, older.toISOString());
});

test('draft reload, failed update, retry and completion preserve one logical record', async t => {
  const { store, load, photo, clips, fail } = setup(t);
  const first = await store.saveDraft('draft', date, photo, clips, '下書き');
  const loaded = (await load().loadRecords()).records[0];
  assert.equal(loaded.status, 'draft');
  assert.equal(loaded.note, '下書き');
  const photoUri = store.savedMediaUri(first, first.photo);
  const audio = first.audio.map(c => ({uri:store.savedMediaUri(first,c.file),durationMillis:c.durationMillis}));
  fail('move');
  await assert.rejects(store.saveDraft('draft', date, photoUri, audio, '変更'));
  assert.equal((await store.loadRecords()).records[0].note, '下書き');
  fail('');
  await store.saveDraft('draft', date, photoUri, audio, '変更');
  assert.equal((await store.loadRecords()).records.length, 1);
  await store.saveRecord('draft', date, photoUri, audio, '完了');
  const done = (await load().loadRecords()).records;
  assert.equal(done.length, 1);
  assert.equal(done[0].status, undefined);
  assert.equal(done[0].note, '完了');
});
test('accounts isolate records and media, including identical record IDs and unowned legacy files', async t => {
  const {load, base, photo, clips} = setup(t);
  const a = load('test-1'), b = load('test-2');
  await a.saveRecord('same', date, photo, clips, 'Aのメモ');
  const legacy = path.join(base, 'karabinder-records', 'same');
  fs.mkdirSync(legacy, {recursive: true});
  fs.cpSync(path.dirname(a.recordFileUri('same', 'record.json')), legacy, {recursive: true});
  assert.equal((await b.loadRecords()).records.length, 0);
  await b.saveRecord('same', date, null, [], 'Bのメモ');
  assert.equal((await load('test-1').loadRecords()).records[0].note, 'Aのメモ');
  assert.equal((await load('test-2').loadRecords()).records[0].note, 'Bのメモ');
  assert.equal(fs.existsSync(b.recordFileUri('same', 'photo.jpg')), false);
  assert.equal(fs.existsSync(path.join(legacy, 'record.json')), true);
});
test('memo-only survives reload and whitespace-only is rejected', async t => {
  const { store, load } = setup(t);
  await store.saveRecord('memo', date, null, [], '話した内容\n資料を送る');
  assert.equal((await load().loadRecords()).records[0].note, '話した内容\n資料を送る');
  await assert.rejects(store.saveRecord('blank', date, null, [], '  '));
});
test('media survives source removal and store reload; retry keeps one record', async t => {
  const { store, load, photo, clips } = setup(t);
  const record = await store.saveRecord('one', date, photo, clips);
  assert.equal(record.lastMetOn, '2026-12-07');
  fs.unlinkSync(photo);
  fs.unlinkSync(clips[0].uri);
  const fresh = load();
  assert.equal((await fresh.loadRecords()).records.length, 1);
  assert.equal(fs.readFileSync(fresh.recordFileUri('one', 'photo.jpg'), 'utf8'), 'synthetic-photo');
  assert.equal(fs.readFileSync(fresh.recordFileUri('one', 'audio-0.m4a'), 'utf8'), 'synthetic-audio');
  await fresh.saveRecord('one', date, photo, clips);
  assert.equal((await fresh.loadRecords()).records.length, 1);
});

test('photo-only, audio-only and multiple audio clips; empty registration rejected', async t => {
  const { store, photo, clips } = setup(t);
  await store.saveRecord('photo', date, photo, []);
  const audio = await store.saveRecord('audio', date, null, [...clips, ...clips]);
  assert.equal(audio.audio.length, 2);
  assert.equal(audio.photo, null);
  await assert.rejects(store.saveRecord('empty', date, null, []));
  assert.equal((await store.loadRecords()).records.length, 2);
});

for (const point of ['audio-0.m4a', 'write', 'move']) {
  test('failure at ' + point + ' preserves sources and retries without duplicates', async t => {
    const { store, fail, photo, clips } = setup(t);
    fail(point);
    await assert.rejects(store.saveRecord('retry', date, photo, clips));
    assert.equal((await store.loadRecords()).records.length, 0);
    assert(fs.existsSync(photo) && fs.existsSync(clips[0].uri));
    fail('');
    await store.saveRecord('retry', date, photo, clips);
    assert.equal((await store.loadRecords()).records.length, 1);
  });
}

test('unreadable record is reported while other records remain available', async t => {
  const { store, base, photo } = setup(t);
  await store.saveRecord('good', date, photo, []);
  await store.saveRecord('bad', date, photo, []);
  fs.writeFileSync(store.recordFileUri('bad', 'record.json'), '{');
  const result = await store.loadRecords();
  assert.equal(result.unreadable, 1);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].id, 'good');
});
