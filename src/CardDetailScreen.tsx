import { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { ContactCard } from './sampleCards';
import { loadCardHistory, Unauthorized, type CardHistory, type Session } from './session';

type AccountProps = { session: Session; expired: () => void };

function ServerHistory({ id, session, expired }: AccountProps & { id: number }) {
  const [detail, setDetail] = useState<CardHistory>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    loadCardHistory(session, id, controller.signal).then(result => {
      if (!controller.signal.aborted) setDetail(result);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof Unauthorized) expired();
      else setFailed(true);
    });
    return () => controller.abort();
  }, [session, id, expired, attempt]);
  if (failed) return (
    <Pressable accessibilityRole="button" style={styles.sectionButton}
      onPress={() => { setFailed(false); setAttempt(value => value + 1); }}>
      <Text>会話とメモを取得できませんでした。再読み込み</Text>
    </Pressable>
  );
  if (!detail) return <Text>会話とメモを読み込み中…</Text>;
  return (
    <View style={styles.summary}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>会話の要約</Text>
      {!detail.conversations.length && <Text>要約はまだ生成されていません。</Text>}
      {detail.conversations.map(conversation => (
        <View key={conversation.id}>
          <Text style={styles.secondary}>{conversation.met_at.slice(0, 10).replace(/-/g, '/')}　{conversation.event_name}</Text>
          <Text selectable style={styles.body}>{conversation.summary?.trim() || '要約はまだ生成されていません。'}</Text>
        </View>
      ))}
      {!!detail.notes.length && <Text accessibilityRole="header" style={styles.sectionTitle}>名刺のメモ</Text>}
      {detail.notes.map(note => <Text key={note.id} selectable style={styles.body}>{note.body}</Text>)}
    </View>
  );
}

export function CardDetailScreen({ card: personCard, onBack, session, expired }: AccountProps & {
  card: ContactCard; onBack: () => void;
}) {
  const [selected, setSelected] = useState<ContactCard | null>(null);
  const card = selected ?? personCard.history?.[0] ?? personCard;
  const [photoOpen, setPhotoOpen] = useState(false);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onBack}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.screen}>
          <View style={styles.page}>
            <View style={styles.header}>
              <Pressable
                accessibilityRole="button"
                onPress={onBack}
                style={({ pressed }) => [styles.back, pressed && styles.pressed]}
              >
                <Text style={styles.backLabel}>戻る</Text>
              </Pressable>
              <Text accessibilityRole="header" style={styles.title}>名刺の詳細</Text>
            </View>
            <ScrollView contentContainerStyle={styles.content}>
              {card.isSample && <Text style={styles.secondary}>サンプルデータ</Text>}
              <Text style={styles.secondary}>{card.dateLabel ?? '会った日'}　{card.lastMetOn.replace(/-/g, '/')}</Text>
              <Text selectable style={styles.name}>{card.name.trim() || '氏名未登録'}</Text>
              <Text selectable style={styles.company}>{card.company?.trim() || '会社名未登録'}</Text>
              {!!card.department && <Text selectable style={styles.company}>{card.department}</Text>}
              {!!card.jobTitle && <Text selectable style={styles.company}>{card.jobTitle}</Text>}
              {card.serverCardId ? (
                <ServerHistory key={card.serverCardId} id={card.serverCardId} session={session} expired={expired} />
              ) : <View style={styles.summary}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>会話の要約</Text>
                <Text selectable style={styles.body}>
                  {card.summary?.trim() || '要約はまだ生成されていません。'}
                </Text>
              </View>}
              {!!card.audioCount && <Text style={styles.secondary}>保存済みの録音 {card.audioCount}件</Text>}
              {!!card.note && (
                <View style={styles.summary}>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>自分のメモ</Text>
                  <Text selectable style={styles.body}>{card.note}</Text>
                </View>
              )}
              {!!personCard.history && personCard.history.length > 1 && (
                <View style={styles.summary}>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>名刺・会話の履歴</Text>
                  {personCard.history.map((item, index) => (
                    <Pressable key={item.id} accessibilityRole="button"
                      accessibilityState={{ selected: card.id === item.id }}
                      onPress={() => { setSelected(item); setPhotoOpen(false); setContactsOpen(false); setPhotoFailed(false); }}
                      style={styles.sectionButton}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.secondary}>{item.lastMetOn.replace(/-/g, '/')}　記録 {personCard.history!.length - index}</Text>
                        <Text style={styles.body}>{item.name || '氏名未登録'}　{item.company || '会社名未登録'}</Text>
                      </View>
                      <Text style={styles.secondary}>{card.id === item.id ? '表示中' : '開く'}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: photoOpen }}
                onPress={() => setPhotoOpen(open => !open)}
                style={({ pressed }) => [styles.sectionButton, pressed && styles.pressed]}
              >
                <Text style={styles.sectionTitle}>名刺写真</Text>
                <Text style={styles.secondary}>{photoOpen ? '閉じる' : '開く'}</Text>
              </Pressable>
              {photoOpen && (
                <View style={styles.expanded}>
                  {card.thumbnail && !photoFailed ? (
                    <Image
                      accessible
                      accessibilityLabel="名刺写真"
                      source={card.thumbnail}
                      resizeMode="contain"
                      onError={() => setPhotoFailed(true)}
                      style={styles.photo}
                    />
                  ) : (
                    <Text style={styles.body}>
                      {photoFailed ? '写真を読み込めませんでした。' : '名刺写真は登録されていません。'}
                    </Text>
                  )}
                </View>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: contactsOpen }}
                onPress={() => setContactsOpen(open => !open)}
                style={({ pressed }) => [styles.sectionButton, pressed && styles.pressed]}
              >
                <Text style={styles.sectionTitle}>連絡先</Text>
                <Text style={styles.secondary}>{contactsOpen ? '閉じる' : '開く'}</Text>
              </Pressable>
              {contactsOpen && (
                <View style={styles.expanded}>
                  <Text style={styles.secondary}>メールアドレス</Text>
                  <Text selectable style={styles.body}>{card.email?.trim() || '未登録'}</Text>
                  <Text style={styles.secondary}>電話番号</Text>
                  <Text selectable style={styles.body}>{card.phone?.trim() || '未登録'}</Text>
                </View>
              )}
            </ScrollView>
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f8f7f1' },
  page: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 12 },
  back: {
    minHeight: 48, justifyContent: 'center', paddingHorizontal: 18,
    borderRadius: 24, borderWidth: 1, borderColor: '#205c4a',
  },
  backLabel: { fontSize: 17, fontWeight: '600', color: '#205c4a' },
  title: { flex: 1, fontSize: 24, fontWeight: '700', color: '#172f28' },
  content: { gap: 12, paddingTop: 12, paddingBottom: 28 },
  name: { fontSize: 28, fontWeight: '700', color: '#172f28' },
  company: { fontSize: 18, color: '#364d41' },
  secondary: { fontSize: 15, color: '#4f655a' },
  summary: { gap: 12, paddingVertical: 20 },
  sectionTitle: { fontSize: 19, fontWeight: '600', color: '#172f28' },
  body: { fontSize: 17, lineHeight: 28, color: '#172f28' },
  sectionButton: {
    minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#bdc8be',
  },
  pressed: { backgroundColor: '#e1e9e2' },
  expanded: { gap: 8, paddingBottom: 16 },
  photo: { width: '100%', height: 280, backgroundColor: '#e2e8e0', borderRadius: 8 },
});
