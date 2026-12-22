const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const {create, act} = require('react-test-renderer');
global.IS_REACT_ACT_ENVIRONMENT = true;

const meeting = {kind:'conversation', id:12, cardId:8};
const result = {id:12, card_id:4, participant_card_ids:[4,8], met_at:'2026-12-20T05:00:00Z',
  transcript:'12の録音',summary:'12の要約',pain_points:['棚卸し']};
function state(first, second='blocked', attempt=1) {
  const steps = {};
  for (const [key,status] of Object.entries({transcription:first, summary:second,
      pain_points:'skipped', classification:'skipped'})) {
    steps[key] = {status, attempt, retryable:status==='failed'};
  }
  return {conversation_id:12,steps};
}

async function setup(t, responses, target=meeting, props={}) {
  const calls = [], timers = new Set(), listeners = new Set();
  let id=0, ui, expired=0;
  class ApiError extends Error { constructor(status){super();this.status=status;} }
  class Unauthorized extends Error {}
  const session = {token:'token',accountKey:'test'};
  const modules = {
    react:React, 'react/jsx-runtime':require('react/jsx-runtime'), 'expo-crypto':{randomUUID:()=> 'key-'+ ++id},
    'react-native':{Text:'Text', Pressable:'Pressable', View:'View', StyleSheet:{create:v=>v},
      AppState:{currentState:'active',addEventListener:(_,fn)=>{ listeners.add(fn);return {remove:()=>listeners.delete(fn)}; }}},
    './session':{ApiError,Unauthorized,bearer:token=>({Authorization:'Bearer '+token}), request: async (url,options)=>{
      calls.push({url,...options});
      const reply=responses.shift();
      if (reply===401) throw new Unauthorized();
      if (typeof reply==='number') throw new ApiError(reply);
      if (reply instanceof Error) throw reply;
      return reply;
    }},
  };
  for (const file of ['conversations.ts','cardInfo.ts','processing.ts','AiProgress.tsx']) {
    const exports = {};
    const js = ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',file),'utf8'),{compilerOptions:{
      jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
    }}).outputText;
    vm.runInNewContext(js,{exports,require:k=>modules[k],AbortController,
      setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)});
    modules['./'+file.split('.')[0]]=exports;
  }
  const render = next=>act(async()=>{
    const elem=React.createElement(modules['./AiProgress'].AiProgress,{session,target:next,expired:()=>expired++,...props});
    if (ui) ui.update(elem); else ui=create(elem);
  });
  await render(target);
  t.after(async()=>{ await act(async()=>ui.unmount()); assert.equal(timers.size+listeners.size,0); });
  const text=n=>n.children.join('');
  return {calls,timers,render,expired:()=>expired,api:modules['./processing'],
    has:s=>ui.root.findAllByType('Text').some(n=>text(n).includes(s)),
    press:(s,double=false)=>act(async()=>{
      const button=ui.root.findAllByType('Pressable').find(n=>text(n.findByType('Text'))===s);
      assert(button && !button.props.disabled,s);button.props.onPress();if(double)button.props.onPress();
    }),
    tick:()=>act(async()=>{assert.equal(timers.size,1);const [fn]=timers;timers.clear();await fn();}),
    app:state=>act(async()=>{for(const fn of listeners) fn(state);}),
  };
}

test('polls while active, updates results, and stops on completion', async t=>{
  const ui=await setup(t,[state('queued'),state('running'),state('done','running'),{...result,summary:null},
    state('done','done'),result]);
  assert(ui.has('待機中') && ui.has('未開始') && !ui.has('再試行'));
  await ui.app('background'); assert.equal(ui.timers.size,0);
  await ui.app('active'); assert(ui.has('処理中'));
  await ui.tick(); await ui.press('文字起こし原文を表示');
  assert(ui.has('12の録音') && !ui.has('12の要約'));
  await ui.tick();assert(ui.has('12の要約') && ui.has('棚卸し'));
  assert.equal(ui.timers.size,0);
  assert(ui.calls.every(c=>c.headers.Authorization==='Bearer token' && !c.method));
});

test('sync shows only the current conversation tags after classification, without a client write', async t=>{
  const running=state('done','done'), done=state('done','done');
  running.steps.classification.status='running';
  done.steps.classification.status='done';
  const ui=await setup(t,[running,{...result,tags:[]},done,{...result,tags:[{id:14,name:'二重入力'}]}],
    {kind:'conversation',id:12});
  assert(!ui.has('会話の課題タグ'));
  await ui.tick();
  assert(ui.has('会話の課題タグ　#二重入力'));
  assert(ui.calls.every(c=>!c.method && c.url.startsWith('/conversations/12')));
});

test('retry sends just the failed step and rechecks after a conflict without duplicate taps', async t=>{
  const ui=await setup(t,[state('done','failed',3),{...result,summary:null},409,state('done','done'),result]);
  assert(!ui.has('文字起こしを再試行'));
  await ui.press('要約を再試行',true);
  const writes=ui.calls.filter(c=>c.method);
  assert.equal(writes.length,1);
  assert.equal(writes[0].url,'/conversations/12/processing/retry');
  assert.equal(writes[0].method,'POST');
  assert.deepEqual(JSON.parse(writes[0].body),{step:'summary',expected_attempt:3});
  assert(writes[0].headers['Idempotency-Key']);
  assert(ui.has('12の要約') && !ui.has('要約を再試行'));
});

test('retry OCR without re-upload, reuse key on lost response, require explicit review',async t=>{
  const failed={status:'failed'};
  let reviewed;
  const ui=await setup(t,[failed,new Error('lost'),failed,{}, {status:'done',draft:{name:'名刺A',lines:['A原文']}}],
    {kind:'ocr',id:7},{review:draft=>reviewed=draft});
  for(let i=0;i<2;i++)await ui.press('名刺の読み取り（OCR）を再試行');
  const writes=ui.calls.filter(c=>c.method);
  assert.equal(writes.length,2);
  assert(writes.every(c=>c.url==='/cards/7/ocr/retry' && c.body===undefined && c.headers['Idempotency-Key']==='key-1'));
  assert(ui.has('名刺A') && !reviewed);
  await ui.press('読み取り原文を表示');assert(ui.has('A原文'));
  await ui.press('空欄に反映して確認');assert.equal(reviewed.name,'名刺A');
});

test('switch cancels old result and rejects mismatched conversation or participant',async t=>{
  let release;
  const delayed=new Promise(resolve=>release=resolve);
  const values=[];
  const ui=await setup(t,[state('done','done'),delayed,{status:'done',draft:{name:'名刺B'}},
    {...state('failed'),conversation_id:99},state('done','done'),{...result,participant_card_ids:[4]},
    state('done','done'),{...result,id:88},401],meeting,{onResult:r=>values.push(r)});
  await ui.render({kind:'ocr',id:9});assert(ui.calls[1].signal.aborted);
  await act(async()=>release(result)); assert(ui.has('名刺B') && !ui.has('12の要約'));
  await ui.render(meeting);assert(ui.has('処理状況を取得できません') && !ui.has('文字起こしを再試行'));
  await ui.press('状態を更新');assert(ui.has('結果を取得できません'));
  await ui.press('状態を更新');assert(ui.has('結果を取得できません'));
  await ui.press('状態を更新');assert.equal(ui.expired(),1);assert.equal(values.length,0);
});
