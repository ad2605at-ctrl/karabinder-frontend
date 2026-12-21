const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
global.IS_REACT_ACT_ENVIRONMENT = true;

const me = {email:'a@example.com', user_id:7, role:'admin'};
const guest = {email:'b@example.com', user_id:8, role:'member'};
const team = {id:3,name:'営業部',my_role:'admin',members:[me,guest]};
const none = {share_scope:'private',recording_share_scope:'private'};
const conversation = {share_scope:'team',recording_share_scope:'private'};
const both = {share_scope:'team',recording_share_scope:'team'};
const clip = {id:4, position:1, audio_url:'/team/conversations/21/recordings/4'};
const row = {id:21,met_at:'2026-12-20T05:00:00Z',event_name:'相談34',owner:guest,participants:[
  {name:'氏名',company:'会社',department:null,job_title:null}],
  summary:'在庫管理',note:'次回の日程',pain_points:['二重入力'],tags:[],audio_url:null,
  recording_shared:true,recordings:[clip],transcript:'テスト原文'};

async function mount(t, view, respond) {
  const listeners = new Set(), calls = [], timers = new Set(), files=[], players=[];
  let ui, expired=0;
  const session = {token:'t',accountKey:'a',email:me.email};
  class ApiError extends Error {constructor(status,data){super();this.status=status;this.data=data;}}
  class Unauthorized extends Error {}
  async function request(path, options) {
    const call={path,method:options.method || 'GET',signal:options.signal,
      auth:options.headers.Authorization,body:options.body && JSON.parse(options.body)};
    calls.push(call);
    const reply = await respond(call);
    if (reply === 401) throw new Unauthorized();
    if (typeof reply === 'number') throw new ApiError(reply);
    if (reply === null && path==='/teams/me') throw new ApiError(404,{detail:'チームに入っていません'});
    return structuredClone(reply);
  }
  const mocks = {
    react:React, 'react/jsx-runtime':require('react/jsx-runtime'),
    'react-native':{StyleSheet:{create:v=>v},Text:'Text',Pressable:'Button',View:'View',ScrollView:'Scroll',TextInput:'Input',
      AppState:{addEventListener:(_,fn)=>{listeners.add(fn);return {remove:()=>listeners.delete(fn)};}}},
    './session':{request,ApiError,Unauthorized,bearer:token=>({Authorization:'Bearer '+token}),apiUrl:()=>''},
    'expo-crypto':{randomUUID:()=> 'test'},
    'expo/fetch':{fetch:async(path,options)=>{await request(path,options);return new Response('wav',{headers:{'content-type':'audio/wav'}});}},
    'expo-file-system':{Paths:{cache:'cache/'},File:class {
      constructor(){files.push(this);this.uri='cache/test.wav';this.size=3;}
      create(){this.exists=true;}
      writableStream(){return new WritableStream();}
      delete(){this.exists=false;}
    }},
    'expo-audio':{setAudioModeAsync:async()=>{},createAudioPlayer:()=>{
      const player={play(){},pause(){},release(){this.released=true;},addListener:()=>({remove(){}})};
      players.push(player);return player;
    }},
  };
  for (const file of ['conversations.ts','team.ts','Recordings.tsx','SharingEditor.tsx','TeamScreen.tsx']) {
    const js=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',file),'utf8'),{compilerOptions:{
      jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
    }}).outputText;
    const exports={};
    vm.runInNewContext(js,{exports,require:key=>mocks[key],AbortController,
      setTimeout:(fn,ms)=>{const timer={fn,ms};timers.add(timer);return timer;},clearTimeout:id=>timers.delete(id)});
    mocks['./'+file.split('.')[0]]=exports;
  }
  function Host({id}) {
    const [saving,setSaving]=React.useState(false);
    const Component=mocks['./'+view][view];
    return React.createElement(Component,{conversation:id,session,expired:onExpire,close:()=>{},saving,setSaving});
  }
  function onExpire(){expired++;}
  const render = id=>act(async()=>{
    const node=React.createElement(Host,{id});
    if(ui) ui.update(node);else ui=create(node);
  });
  await render(21);
  t.after(async()=>{await act(async()=>ui.unmount());assert.equal(listeners.size+timers.size,0);});
  const content=node=>node.children.map(c=>typeof c==='string'?c:content(c)).join('');
  const button=label=>ui.root.findAllByType('Button').find(node=>content(node).includes(label));
  return {session,calls,players,files,button,render,api:mocks['./team'],expired:()=>expired,
    has:text=>ui.root.findAllByType('Text').some(node=>content(node).includes(text)),
    tap:(label,twice=false)=>act(async()=>{
      const target=button(label);
      assert(target && !target.props.disabled,label);
      const promise=target.props.onPress();
      if(twice)target.props.onPress();
      await promise;
    }),
    type:value=>act(async()=>ui.root.findByType('Input').props.onChangeText(value)),
    app:state=>act(async()=>{for(const fn of listeners)fn(state);}),
    tick:()=>act(async()=>{const timer=[...timers].find(entry=>entry.ms===15000);
      assert(timer);timers.delete(timer);await timer.fn();}),
  };
}

