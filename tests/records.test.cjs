const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');

class ApiError extends Error {
  constructor(status,detail) { super('HTTP '+status); this.status=status; this.data={detail}; }
}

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
    get size() { return fs.statSync(this.uri).size; }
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
      syncClient(request) {
        const modules = new Map([
          ['./records', output], ['./cardInfo',info], ['./conversations',conversations],
          ['expo-file-system',{File}], ['expo-crypto',require('node:crypto')],
          ['./session',{ ApiError, request, bearer: token => ({Authorization:'Bearer '+token}), personIdOf: card=>card.person_id }],
        ]);
        function resolve(name) {
          if (modules.has(name)) return modules.get(name);
          const exports = {};
          const code = fs.readFileSync(path.join(__dirname,'../src/',name+'.ts'),'utf8');
          vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,
            target:ts.ScriptTarget.ES2022}}).outputText, {exports,require:resolve,AbortController,
            FormData:class extends Map {append(key,value) {this.set(key,value);}}});
          modules.set(name,exports);
          return exports;
        }
        return (id,guests=[],reselect=false)=>resolve('./cloudSync').syncRecord({accountKey,token:'test'},id,{guestIds:guests,reselect},()=>{});
      },
      saveProgress: record => output.saveSyncProgress(accountKey,record),
      updateParticipants: (...args) => output.updateParticipants(accountKey, ...args),
      deleteCard: id => output.deleteCard(accountKey, id),
      detachServerCard: (...args) => output.detachServerCard(accountKey, ...args),
      loadRecords: () => output.loadRecords(accountKey),
      loadNextActions: () => output.loadNextActions(accountKey),
      saveNextActions: (...args) => output.saveNextActions(accountKey, ...args),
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
test('sync survives restart after lost replies to every POST and reuses only that operation’s key',async t=>{
  const {store,load,photo,clips}=setup(t);
  const info={name:'同期',company:'会社',job_title:'',email:'',phone:''};
  await store.saveRecord('sync',date,photo,[...clips,...clips],'メモ',info,undefined,undefined,['guest']);
  await store.updateLocalRecord('sync',{kind:'conversation',value:{met_at:date.toISOString(),summary:'面談',event_name:null}});
  const seen=new Map(), calls=[];
  async function request(url,{headers,body,method}) {
    assert.equal(method,'POST');
    assert.equal(headers.Authorization,'Bearer test');
    const key=headers['Idempotency-Key'];
    assert.match(key,/^[0-9a-f-]{36}$/);
    const data=typeof body==='string'?JSON.parse(body):[...body.entries()].map(([k,v])=>[k,v.uri||v]);
    calls.push(url);
    if (!seen.has(key)) {
      seen.set(key,[url,data]);
      throw Error('lost response');
    }
    assert.deepEqual(seen.get(key),[url,data]);
    if (url==='/cards') return {id:9,person_id:17};
    if (url==='/cards/9/image') {
      assert.equal(fs.readFileSync(body.get('file').uri,'utf8'),'synthetic-photo');
      return {id:9,image_url:'/cards/9/image'};
    }
    if (url==='/conversations') {
      assert.deepEqual(data.participant_card_ids,data.recording_count?[9,7]:[9]);
      assert.equal(data.note,data.recording_count?'メモ':null);
      return {...data,id:data.recording_count?22:23};
    }
    assert.equal(url,'/conversations/22/recordings');
    const position=Number(body.get('position'));
    assert.equal(body.get('file').name,'audio-'+(position-1)+'.m4a');
    return {id:position+10,position,audio_url:url+'/'+(position+10)};
  }
  for(let i=0;i<6;i++) {
    await assert.rejects(load().syncClient(request)('sync',i===0?[7]:[8]),/lost response/);
    const saved=(await load().loadRecords()).records[0];
    assert.equal(saved.sync.complete,false);
    assert.equal(saved.sync.guestIds[0],7);
    assert.equal(saved.audio.length,2);
    assert.equal(saved.note,'メモ');
    await assert.rejects(store.updateLocalRecord('sync',{kind:'note',text:'変更'}),/同期/);
  }
  await load().syncClient(request)('sync');
  await load().syncClient(request)('sync');
  assert.equal(seen.size,6);
  assert.equal(calls.length,12);
  const saved=(await load().loadRecords()).records[0];
  assert(saved.sync.complete && saved.photoUploaded);
  assert.equal(saved.sync.uploaded,2);
  assert.equal(saved.serverCardId,9);
  assert.equal(saved.sync.meetings[0].serverId,22);
  assert.equal(saved.sync.meetings[1].serverId,23);
  assert.equal((await load('test-2').loadRecords()).records.length,0);
});

