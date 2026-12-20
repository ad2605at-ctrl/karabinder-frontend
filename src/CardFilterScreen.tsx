import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { emptyFilter, filterChoices, filterDay, filterLabel, needsMeetings,
  type AppliedFilter, type CardFilter, type MeetingDates, type TagIndex } from './cardFilters';
import { localDay, normalizeTag } from './conversations';
import { loadTagIndex } from './records';
import { loadMeetingDates, loadTagNames, Unauthorized, type Session } from './session';
import type { ContactCard } from './sampleCards';

export function CardFilterScreen({ session, cards, initial, apply, cancel, expired }: {
  session: Session; cards: ContactCard[]; initial: CardFilter;
  apply: (value?: AppliedFilter) => void; cancel: () => void; expired: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [index, setIndex] = useState<TagIndex>();
  const [serverNames, setServerNames] = useState<string[]>([]);
  const [namesUnavailable, setNamesUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    let active = true;
    setError('');
    loadTagIndex(session.accountKey).then(result => {
      if (active) setIndex(result);
    }).catch(() => {
      if (active) setError('端末の課題タグを読み込めませんでした。');
    });
    return () => { active = false; pending.current?.abort(); };
  }, [session.accountKey, attempt]);

  const hasServerMeetings = cards.some(card => card.serverCardId && card.lastConversationAt);
  useEffect(() => {
    if (!hasServerMeetings) return;
    const controller = new AbortController();
    loadTagNames(session, controller.signal).then(names => {
      if (!controller.signal.aborted) setServerNames(names);
    }).catch(reason => {
      if (controller.signal.aborted) return;
      if (reason instanceof Unauthorized) expired();
      else setNamesUnavailable(true);
    });
    return () => controller.abort();
  }, [session, expired, hasServerMeetings]);
  const { industries, tags: localNames } = filterChoices(cards, index ?? new Map());
  const tags = [...new Set([...localNames, ...serverNames])].sort();
  function change(values: Partial<CardFilter>) {
    if (index) setError('');
    setDraft(previous => ({ ...previous, ...values }));
  }
  async function submit() {
    if (!index || pending.current) return;
    const from = filterDay(draft.from);
    const to = filterDay(draft.to);
    if (from === null || to === null) return setError('日付は2026/12/01または20261201の形式で入力してください。');
    if (from && to && from > to) return setError('終了日は開始日以降にしてください。');
    const filter = { industry: draft.industry.trim(), tag: normalizeTag(draft.tag), from, to };
    if (!filterLabel(filter)) return apply();

    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    const history: MeetingDates = new Map();
    const ids = cards.filter(card => needsMeetings(card, filter, index)).map(card => card.serverCardId!);
    try {
      // 大量の名刺があっても同時に要求する履歴を制限する。
      let next = 0;
      async function read() {
        while (next < ids.length && !controller.signal.aborted) {
          const id = ids[next++];
          history.set(id, await loadMeetingDates(session, id, controller.signal));
        }
      }
      await Promise.all(Array.from({ length: Math.min(4, ids.length) }, read));
      if (!controller.signal.aborted) apply({ filter, index, history });
    } catch (reason) {
      if (controller.signal.aborted) return;
      controller.abort();
      if (reason instanceof Unauthorized) expired();
      else setError('会話履歴を確認できませんでした。接続を確認して再度適用してください。');
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }

  function chip(label: string, selected: boolean, press: () => void) {
    return <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected }}
      disabled={busy} onPress={press} style={[styles.chip, selected && styles.active]}>
      <Text style={selected ? styles.white : styles.green}>{label}</Text>
    </Pressable>;
  }
  function dateInput(key: 'from' | 'to', label: string) {
    return <View style={{ flex: 1, gap: 6 }}>
      <Text style={styles.hint}>{label}</Text>
      <TextInput accessibilityLabel={label} style={styles.input} keyboardType="numbers-and-punctuation"
        placeholder="YYYY/MM/DD" placeholderTextColor="#526a60" value={draft[key]}
        editable={!busy} onChangeText={value => change({ [key]: value })} maxLength={10} />
    </View>;
  }
  function close() {
    pending.current?.abort();
    cancel();
  }
  const now = new Date();
  const today = localDay(now);
  const monthStart = today.slice(0, 8) + '01';
  const monthEnd = localDay(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  return <Modal visible animationType="slide" onRequestClose={close}>
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <View style={styles.page}>
          <View style={styles.row}>
            <Text accessibilityRole="header" style={styles.title}>絞込</Text>
            <Pressable accessibilityRole="button" onPress={close} style={styles.button}>
              <Text style={styles.green}>キャンセル</Text>
            </Pressable>
          </View>
          <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.content}>
            <Text style={styles.hint}>指定した条件をすべて満たす相手を表示します。下書きとサンプルは対象外です。</Text>
            <Text style={styles.heading}>業界</Text>
            <View style={styles.wrap}>
              {industries.map(name => chip(name, draft.industry === name, () =>
                change({ industry: draft.industry === name ? '' : name })))}
            </View>
            <TextInput style={styles.input} accessibilityLabel="業界で絞り込む" placeholder="業界を入力"
              placeholderTextColor="#526a60" value={draft.industry} editable={!busy}
              onChangeText={industry => change({ industry })} clearButtonMode="while-editing" />
            <Text style={styles.heading}>課題タグ</Text>
            {!index && !error && <Text style={styles.hint}>タグを読み込み中…</Text>}
            {namesUnavailable && <Text style={styles.hint}>サーバーのタグ候補を取得できませんでした。タグ名を直接入力できます。</Text>}
            <View style={styles.wrap}>
              {tags.map(tag => chip(tag, normalizeTag(draft.tag) === tag, () =>
                change({ tag: normalizeTag(draft.tag) === tag ? '' : tag })))}
            </View>
            <TextInput style={styles.input} accessibilityLabel="課題タグで絞り込む" placeholder="タグ名を入力"
              placeholderTextColor="#526a60" value={draft.tag} editable={!busy} autoCapitalize="none"
              onChangeText={tag => change({ tag })} clearButtonMode="while-editing" />
            <Text style={styles.heading}>会った日</Text>
            <Text style={styles.hint}>開始日・終了日を含みます。片方だけでも指定できます。</Text>
            <View style={styles.row}>{dateInput('from', '開始日')}{dateInput('to', '終了日')}</View>
            <View style={styles.wrap}>
              {chip('今日', draft.from === today && draft.to === today, () => change({ from: today, to: today }))}
              {chip('今月', draft.from === monthStart && draft.to === monthEnd,
                () => change({ from: monthStart, to: monthEnd }))}
              {chip('日付をクリア', false, () => change({ from: '', to: '' }))}
            </View>
          </ScrollView>
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          <View style={styles.row}>
            <Pressable accessibilityRole="button" disabled={busy} style={styles.button}
              onPress={() => change(emptyFilter)}><Text style={styles.green}>条件をクリア</Text></Pressable>
            <Pressable accessibilityRole="button" disabled={busy || (!index && !error)}
              onPress={index ? submit : () => setAttempt(n => n + 1)} style={[styles.apply, styles.active]}>
              <Text style={styles.white}>{busy ? '確認中…' : !index && error ? '再読み込み' : '適用する'}</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f8f7f1' },
  page: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 20 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10 },
  title: { fontSize: 25, fontWeight: '700', color: '#172f28' },
  content: { gap: 10, paddingBottom: 24 },
  heading: { color: '#172f28', fontSize: 19, fontWeight: '600', marginTop: 12 },
  hint: { color: '#4f655a', fontSize: 15, lineHeight: 22 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { minHeight: 48, padding: 10, backgroundColor: '#fff', borderWidth: 1, borderRadius: 8,
    borderColor: '#85988a', fontSize: 16, color: '#172f28' },
  button: { minHeight: 44, justifyContent: 'center' },
  chip: { minHeight: 44, maxWidth: '100%', justifyContent: 'center', borderWidth: 1, borderRadius: 22,
    borderColor: '#85988a', paddingHorizontal: 14, paddingVertical: 6 },
  apply: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  active: { backgroundColor: '#205c4a', borderColor: '#205c4a' },
  green: { fontSize: 16, color: '#205c4a', fontWeight: '600' },
  white: { fontSize: 16, color: '#fff', fontWeight: '600' },
  error: { color: '#96342b', fontSize: 15 },
});