test('sharing requires explicit confirmation, guards double tap, resets recording on private', async t=>{
  let scope=none;
  const ui=await mount(t,'SharingEditor',call=>{
    if(call.path==='/teams/me')return team;
    if(call.method==='PUT')scope=call.body;
    return scope;
  });
  assert(ui.has('自分のみ'));
  await ui.tap('共有範囲を変更');
  assert(ui.button('録音も共有する').props.disabled);
  await ui.tap('社内チーム');
  await ui.tap('変更内容を確認');
  assert(ui.has(guest.email) && ui.has('録音・文字起こしは非公開'));
  assert.equal(ui.calls.filter(c=>c.method==='PUT').length,0);
  await ui.tap('共有範囲を保存',true);
  assert.deepEqual(scope,conversation);
  assert.equal(ui.calls.filter(c=>c.method==='PUT').length,1);
  await ui.tap('共有範囲を変更');await ui.tap('録音も共有する');await ui.tap('変更内容を確認');
  assert(ui.has('すべての録音'));
  await ui.tap('共有範囲を保存');assert.deepEqual(scope,both);
  await ui.tap('共有範囲を変更');await ui.tap('自分のみ');await ui.tap('変更内容を確認');await ui.tap('共有範囲を保存');
  assert.deepEqual(scope,none);
  assert(ui.calls.every(c=>c.auth==='Bearer t' && ['/teams/me','/conversations/21/sharing'].includes(c.path)));
});

test('does not publish when team membership changes during confirmation',async t=>{
  let current=team;
  const ui=await mount(t,'SharingEditor',c=>c.path==='/teams/me'?current:none);
  await ui.tap('共有範囲を変更');await ui.tap('社内チーム');await ui.tap('変更内容を確認');
  current={...team,members:[me]};
  await ui.tap('共有範囲を保存');
  assert(ui.has('変わりました') && ui.calls.every(c=>c.method==='GET'));
  current=null;await ui.tap('共有範囲を変更');
  assert(ui.button('社内チーム').props.disabled);
});

test('late response cannot transfer scope to another conversation, 401 expires session',async t=>{
  let release;
  const delayed=new Promise(resolve=>release=resolve);
  const ui=await mount(t,'SharingEditor',c=>c.path.includes('/21/')?delayed:c.path.includes('/22/')?none:401);
  await ui.render(22);assert(ui.calls[0].signal.aborted);
  await act(async()=>release(both));assert(ui.has('自分のみ') && !ui.has('社内チーム'));
  await ui.render(23);assert.equal(ui.expired(),1);
});

test('create team, preview an email and confirm addition, cancel destructive operation',async t=>{
  let current=null;
  const ui=await mount(t,'TeamScreen',c=>{
    if(c.path==='/teams/me')return current;
    if(c.path==='/teams'){current={...team,members:[me]};return current;}
    if(c.path==='/teams/me/members'){current=team;return guest;}
  });
  await ui.type(' 営業部 ');await ui.tap('チームを作成',true);
  assert.deepEqual(ui.calls.filter(c=>c.method==='POST').map(c=>c.body),[{name:'営業部'}]);
  await ui.type(' B@example.com ');await ui.tap('追加する相手を確認');
  assert(ui.has(guest.email));await ui.tap('追加を確定');
  assert(ui.has('メンバーを追加しました'));
  assert.deepEqual(ui.calls.filter(c=>c.method==='POST').at(-1).body,{email:guest.email});
  await ui.tap('外す');await ui.tap('キャンセル');
  await ui.tap('チームを解散');await ui.tap('キャンセル');
  assert(!ui.calls.some(c=>c.method==='DELETE'));
});

