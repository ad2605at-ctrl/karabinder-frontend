const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');
const React = require('react');
const {create,act} = require('react-test-renderer');
const ts = require('typescript');
global.IS_REACT_ACT_ENVIRONMENT = true;

// Exercise production screens/hooks. Only native bridges and persistence are replaced;
// records.test.cjs separately exercises the real persistence against temporary files.
test('registration, drafts, candidates, participant changes and deletion', async () => {
  let saved = [], nextId = 0, starts = 0, stops = 0, failUpdate = false;
  let confirmation, failDelete = false;
  const info = name => ({name,company:name+'の会社',job_title:'担当',email:name+'@example.com',phone:''});
  for (const name of ['B','C']) saved.push({
    version:1,id:name,capturedAt:'2026-12-01T00:00:00Z',lastMetOn:'2026-12-01',
    photo:null,audio:[],note:name+'初回',cardInfo:info(name),
  });
  const recorder = {
    isRecording:false,uri:null,getStatus:()=>({durationMillis:2500}),
    prepareToRecordAsync:async()=>{},
    record(){this.isRecording=true;this.uri='clip-'+(++starts)+'.m4a';},
    async stop(){this.isRecording=false;stops++;},
  };
  async function persist(status,key,id,date,photo,clips,note,cardInfo,serverId,...extras) {
    assert.equal(key,'account-a');
    const [personId,participantIds] = extras.slice(status === 'draft' ? 1 : 0);
    const record={version:1,id,capturedAt:date.toISOString(),lastMetOn:'2026-12-08',
      photo:photo?'photo.jpg':null,audio:clips.map((c,i)=>({file:'audio-'+i+'.m4a',durationMillis:c.durationMillis})),
      note,cardInfo,personId,participantIds,status,
      conversationOnly: participantIds.length > 0 && !photo && !cardInfo.name.trim() && !cardInfo.email.trim()};
    saved=[record,...saved.filter(r=>r.id!==id)];
    return record;
  }
  let links = new Map();
  const submissions=[];
  const api={
    loadAccountCards:async()=>[], Unauthorized:class extends Error {}, ApiError:class extends Error {},
    bearer:()=>({}), request:async(path,options)=>{
      assert.equal(path,'/conversations');
      const body=JSON.parse(options.body);
      submissions.push({key:options.headers['Idempotency-Key'],body});
      if(submissions.length===1) throw Error('offline');
      return {...body,id:123};
    },
  };
  let actions = [];
  const store={
    syncSource:async(_,id)=>structuredClone(saved.find(row=>row.id===id)),
    saveSyncProgress:async(_,record)=>{saved=saved.map(row=>row.id===record.id?structuredClone(record):row);},
    async deleteCard(key,id) {
      assert.equal(key,'account-a');
      if (failDelete) throw Error('disk unavailable');
      saved = saved.filter(record => record.id !== id);
    },
    loadPersonLinks:async()=>links,
    loadNextActions:async()=>({items:actions,unreadable:false}),
    saveNextActions:async(key,cardKey,previous,items)=>{actions=items;},
    savePersonLink:async(key,id,link,expected,lastCard)=>{
      assert.equal(key,'account-a');
      assert.equal(expected,links);
      const aliases = links.get(id)?.participantAliases ?? [];
      links = new Map(links).set(id,{...link,participantAliases:lastCard?[...aliases,link.previousId]:aliases});
      return links;
    },
    loadConversationTags:async()=>[],
    loadRecords:async()=>({records:saved,unreadable:0}),
    savedMediaUri:(key,record,file)=>record.id+'/'+file,
    saveRecord:(...args)=>persist(undefined,...args),
    saveDraft:(...args)=>persist('draft',...args),
    async updateParticipants(key,id,ids){
      assert.equal(key,'account-a');
      if(failUpdate)throw Error('disk full');
      const record={...saved.find(r=>r.id===id),participantIds:ids};
      saved=saved.map(r=>r.id===id?record:r);return record;
    },
  };
  const native={
    Alert: {alert: (title, message, buttons) => { confirmation = {title, message, buttons}; }},
    View:'View',Text:'Text',Pressable:'Pressable',Modal:'Modal',Image:'Image',
    StatusBar:'StatusBar',TextInput:'TextInput',ScrollView:'ScrollView',KeyboardAvoidingView:'KeyboardAvoidingView',
    Platform:{OS:'ios'},StyleSheet:{create:x=>x,absoluteFill:{},hairlineWidth:1},
    useWindowDimensions:()=>({width:390,height:844}),
    FlatList:({data,renderItem,ListEmptyComponent})=>data.length
      ?React.createElement('List',null,...data.map(item=>React.createElement(React.Fragment,{key:item.id},renderItem({item}))))
      :ListEmptyComponent,
  };
  const modules=new Map();
  function load(file){
    if(modules.has(file))return modules.get(file);
    const exports={};modules.set(file,exports);
    const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{
      compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
    }).outputText;
    function resolve(name){
      if(name==='expo-clipboard'||name.endsWith('/fileStore')||name==='expo-sharing'||name==='expo/fetch')return {};
      if(name==='csv-parse/browser/esm/sync')return require(name);
      if(name==='react')return React;
      if(name==='react/jsx-runtime')return require('react/jsx-runtime');
      if(name==='react-native-svg')return {Svg:'Svg',Path:'Path'};
      if(name==='react-native')return native;
      if(name.endsWith('/AccountGate'))return {AccountGate:({children})=>children({accountKey:'account-a'},()=>{},()=>{})};
      if(name.endsWith('/session'))return api;
      if(name.endsWith('/cardOcr'))return {};
      if(name==='react-native-safe-area-context')return {SafeAreaProvider:'SafeAreaProvider',SafeAreaView:'SafeAreaView'};
      if(name==='expo-camera')return {CameraView:'CameraView'};
      if(name==='expo-crypto')return {randomUUID:()=> 'record-'+(++nextId)};
      if(name==='expo-audio')return {
        RecordingPresets:{HIGH_QUALITY:{}},requestRecordingPermissionsAsync:async()=>({granted:true}),setAudioModeAsync:async()=>{},
        useAudioRecorder:()=>recorder,useAudioRecorderState:()=>({isRecording:recorder.isRecording,durationMillis:2500}),
      };
      if(name.endsWith('/records'))return store;
      if(name.endsWith('/useCardCamera'))return {useCardCamera:initial=>({
        photoUri:initial??null,phase:'idle',live:false,message:'',cancel:()=>{},
      })};
      if(name.endsWith('.png'))return 1;
      let target=path.resolve(path.dirname(file),name);
      target+=fs.existsSync(target+'.tsx')?'.tsx':'.ts';
      return load(target);
    }
    vm.runInNewContext(js,{exports,require:resolve,console,AbortController,FormData,Error,TypeError});
    return exports;
  }
  const repo=path.resolve(__dirname,'..');
  const App=load(path.join(repo,'App.tsx')).default;
  const Registration=load(path.join(repo,'src/RegistrationScreen.tsx')).RegistrationScreen;
  const Detail=load(path.join(repo,'src/CardDetailScreen.tsx')).CardDetailScreen;
  let ui;
  const text=node=>node.children.map(c=>typeof c==='string'?c:text(c)).join('');
  const scope=()=>ui.root.findAllByType(Registration)[0]??ui.root.findAllByType(Detail)[0]??ui.root;
  const button=label=>scope().findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label||text(n)===label);
  async function press(label){
    const target=button(label);assert(target,'button: '+label);assert(!target.props.disabled,'enabled: '+label);
    await act(async()=>{await target.props.onPress();});
  }
  async function input(label,value){
    await act(async()=>{scope().findAllByType('TextInput').find(n=>n.props.accessibilityLabel===label).props.onChangeText(value);});
  }
  async function row(id){
    const target=ui.root.findAll(n=>n.type?.name==='CardRow'&&n.props.card.id===id)[0];assert(target,'row: '+id);
    await act(async()=>{target.findByType('Pressable').props.onPress();});
  }
  const has=value=>scope().findAllByType('Text').some(n=>text(n)===value);
  async function participant(name){
    const target=scope().findAllByType('Pressable').find(n=>n.props.accessibilityRole==='checkbox'&&text(n).includes(name+'の会社'));
    assert(target,'participant '+name);await act(async()=>{target.props.onPress();});
  }
  try {
    await act(async()=>{ui=create(React.createElement(App));});
    const days=()=>ui.root.findAll(n=>n.type?.name==='CardRow').map(n=>n.props.card.lastMetOn);
    const original=days();
    await press('新しい順');assert.deepEqual(days(),[...original].sort());
    await press('古い順');assert.deepEqual(days(),original);
    await press('＋ 登録');await press('名刺情報');await input('会社名','入力中');
    await press('下書き保存して戻る');
    assert(has('名刺情報を保存するには、氏名またはメールアドレスを入力してください。'));
    await press('戻る');
    assert(confirmation.buttons.some(choice=>choice.text==='編集を続ける'));
    assert.equal(scope().findByProps({accessibilityLabel:'会社名'}).props.value,'入力中');
    await input('会社名','');await press('メモ');await input('会話のメモ','会話の下書き\n次回連絡');
    await press('録音');await press('参加者');await participant('B');await press('下書き保存して戻る');
    assert.equal(stops,1);assert.equal(saved[0].status,'draft');assert.equal(saved[0].audio.length,1);
    await act(async()=>ui.unmount());
    await act(async()=>{ui=create(React.createElement(App));});
    await press('下書き 1');
    assert.equal(ui.root.findAll(n=>n.type?.name==='CardRow').length,1);
    await row('record-1');assert(has('下書きを再開'));assert(has('保存済みの録音 1件'));
    assert.equal(starts,1); // Resuming does not restart the microphone.
    await press('メモ');
    assert.equal(scope().findByType('TextInput').props.value,'会話の下書き\n次回連絡');
    await input('会話のメモ','A・Bの会話');
    await press('名刺情報');await input('氏名','A');await input('会社名','Aの会社');
    await press('参加者');assert(has('✓ B'));await participant('C');await participant('C');
    await press('完了');
    assert.equal(saved.filter(r=>r.id==='record-1').length,1);assert.equal(saved[0].status,undefined);
    assert.equal(saved[0].participantIds.join(','),'B');assert.equal(saved[0].audio.length,1);
    const matchedPeople=()=>ui.root.findAll(n=>n.type?.name==='CardRow').map(n=>n.props.card.name).sort();
    await input('氏名・会社名・会話で検索','A・Bの会話');
    assert.deepEqual(matchedPeople(),['A','B']);
    await row('B');assert(has('B'));assert(has('A・Bの会話'));
    assert(!button('編集') && !button('＋ 会話を追加'));
    assert(!scope().findAllByType('Text').some(node=>text(node)==='人物の整理'));
    assert.equal(scope().findByType(Detail).props.card.history[0].audioClips[0].uri,'record-1/audio-0.m4a');
    assert(!button('この名刺を削除')); // A guest cannot delete the owner's card.
    await press('参加者を変更');await participant('B');await participant('C');
    failUpdate=true;await press('参加者を保存');
    assert(has('参加者を保存できませんでした。もう一度お試しください。'));
    assert.equal(saved.find(r=>r.id==='record-1').participantIds.join(','),'B');
    failUpdate=false;await press('参加者を保存');assert(!has('A・Bの会話'));await press('戻る');
    assert.deepEqual(matchedPeople(),['A','C']);
    await input('氏名・会社名・会話で検索','');
    await row('C');assert(has('C'));assert(has('A・Bの会話'));await press('戻る');
    await press('＋ 登録');await press('名刺情報');await input('氏名','A');
    await press('この人物に追加');await press('メモ');await input('会話のメモ','再会');
    await press('完了');assert.equal(saved[0].personId,'record-1');
    await row('record-1');assert(has('名刺・会話の履歴'));
    assert(has('再会'));
    const activeTab=()=>text(scope().findAllByType('Pressable').find(n=>
      n.props.accessibilityRole==='tab' && n.props.accessibilityState.selected));
    assert.equal(activeTab(),'会話履歴');
    await press('名刺・OCR');assert.equal(activeTab(),'名刺・OCR');
    await press('基本情報');assert.equal(activeTab(),'基本情報');
    await press('この名刺を削除');
    assert(confirmation.message.includes('Aの会社') || confirmation.message.includes('A'));
    assert(confirmation.buttons.some(choice => choice.text === 'キャンセル' && choice.style === 'cancel'));
    assert.equal(saved.length, 4);
    await press('この名刺を削除');
    const confirm = () => act(async () => confirmation.buttons.find(choice => choice.style === 'destructive').onPress());
    failDelete = true; await confirm();
    assert(has('名刺を削除できませんでした。もう一度お試しください。'));
    failDelete = false; await press('この名刺を削除'); await confirm();
    assert(has('名刺を削除しました')); assert.equal(saved.length, 3);
    await row('record-1'); assert(has('A・Bの会話')); assert(!has('再会')); await press('戻る');
    await row(1); assert(!button('この名刺を削除')); await press('戻る');

    // Share a memo between existing contacts without creating an extra card.
    await press('＋ 登録'); await press('メモ'); await input('会話のメモ','合同打ち合わせ');
    await press('参加者'); await participant('A'); await participant('B');
    await participant('C'); await participant('C');
    await press('下書き保存して戻る');
    const draftId = saved[0].id;
    await act(async()=>ui.unmount());
    await act(async()=>{ui=create(React.createElement(App));});
    assert(has('会話の下書き'));
    await row(draftId); await press('参加者');
    assert(has('✓ A') && has('✓ B') && !has('✓ C'));
    await press('完了');
    assert(!ui.root.findAll(n=>n.type?.name==='CardRow' && n.props.card.id===draftId).length);
    await row('record-1'); assert(has('合同打ち合わせ') && has('A、B'));
    await press('参加者を変更'); await participant('B'); await participant('C'); await press('キャンセル');
    assert(has('A、B'));
    await press('参加者を変更'); await participant('B'); await participant('C'); await press('参加者を保存');
    assert(has('A、C')); await press('戻る');
    await act(async()=>ui.unmount());
    await act(async()=>{ui=create(React.createElement(App));});
    await row('B'); assert(!has('合同打ち合わせ')); await press('戻る');
    await row('C'); assert(has('合同打ち合わせ') && has('A、C')); await press('戻る');
    await act(async()=>ui.unmount());

    // Start with three cards grouped by #19. Split twice using the actual UI before registering the meeting.
    saved=['X','Y','Z'].map((id,i)=>({
      version:1,id,personId:'X',capturedAt:'2026-12-0'+(i+1)+'T00:00:00Z',lastMetOn:'2026-12-0'+(i+1),
      photo:null,audio:[],note:id+'初回',cardInfo:{...info(id),name:'同名'},
    }));
    await act(async()=>{ui=create(React.createElement(App));});
    for (const id of ['Z','Y']) {
      await row('X');
      const organize=scope().findAllByType('Pressable').find(n=>text(n).startsWith('人物の整理'));
      await act(async()=>organize.props.onPress());
      await press('この名刺を別人に分ける'); await press('分ける');
      assert(links.get(id).personId.startsWith('local-person-'));
    }
    await press('＋ 登録'); await press('メモ'); await input('会話のメモ','分離後の会話');
    await press('参加者'); await participant('Y'); await participant('Z');
    await press('録音'); await press('停止'); await press('完了');
    await act(async()=>ui.unmount());
    await act(async()=>{ui=create(React.createElement(App));});
    for (const id of ['Y','Z']) {
      await row(links.get(id).personId);
      assert(has('分離後の会話') && has('同名（Yの会社）、同名（Zの会社）'));
      assert.equal(scope().props.card.history.filter(item=>item.shared).length,1);
      assert.equal(scope().props.card.history[0].audioClips.length,1);
      if (id==='Y') {
        await press('＋ 追加');
        await input('アクションの内容','合同会議の資料を共有');
        await press('明日');
        await press('アクションを保存');
      }
      assert(has('合同会議の資料を共有'));
      await press('戻る');
    }
    assert(button('未対応 1件'));
    await row('X'); assert(!has('分離後の会話') && !has('合同会議の資料を共有'));
    await act(async()=>ui.unmount());
    saved=[];
    await act(async()=>{ui=create(React.createElement(App));});
    await press('＋ 登録');await press('メモ');await input('会話のメモ','同期32');await press('完了');
    assert.equal(submissions.length,0);
    await press('同期');assert(has('端末に保存済み'));
    await press('クラウドに保存');assert(has('送信失敗'));
    await act(async()=>ui.unmount());
    await act(async()=>{ui=create(React.createElement(App));});
    await press('同期');assert(has('送信失敗'));await press('再送');
    assert.deepEqual(submissions[0],submissions[1]);
    assert.equal(submissions[1].body.note,'同期32');
    assert(has('同期済み'));assert(!button('再送')&&!button('クラウドに保存'));
    await press('戻る');assert(has('名刺一覧'));
    await act(async()=>ui.unmount());
    saved=[{version:1,id:'swap60',capturedAt:'2026-12-01T00:00:00Z',lastMetOn:'2026-12-01',
      photo:null,audio:[],note:'再送60',conversationOnly:true,participantIds:['server-7']}];
    let deleted=false;
    const guests=[];
    api.loadAccountCards=async()=>[7,8].filter(id=>id!==7||!deleted).map(id=>({
      id:'server-'+id,serverCardId:id,...info(id===7?'旧参加者':'新参加者'),lastMetOn:'2026-12-01',
    }));
    api.request=async(path,{body})=>{
      const data=JSON.parse(body);
      guests.push(data.participant_card_ids);
      if(!deleted){
        deleted=true;
        throw Object.assign(new api.ApiError(),{status:404,data:{detail:'名刺が見つかりません (id=7)'}});
      }
      return {...data,id:456};
    };
    await act(async()=>{ui=create(React.createElement(App));});
    await press('同期');await press('クラウドに保存');
    assert(button('参加者を選び直す')&&!button('再送'));
    await press('参加者を選び直す');await participant('新参加者');await press('キャンセル');
    assert.deepEqual(guests,[[7]]);
    await act(async()=>ui.unmount());
    await act(async()=>{ui=create(React.createElement(App));});
    await press('同期');await press('参加者を選び直す');
    assert(has('参加者なしで「未割当」に保存します。'));
    await participant('新参加者');await press('変更して再送');
    assert.deepEqual(guests,[[7],[8]]);
    assert(has('同期済み')&&!button('参加者を選び直す'));
    await act(async()=>ui.unmount());
    saved=[{version:1,id:'already-gone',capturedAt:'2026-12-01T00:00:00Z',lastMetOn:'2026-12-01',
      photo:null,audio:[],note:'送信前',conversationOnly:true,participantIds:['server-7']}];
    await act(async()=>{ui=create(React.createElement(App));});
    await press('同期');await press('参加者を選び直す');await participant('新参加者');await press('変更して送信');
    assert.deepEqual(guests,[[7],[8],[8]]);
    assert(has('同期済み'));
    await act(async()=>ui.unmount());
    ui=null;
  } finally {if(ui)await act(async()=>ui.unmount());}
});