test('missing guest can be replaced after restart without repeating a card, photo or confirmed operation', async t=>{
  const {store,load,photo,clips}=setup(t);
  await store.saveRecord('swap',date,photo,clips,'会話',undefined,undefined,undefined,['old']);
  await store.updateParticipants('swap',['old','stay']);
  const calls=[],keys=[];
  const request=async(url,{headers,body})=>{
    calls.push(url);
    if(url==='/cards')return {id:3,person_id:13};
    if(url==='/cards/3/image')return {id:3,image_url:'/cards/3/image'};
    if(url==='/conversations/41/recordings')return {id:51,position:1,audio_url:url+'/51'};
    assert.equal(url,'/conversations');
    const data=JSON.parse(body);
    keys.push(headers['Idempotency-Key']);
    if(keys.length===1){
      assert.deepEqual(data.participant_card_ids,[3,7,9]);
      throw new ApiError(404,'名刺が見つかりません (id=7)');
    }
    assert.deepEqual(data.participant_card_ids,[3,9,8]);
    if(keys.length===2) throw Error('lost reply');
    return {...data,id:41};
  };
  const retry=(ids,change=true)=>load().syncClient(request)('swap',ids,change);
  await assert.rejects(retry([7,9],false),/404/);
  const read=async()=>(await load().loadRecords()).records[0];
  const plan=(await read()).sync;
  assert.equal(plan.missingGuestId,7);
  await assert.rejects(retry([9,8],false),/選び直し/);
  await assert.rejects(retry([7]),/変更/);
  await assert.rejects(retry([3]),/名刺/);
  await assert.rejects(retry([8,8]),/名刺/);
  await assert.rejects(retry([9,8]),/lost reply/);
  await assert.rejects(retry([8]),/変更/);
  await retry([7],false);
  const saved=await read();
  assert.equal(saved.sync.complete,true);
  assert.equal(saved.sync.startedAt,plan.startedAt);
  assert.equal(saved.sync.audioKeys[0],plan.audioKeys[0]);
  assert.equal(saved.participantIds.join(','),'server-9,server-8');
  assert.notEqual(keys[0],keys[1]);
  assert.equal(keys[1],keys[2]);
  assert.deepEqual(calls,['/cards','/cards/3/image','/conversations','/conversations','/conversations','/conversations/41/recordings']);
});

test('ambiguous failures and missing owner cannot authorize a new create request',async t=>{
  const {store,load}=setup(t);
  for(const [index,error] of [
    new ApiError(404,'この Idempotency-Key で作られたものは削除されています'),
    new ApiError(404,'名刺が見つかりません (id=3)'),new ApiError(404,'other'),
    new ApiError(409,'名刺が見つかりません (id=7)'),Error('offline'),
  ].entries()){
    const id='failure-'+index;
    await store.saveRecord(id,date,null,[],'メモ',undefined,3,undefined,['guest']);
    const keys=[];
    const request=async(url,{body,headers})=>{
      keys.push(headers['Idempotency-Key']);
      const data=JSON.parse(body);
      assert.deepEqual(data.participant_card_ids,[3,7]);
      if(keys.length===1)throw error;
      return {...data,id:41};
    };
    await assert.rejects(store.syncClient(request)(id,[7]),e=>e===error);
    await assert.rejects(load().syncClient(request)(id,[8],true),/変更/);
    await load().syncClient(request)(id,[8]);
    assert.equal(keys.length,2);
    assert.equal(keys[0],keys[1]);
  }
});