test('member can exit but cannot manage other members or access private recordings',async t=>{
  const current={...team,my_role:'member',members:[{...guest,role:'admin'},{...me,role:'member'}]};
  const hidden={...row,recording_shared:false};
  const ui=await mount(t,'TeamScreen',c=>c.path==='/teams/me'?current:c.path.endsWith('/21')?hidden:[hidden]);
  await ui.tap('相談34');
  assert(ui.has('録音・文字起こしは共有されていません') && !ui.has('テスト原文') && !ui.button('再生'));
  await ui.tap('戻る');await ui.tap('メンバー');
  assert(!ui.button('外す') && !ui.button('チームを解散') && !ui.button('追加する相手を確認'));
  await ui.tap('退出');await ui.tap('退出を確定');
  assert(ui.calls.some(c=>c.method==='DELETE' && c.path==='/teams/me/members/7'));
});

test('team playback, removal during playback clears cache, foreground rechecks, legacy audio stays scoped',async t=>{
  let value=row;
  const ui=await mount(t,'TeamScreen',c=>c.path==='/teams/me'?team:c.path.endsWith('/21')?value:[row]);
  await ui.tap('相談34');assert(ui.has('テスト原文'));
  await ui.tap('再生');assert.equal(ui.calls.at(-1).path,clip.audio_url);
  assert(ui.files[0].exists);
  value=404;await ui.tick();
  assert(ui.players[0].released && !ui.files[0].exists && !ui.has('テスト原文'));
  value={...row,recordings:[],audio_url:'/team/conversations/21/audio'};
  await ui.tap('更新');await ui.tap('再生');assert.equal(ui.calls.at(-1).path,value.audio_url);
  await ui.app('background');assert(!ui.files[1].exists && !ui.has('テスト原文'));
  value=null;await ui.app('active');assert(!ui.has('テスト原文'));
  assert(ui.calls.every(c=>c.path.startsWith('/team')));
});

test('a failed save rechecks actual state and a conflicting edit cannot republish',async t=>{
  let value=none;
  const ui=await mount(t,'SharingEditor',c=>{
    if(c.path==='/teams/me')return team;
    if(c.method==='PUT'){ value=c.body; throw Error('lost response'); }
    return value;
  });
  await ui.tap('共有範囲を変更');await ui.tap('社内チーム');await ui.tap('変更内容を確認');
  await ui.tap('共有範囲を保存');
  assert(ui.has('保存を確認できません') && ui.has('社内チーム（録音・文字起こしは非公開）'));
  await ui.tap('共有範囲を変更');await ui.tap('録音も共有する');await ui.tap('変更内容を確認');
  value=none;
  await ui.tap('共有範囲を保存');
  assert.equal(ui.calls.filter(c=>c.method==='PUT').length,1);
  assert(ui.has('変わりました') && ui.has('自分のみ'));
});

test('reject unexpected conversation ID, unscoped audio URL and invalid scope pair',async t=>{
  let value={...row,id:23};
  const ui=await mount(t,'TeamScreen',c=>c.path==='/teams/me'?team:c.path.endsWith('/21')?value:[row]);
  await ui.tap('相談34');assert(!ui.has('テスト原文') && !ui.button('再生'));
  value={...row,recordings:[{...clip,audio_url:'/conversations/21/recordings/4'}]};
  await ui.tap('更新');assert(!ui.has('テスト原文') && !ui.button('再生'));
  await assert.rejects(ui.api.saveSharing(ui.session,21,none,{...none,recording_share_scope:'team'},team,new AbortController().signal));
  assert(!ui.calls.some(c=>c.method==='PUT'));
});
