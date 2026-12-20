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
    delete() { fs.rmSync(this.uri, { recursive: true }); }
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
    const conversations = require('../src/conversations.ts');
    vm.runInNewContext(js, { exports: output, require: name => name === './cardInfo' ? info :
      name === './conversations' ? conversations : ({ Directory, File, Paths: { document: base } }) });
    return {
      loadRecords: () => output.loadRecords(accountKey),
      loadPersonLinks: () => output.loadPersonLinks(accountKey),
      savePersonLink: (...args) => output.savePersonLink(accountKey, ...args),
      saveTags: (...args) => output.saveConversationTags(accountKey, ...args),
      loadTags: (...args) => output.loadConversationTags(accountKey, ...args),
      loadTagIndex: () => output.loadTagIndex(accountKey),
      updateLocalIndustry: (...args) => output.updateLocalIndustry(accountKey, ...args),
      updateLocalRecord: (...args) => output.updateLocalRecord(accountKey, ...args),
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
test('person links are isolated, atomic and leave the original media, notes, conversations and drafts intact', async t => {
  const {store,load,photo,clips,fail} = setup(t);
  const {collectPeople} = require('../src/people.ts');
  for (const id of ['a','b','c']) await store.saveRecord(id,date,photo,clips,id,undefined,undefined,'a');
  await store.saveDraft('draft',date,null,[],'draft',undefined,undefined,false,'a');
  await store.updateLocalRecord('a',{kind:'conversation',value:{met_at:date.toISOString(),summary:'初回'}});
  const before = await store.loadRecords();
  const empty = await store.loadPersonLinks();
  const separate = {personId:'local-person-new',previousId:'a'};
  await store.savePersonLink('a',separate,empty);
  assert.equal((await load('test-2').loadPersonLinks()).size,0);
  const saved = await load().loadPersonLinks();
  const cards = before.records.map(record => ({...record,isDraft:record.status==='draft'}));
  const people = collectPeople(cards,saved);
  assert.equal(people.length,2);
  assert.equal(people.find(p=>p.id==='a').cards.length,2);
  assert.equal(people.find(p=>p.id===separate.personId).cards[0].conversations[0].summary,'初回');
  await assert.rejects(store.savePersonLink('b',separate,empty), {name:'Error'});
  await assert.rejects(store.savePersonLink('../bad',separate,saved));
  const rejoin = {personId:'a',previousId:separate.personId};
  for (const step of ['write','move']) {
    fail(step);
    await assert.rejects(store.savePersonLink('a',rejoin,saved));
    assert.equal((await load().loadPersonLinks()).get('a').personId,separate.personId);
  }
  fail('');
  await store.savePersonLink('a',rejoin,saved);
  assert.equal(collectPeople(cards,await load().loadPersonLinks())[0].cards.length,3);
  assert.deepEqual(await store.loadRecords(),before);
  assert.equal(fs.readFileSync(store.recordFileUri('a','photo.jpg'),'utf8'),'synthetic-photo');
  assert.equal(fs.readFileSync(store.recordFileUri('a','audio-0.m4a'),'utf8'),'synthetic-audio');
});
test('adjacent hashtags after Japanese text produce separate candidates without spaces', () => {
  const {tagSuggestions} = require('../src/conversations.ts');
  const expected = ['二重入力', '在庫管理'];
  assert.deepEqual(tagSuggestions({id:1,summary:'相談内容#二重入力#在庫管理'}),expected);
  assert.deepEqual(tagSuggestions({id:0},'相談内容＃二重入力＃在庫管理。#二重入力'),expected);
  assert.deepEqual(tagSuggestions({id:1,summary:'相談内容 #二重入力\n#在庫管理'}),expected);
});

test('conversation tag candidates use only the active meeting and normalize duplicates', () => {
  const {tagSuggestions,validTag} = require('../src/conversations.ts');
  const item = {id:2, pain_points:[' 二重入力 ', 'ＶＩＰ'],summary:'相談 #二重入力 ＃在庫管理。 #VIP'};
  assert.deepEqual(tagSuggestions(item,'#初回'),['二重入力','VIP','在庫管理']);
  assert.deepEqual(tagSuggestions({id:0},'#初回'),['初回']);
  assert(validTag('山'.repeat(50)));
  for (const value of ['','　','ＶＩＰ','a\nb','山'.repeat(51)]) assert(!validTag(value));
});

test('tag revisions isolate accounts, cards and meetings and preserve previous data after failure', async t => {
  const {store,load,fail} = setup(t);
  await store.saveTags('server-5',9,['二重入力']);
  assert.deepEqual([...(await load().loadTagIndex()).get('server-5').get(9)],['二重入力']);
  assert.equal((await load('test-2').loadTagIndex()).size,0);
  for (const [key,id] of [['server-5',10],['server-6',9],['local-5',9]]) {
    assert.equal((await store.loadTags(key,id)).length,0);
  }
  assert.equal((await load('test-2').loadTags('server-5',9)).length,0);
  for (const step of ['write','move']) {
    fail(step);
    await assert.rejects(store.saveTags('server-5',9,['別の値']));
    assert.deepEqual([...await load().loadTags('server-5',9)],['二重入力']);
  }
  fail('');
  await assert.rejects(store.saveTags('server-5',9,['同じ','同じ']));
  await assert.rejects(store.saveTags('../other',9,['別']));
  await store.saveTags('server-5',9,[]);
  assert.equal((await store.loadTagIndex()).size,0);
  assert.equal((await load().loadTags('server-5',9)).length,0);
  assert.equal((await load().loadRecords()).records.length,0);
});
test('meeting times use local calendar days, accept number input and reject invalid dates', () => {
  const {parseMeeting, conversationDate, newestFirst} = require('../src/conversations.ts');
  const at = parseMeeting('２０２８０２２９', '０００５');
  assert.equal(at, new Date(2028,1,29,0,5).toISOString());
  assert.equal(conversationDate(at),'2028/02/29 00:05');
  assert.equal(parseMeeting('2028-02-29','00:05'),at);
  assert.equal(parseMeeting('2026/02/29','00:00'),null);
  assert.equal(parseMeeting('2026/12/01','24:00'),null);
  assert.equal(parseMeeting('2026/12/01','12:60'),null);
  const sameDay = [{id:1,met_at:at},{id:2,met_at:at}].sort(newestFirst);
  assert.equal(sameDay[0].id,2);
});

test('separate meeting IDs survive failures, restart and edits without replacing the original or other accounts', async t => {
  const {store, load, photo, clips, fail} = setup(t);
  const info = {name:'見本',company:'商事',job_title:'',phone:'',email:''};
  await store.saveRecord('card',date,photo,clips,'初回メモ',info,undefined,'other');
  await store.saveRecord('other',date,null,[],'別の名刺',info);
  await load('test-2').saveRecord('card',date,null,[],'他のアカウント');
  await store.updateLocalRecord('card',{kind:'summary',text:'初回の要約'});
  const add = (met_at,summary) => store.updateLocalRecord('card',
    {kind:'conversation', value:{met_at,event_name:'打ち合わせ',summary}});
  const read = async () => (await load().loadRecords()).records.find(r=>r.id==='card');
  const first = '2026-12-15T12:00:00Z', earlier = '2026-12-15T06:00:00Z';
  await add(first,'契約');
  fail('move');
  await assert.rejects(add(earlier,'見積もり'));
  assert.equal((await read()).conversations.length,1);
  fail('');
  await add(earlier,'見積もり');
  await store.updateLocalRecord('card',{kind:'summary',id:2,text:'見積もり修正'});
  await store.updateLocalIndustry('card','製造');
  const saved = await read();
  assert.deepEqual(Array.from(saved.conversations,c=>[c.id,c.summary]),[[1,'契約'],[2,'見積もり修正']]);
  assert.equal(saved.capturedAt,date.toISOString());
  assert.equal(saved.personId,'other');
  assert.equal(saved.note,'初回メモ');
  assert.equal(saved.summary,'初回の要約');
  assert.equal(saved.cardInfo.company,'商事');
  assert.equal(fs.readFileSync(store.recordFileUri('card','audio-0.m4a'),'utf8'),'synthetic-audio');
  assert.equal(fs.readFileSync(store.recordFileUri('card','photo.jpg'),'utf8'),'synthetic-photo');
  assert.equal((await load().loadRecords()).records.length,2);
  assert.equal((await load().loadRecords()).records.find(r=>r.id==='other').conversations,undefined);
  assert.equal((await load('test-2').loadRecords()).records[0].conversations,undefined);
  await assert.rejects(add('invalid','不正な日付'));
  await assert.rejects(store.updateLocalRecord('card',{kind:'summary',id:77,text:'対象なし'}));
});
test('edits preserve old industry, other cards, account, files and the last successful revision', async t => {
  const {store, load, photo, clips, fail} = setup(t);
  const info = {name:'テスト', company:'旧会社', job_title:'', phone:'', email:''};
  await store.saveRecord('edit', date, photo, clips, 'メモ', info, undefined, 'other');
  await store.saveRecord('other', date, null, [], '別の名刺', info);
  await load('test-2').saveRecord('edit', date, null, [], '別アカウント');
  fs.writeFileSync(store.recordFileUri('edit','industry-3.json'), JSON.stringify('製造'));
  const read = async () => (await load().loadRecords()).records.find(record => record.id === 'edit');
  await store.updateLocalRecord('edit', {kind:'card',info:{...info,company:'新会社'}});
  assert.equal((await read()).cardInfo.industry, '製造');
  await store.updateLocalRecord('edit', {kind:'summary',text:'要約'});
  await store.updateLocalIndustry('edit','教育');
  for (const point of ['write','move']) {
    fail(point);
    await assert.rejects(store.updateLocalRecord('edit', {kind:'note',text:'変更後'}));
    assert.equal((await read()).note, 'メモ');
  }
  fail('');
  await store.updateLocalRecord('edit', {kind:'note',text:'変更後'});
  const updated = await read();
  assert.equal(updated.cardInfo.industry, '教育');
  assert.equal(updated.cardInfo.company, '新会社');
  assert.equal(updated.personId, 'other');
  assert.equal(updated.summary, '要約');
  assert.equal(updated.note, '変更後');
  assert.equal((await load().loadRecords()).records.find(r=>r.id==='other').cardInfo.company,'旧会社');
  assert.equal((await load('test-2').loadRecords()).records[0].note, '別アカウント');
  assert.equal(fs.readFileSync(store.recordFileUri('edit','audio-0.m4a'),'utf8'),'synthetic-audio');
  assert.equal(fs.readFileSync(store.recordFileUri('edit','photo.jpg'),'utf8'),'synthetic-photo');
});

test('linked cards allow only a local memo and emptying the sole record content is rejected', async t => {
  const {store} = setup(t);
  await store.saveRecord('linked',date,null,[],'端末メモ',undefined,17);
  await assert.rejects(store.updateLocalRecord('linked',{kind:'note',id:4,text:'別メモ'}));
  await assert.rejects(store.updateLocalRecord('linked',{kind:'summary',text:'要約'}));
  await assert.rejects(store.updateLocalRecord('linked',{kind:'note',text:'   '}));
  assert.equal((await store.loadRecords()).records[0].note,'端末メモ');
  const updated = await store.updateLocalRecord('linked',{kind:'note',text:'変更後'});
  assert.equal(updated.note,'変更後');
  assert.equal(updated.serverCardId,17);
});
test('local industry edits survive restart and failed writes without modifying other records or media', async t => {
  const {store,load,photo,clips,fail} = setup(t);
  const info = {name:'テスト', company:'会社', job_title:'', phone:'', email:'', industry:'製造'};
  await store.saveRecord('first', date, photo, clips, 'メモ', info);
  await store.saveRecord('second', date, photo, [], '別の名刺', info, undefined, 'first');
  await store.saveRecord('server', date, null, [], '', info, 7);
  await load('test-2').saveRecord('first', date, null, [], '別アカウント');
  const read = async id => (await load().loadRecords()).records.find(record => record.id === id);
  await store.updateLocalIndustry('first', ' 建設 ');
  assert.equal((await read('first')).cardInfo.industry, '建設');
  for (const point of ['write', 'move']) {
    fail(point);
    await assert.rejects(store.updateLocalIndustry('first', '教育'));
    assert.equal((await read('first')).cardInfo.industry, '建設');
  }
  fail('');
  await store.updateLocalIndustry('first', '');
  const updated = await read('first');
  assert.equal(updated.cardInfo.industry, '');
  assert.equal(updated.note, 'メモ');
  assert.equal(updated.cardInfo.name, 'テスト');
  assert.equal(fs.readFileSync(store.recordFileUri('first','audio-0.m4a'),'utf8'),'synthetic-audio');
  assert.equal(fs.readFileSync(store.recordFileUri('first','photo.jpg'),'utf8'),'synthetic-photo');
  assert.equal((await read('second')).cardInfo.industry, '製造');
  assert.equal((await load('test-2').loadRecords()).records[0].cardInfo, undefined);
  await assert.rejects(store.updateLocalIndustry('server', '教育'));
  await assert.rejects(store.updateLocalIndustry('../first', '教育'));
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
