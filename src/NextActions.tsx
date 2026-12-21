import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { localDay, parseMeeting } from './conversations';
import type { ContactCard } from './sampleCards';
import type { NextAction } from './records';

export type ActionManager = {
  items: NextAction[];
  save: (key: string, items: NextAction[]) => Promise<void>;
};
export type ActionTarget = {
  id: ContactCard['id']; cardId: ContactCard['id']; meetingId: number;
};
type PendingRow = { item: NextAction; label: string; target?: ActionTarget };

export function actionCardKey(card: ContactCard, meetingId: number) {
  // OCR名刺でも登録時のメモ・録音（0）は端末の記録。参加者から開いても元の記録IDは同じ。
  return meetingId && card.serverCardId ? 'server-' + card.serverCardId : 'local-' + card.id;
}

export function pendingActions(items: NextAction[], people: ContactCard[]) {
  const sources = new Map<string, { person: ContactCard; card: ContactCard }>();
  for (const person of people) {
    for (const card of person.history ?? []) {
      const local = actionCardKey(card, 0);
      if (card.record && (!card.shared || !sources.has(local))) sources.set(local, { person, card });
      if (card.serverCardId) sources.set('server-' + card.serverCardId, { person, card });
    }
  }
  return items.filter(item => !item.done).sort(byDeadline).flatMap<PendingRow>(item => {
    const source = sources.get(item.cardKey);
    if (!source) return [{ item, label: '名刺を取得できません' }];
    const { person, card } = source;
    if (item.meetingId && !card.serverCardId && !card.conversations?.some(c => c.id === item.meetingId)) return [];
    const label = [card.name || '氏名未登録', card.company].filter(Boolean).join('　');
    const mapped = item.cardKey.startsWith('local-') && card.record?.sync?.complete
      ? card.record.sync.meetings.find(row => row.localId === item.meetingId)?.serverId : undefined;
    const target: ActionTarget = { id: person.id, cardId: card.id, meetingId: mapped ?? item.meetingId };
    return [{ item, label, target }];
  });
}

function byDeadline(a: NextAction, b: NextAction) {
  return a.due.localeCompare(b.due) || a.id - b.id;
}

function futureDay(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localDay(date);
}

