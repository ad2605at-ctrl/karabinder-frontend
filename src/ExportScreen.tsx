import { useEffect, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { ContactCard } from './sampleCards';
import { searchCards } from './cardSearch';
import { loadCardHistory, Unauthorized, type Session } from './session';
import { shareCsv } from './csvFile';
import {
  defaultFields, ExportUnavailable, groupKeys, groups, makeCsv, meetingOptions, prepareExport,
  type ExportCard, type Fields,
} from './csvExport';

function Check({ checked, label, subtitle, onPress, disabled }: {
  checked: boolean; label: string; subtitle?: string; onPress: () => void; disabled: boolean;
}) {
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled }}
    disabled={disabled} onPress={onPress} style={styles.check}>
    <Text style={[styles.box, checked && styles.checked]}>{checked ? '✓' : ''}</Text>
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={styles.body}>{label}</Text>
      {!!subtitle && <Text style={styles.small}>{subtitle}</Text>}
    </View>
  </Pressable>;
}

function cardLabel(card: ContactCard) {
  return [card.name || '氏名未登録', card.company].filter(Boolean).join('　');
}

function source(card: ContactCard) {
  return (card.serverCardId ? 'サーバー #' + card.serverCardId : '端末') + '　' + card.lastMetOn;
}

export function ExportScreen({ session, cards, initialQuery, close, expired }: {
  session: Session; cards: ContactCard[]; initialQuery: string;
  close: (message: string) => void; expired: () => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [ids, setIds] = useState(new Set<ContactCard['id']>());
  const [rows, setRows] = useState<ExportCard[]>();
  const [fields, setFields] = useState<Fields>(defaultFields);
  const [busy, setBusy] = useState<'loading' | 'sharing'>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pending = useRef<AbortController | null>(null);
  const visible = searchCards(cards, query);
  const allVisible = visible.length > 0 && visible.every(card => ids.has(card.id));
  const count = rows?.reduce((sum, row) => sum + (fields.meeting ? row.meetings.length || 1 : 1), 0);
  useEffect(() => () => { pending.current?.abort(); }, []);

  function resetMessage() {
    setError('');
    setNotice('');
  }
  function back() {
    pending.current?.abort();
    pending.current = null;
    setBusy(undefined);
    resetMessage();
    if (busy === 'sharing') {
      setNotice('共有の待機を終了しました。選択内容はそのままです。');
      return;
    }
    if (rows) setRows(undefined);
    else close('CSV出力をキャンセルしました。');
  }
  function select(items: readonly ContactCard[], include: boolean) {
    resetMessage();
    const next = new Set(ids);
    for (const card of items) {
      if (include) next.add(card.id);
      else next.delete(card.id);
    }
    setIds(next);
  }

  async function load(task: (signal: AbortSignal) => Promise<ExportCard[]>) {
    if (pending.current) return;
    resetMessage();
    const controller = new AbortController();
    pending.current = controller;
    setBusy('loading');
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const result = await task(controller.signal);
      if (!controller.signal.aborted) setRows(result);
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (reason instanceof Unauthorized) expired();
      else if (reason instanceof ExportUnavailable) setError('CSV出力APIが見つかりません。バックエンドを更新してください。');
      else setError('記録を取得できませんでした。接続を確認し、もう一度お試しください。');
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) {
        if (controller.signal.aborted) setError('読み込みに時間がかかっています。もう一度お試しください。');
        pending.current = null;
        setBusy(undefined);
      }
    }
  }
  function changeRow(item: ExportCard) {
    resetMessage();
    setRows(current => current?.map(row => row.card.id === item.card.id ? item : row));
  }
  function showHistory(row: ExportCard) {
    const id = row.card.serverCardId;
    if (!rows || !id) return;
    void load(async signal => {
      const detail = await loadCardHistory(session, id, signal);
      const history = meetingOptions(row.card, detail.conversations);
      return rows.map(item => item === row ? { ...row, history, meetings: history.slice(0, 1) } : item);
    });
  }
  async function submit() {
    if (!rows) {
      await load(signal => prepareExport(cards.filter(card => ids.has(card.id)), session, signal));
      return;
    }
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy('sharing');
    resetMessage();
    try {
      const result = await shareCsv(makeCsv(rows, fields), controller.signal);
      if (!controller.signal.aborted) setNotice(result);
    } catch {
      if (!controller.signal.aborted) setError('CSVを出力できませんでした。元の記録は残っています。もう一度お試しください。');
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(undefined);
      }
    }
  }

  const disabled = !!busy || !ids.size || (!!rows && !Object.values(fields).some(Boolean));
  return <Modal visible animationType="slide" onRequestClose={back}>
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <View style={styles.page}>
          <View style={styles.bar}>
            <Pressable accessibilityRole="button" style={styles.link} onPress={back}>
              <Text style={styles.action}>{busy === 'sharing' ? '待機を終了' : rows ? '戻る' : 'キャンセル'}</Text>
            </Pressable>
            <Text accessibilityRole="header" style={styles.title}>{rows ? '出力内容の確認' : '名刺を選択'}</Text>
            {!!rows && <Pressable accessibilityRole="button" style={styles.link} disabled={!!busy}
              onPress={() => close('')}><Text style={styles.action}>閉じる</Text></Pressable>}
          </View>
          {!rows ? <>
            <TextInput accessibilityLabel="出力する名刺を検索" placeholder="氏名・会社名で検索"
              placeholderTextColor="#4f655a" value={query} onChangeText={setQuery}
              clearButtonMode="while-editing" editable={!busy} style={styles.search} />
            <View style={styles.bar}>
              <Text style={styles.small}>{ids.size}枚選択中</Text>
              <Pressable accessibilityRole="button" disabled={!!busy || !visible.length}
                style={styles.link} onPress={() => select(visible, !allVisible)}>
                <Text style={styles.action}>{allVisible ? '表示分を解除' : '表示分をすべて選択'}</Text>
              </Pressable>
            </View>
            <FlatList data={visible} extraData={ids} keyboardShouldPersistTaps="handled"
              keyExtractor={card => String(card.id)}
              ListEmptyComponent={<Text style={styles.small}>出力できる名刺がありません。</Text>}
              renderItem={({ item }) => <Check checked={ids.has(item.id)} disabled={!!busy}
                label={cardLabel(item)} subtitle={source(item)} onPress={() => select([item], !ids.has(item.id))} />} />
          </> : <ScrollView contentContainerStyle={styles.content}>
            <Text style={styles.small}>出力する項目を選んでください。写真・録音・原文・メモは含みません。</Text>
            {groupKeys.map(key => <Check key={key} label={groups[key].join('・')} disabled={!!busy}
              checked={fields[key]} onPress={() => {
                resetMessage();
                setFields({ ...fields, [key]: !fields[key] });
              }} />)}
            <Text accessibilityRole="header" style={styles.heading}>プレビュー　{rows.length}枚</Text>
            {!Object.values(fields).some(Boolean) && <Text style={styles.small}>出力項目を1つ以上選んでください。</Text>}
            {fields.meeting && <Text style={styles.small}>最初は最新の会話を選択しています。複数選ぶと会話ごとに1行、選択がない名刺は会話欄が空になります。</Text>}
            {rows.map((row, index) => <View key={row.card.id} style={styles.preview}>
              <Text style={styles.small}>{index + 1}枚目　{source(row.card)}（識別用）</Text>
              {groupKeys.map(key => key !== 'meeting' && fields[key] &&
                <Text key={key} selectable style={styles.body}>{row[key].map(value => value || '—').join('　')}</Text>)}
              {fields.meeting && <>
                {!row.history && row.meetings.map(item =>
                  <Text key={item.id} style={styles.body}>{item.date}{'\n'}{item.summary || '要約なし'}</Text>)}
                {!(row.history ?? row.meetings).length && <Text style={styles.small}>会話なし</Text>}
                {!row.history && !!row.meetings.length && <Pressable accessibilityRole="button"
                  disabled={!!busy} style={styles.link} onPress={() => showHistory(row)}>
                  <Text style={styles.action}>会話を選び直す</Text>
                </Pressable>}
                {row.history?.map(item => {
                  const checked = row.meetings.some(meeting => meeting.id === item.id);
                  return <Check key={item.id} checked={checked} disabled={!!busy}
                    label={item.date + (item.event ? '　' + item.event : '')} subtitle={item.summary || '要約なし'}
                    onPress={() => changeRow({ ...row, meetings: checked
                      ? row.meetings.filter(meeting => meeting.id !== item.id) : [...row.meetings, item] })} />;
                })}
              </>}
            </View>)}
          </ScrollView>}
          <View style={styles.footer}>
            {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            {!!notice && <Text accessibilityLiveRegion="polite" style={styles.small}>{notice}</Text>}
            <Pressable accessibilityRole="button" disabled={disabled} onPress={submit}
              style={[styles.submit, disabled && styles.dim]}>
              <Text style={styles.buttonText}>{busy === 'loading' ? '読み込み中…' : busy ? '共有中…'
                : rows ? 'CSVを保存・共有（' + count + '行）' : '出力内容を確認'}</Text>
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
  bar: { flexDirection: 'row', alignItems: 'center', gap: 14, justifyContent: 'space-between', paddingVertical: 6 },
  title: { flex: 1, fontSize: 22, fontWeight: '700', color: '#172f28' },
  heading: { fontSize: 19, fontWeight: '600', color: '#172f28', marginTop: 16 },
  link: { minHeight: 44, justifyContent: 'center' },
  action: { color: '#205c4a', fontSize: 16, fontWeight: '600' },
  search: { minHeight: 48, paddingHorizontal: 12, fontSize: 16, backgroundColor: '#fff',
    color: '#172f28', borderRadius: 8, borderWidth: 1, borderColor: '#85988a' },
  content: { gap: 6, paddingBottom: 16 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#bdc8be' },
  box: { borderWidth: 1, borderColor: '#205c4a', borderRadius: 6, width: 24, height: 24, textAlign: 'center',
    fontSize: 17, lineHeight: 22, color: '#fff' },
  checked: { backgroundColor: '#205c4a' },
  body: { fontSize: 17, color: '#172f28', lineHeight: 25 },
  small: { fontSize: 15, color: '#4f655a', lineHeight: 22 },
  preview: { padding: 14, gap: 6, backgroundColor: '#e2e8e0', borderRadius: 10, marginTop: 8 },
  footer: { gap: 10, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#bdc8be' },
  submit: { minHeight: 50, alignItems: 'center', justifyContent: 'center', backgroundColor: '#205c4a', borderRadius: 26 },
  dim: { opacity: 0.5 },
  buttonText: { fontSize: 17, fontWeight: '600', color: '#fff' },
  error: { color: '#96342b', fontSize: 15 },
});
