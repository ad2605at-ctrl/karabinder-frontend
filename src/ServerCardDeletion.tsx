import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { conversationDate, type Conversation } from './conversations';
import { ParticipantPicker, serverOptions } from './ParticipantPicker';
import type { Person } from './people';
import { Recordings } from './Recordings';
import { AiProgress } from './AiProgress';
import { SharingEditor } from './SharingEditor';
import type { ContactCard } from './sampleCards';
import { ApiError, deleteServerCard, loadUnassigned, Unauthorized, updateServerParticipants, type Session } from './session';

type Props = { session: Session; expired: () => void; close: () => void };

export function DeleteConfirmation({ session, card, items, saving, setSaving, expired, close, done, reload }: Props & {
  card: ContactCard; items: Conversation[]; saving: boolean; setSaving: (busy: boolean) => void;
  done: (card: ContactCard) => Promise<void>; reload: (message: string) => void;
}) {
  const [affected, setAffected] = useState<number[]>();
  const [error, setError] = useState('');
  const lock = useRef(false);
  async function submit() {
    if (!card.serverCardId || lock.current || saving || error) return;
    lock.current = true;
    setSaving(true);
    try {
      const ids = await deleteServerCard(session, card.serverCardId, !!affected);
      if (ids) setAffected(ids);
      else await done(card);
    } catch (reason) {
      if (reason instanceof Unauthorized) return expired();
      if (reason instanceof ApiError && reason.status === 404) return reload('対象の名刺が見つからないため一覧を更新します。');
      setError(reason instanceof ApiError && reason.status === 503
        ? '画像の削除に失敗しました。時間をおいてやり直してください。'
        : '削除結果を確認できませんでした。一覧を更新して名刺の状態を確認してください。');
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return <ScrollView contentContainerStyle={styles.page}>
    <Text accessibilityRole="header" style={styles.title}>サーバーの名刺を削除しますか？</Text>
    <View style={styles.panel}>
      <Text style={styles.heading}>{card.name || '氏名未登録'}</Text>
      <Text style={styles.body}>{card.company || '会社名未登録'}</Text>
      <Text style={styles.body}>名刺ID {card.serverCardId}　{card.capturedAt && conversationDate(card.capturedAt)}</Text>
    </View>
    <Text style={styles.body}>この1枚と画像・名刺メモ・名刺のタグをサーバーから削除します。元に戻せません。同じ人物の他の名刺は残ります。</Text>
    <Text style={styles.body}>会話と録音は残ります。共有の会話は他の参加者から開けます。</Text>
    {!!card.record && <Text style={styles.body}>この端末の名刺写真も削除し、登録時のメモと録音は残します。</Text>}
    {affected && <View style={styles.panel}>
      <Text accessibilityRole="alert" style={styles.warning}>まだ削除していません。{affected.length}件の会話が未割当になります。</Text>
      {affected.map(id => {
        const item = items.find(row => row.id === id);
        return <Text key={id} style={styles.body}>会話 #{id}　{item && conversationDate(item.met_at)} {item?.event_name || item?.summary}</Text>;
      })}
      <Text style={styles.body}>参加者がいなくなる会話は、名刺一覧の「未割当」から別の名刺に割り当てられます。</Text>
    </View>}
    {error ? <>
      <Text accessibilityRole="alert" style={styles.warning}>{error}</Text>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => reload(error)}>
        <Text style={styles.label}>一覧を更新</Text>
      </Pressable>
    </> : <Pressable key={affected ? 'keep' : 'delete'} accessibilityRole="button" disabled={saving}
      style={[styles.button, styles.danger]} onPress={submit}>
      <Text style={styles.label}>{saving ? '削除中…' : affected ? '未割当で残して削除' : 'この1枚を削除'}</Text>
    </Pressable>}
    <Pressable accessibilityRole="button" disabled={saving} onPress={close} style={styles.link}>
      <Text style={styles.linkText}>{error ? '詳細へ戻る' : 'キャンセル'}</Text>
    </Pressable>
  </ScrollView>;
}

export function UnassignedConversations({ session, expired, close, people, local }: Props & {
  people: Person[]; local: ContactCard[];
}) {
  const [items, setItems] = useState<Conversation[]>();
  const [checking, setChecking] = useState<number>();
  const [sharing, setSharing] = useState<number>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [active, setActive] = useState<number>();
  const [ids, setIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    loadUnassigned(session, controller.signal).then(rows => {
      if (!controller.signal.aborted) setItems(rows);
    }).catch(reason => {
      if (controller.signal.aborted) return;
      if (reason instanceof Unauthorized) expired();
      else setError('未割当の会話を取得できませんでした。');
    });
    return () => controller.abort();
  }, [session, expired, attempt]);

  async function assign(id: number) {
    if (lock.current || !ids.length || error) return;
    lock.current = true;
    setSaving(true);
    try {
      await updateServerParticipants(session, id, [], ids.map(Number));
      setItems(rows => rows?.filter(item => item.id !== id));
      setActive(undefined);
      setNotice('参加者を保存しました。選んだ名刺の会話履歴から開けます。');
    } catch (reason) {
      if (reason instanceof Unauthorized) expired();
      else setError('保存を確認できませんでした。最新の参加者を確認するため、再読み込みしてください。');
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return <>
    <View style={styles.row}>
      <Pressable accessibilityRole="button" disabled={saving} onPress={close} style={styles.link}>
        <Text style={styles.linkText}>戻る</Text>
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>未割当の会話</Text>
    </View>
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {!!notice && <Text style={styles.body}>{notice}</Text>}
      {!!error && <>
        <Text accessibilityRole="alert" style={styles.warning}>{error}</Text>
        <Pressable accessibilityRole="button" style={styles.link} onPress={() => {
          setError(''); setItems(undefined); setActive(undefined); setAttempt(n => n + 1);
        }}><Text style={styles.linkText}>再読み込み</Text></Pressable>
      </>}
      {!items && !error && <Text>読み込み中…</Text>}
      {items?.length === 0 && <Text style={styles.body}>サーバーに未割当の会話はありません。</Text>}
      {items?.map(item => <View key={item.id} style={styles.panel}>
        <Text style={styles.body}>会話 #{item.id}　{conversationDate(item.met_at)}</Text>
        {!!item.event_name && <Text style={styles.heading}>{item.event_name}</Text>}
        {checking !== item.id && !!item.summary && <Text style={styles.body}>{item.summary}</Text>}
        {!!(item.recording_count || item.audio_url || item.recordings?.length) && <>
          <Pressable accessibilityRole="button" style={styles.link} accessibilityState={{ expanded: checking === item.id }}
            onPress={() => setChecking(checking === item.id ? undefined : item.id)}>
            <Text style={styles.linkText}>{checking === item.id ? 'AI処理を閉じる' : 'AI処理を確認'}</Text>
          </Pressable>
          {checking === item.id && <AiProgress session={session} expired={expired} disabled={saving}
            onResult={value => setItems(rows => rows?.map(row => row.id === value.id ? { ...row, summary: value.summary } : row))}
            target={{ kind: 'conversation', id: item.id, cardId: null }} />}
        </>}
        {!!item.note && <Text style={styles.body}>{item.note}</Text>}
        <Pressable accessibilityRole="button" disabled={saving} style={styles.link}
          accessibilityState={{ expanded: sharing === item.id }}
          onPress={() => setSharing(sharing === item.id ? undefined : item.id)}>
          <Text style={styles.linkText}>{sharing === item.id ? '共有範囲を閉じる' : '共有範囲を確認'}</Text>
        </Pressable>
        {sharing === item.id && <SharingEditor session={session} expired={expired} conversation={item.id}
          saving={saving} setSaving={setSaving} />}
        {!!item.recordings?.length ? <Recordings session={session} expired={expired} recordings={item.recordings} />
          : item.audio_url === '/conversations/' + item.id + '/audio' &&
            <Recordings session={session} expired={expired} audioId={item.id} />}
        <Pressable accessibilityRole="button" disabled={saving || !!error} style={styles.link} onPress={() => {
          setNotice(''); setIds([]); setActive(active === item.id ? undefined : item.id);
        }}><Text style={styles.linkText}>{active === item.id ? 'キャンセル' : '参加者を割り当てる'}</Text></Pressable>
        {active === item.id && !error && <>
          <ParticipantPicker server people={serverOptions(people)} selected={ids} onChange={setIds} disabled={saving} />
          <Pressable accessibilityRole="button" disabled={saving || !ids.length} onPress={() => assign(item.id)}
            style={[styles.button, (!ids.length || saving) && styles.disabled]}>
            <Text style={styles.label}>{saving ? '保存中…' : '参加者を保存'}</Text>
          </Pressable>
        </>}
      </View>)}
      {local.map(card => <View key={card.id} style={styles.panel}>
        <Text style={styles.heading}>この端末の登録時の記録　{card.lastMetOn}</Text>
        {!!card.summary && <Text style={styles.body}>{card.summary}</Text>}
        {!!card.note && <Text style={styles.body}>{card.note}</Text>}
        {!!card.audioClips?.length && <Recordings session={session} expired={expired} clips={card.audioClips} />}
      </View>)}
    </ScrollView>
  </>;
}

const styles = StyleSheet.create({
  page: { gap: 16, paddingVertical: 20 },
  row: { flexDirection: 'row', gap: 16, alignItems: 'center', flexWrap: 'wrap' },
  title: { fontSize: 24, fontWeight: '700', color: '#172f28' },
  panel: { gap: 10, padding: 14, borderRadius: 12, backgroundColor: '#e2e8df' },
  heading: { fontSize: 19, fontWeight: '700', color: '#172f28' },
  body: { fontSize: 16, lineHeight: 24, color: '#172f28' },
  warning: { fontSize: 17, lineHeight: 25, fontWeight: '600', color: '#942e23' },
  button: { minHeight: 48, padding: 12, borderRadius: 24, alignItems: 'center', backgroundColor: '#205c4a' },
  label: { fontSize: 17, color: 'white', fontWeight: '700' },
  danger: { backgroundColor: '#942e23' },
  disabled: { opacity: 0.5 },
  link: { minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
  linkText: { fontSize: 17, fontWeight: '700', color: '#205c4a' },
});