test('explicit removal of the only missing guest leaves a note unassigned',async t=>{
  const {store,load}=setup(t);
  await store.saveRecord('standalone',date,null,[],'名刺なし',undefined,undefined,undefined,['old']);
  await assert.rejects(store.syncClient(async()=>{throw new ApiError(404,'名刺が見つかりません (id=7)');})('standalone',[7]),/404/);
  const saved=await load().syncClient(async(url,{body})=>{
    const data=JSON.parse(body);
    assert.deepEqual(data.participant_card_ids,[]);
    return {...data,id:81};
  })('standalone',[],true);
  assert(saved.conversationOnly && saved.sync.complete);
  assert.equal(saved.participantIds.length,0);
});

test('sync never posts before durable checkpoint, blocks concurrent and expired retries',async t=>{
  const {store,load,fail}=setup(t);
  await store.saveRecord('note',date,null,[],'未送信');
  let count=0, release, started;
  const active=new Promise(resolve=>{started=resolve;});
  const request=async()=>{count++;started();return new Promise((_,reject)=>{release=()=>reject(Error('offline'));});};
  const send=store.syncClient(request);
  fail('move');
  await assert.rejects(send('note'),/move/);
  assert.equal(count,0);
  fail('');
  const first=send('note');
  await active;
  await assert.rejects(send('note'),/送信中/);
  release();
  await assert.rejects(first,/offline/);
  const row=(await load().loadRecords()).records[0];
  row.sync.startedAt-=31*86400000;
  await store.saveProgress(row);
  await assert.rejects(load().syncClient(request)('note'),/30日/);
  assert.equal(count,1);
});

test('sync handles standalone notes, OCR without re-upload and rejects a mismatched meeting',async t=>{
  const {store,load,photo}=setup(t);
  await store.saveRecord('memo',date,null,[],'名刺なし');
  await store.saveRecord('ocr',date,photo,[],'会話',undefined,21,undefined,[],true);
  const calls=[];
  const send=store.syncClient(async(url,{body})=>{
    assert.equal(url,'/conversations');
    const data=JSON.parse(body);
    calls.push(data.participant_card_ids);
    return {...data,id:57,participant_card_ids:data.note==='会話'?[90]:[]};
  });
  assert((await send('memo')).conversationOnly);
  await assert.rejects(send('ocr'),/保存先/);
  assert.deepEqual(calls,[[],[21]]);
  const {records}=await load().loadRecords();
  assert.equal(records.find(row=>row.id==='ocr').sync.complete,false);
  assert.equal(records.find(row=>row.id==='memo').sync.complete,true);
});

test('confirmed OCR deletion removes only matching card files and retains registration content', async t => {
  const {store,load,photo,clips} = setup(t);
  const info = {name:'テスト',company:'会社',job_title:'',email:'',phone:''};
  for (const account of [store,load('test-2')]) {
    await account.saveRecord('ocr',date,photo,clips,'登録時メモ',info,7,undefined,['guest']);
  }
  await assert.rejects(store.detachServerCard('ocr',8),/一致/);
  assert(fs.existsSync(store.recordFileUri('ocr','photo.jpg')));
  await store.detachServerCard('ocr',7);
  const {records,unreadable} = await load().loadRecords();
  assert.equal(unreadable,0);
  assert.equal(records[0].cardDeleted,true);
  assert.equal(records[0].serverCardId,undefined);
  assert.equal(records[0].cardInfo,undefined);
  assert.equal(records[0].note,'登録時メモ');
  assert.equal(records[0].participantIds[0],'guest');
  assert.equal(fs.readFileSync(store.recordFileUri('ocr','audio-0.m4a'),'utf8'),'synthetic-audio');
  assert(!fs.existsSync(store.recordFileUri('ocr','photo.jpg')));
  assert.equal((await load('test-2').loadRecords()).records[0].serverCardId,7);
});

