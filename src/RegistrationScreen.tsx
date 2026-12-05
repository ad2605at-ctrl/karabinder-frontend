import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function RegistrationScreen({ onDone }: { onDone: () => void }) {
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.page}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>新規登録</Text>
          <Pressable
            accessibilityRole="button"
            onPress={onDone}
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
        <View style={styles.controls}>
          {['録音', '撮影'].map((label) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityState={{ disabled: true }}
              disabled
              style={styles.mediaButton}
            >
              <Text style={styles.mediaLabel}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </SafeAreaView>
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
});
