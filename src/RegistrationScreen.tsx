import { CameraView } from 'expo-camera';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useCardCamera } from './useCardCamera';
import { useConversationRecording } from './useConversationRecording';
import { saveDraft, saveRecord, savedMediaUri, type AudioClip, type SavedRecord } from './records';
import { emptyCardInfo, type CardReader } from './cardInfo';
import { CardInfoEditor } from './CardInfoEditor';
import { PersonCandidates } from './PersonCandidates';
import type { Person } from './people';
import { ParticipantPicker } from './ParticipantPicker';

function formatDuration(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function RegistrationScreen({ onDone, draft, readCard, people = [] }: {
  onDone: (record?: SavedRecord) => void; draft?: SavedRecord; readCard?: CardReader;
  people?: Person[];
}) {
  const registration = useRef<{ id: string; date: Date } | null>(null);
  if (!registration.current) registration.current = {
    id: draft?.id ?? randomUUID(), date: draft ? new Date(draft.capturedAt) : new Date(),
  };
  const camera = useCardCamera(draft?.photo ? savedMediaUri(draft, draft.photo) : null);
  const [note, setNote] = useState(draft?.note ?? '');
  const [memoOpen, setMemoOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [cardInfo, setCardInfo] = useState(draft?.cardInfo ?? emptyCardInfo);
  const [reading, setReading] = useState(false);
  const [personId, setPersonId] = useState(people.find(person => person.id === draft?.personId)?.id);
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const [participantIds, setParticipantIds] = useState(
    draft?.participantIds?.filter(id => people.some(person => person.id === id)) ?? []
  );
  async function save(clips: AudioClip[], action: 'done' | 'draft') {
    if (!camera.photoUri && clips.length === 0 && !note.trim() && !cardInfo.name.trim()) {
      onDone();
      return;
    }
    const { id, date } = registration.current!;
    const persist = action === 'draft' ? saveDraft : saveRecord;
    const record = await persist(id, date, camera.photoUri, clips, note, cardInfo, personId, participantIds);
    onDone(record);
  }
  const recording = useConversationRecording(save, draft?.audio.map(clip => ({
    uri: savedMediaUri(draft, clip.file), durationMillis: clip.durationMillis,
  })));
  const cameraBusy = camera.phase === 'requesting' || camera.phase === 'capturing' || reading;
  const finish = () => {
    if (!cameraBusy) void recording.finish();
  };
  const shutterDisabled = camera.phase !== 'ready' && camera.phase !== 'idle';
  const cameraLabel = camera.live ? 'シャッター' : camera.photoUri ? '撮り直す' : '撮影';
  const stateLabel = recording.sessionOpen
    ? (recording.isRecording ? '録音中' : '録音待機中')
    : '録音停止';
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={finish}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.screen}>
          <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.header}>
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
            {participantsOpen ? (
              <ScrollView style={{flex:1}} contentContainerStyle={{paddingVertical:12}}>
                <ParticipantPicker people={people} selected={participantIds} primaryId={personId}
                  onChange={setParticipantIds} disabled={recording.busy} />
              </ScrollView>
            ) : infoOpen ? (
              <CardInfoEditor value={cardInfo} onChange={setCardInfo} photoUri={camera.photoUri}
                readCard={readCard} onBusy={setReading} disabled={recording.busy}>
                <PersonCandidates info={cardInfo} people={people} selectedId={personId}
                  onSelect={setPersonId} disabled={recording.busy || reading} />
              </CardInfoEditor>
            ) : memoOpen ? (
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
              ) : camera.photoUri ? (
                <Image
                  accessible
                  accessibilityLabel="撮影した名刺"
                  source={{ uri: camera.photoUri }}
                  resizeMode="contain"
                  style={StyleSheet.absoluteFill}
                />
              ) : (
                <View style={styles.cardFrame}>
                  <Text style={styles.previewLabel}>名刺のプレビュー</Text>
                </View>
              )}
            </View>}
            <Pressable accessibilityRole="button" disabled={recording.busy || cameraBusy}
              onPress={() => { camera.cancel(); setParticipantsOpen(false); setInfoOpen(false); setMemoOpen(open => !open); }} style={styles.more}>
              <Text style={styles.mediaLabel}>{memoOpen ? '撮影画面に戻る' : 'メモ・その他'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={recording.busy || cameraBusy}
              onPress={() => { camera.cancel(); setParticipantsOpen(false); setMemoOpen(false); setInfoOpen(open => !open); }} style={styles.more}>
              <Text style={styles.mediaLabel}>{infoOpen ? '名刺情報を確認して戻る' : '名刺情報'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={recording.busy || cameraBusy}
              onPress={() => { camera.cancel(); setMemoOpen(false); setInfoOpen(false); setParticipantsOpen(open => !open); }} style={styles.more}>
              <Text style={styles.mediaLabel}>{participantsOpen ? '参加者を確認して戻る' : '参加者'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={recording.busy || cameraBusy}
              onPress={recording.saveDraft} style={styles.more}>
              <Text style={styles.mediaLabel}>下書き保存して戻る</Text>
            </Pressable>
            {!!draft?.audio.length && <Text style={styles.previewLabel}>保存済みの録音 {draft.audio.length}件</Text>}
            {camera.message !== '' && (
              <Text accessibilityRole="alert" style={styles.error}>{camera.message}</Text>
            )}
            {recording.message !== '' && (
              <Text accessibilityRole="alert" style={styles.error}>{recording.message}</Text>
            )}
            {recording.durationMillis !== null && (
              <Text style={styles.timer}>{stateLabel}　{formatDuration(recording.durationMillis)}</Text>
            )}
            <View style={styles.controls}>
              <Pressable
                accessibilityRole="button"
                disabled={recording.busy}
                onPress={recording.toggle}
                style={({ pressed }) => [
                  styles.mediaButton, styles.recordButton, recording.sessionOpen && styles.stopButton,
                  (pressed || recording.busy) && styles.dimmed,
                ]}
              >
                <Text style={styles.recordLabel}>{recording.sessionOpen ? '停止' : '録音'}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={shutterDisabled || recording.busy || memoOpen || infoOpen || participantsOpen}
                onPress={camera.live ? camera.takePhoto : camera.openCamera}
                style={({ pressed }) => [
                  styles.mediaButton, styles.cameraButton,
                  (pressed || shutterDisabled || recording.busy) && styles.dimmed,
                ]}
              >
                <Text style={styles.mediaLabel}>{cameraLabel}</Text>
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  memo: { flex: 1, fontSize: 17, padding: 16, borderWidth: 1, borderColor: '#87988c', borderRadius: 12 },
  more: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  screen: { flex: 1, backgroundColor: '#f8f7f1' },
  page: {
    flex: 1,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
  },
  title: { flexShrink: 1, fontSize: 28, fontWeight: '700', color: '#172f28' },
  done: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#205c4a',
  },
  donePressed: { backgroundColor: '#e1e9e2' },
  doneLabel: { fontSize: 17, fontWeight: '600', color: '#205c4a' },
  preview: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e2e8e0',
    borderRadius: 12,
    overflow: 'hidden',
  },
  cardFrame: {
    width: '80%',
    aspectRatio: 8 / 5,
    maxHeight: '85%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#87988c',
  },
  previewLabel: { fontSize: 15, color: '#496052' },
  cancel: {
    position: 'absolute', top: 12, right: 12, minHeight: 44, justifyContent: 'center',
    paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#172f28',
  },
  cancelLabel: { color: '#fff', fontSize: 15, fontWeight: '600' },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 16, paddingVertical: 16 },
  mediaButton: {
    flex: 1,
    maxWidth: 140,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 26,
    backgroundColor: '#e4e7df',
  },
  cameraButton: { borderWidth: 1, borderColor: '#205c4a' },
  mediaLabel: { fontSize: 17, fontWeight: '600', color: '#205c4a' },
  recordButton: { backgroundColor: '#205c4a' },
  stopButton: { backgroundColor: '#94453d' },
  dimmed: { opacity: 0.7 },
  recordLabel: { fontSize: 17, fontWeight: '600', color: '#ffffff' },
  timer: { paddingTop: 12, textAlign: 'center', fontVariant: ['tabular-nums'], color: '#172f28' },
  error: { paddingTop: 12, color: '#8a352d' },
});
