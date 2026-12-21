import { useEffect, useRef, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { syncError, syncLabel, syncRecord } from './cloudSync';
import { AiProgress } from './AiProgress';
import { conversationDate } from './conversations';
import { ParticipantPicker, serverOptions } from './ParticipantPicker';
import { participantIndex, serverTarget, type Person, type PersonLink } from './people';
import { Recordings } from './Recordings';
import { savedMediaUri, syncSource, type SavedRecord } from './records';
import { ApiError, Unauthorized, type Session } from './session';

type Props = {
  records: SavedRecord[]; people: Person[]; links: Map<string, PersonLink>; session: Session;
  close: () => void; expired: () => void; update: (record: SavedRecord) => void; reload: () => Promise<void>;
};

export function SyncScreen({ records, people, links, session, close, expired, update, reload }: Props) {
  const [busy, setBusy] = useState('');
  const [stage, setStage] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [choices, setChoices] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<{ id: string; ids: string[] }>();
  const [preview, setPreview] = useState('');
  const [checking, setChecking] = useState('');
  const lock = useRef<AbortController | null>(null);
  useEffect(() => () => lock.current?.abort(), []);
  const index = participantIndex(people, links);
  const rows = records.filter(record => !record.status && !record.cardDeleted)
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));

  async function send(record: SavedRecord, guestIds: number[], reselect: boolean) {
    if (lock.current || record.sync?.complete) return;
    const controller = new AbortController();
    lock.current = controller;
    setBusy(record.id);
    setEditing(undefined);
    setPreview('');
    setStage('送信中');
    setErrors(current => ({ ...current, [record.id]: '' }));
    const owner = people.find(person => person.cards.some(card => card.id === record.id));
    try {
      const saved = await syncRecord(session, record.id, {
        guestIds, reselect, target: serverTarget(owner),
      }, setStage, controller.signal);
      if (controller.signal.aborted) return;
      update(saved);
      setChecking(record.id);
      setStage('一覧を更新中');
      await reload();
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof Unauthorized) return expired();
      try {
        const current = await syncSource(session.accountKey, record.id);
        update(current);
        if (current.sync?.missingGuestId && error instanceof ApiError && error.status === 404) {
          setStage('参加者を確認中');
          await reload();
          return;
        }
      } catch { /* 端末の表示を維持 */ }
      setErrors(current => ({ ...current, [record.id]: syncError(error) }));
    } finally {
      lock.current = null;
      setBusy('');
    }
  }

  return <>
    <View style={styles.header}>
      <Pressable disabled={!!busy} accessibilityRole="button" onPress={close} style={styles.back}>
        <Text style={styles.link}>戻る</Text>
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>クラウド同期</Text>
    </View>
    <FlatList data={rows} keyExtractor={row => row.id} contentContainerStyle={styles.list}
      ListHeaderComponent={<Text style={styles.body}>「完了」で保存した記録を1件ずつ送信します。名刺・写真・会話・メモ・録音が対象です。下書きは送信しません。送信状況は記録全体のものです。</Text>}
      ListEmptyComponent={<Text style={styles.body}>送信できる記録はありません。</Text>}
      renderItem={({ item }) => {
        const { id, sync } = item;
        const sending = busy === id;
        const done = sync?.complete;
        const status = sending ? stage : errors[id] ? '送信失敗' : syncLabel(item);
        const guests = (item.participantIds ?? []).map(personId => {
          const person = people.find(row => row.id === index.get(personId));
          const cards = person?.cards.filter(card => card.serverCardId) ?? [];
          const key = id + '/' + personId;
          const checked = cards.length === 1 ? cards[0].serverCardId :
            cards.find(card => card.serverCardId === choices[key])?.serverCardId;
          return { key, cards, name: person?.cards[0]?.name || '参加者', checked, unavailable: !person };
        });
        const missing = sync?.missingGuestId;
        const canReselect = !!missing || (!sync && guests.some(guest => guest.unavailable));
        const picking = canReselect && editing?.id === id;
        const previous = sync?.guestIds ?? guests.flatMap(guest => guest.checked ? [guest.checked] : []);
        const guestIds = picking ? editing.ids.map(Number) : previous;
        const ready = picking || (!canReselect && (!!sync || guestIds.length === guests.length));
        const original = sync?.meetings.find(row => row.localId === 0);
        const photoId = item.photoUploaded && item.photo ? item.serverCardId : undefined;
        const audioId = item.audio.length && done ? original?.serverId : undefined;
        return <View style={styles.panel}>
          <Text style={styles.body}>{conversationDate(item.capturedAt)}</Text>
          <Text style={styles.name}>{item.cardInfo?.name || item.cardInfo?.email || (item.photo ? '氏名未登録' : '名刺なしの会話')}</Text>
          {!!item.cardInfo?.company && <Text style={styles.body}>{item.cardInfo.company}</Text>}
          {!!item.note && <Text style={styles.body} numberOfLines={preview === id ? undefined : 2}>{item.note}</Text>}
          <Text style={styles.body}>写真 {item.photo ? 1 : 0}枚　録音 {item.audio.length}本　追加参加者 {picking ? guestIds.length : guests.length}人</Text>
          {!!item.serverCardId && <Text style={styles.body}>サーバー名刺 #{item.serverCardId}</Text>}
          {!!original?.serverId && <Text style={styles.body}>会話 #{original.serverId}　録音 {sync?.uploaded} / {item.audio.length}本送信済み</Text>}
          {!!(item.audio.length || item.note || item.photo) && <Pressable accessibilityRole="button" disabled={!!busy}
            onPress={() => setPreview(preview === id ? '' : id)} style={styles.back}>
            <Text style={styles.link}>{preview === id ? '閉じる' : '端末に保存した内容を確認'}</Text>
          </Pressable>}
          {preview === id && !!item.photo && <Image resizeMode="contain" style={{ height: 160, width: '100%' }}
            accessibilityLabel="端末の名刺写真" source={{ uri: savedMediaUri(session.accountKey, item, item.photo) }} />}
          {preview === id && !!item.audio.length && <Recordings session={session} expired={expired}
            clips={item.audio.map(clip => ({ uri: savedMediaUri(session.accountKey, item, clip.file), durationMillis: clip.durationMillis }))} />}
          <Text accessibilityLiveRegion="polite" style={[styles.link, status === '送信失敗' && styles.error]}>{status}</Text>
          {!!(photoId || audioId) && <>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: checking === id }}
              style={styles.back} onPress={() => setChecking(checking === id ? '' : id)}>
              <Text style={styles.link}>{checking === id ? 'AI処理を閉じる' : 'AI処理を確認'}</Text>
            </Pressable>
            {checking === id && !!photoId && <AiProgress session={session} expired={expired}
              target={{ kind: 'ocr', id: photoId }} />}
            {checking === id && !!audioId && <AiProgress session={session} expired={expired}
              target={{ kind: 'conversation', id: audioId }} />}
          </>}
          {!done && (item.audio.length > 0 || (!!item.photo && !photoId)) &&
            <Text style={styles.body}>未送信の写真・録音はクラウドへの保存後にAI処理を確認できます。</Text>}
          {done && !item.serverCardId && !sync.guestIds.length && <Text style={styles.body}>「未割当」から確認できます。割当後は参加者の名刺を開いてください。</Text>}
          {!sync && !picking && guests.map(({ key, name, cards, checked, unavailable }) =>
            <View key={key}>
              {unavailable ? <Text style={styles.error}>登録時の参加者が見つかりません。送信先を確認してください。</Text>
                : !cards.length ? <Text style={styles.error}>{name}の名刺を先に同期してください。</Text>
                : cards.length === 1 ? <Text style={styles.body}>参加者　{name}（名刺 #{checked}）</Text>
                : <>
                  <Text style={styles.body}>{name}の参加名刺を選択してください。</Text>
                  {cards.map(card => <Pressable key={card.id} accessibilityRole="radio" disabled={!!busy}
                    accessibilityState={{ checked: checked === card.serverCardId }} style={styles.back}
                    onPress={() => setChoices(current => ({ ...current, [key]: card.serverCardId! }))}>
                    <Text style={styles.link}>{checked === card.serverCardId ? '● ' : '○ '}{card.company}　#{card.serverCardId}</Text>
                  </Pressable>)}
                </>}
            </View>)}
          {!!errors[id] && <Text accessibilityRole="alert" style={styles.error}>{errors[id]}</Text>}
          {canReselect && !sending && <>
            {!!missing && <Text accessibilityRole="alert" style={styles.error}>参加者の名刺 #{missing} が見つかりません。会話はまだ送信されていません。</Text>}
            {picking ? <>
              <ParticipantPicker server people={serverOptions(people).filter(option => option.id !== String(missing))}
                primaryId={item.serverCardId?.toString()} primaryName={item.serverCardId ? item.cardInfo?.name || '本人' : undefined}
                selected={editing.ids} onChange={ids => setEditing({ id, ids })} disabled={!!busy} />
              {!guestIds.length && <Text style={styles.body}>{item.serverCardId || item.photo || item.cardInfo?.name || item.cardInfo?.email
                ? '追加参加者なしで本人の名刺だけに保存します。' : '参加者なしで「未割当」に保存します。'}</Text>}
              <Pressable accessibilityRole="button" style={styles.back} onPress={() => setEditing(undefined)}>
                <Text style={styles.link}>キャンセル</Text>
              </Pressable>
            </> : <Pressable accessibilityRole="button" style={styles.back} disabled={!!busy}
              onPress={() => setEditing({ id, ids: previous.filter(value => value !== missing).map(String) })}>
              <Text style={styles.link}>参加者を選び直す</Text>
            </Pressable>}
          </>}
          {sync && !done && !sending && !missing && <Text style={styles.body}>端末の記録は残っています。確認できなかった処理から再送します。送信開始から30日以内に再送してください。</Text>}
          {!done && (!canReselect || picking || sending) && <Pressable accessibilityRole="button" disabled={!!busy || !ready}
            style={[styles.button, (!!busy || !ready) && styles.disabled]} onPress={() => send(item, guestIds, picking)}>
            <Text style={styles.label}>{sending ? '送信中…' : picking ? (sync ? '変更して再送' : '変更して送信') : sync ? '再送' : 'クラウドに保存'}</Text>
          </Pressable>}
        </View>;
      }} />
  </>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 20, marginVertical: 8 },
  title: { fontSize: 24, fontWeight: '700', color: '#172f28' },
  back: { minHeight: 44, justifyContent: 'center' },
  list: { gap: 14, paddingBottom: 24 },
  panel: { gap: 8, padding: 16, backgroundColor: '#e2e8df', borderRadius: 14 },
  name: { fontSize: 20, fontWeight: '700', color: '#172f28' },
  body: { fontSize: 16, lineHeight: 23, color: '#30493d' },
  link: { color: '#205c4a', fontSize: 17, fontWeight: '700' },
  error: { color: '#942e23', fontSize: 16, lineHeight: 24 },
  button: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: '#205c4a' },
  label: { color: 'white', fontSize: 17, fontWeight: '700' },
  disabled: { opacity: 0.55 },
});
