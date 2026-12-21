import { CameraView } from 'expo-camera';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { Alert, StatusBar, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CardOutlines, colors, Icon, ScreenTabs } from './Design';
import { useCardCamera } from './useCardCamera';
import { useConversationRecording } from './useConversationRecording';
import { saveDraft, saveRecord, savedMediaUri, type AudioClip, type SavedRecord } from './records';
import { emptyCardInfo, normalizeIndustry, type CardReader } from './cardInfo';
import { confirmCard, readOcr, reserveCard, uploadPhoto } from './cardOcr';
import { ApiError, moveServerCard, Unauthorized, type Session } from './session';
import { CardInfoEditor } from './CardInfoEditor';
import { PersonCandidates } from './PersonCandidates';
import { ParticipantPicker } from './ParticipantPicker';
import { findCandidates, serverTarget, type Person } from './people';

function formatDuration(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function RegistrationScreen({ onDone, draft, session, expired, people = [] }: {
  onDone: (record?: SavedRecord, serverPersonId?: number) => void; draft?: SavedRecord; session: Session; expired: () => void;
  people?: Person[];
}) {
  const { accountKey } = session;
  const registration = useRef<{ id: string; date: Date } | null>(null);
  if (!registration.current) registration.current = {
    id: draft?.id ?? randomUUID(), date: draft ? new Date(draft.capturedAt) : new Date(),
  };
  const initialPhoto = draft?.photo ? savedMediaUri(accountKey, draft, draft.photo) : null;
  const camera = useCardCamera(initialPhoto);
  const serverId = useRef(draft?.serverCardId);
  const reservedPersonId = useRef(draft?.reservedPersonId);
  const uploaded = useRef(draft?.photoUploaded ? initialPhoto : null);
  const [unsentPhoto, setUnsentPhoto] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const [note, setNote] = useState(draft?.note ?? '');
  const [panel, setPanel] = useState<'camera' | 'memo' | 'info' | 'participants'>('camera');
  const [selected, setSelected] = useState(draft?.participantIds ?? []);
  function selectPanel(next: typeof panel) {
    camera.cancel();
    setPanel(next);
  }
  const [cardInfo, setCardInfo] = useState(draft?.cardInfo ?? emptyCardInfo);
  const [reading, setReading] = useState(false);
  const [waitingOcr, setWaitingOcr] = useState(false);
  // 自分の記録IDは明示的に別人を選んだ状態。未選択と区別して下書きに保存する。
  const [personId, setPersonId] = useState(draft?.personId);
  const [ownerChanged, setOwnerChanged] = useState(false);
  const [keepOwner, setKeepOwner] = useState(false);
  const participantIds = selected.filter(id => id !== personId);
  const candidates = findCandidates(cardInfo, people);
  const newId = registration.current.id;
  const needsChoice = personId === undefined ? candidates.length > 0
    : personId !== newId && !candidates.some(({ person }) => person.id === personId);
  async function save(clips: AudioClip[], action: 'done' | 'draft') {
    if (!camera.photoUri && clips.length === 0 && !note.trim() && !cardInfo.name.trim() && !cardInfo.email.trim()) {
      if (participantIds.length) {
        setSaveError('参加者と一緒に保存するメモ、録音、名刺情報のいずれかを追加してください。');
        return;
      }
      if (normalizeIndustry(cardInfo.industry)) {
        setSaveError('業界を保存するには、氏名またはメールアドレスを入力してください。');
        return;
      }
      if (Object.values(cardInfo).some(Boolean)) {
        setPanel('info');
        setSaveError('名刺情報を保存するには、氏名またはメールアドレスを入力してください。');
        return;
      }
      onDone();
      return;
    }
    const { id, date } = registration.current!;
    setSaveError('');
    const cardId = serverId.current;
    let confirmedPersonId: number | undefined;
    let localPersonId = personId;
    if (action === 'done' && cardId) {
      if (!cardInfo.name.trim()) {
        setSaveError('名刺情報で氏名を入力してください。未確定のまま下書きにも保存できます。');
        return;
      }
      await snapshot(clips);
      try {
        if (camera.photoUri && uploaded.current !== camera.photoUri && unsentPhoto !== camera.photoUri) {
          await uploadPhoto(session, cardId, camera.photoUri);
          uploaded.current = camera.photoUri;
        }
        confirmedPersonId = await confirmCard(session, cardId, cardInfo);
        const target = serverTarget(people.find(person => person.id === personId));
        if (!confirmedPersonId && (reservedPersonId.current || target || keepOwner)) throw new ApiError(409);
        // 応答だけ失われた場合は、確定済みの所属を再度変更しない。
        if (!keepOwner && reservedPersonId.current && confirmedPersonId !== reservedPersonId.current &&
            confirmedPersonId !== target?.personId) {
          setOwnerChanged(true);
          setSaveError('この名刺の所属が変わりました。現在の所属を使って完了し、詳細の「人物の整理」で確認できます。');
          return;
        }
        if (confirmedPersonId && (target || personId === newId || !personId || keepOwner)) {
          if (target && confirmedPersonId !== target.personId) {
            confirmedPersonId = await moveServerCard(session, cardId, confirmedPersonId, target);
          }
          localPersonId = undefined;
        }
      } catch (error) {
        if (error instanceof Unauthorized) expired();
        else if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
          setSaveError('人物の情報が変わりました。下書き保存して戻り、追加先を確認してください。');
        }
        else setSaveError('名刺を確定できませんでした。入力内容を下書きに保存しました。接続と入力を確認し、もう一度「完了」を押してください。');
        return;
      }
    }
    const record = action === 'draft' ? await snapshot(clips)
      : await saveRecord(accountKey, id, date, camera.photoUri, clips, note, cardInfo, cardId, localPersonId, participantIds,
        !!camera.photoUri && uploaded.current === camera.photoUri);
    onDone(record, confirmedPersonId);
  }
  function snapshot(clips: AudioClip[]) {
    const { id, date } = registration.current!;
    return saveDraft(accountKey, id, date, camera.photoUri, clips, note, cardInfo, serverId.current,
      !!camera.photoUri && uploaded.current === camera.photoUri, personId, participantIds, reservedPersonId.current);
  }
  const recording = useConversationRecording(save, draft?.audio.map(clip => ({
    uri: savedMediaUri(accountKey, draft, clip.file), durationMillis: clip.durationMillis,
  })));
  const readCard: CardReader = async (uri, signal) => {
    setSaveError('');
    setUnsentPhoto(null);
    try {
      if (!serverId.current) {
        const { id, date } = registration.current!;
        await snapshot(recording.savedClips.current);
        if (signal.aborted) throw new Error('読み取り中止');
        const reserved = await reserveCard(session, id, date, signal);
        serverId.current = reserved.id;
        reservedPersonId.current = reserved.personId;
        await snapshot(recording.savedClips.current);
      }
      if (signal.aborted) throw new Error('読み取り中止');
      const sent = uploaded.current === uri;
      if (!sent) {
        await uploadPhoto(session, serverId.current, uri, signal);
        uploaded.current = uri;
        await snapshot(recording.savedClips.current);
      }
      if (signal.aborted) throw new Error('読み取り中止');
      setWaitingOcr(true);
      return await readOcr(session, serverId.current, signal, sent);
    } catch (error) {
      if (error instanceof Unauthorized) expired();
      else if (serverId.current && !uploaded.current) setUnsentPhoto(uri);
      throw error;
    } finally {
      setWaitingOcr(false);
    }
  };
  const cameraBusy = camera.phase === 'requesting' || camera.phase === 'capturing' || reading;
  const finish = () => {
    if (cameraBusy || recording.busy) return;
    if (needsChoice && !keepOwner) {
      camera.cancel();
      setPanel('info');
      setSaveError('入力欄の下で追加先か「別人として登録」を選んでください。');
      return;
    }
    if (participantIds.some(id => !people.some(person => person.id === id))) {
      setPanel('participants');
      setSaveError('参加者を確認できません。選び直すか下書きに保存してください。');
      return;
    }
    void recording.finish();
  };
  function back() {
    if (recording.busy || cameraBusy) return;
    if (camera.live) return camera.cancel();
    if (!camera.photoUri && !recording.sessionOpen && !recording.savedClips.current.length &&
        !note.trim() && !cardInfo.name.trim() && !cardInfo.email.trim()) {
      if (!draft && !selected.length && !Object.values(cardInfo).some(Boolean)) return onDone();
      Alert.alert('保存せずに戻りますか？', '下書きの保存には氏名・メールアドレス・メモ・写真・録音のいずれかが必要です。', [
        { text: '編集を続ける', style: 'cancel' },
        { text: '保存せず戻る', style: 'destructive', onPress: () => onDone() },
      ]);
      return;
    }
    Alert.alert('一覧に戻りますか？', '入力内容を下書きに保存して戻れます。', [
      { text: '編集を続ける', style: 'cancel' },
      { text: '下書き保存して戻る', onPress: recording.saveDraft },
    ]);
  }
  const shutterDisabled = camera.phase !== 'ready' && camera.phase !== 'idle';
  const cameraLabel = camera.live ? 'シャッター' : camera.photoUri ? '撮り直す' : '撮影';
  const stateLabel = recording.sessionOpen
    ? (recording.isRecording ? '録音中' : '録音待機中')
    : '録音停止';
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={back}>
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" />
        <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
          <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.header}>
              <CardOutlines />
              <Pressable accessibilityRole="button" disabled={recording.busy || cameraBusy} style={styles.done} onPress={back}>
                <Icon name="back" color="#fff" /><Text style={styles.doneLabel}>戻る</Text>
              </Pressable>
              <Text accessibilityRole="header" style={styles.title}>{draft ? '下書きを再開' : '新規登録'}</Text>
              <Pressable
                accessibilityRole="button"
                disabled={recording.busy || cameraBusy}
                onPress={finish}
                style={({ pressed }) => [styles.done, pressed && styles.donePressed]}
              >
                <Text style={styles.doneLabel}>{recording.busy ? '処理中…' : '完了'}</Text>
              </Pressable>
            </View>
            <ScreenTabs segmented value={panel} select={selectPanel} disabled={recording.busy || cameraBusy}
              tabs={[['camera', '写真'], ['info', '名刺情報'], ['memo', 'メモ'], ['participants', '参加者']]} />
            {panel === 'participants' ? (
              <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 12 }}>
                <ParticipantPicker people={people} selected={participantIds} primaryId={personId}
                  primaryName={cardInfo.name.trim() || cardInfo.email.trim() || (camera.photoUri ? '氏名未登録' : undefined)}
                  onChange={ids => { setSelected(ids); setSaveError(''); }} disabled={recording.busy} />
              </ScrollView>
            ) : panel === 'info' || (panel === 'camera' && camera.photoUri && !camera.live) ? (
              <CardInfoEditor preview={panel === 'camera'} value={cardInfo} candidateCount={needsChoice ? candidates.length : 0} onChange={next => {
                if (next.name !== cardInfo.name || next.email !== cardInfo.email) setPersonId(undefined);
                setSaveError('');
                setCardInfo(next);
              }} photoUri={camera.photoUri} readCard={readCard} onBusy={busy => {
                setReading(busy);
                if (!busy) setPanel('info');
              }} disabled={recording.busy}>
                {keepOwner ? <Text>サーバーの現在の所属を使います。</Text> :
                <PersonCandidates candidates={candidates} selectedId={personId} newId={newId} serverCard={!!serverId.current}
                  onSelect={id => {
                    setPersonId(id);
                    setSelected(ids => ids.filter(other => other !== id));
                    setSaveError('');
                  }} disabled={recording.busy || reading} />}
              </CardInfoEditor>
            ) : panel === 'memo' ? (
              <TextInput
                accessibilityLabel="会話のメモ"
                placeholder="話した内容を入力"
                multiline
                textAlignVertical="top"
                value={note}
                editable={!recording.busy}
                onChangeText={setNote}
                style={styles.memo}
              />
            ) : <View style={styles.preview}>
              {camera.live ? (
                <>
                  <CameraView
                    ref={camera.cameraRef}
                    facing="back"
                    mode="picture"
                    mute
                    style={StyleSheet.absoluteFill}
                    onCameraReady={camera.onReady}
                    onMountError={camera.handleMountError}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={camera.phase === 'capturing' || recording.busy}
                    onPress={camera.cancel}
                    style={styles.cancel}
                  >
                    <Text style={styles.cancelLabel}>キャンセル</Text>
                  </Pressable>
                </>
              ) : (
                <View style={styles.cardFrame}>
                  <Icon name="card" size={44} />
                  <Text style={styles.previewLabel}>「撮影」で名刺を撮ります</Text>
                  <Text style={styles.hint}>手入力は「名刺情報」から</Text>
                </View>
              )}
            </View>}
            {waitingOcr && <Text style={styles.previewLabel}>読み取り中です。下書き保存して次の登録に進めます。</Text>}
            <Pressable accessibilityRole="button" disabled={recording.busy || (cameraBusy && !waitingOcr)}
              onPress={recording.saveDraft} style={styles.more}>
              <Icon name="draft" size={18} /><Text style={styles.mediaLabel}>下書き保存して戻る</Text>
            </Pressable>
            {!!draft?.audio.length && <Text style={styles.previewLabel}>保存済みの録音 {draft.audio.length}件</Text>}
            {camera.message !== '' && (
              <Text accessibilityRole="alert" style={styles.error}>{camera.message}</Text>
            )}
            {unsentPhoto && unsentPhoto === camera.photoUri && (
              <Text accessibilityRole="alert" style={styles.error}>
                写真の送信を確認できませんでした。「写真から読み取る」で再送できます。「完了」では写真を再送せず入力内容を確定します。
              </Text>
            )}
            {!!saveError && <Text accessibilityRole="alert" style={styles.error}>{saveError}</Text>}
            {ownerChanged && !keepOwner && <Pressable accessibilityRole="button" disabled={recording.busy || cameraBusy}
              style={styles.more} onPress={() => { setKeepOwner(true); setPersonId(undefined); setSaveError(''); }}>
              <Text style={styles.mediaLabel}>現在の所属を使う</Text>
            </Pressable>}
            {recording.message !== '' && (
              <Text accessibilityRole="alert" style={styles.error}>{recording.message}</Text>
            )}
            {recording.durationMillis !== null && (
              <Text style={styles.timer}>{stateLabel}　{formatDuration(recording.durationMillis)}</Text>
            )}
            <SafeAreaView edges={['bottom']} style={styles.controls}>
              <Pressable
                accessibilityRole="button"
                disabled={recording.busy}
                onPress={recording.toggle}
                style={({ pressed }) => [
                  styles.mediaButton, styles.recordButton, recording.sessionOpen && styles.stopButton,
                  (pressed || recording.busy) && styles.dimmed,
                ]}
              >
                {!recording.sessionOpen && <Icon name="mic" />}
                <Text style={[styles.mediaLabel, recording.sessionOpen && styles.recordLabel]}>{recording.sessionOpen ? '停止' : '録音'}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={shutterDisabled || recording.busy || reading}
                onPress={camera.live ? camera.takePhoto : () => {
                  setPanel('camera');
                  void camera.openCamera();
                }}
                style={({ pressed }) => [
                  styles.mediaButton, styles.cameraButton,
                  (pressed || shutterDisabled || recording.busy) && styles.dimmed,
                ]}
              >
                <Icon name="camera" color="#fff" /><Text style={styles.recordLabel}>{cameraLabel}</Text>
              </Pressable>
            </SafeAreaView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  memo: { flex: 1, fontSize: 17, padding: 16, borderWidth: 1, borderColor: '#b6cac0', borderRadius: 12, backgroundColor: '#fff', color: colors.ink },
  more: { flexDirection: 'row', gap: 6, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  screen: { flex: 1, backgroundColor: colors.hero },
  page: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, backgroundColor: colors.paper },
  header: { overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: -16,
    backgroundColor: colors.hero, paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  title: { flex: 1, textAlign: 'center', fontSize: 19, fontWeight: '700', color: '#fff' },
  done: { minHeight: 44, minWidth: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  donePressed: { opacity: 0.6 },
  doneLabel: { fontSize: 16, fontWeight: '600', color: '#fff' },
  preview: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#dce7e1',
    borderRadius: 12,
    overflow: 'hidden',
  },
  cardFrame: {
    width: '87%', gap: 8, backgroundColor: '#ffffff99',
    aspectRatio: 8 / 5,
    maxHeight: '85%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#87988c',
  },
  previewLabel: { fontSize: 16, fontWeight: '600', color: colors.ink },
  hint: { fontSize: 14, color: colors.dim },
  cancel: {
    position: 'absolute', top: 12, right: 12, minHeight: 44, justifyContent: 'center',
    paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#172f28',
  },
  cancelLabel: { color: '#fff', fontSize: 15, fontWeight: '600' },
  controls: { flexDirection: 'row', gap: 10, paddingVertical: 10, backgroundColor: '#fff',
    borderTopWidth: 1, borderColor: colors.line, marginHorizontal: -16, paddingHorizontal: 16 },
  mediaButton: { flex: 1, flexDirection: 'row', gap: 7, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 13 },
  cameraButton: { backgroundColor: colors.green },
  mediaLabel: { fontSize: 15, fontWeight: '600', color: colors.green },
  recordButton: { backgroundColor: colors.mint },
  stopButton: { backgroundColor: '#94453d' },
  dimmed: { opacity: 0.7 },
  recordLabel: { fontSize: 17, fontWeight: '600', color: '#ffffff' },
  timer: { paddingTop: 12, textAlign: 'center', fontVariant: ['tabular-nums'], color: '#172f28' },
  error: { paddingTop: 12, color: '#8a352d' },
});
