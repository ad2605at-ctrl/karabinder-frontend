import { useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { ContactCard } from './sampleCards';
import type { Person } from './people';
import { ParticipantPicker } from './ParticipantPicker';

export function CardDetailScreen({ card: personCard, onBack, people = [], onUpdateParticipants, onDelete }: {
  card: ContactCard; onBack: () => void; people?: Person[];
  onUpdateParticipants?: (id:string,ids:string[]) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}) {
  const [selected, setSelected] = useState<string | number | null>(null);
  const card = personCard.history?.find(item => item.id === selected) ?? personCard.history?.[0] ?? personCard;
  const [editing, setEditing] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const [deleteError, setDeleteError] = useState('');
  const record = card.record;
  const ownsCard = record && !record.cardDeleted && (record.personId ?? record.id) === personCard.id;
  function confirmDelete() {
    if (!ownsCard || !onDelete || lock.current) return;
    const shared = (record.participantIds ?? []).some(id => people.some(person => person.id === id));
    const impact = shared
      ? '名刺情報と写真を削除します。他の参加者の会話履歴にはメモと録音が残ります。'
      : 'この登録の名刺情報・写真・メモ・録音を削除します。';
    const lastCard = personCard.history?.filter(item => item.record && !item.record.cardDeleted &&
      (item.record.personId ?? item.record.id) === personCard.id).length === 1;
    const losesConversation = lastCard && personCard.history?.some(item => item.record?.cardDeleted &&
      !people.some(person => person.id !== personCard.id && person.records.some(other => other.id === item.id)));
    const message = [card.name, card.company, card.lastMetOn, impact,
      losesConversation && 'この人だけが参照できる過去の共有会話も削除されます。', '元に戻せません。'];
    Alert.alert('この名刺を削除しますか？', message.filter(Boolean).join('\n'), [
      { text: 'キャンセル', style: 'cancel' },
      { text: '削除する', style: 'destructive', onPress: async () => {
        if (lock.current) return;
        lock.current = true;
        setSaving(true);
        setDeleteError('');
        try { await onDelete(record.id); }
        catch { setDeleteError('名刺を削除できませんでした。もう一度お試しください。'); }
        finally { lock.current = false; setSaving(false); }
      } },
    ]);
  }
  async function saveParticipants() {
    if (lock.current || !card.record || !onUpdateParticipants) return;
    lock.current = true; setSaving(true); setError('');
    try { await onUpdateParticipants(card.record.id,ids); setEditing(false); }
    catch { setError('参加者を保存できませんでした。もう一度お試しください。'); }
    finally { lock.current = false; setSaving(false); }
  }
  const [photoOpen, setPhotoOpen] = useState(false);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => {if (!lock.current) onBack();}}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.screen}>
          <View style={styles.page}>
            <View style={styles.header}>
              <Pressable
                accessibilityRole="button"
                onPress={onBack}
                disabled={saving}
                style={({ pressed }) => [styles.back, pressed && styles.pressed]}
              >
                <Text style={styles.backLabel}>戻る</Text>
              </Pressable>
              <Text accessibilityRole="header" style={styles.title}>名刺の詳細</Text>
            </View>
            <ScrollView contentContainerStyle={styles.content}>
              {card.isSample && <Text style={styles.secondary}>サンプルデータ</Text>}
              <Text style={styles.secondary}>会った日　{card.lastMetOn.replace(/-/g, '/')}</Text>
              <Text selectable style={styles.name}>{card.name.trim() || '氏名未登録'}</Text>
              <Text selectable style={styles.company}>{card.company?.trim() || '会社名未登録'}</Text>
              {!!card.jobTitle && <Text selectable style={styles.company}>{card.jobTitle}</Text>}
              <View style={styles.summary}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>会話の要約</Text>
                <Text selectable style={styles.body}>
                  {card.summary?.trim() || '要約はまだ生成されていません。'}
                </Text>
              </View>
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
                      accessibilityState={{selected:card.id === item.id}}
                      disabled={saving || editing}
                      onPress={() => { setSelected(item.id); setPhotoOpen(false); setContactsOpen(false); setPhotoFailed(false); setDeleteError(''); }}
                      style={styles.sectionButton}>
                      <Text>{item.lastMetOn.replace(/-/g, '/')}　{item.company || '会社名未登録'}　記録 {personCard.history!.length - index}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              {!!card.record && onUpdateParticipants && (
                <View style={styles.summary}>
                  <Text style={styles.sectionTitle}>会話の参加者</Text>
                  <Text style={styles.body}>{card.participantNames?.join('、') || card.name}</Text>
                  {editing ? <>
                    <ParticipantPicker people={people} primaryId={card.record.personId ?? card.record.id}
                      selected={ids} onChange={setIds} disabled={saving} />
                    {!!error && <Text accessibilityRole="alert">{error}</Text>}
                    <Pressable accessibilityRole="button" disabled={saving} onPress={saveParticipants} style={styles.sectionButton}>
                      <Text>{saving ? '保存中…' : '参加者を保存'}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" disabled={saving} onPress={() => setEditing(false)} style={styles.sectionButton}>
                      <Text>キャンセル</Text>
                    </Pressable>
                  </> : <Pressable accessibilityRole="button" onPress={() => {
                    setIds(card.record?.participantIds ?? []); setError(''); setEditing(true);
                  }} style={styles.sectionButton}><Text>参加者を変更</Text></Pressable>}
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
              {ownsCard && onDelete && !editing && (
                <View>
                  {!!deleteError && <Text accessibilityRole="alert">{deleteError}</Text>}
                  <Pressable accessibilityRole="button" disabled={saving} onPress={confirmDelete} style={styles.sectionButton}>
                    <Text style={styles.deleteLabel}>この名刺を削除</Text>
                  </Pressable>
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
  deleteLabel: { fontSize: 17, fontWeight: '600', color: '#992e2e' },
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
