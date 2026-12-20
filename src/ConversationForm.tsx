import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { localDay, localTime, parseMeeting, type NewConversation } from './conversations';
import { randomUUID } from 'expo-crypto';
import { ApiError, Unauthorized, type SharedRegistration } from './session';
import { ParticipantPicker } from './ParticipantPicker';
import type { Person } from './people';
import type { ContactCard } from './sampleCards';

type Props = {
  card: ContactCard;
  options: Person[];
  save: (value: NewConversation, retry: boolean, shared?: SharedRegistration) => Promise<void>;
  cancel: () => void;
  expired: () => void;
  saving: boolean;
  setSaving: (busy: boolean) => void;
};

export function ConversationForm({ card, options, save, cancel, expired, saving, setSaving }: Props) {
  const [now] = useState(() => new Date());
  const [day, setDay] = useState(localDay(now).replace(/-/g, '/'));
  const [time, setTime] = useState(localTime(now));
  const [event, setEvent] = useState('');
  const [summary, setSummary] = useState('');
  const [error, setError] = useState('');
  const sending = useRef(false);
  const retry = useRef(false);
  const [guests, setGuests] = useState<string[]>([]);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  async function submit() {
    if (sending.current) return;
    const met_at = parseMeeting(day, time);
    if (!met_at) {
      setError('会った日と時刻を確認してください。日付は年・月・日、時刻は24時間制で入力します。');
      return;
    }
    if (!summary.trim() && !event.trim()) {
      setError('会話の要約かイベント名を入力してください。');
      return;
    }
    sending.current = true;
    setSaving(true);
    setError('');
    try {
      const value = { met_at, event_name: event.trim() || null, summary: summary.trim() || null };
      if (card.serverCardId && guests.length) {
        const ids = [card.serverCardId, ...guests.map(Number)].sort((a, b) => a - b);
        const body = JSON.stringify({ value, ids });
        if (attempt.current?.body !== body) attempt.current = { body, key: randomUUID() };
        await save(value, false, { ids, key: attempt.current.key });
      } else await save(value, retry.current);
    } catch (reason) {
      if (reason instanceof Unauthorized) expired();
      else if (guests.length && reason instanceof ApiError && reason.status === 404) {
        setError('参加者の名刺または複数参加者のAPIが見つかりません。名刺とサーバーの更新状況を確認してください。');
      } else {
        retry.current = !guests.length;
        setError(card.serverCardId
          ? '保存を確認できませんでした。接続を確認して、もう一度「保存」を押してください。'
          : '端末に保存できませんでした。空き容量を確認して、もう一度「保存」を押してください。');
      }
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }
  return (
    <>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" disabled={saving} onPress={cancel} style={styles.button}>
          <Text style={styles.cancel}>キャンセル</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={saving} onPress={submit} style={[styles.button, styles.save]}>
          <Text style={styles.saveText}>{saving ? '保存中…' : '保存'}</Text>
        </Pressable>
      </View>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>会話を追加</Text>
        <View style={styles.target}>
          <Text style={styles.name}>{card.name || '氏名未登録'}　{card.company}</Text>
          <Text style={styles.hint}>{card.serverCardId ? 'この名刺の会話をサーバーに保存' : 'この名刺の会話を端末に保存'}</Text>
        </View>
        <View style={styles.row}>
          <View style={{ flex: 2, gap: 6 }}>
            <Text style={styles.label}>会った日</Text>
            <TextInput accessibilityLabel="会った日" style={styles.input} editable={!saving} value={day}
              onChangeText={setDay} placeholder="YYYY/MM/DD" selectTextOnFocus maxLength={10} keyboardType="numbers-and-punctuation" />
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={styles.label}>時刻</Text>
            <TextInput accessibilityLabel="時刻" style={styles.input} editable={!saving} value={time}
              onChangeText={setTime} placeholder="HH:mm" selectTextOnFocus maxLength={5} keyboardType="numbers-and-punctuation" />
          </View>
        </View>
        <Text style={styles.hint}>日付は8桁、時刻は4桁の数字でも入力できます。</Text>
        <Text style={styles.label}>イベント名</Text>
        <TextInput accessibilityLabel="イベント名" style={styles.input} editable={!saving} value={event}
          onChangeText={setEvent} maxLength={255} placeholder="展示会、打ち合わせなど" />
        <Text style={styles.label}>会話の要約</Text>
        <TextInput accessibilityLabel="会話の要約" multiline textAlignVertical="top" style={[styles.input, styles.summary]}
          editable={!saving} value={summary} onChangeText={setSummary} placeholder="話した内容や次の予定" />
        {!!card.serverCardId && options.length > 0 &&
          <ParticipantPicker server people={options} primaryId={String(card.serverCardId)}
            primaryName={card.name || '氏名未登録'} selected={guests} onChange={setGuests} disabled={saving} />}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 },
  button: { minHeight: 48, justifyContent: 'center' },
  cancel: { fontSize: 17, fontWeight: '600', color: '#205c4a' },
  save: { backgroundColor: '#205c4a', borderRadius: 24, paddingHorizontal: 24 },
  saveText: { fontSize: 17, fontWeight: '600', color: '#fff' },
  content: { gap: 12, paddingBottom: 36 },
  title: { fontSize: 24, fontWeight: '700', color: '#172f28' },
  target: { padding: 14, gap: 6, backgroundColor: '#e2e8e0', borderRadius: 10 },
  name: { fontSize: 18, fontWeight: '600', color: '#172f28' },
  row: { flexDirection: 'row', gap: 12 },
  hint: { fontSize: 14, color: '#4f655a' },
  label: { fontSize: 16, fontWeight: '600', color: '#172f28' },
  input: { backgroundColor: '#fff', color: '#172f28', borderWidth: 1, borderColor: '#87988c',
    borderRadius: 8, padding: 10, fontSize: 17, minHeight: 48 },
  summary: { minHeight: 150 },
  error: { color: '#96342b', fontSize: 16, paddingBottom: 12 },
});