test('next actions survive restart and failed saves and isolate accounts, local and server meetings', async t => {
  const {store,load,fail} = setup(t);
  await store.saveRecord('4',date,null,[],'元の記録');
  const local = {cardKey:'local-4',meetingId:0,id:1,due:'2028-02-29',text:'資料を送る',done:false};
  const remote = {...local,cardKey:'server-4',meetingId:1,text:'電話する'};
  await store.saveNextActions('local-4',[],[local]);
  await store.saveNextActions('server-4',[],[remote]);
  assert.equal((await load('test-2').loadNextActions()).items.length,0);
  const done = {...local,done:true};
  for (const step of ['write','move']) {
    fail(step);
    await assert.rejects(store.saveNextActions('local-4',[local],[done]));
    assert.equal((await load().loadNextActions()).items.find(r=>r.cardKey==='local-4').done,false);
  }
  fail('');
  await store.saveNextActions('local-4',[local],[done]);
  await assert.rejects(store.saveNextActions('local-4',[local],[local]));
  const {items,unreadable}=await load().loadNextActions();
  assert.equal(unreadable,false);
  assert.deepEqual(structuredClone(items.find(r=>r.cardKey==='local-4')),done);
  assert.deepEqual(structuredClone(items.find(r=>r.cardKey==='server-4')),remote);
  await store.deleteCard('4');
  assert.deepEqual(structuredClone((await load().loadNextActions()).items),[remote]);
});

test('action validation rejects malformed dates and keys, duplicate ids and corrupt revisions', async t => {
  const {store,base,load} = setup(t);
  const action={cardKey:'server-7',meetingId:5,id:1,due:'2027-01-01',text:'訪問',done:false};
  for (const change of [{cardKey:'../x'},{cardKey:'local-missing'},{due:'2026-02-29'},{text:'   '},{meetingId:0},{done:1}]) {
    await assert.rejects(store.saveNextActions(change.cardKey??action.cardKey,[],[{...action,...change}]));
  }
  await assert.rejects(store.saveNextActions(action.cardKey,[],[action,action]));
  await store.saveNextActions(action.cardKey,[],[action]);
  const file=path.join(base,'karabinder-accounts','test-1','server-actions','server-7','edit-1.json');
  fs.writeFileSync(file,'broken');
  assert((await load().loadNextActions()).unreadable);
  await assert.rejects(store.saveNextActions(action.cardKey,[],[action]));
  assert.equal(fs.readFileSync(file,'utf8'),'broken');
});

test('deleting a shared card keeps the original action editable and removes later meeting actions', async t => {
  const {store,load} = setup(t);
  const info={name:'青木',company:'A',job_title:'',email:'',phone:''};
  await store.saveRecord('guest',date,null,[],'同席');
  await store.saveRecord('owner',date,null,[],'共有',info,undefined,undefined,['guest']);
  await store.updateLocalRecord('owner',{kind:'conversation',value:{met_at:date.toISOString(),summary:'個別'}});
  const original={cardKey:'local-owner',meetingId:0,id:1,due:'2027-01-01',text:'資料を送る',done:false};
  const later={...original,id:2,meetingId:1,text:'個別に訪問'};
  await store.saveNextActions(original.cardKey,[],[original,later]);
  await store.deleteCard('owner');
  const remaining=await load().loadNextActions();
  assert.deepEqual(structuredClone(remaining.items),[original]);
  await store.saveNextActions(original.cardKey,[original],[{...original,done:true}]);
  assert.equal((await load().loadNextActions()).items[0].done,true);
  await store.deleteCard('guest');
  assert.equal((await load().loadNextActions()).items.length,0);
});

