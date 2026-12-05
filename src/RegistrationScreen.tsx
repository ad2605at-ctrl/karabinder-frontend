import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useConversationRecording } from './useConversationRecording';

function formatDuration(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function RegistrationScreen({ onDone }: { onDone: () => void }) {
  const recording = useConversationRecording(onDone);
  const stateLabel = recording.sessionOpen
    ? (recording.isRecording ? '録音中' : '録音待機中')
    : '録音停止';
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={recording.finish}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.screen}>
          <View style={styles.page}>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={styles.title}>新規登録</Text>
              <Pressable
                accessibilityRole="button"
                disabled={recording.busy}
                onPress={recording.finish}
                style={({ pressed }) => [styles.done, pressed && styles.donePressed]}
              >
                <Text style={styles.doneLabel}>完了</Text>
              </Pressable>
            </View>
            <View style={styles.preview}>
              <View style={styles.cardFrame}>
                <Text style={styles.previewLabel}>名刺のプレビュー</Text>
              </View>
            </View>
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
              <Pressable accessibilityRole="button" accessibilityState={{ disabled: true }} disabled style={styles.mediaButton}>
                <Text style={styles.mediaLabel}>撮影</Text>
              </Pressable>
            </View>
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  mediaLabel: { fontSize: 17, fontWeight: '600', color: '#58645c' },
  recordButton: { backgroundColor: '#205c4a' },
  stopButton: { backgroundColor: '#94453d' },
  dimmed: { opacity: 0.7 },
  recordLabel: { fontSize: 17, fontWeight: '600', color: '#ffffff' },
  timer: { paddingTop: 12, textAlign: 'center', fontVariant: ['tabular-nums'], color: '#172f28' },
  error: { paddingTop: 12, color: '#8a352d' },
});
