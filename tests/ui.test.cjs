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
test('registration, drafts, candidates, participants, and OCR result editing', async () => {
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
  async function persist(status,id,date,photo,clips,note,cardInfo,personId,participantIds) {
    const record={version:1,id,capturedAt:date.toISOString(),lastMetOn:'2026-12-08',
      photo:photo?'photo.jpg':null,audio:clips.map((c,i)=>({file:'audio-'+i+'.m4a',durationMillis:c.durationMillis})),
      note,cardInfo,personId,participantIds,status};
    saved=[record,...saved.filter(r=>r.id!==id)];
    return record;
  }
  const store={
    async deleteCard(id) {
      if (failDelete) throw Error('disk unavailable');
      saved = saved.filter(record => record.id !== id);
    },
    loadRecords:async()=>({records:saved,unreadable:0}),
    savedMediaUri:(record,file)=>record.id+'/'+file,
    saveRecord:(...args)=>persist(undefined,...args),
    saveDraft:(...args)=>persist('draft',...args),
    async updateParticipants(id,ids){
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
      if(name==='react')return React;
      if(name==='react/jsx-runtime')return require('react/jsx-runtime');
      if(name==='react-native')return native;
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
    vm.runInNewContext(js,{exports,require:resolve,console,AbortController});
    return exports;
  }
  const repo=path.resolve(__dirname,'..');
  const App=load(path.join(repo,'App.tsx')).default;
  const Registration=load(path.join(repo,'src/RegistrationScreen.tsx')).RegistrationScreen;
  const Detail=load(path.join(repo,'src/CardDetailScreen.tsx')).CardDetailScreen;
  const Editor=load(path.join(repo,'src/CardInfoEditor.tsx')).CardInfoEditor;
  let ui;
  const text=node=>node.children.map(c=>typeof c==='string'?c:text(c)).join('');
  const scope=()=>ui.root.findAllByType(Registration)[0]??ui.root.findAllByType(Detail)[0]??ui.root;
  const button=label=>scope().findAllByType('Pressable').find(n=>text(n)===label);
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
    await press('＋ 登録');await press('メモ・その他');await input('会話のメモ','会話の下書き\n次回連絡');
    await press('録音');await press('下書き保存して戻る');
    assert.equal(stops,1);assert.equal(saved[0].status,'draft');assert.equal(saved[0].audio.length,1);
    await act(async()=>ui.unmount());
    await act(async()=>{ui=create(React.createElement(App));});
    await row('record-1');assert(has('下書きを再開'));assert(has('保存済みの録音 1件'));
    assert.equal(starts,1); // Resuming does not restart the microphone.
    await press('メモ・その他');
    assert.equal(scope().findByType('TextInput').props.value,'会話の下書き\n次回連絡');
    await input('会話のメモ','A・Bの会話');
    await press('名刺情報');await input('氏名','A');await input('会社名','Aの会社');
    await press('参加者');await participant('B');await participant('C');await participant('C');
    await press('完了');
    assert.equal(saved.filter(r=>r.id==='record-1').length,1);assert.equal(saved[0].status,undefined);
    assert.equal(saved[0].participantIds.join(','),'B');assert.equal(saved[0].audio.length,1);
    await row('B');assert(has('B'));assert(has('A・Bの会話'));
    assert(!button('この名刺を削除')); // A guest cannot delete the owner's card.
    await press('参加者を変更');await participant('B');await participant('C');
    failUpdate=true;await press('参加者を保存');
    assert(has('参加者を保存できませんでした。もう一度お試しください。'));
    assert.equal(saved.find(r=>r.id==='record-1').participantIds.join(','),'B');
    failUpdate=false;await press('参加者を保存');await press('戻る');
    await row('C');assert(has('C'));assert(has('A・Bの会話'));await press('戻る');
    await press('＋ 登録');await press('名刺情報');await input('氏名','A');
    await press('この人物に追加');await press('メモ・その他');await input('会話のメモ','再会');
    await press('完了');assert.equal(saved[0].personId,'record-1');
    await row('record-1');assert(has('名刺・会話の履歴'));
    assert(has('再会'));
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
    await act(async()=>ui.unmount());

    // An injected reader is the future API boundary, not an actual OCR integration.
    let reader, busy=false, resolveRead, abortSignal, value;
    function Harness(){
      const [current,setCurrent]=React.useState(info('手入力'));value=current;
      return React.createElement(Editor,{value:current,onChange:setCurrent,photoUri:'photo.jpg',
        readCard:reader,disabled:false,onBusy:b=>{busy=b;}});
    }
    reader=()=>new Promise(resolve=>{resolveRead=resolve;});
    await act(async()=>{ui=create(React.createElement(Harness));});
    await act(async()=>{button('写真から読み取る').props.onPress();});
    assert.equal(busy,true);assert.equal(button('読み取り中…').props.disabled,true);
    await act(async()=>{resolveRead({...info('OCR結果'),email:''});});
    assert.equal(value.name,'OCR結果');assert.equal(busy,false);
    await input('メールアドレス','corrected@example.com');assert.equal(value.email,'corrected@example.com');
    reader=async()=>{throw Error('OCR unavailable');};
    await act(async()=>{ui.update(React.createElement(Harness));});
    await press('写真から読み取る');assert(has('読み取れませんでした。手入力で補完できます。'));
    await input('氏名','訂正');assert.equal(value.name,'訂正');
    reader=undefined;await act(async()=>ui.update(React.createElement(Harness)));
    await press('写真から読み取る');assert(has('自動読み取りは準備中です。写真を見ながら名刺情報を入力してください。'));
    reader=(_,signal)=>{abortSignal=signal;return new Promise(resolve=>{resolveRead=resolve;});};
    await act(async()=>ui.update(React.createElement(Harness)));
    await act(async()=>{button('写真から読み取る').props.onPress();});
    await act(async()=>ui.unmount());assert.equal(abortSignal.aborted,true);
    await act(async()=>resolveRead(info('キャンセル後')));assert.equal(value.name,'訂正');
    ui=null;
  } finally {if(ui)await act(async()=>ui.unmount());}
});