function histories(records, links) {
  const { collectPeople, buildPersonCards } = require('../src/people.ts');
  const cards = records.map(record => ({
    id:record.id, personId:record.personId, capturedAt:record.capturedAt, lastMetOn:record.lastMetOn,
    isDraft: record.status === 'draft', note: record.note, ...record.cardInfo, record,
  }));
  return buildPersonCards(collectPeople(cards,links), cards, links);
}
test('PR #53 split participants keep the same recording on reload, rejoin and split again', async t => {
  const {store,load,clips} = setup(t);
  for (const id of ['a','b','c']) {
    await store.saveRecord(id,date,null,[],id,{name:'同名',company:id,job_title:'',email:'',phone:''},undefined,'a');
  }
  const move = async (card,from,to,last=false) => store.savePersonLink(card,
    {personId:to,previousId:from},await store.loadPersonLinks(),last);
  await move('b','a','local-person-123');
  await move('c','a','local-person-456');
  const ids = ['local-person-123','local-person-456'];
  await store.saveRecord('shared',new Date(date.getTime()+1000),null,clips,'合同会議',undefined,undefined,undefined,ids);
  const fresh = async () => {
    const session = load();
    const {records,unreadable} = await session.loadRecords();
    assert.equal(unreadable,0);
    assert.equal(records.filter(r=>r.id==='shared').length,1);
    assert.equal(fs.readFileSync(session.recordFileUri('shared','audio-0.m4a'),'utf8'),'synthetic-audio');
    const rows = histories(records,await session.loadPersonLinks());
    return rows.flatMap(row=>row.history.filter(item=>item.shared).map(()=>row.id)).sort();
  };
  assert.deepEqual(await fresh(),ids);
  assert.deepEqual(await fresh(),ids);
  await move('b',ids[0],ids[1],true);
  assert.deepEqual(await fresh(),[ids[1]]);
  await move('b',ids[1],'local-person-789');
  assert.deepEqual(await fresh(),[ids[1],'local-person-789']);
  await store.updateParticipants('shared',['a',ids[1]]);
  assert.deepEqual(await fresh(),['a',ids[1]]);
  await store.deleteCard('a');
  assert.deepEqual(await fresh(),[ids[1]]);
});

test('a split owner shares the latest original note and recording, not later meetings or card edits', async t => {
  const {store,load,base,photo,clips} = setup(t);
  const info = {name:'登録者', company:'A',job_title:'',email:'',phone:''};
  await store.saveRecord('first',date,null,[],'最初',info);
  await store.saveRecord('owner',date,photo,clips,'初回',info,undefined,'first');
  const links = await store.savePersonLink('owner',{previousId:'first',personId:'local-person-22'},new Map());
  await store.updateParticipants('owner',['first','local-person-22']);
  await store.updateLocalRecord('owner',{kind:'note',text:'変更したメモ'});
  await store.updateLocalRecord('owner',{kind:'conversation',value:{met_at:date.toISOString(),summary:'別の会話'}});
  let rows = histories((await load().loadRecords()).records,links);
  const guest = rows.find(r=>r.id==='first').history.find(item=>item.shared);
  assert.equal(guest.note,'変更したメモ');
  assert.equal(guest.ownerId,'local-person-22');
  assert.equal(guest.conversations,undefined);
  assert.equal(guest.serverCardId,undefined);
  assert.equal(rows.find(r=>r.id==='local-person-22').history.length,1);
  await store.deleteCard('owner');
  const fresh = load();
  rows = histories((await fresh.loadRecords()).records,await fresh.loadPersonLinks());
  assert.equal(rows.length,1);
  assert.equal(rows[0].history.find(item=>item.shared).note,'変更したメモ');
  assert.equal(fs.readFileSync(store.recordFileUri('owner','audio-0.m4a'),'utf8'),'synthetic-audio');
  const files = fs.readdirSync(path.join(base,'karabinder-accounts','test-1','records','owner'));
  assert(!files.some(file=>/^edit-|^record.json|^photo.jpg/.test(file)));
});

test('an unavailable participant never causes automatic removal of a recording', async t => {
  const {store,load,clips} = setup(t);
  await store.saveRecord('shared',date,null,clips,'未取得の参加者',undefined,undefined,undefined,['person-101','local-person-offline']);
  for (let i=0;i<2;i++) assert.equal((await load().loadRecords()).records[0].id,'shared');
  assert(fs.existsSync(store.recordFileUri('shared','audio-0.m4a')));
});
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
  await store.saveDraft('second',date,photo,[],'再会',next,11,true,'first',[],201);
  const draft = (await load().loadRecords()).records.find(r=>r.id==='second');
  assert.equal(draft.personId,'first');
  assert.equal(draft.serverCardId,11);
  assert.equal(draft.reservedPersonId,201);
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