function ActionRow({ item, manager, busy, setBusy, label, open }: {
  item: NextAction; manager: ActionManager; busy: boolean; setBusy: (value: boolean) => void;
  label?: string; open?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const today = futureDay(0);
  const late = !item.done && item.due < today;
  const status = item.done ? '完了済み' : late ? '期限切れ' : item.due === today ? '今日が期限' : '未対応';
  async function toggle() {
    if (busy || lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await manager.save(item.cardKey, manager.items.map(row => row === item ? { ...row, done: !row.done } : row));
    } catch { setFailed(true); }
    finally { setBusy(false); lock.current = false; }
  }
  return <View style={styles.card}>
    <View style={styles.row}>
      <Text style={[styles.badge, late && styles.overdue]}>{status}</Text>
      <Text style={styles.hint}>期限　{item.due.replace(/-/g, '/')}</Text>
    </View>
    <Text selectable style={[styles.task, item.done && styles.completed]}>{item.text}</Text>
    {!!label && <Text style={styles.hint}>{label}</Text>}
    {failed && <Text accessibilityRole="alert" style={styles.error}>状態を保存できませんでした。もう一度お試しください。</Text>}
    <View style={styles.row}>
      {open && <Pressable accessibilityRole="button" disabled={busy} style={styles.button} onPress={open}>
        <Text style={styles.action}>会話を開く</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" disabled={busy} style={[styles.button, !item.done && styles.filled]} onPress={toggle}>
        <Text style={[styles.action, !item.done && styles.white]}>{item.done ? '未対応に戻す' : '完了にする'}</Text>
      </Pressable>
    </View>
  </View>;
}

export function ConversationActions({ manager, card, meetingId, saving, setSaving }: {
  manager: ActionManager; card: ContactCard; meetingId: number; saving: boolean; setSaving: (value: boolean) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [text, setText] = useState('');
  const [date, setDate] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  const key = actionCardKey(card, meetingId);
  const localId = card.record?.sync?.complete
    ? card.record.sync.meetings.find(row => row.serverId === meetingId)?.localId : undefined;
  const items = manager.items.filter(item => (item.cardKey === key && item.meetingId === meetingId) ||
    (localId !== undefined && item.cardKey === 'local-' + card.id && item.meetingId === localId))
    .sort((a, b) => Number(a.done) - Number(b.done) || byDeadline(a, b));
  function reset() {
    setCreating(false); setText(''); setDate(''); setError('');
  }
  async function submit() {
    if (saving || lock.current) return;
    if (!text.trim()) { setError('アクションの内容を入力してください。'); return; }
    const parsed = parseMeeting(date, '12:00');
    if (!parsed) { setError('期限を実在する日付で入力してください（例 20261225）。'); return; }
    const id = manager.items.reduce((n, item) => Math.max(n, item.id), 0) + 1;
    const item = { id, cardKey: key, meetingId, text: text.trim(), due: localDay(new Date(parsed)), done: false };
    lock.current = true;
    setSaving(true); setError('');
    try {
      await manager.save(key, [...manager.items, item]);
      reset();
    } catch { setError('保存できませんでした。入力内容を確認して再度保存してください。'); }
    finally { lock.current = false; setSaving(false); }
  }
  return <View style={styles.section}>
    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.title}>次のアクション</Text>
      {!creating && <Pressable accessibilityRole="button" disabled={saving} style={styles.button}
        onPress={() => setCreating(true)}><Text style={styles.action}>＋ 追加</Text></Pressable>}
    </View>
    {creating && <View style={styles.card}>
      <Text style={styles.hint}>この端末の現在のアカウントに保存します。</Text>
      <Text style={styles.action}>内容</Text>
      <TextInput accessibilityLabel="アクションの内容" placeholder="例　見積書を送る" placeholderTextColor="#586d63"
        value={text} editable={!saving} onChangeText={setText} maxLength={200} style={styles.input} />
      <Text style={styles.action}>期限（年月日）</Text>
      <TextInput accessibilityLabel="アクションの期限" placeholder="例　20261225" placeholderTextColor="#586d63"
        keyboardType="number-pad" value={date} editable={!saving} onChangeText={setDate} maxLength={10} style={styles.input} />
      <View style={styles.row}>
        {[0,1,7].map((days,i) => <Pressable key={days} accessibilityRole="button" disabled={saving}
          style={styles.button} onPress={() => setDate(futureDay(days).replace(/-/g,'/'))}>
          <Text style={styles.action}>{['今日','明日','1週間後'][i]}</Text>
        </Pressable>)}
      </View>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <View style={styles.row}>
        <Pressable accessibilityRole="button" disabled={saving} style={styles.button} onPress={reset}>
          <Text style={styles.action}>キャンセル</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={saving} style={[styles.button,styles.filled]} onPress={submit}>
          <Text style={[styles.action,styles.white]}>{saving ? '保存中…' : 'アクションを保存'}</Text>
        </Pressable>
      </View>
    </View>}
    {items.map(item => <ActionRow key={item.cardKey + ':' + item.id} item={item} manager={manager} busy={saving} setBusy={setSaving} />)}
  </View>;
}

export function PendingActions({ rows, manager, close, open }: {
  rows: PendingRow[]; manager: ActionManager; close: () => void; open: (target: ActionTarget) => void;
}) {
  const [busy, setBusy] = useState(false);
  return <>
    <View style={[styles.row, styles.header]}>
      <Pressable accessibilityRole="button" disabled={busy} style={styles.button} onPress={close}>
        <Text style={styles.action}>戻る</Text>
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>未対応一覧　{rows.length}件</Text>
    </View>
    <ScrollView contentContainerStyle={styles.section}>
      <Text style={styles.hint}>この端末の未対応アクションを期限の早い順に表示します。</Text>
      {!rows.length && <Text style={styles.task}>未対応のアクションはありません。</Text>}
      {rows.map(({item, label, target}) => <ActionRow key={item.cardKey + ':' + item.id} manager={manager}
        label={label} item={item} busy={busy} setBusy={setBusy} open={target && (() => open(target))} />)}
    </ScrollView>
  </>;
}

const styles = StyleSheet.create({
  section: { gap: 12, paddingVertical: 14 },
  header: { paddingVertical: 16, borderBottomColor: '#bdc8be', borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  card: { gap: 10, padding: 12, backgroundColor: '#edf1e9', borderRadius: 12 },
  title: { fontSize: 19, fontWeight: '700', color: '#172f28' },
  task: { fontSize: 17, fontWeight: '600', color: '#172f28', lineHeight: 24 },
  completed: { color: '#4f655a', textDecorationLine: 'line-through' },
  hint: { fontSize: 14, lineHeight: 21, color: '#4f655a' },
  badge: { fontSize: 14, color: '#205c4a', fontWeight: '700' },
  overdue: { color: '#9c3427' },
  error: { fontSize: 15, color: '#9c3427' },
  button: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: '#205c4a',
    borderRadius: 24, paddingVertical: 8, paddingHorizontal: 12 },
  action: { color: '#205c4a', fontSize: 15, fontWeight: '600' },
  filled: { backgroundColor: '#205c4a' },
  white: { color: '#fff' },
  input: { backgroundColor: '#fff', borderColor: '#85988a', borderWidth: 1, minHeight: 48, padding: 10,
    borderRadius: 8, fontSize: 16, color: '#172f28' },
});
