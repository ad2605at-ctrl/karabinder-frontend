import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Conversation } from './conversations';
import type { ContactCard } from './sampleCards';
import { loadTranscript, Unauthorized, type CardHistory, type Session } from './session';
import { Recordings } from './Recordings';

type Account = { session: Session; expired: () => void };

function Section({ title, initial = false, children }: {
  title: string; initial?: boolean; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(initial);
  return <View>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
      style={styles.toggle} onPress={() => setOpen(value => !value)}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.action}>{open ? '閉じる' : '展開'}</Text>
    </Pressable>
    {open && <View style={styles.content}>{children}</View>}
  </View>;
}

function Transcript({ session, expired, cardId, id }: Account & { cardId: number; id: number }) {
  const [text, setText] = useState<string | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    loadTranscript(session, cardId, id, controller.signal).then(value => {
      if (!controller.signal.aborted) setText(value);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof Unauthorized) expired();
      else setFailed(true);
    });
    return () => controller.abort();
  }, [session, expired, cardId, id, attempt]);

  if (failed) return <Pressable accessibilityRole="button" style={styles.toggle}
    onPress={() => setAttempt(value => value + 1)}>
    <Text style={styles.action}>原文を取得できませんでした。再読み込み</Text>
  </Pressable>;
  if (text === undefined) return <Text style={styles.body}>原文を読み込み中…</Text>;
  return <Text selectable style={styles.body}>{text?.trim() ? text : '文字起こしは未生成です。'}</Text>;
}

export function ConversationDetails({ card, meeting, notes, session, expired, saving, openMail, active }: Account & {
  active: boolean;
  card: ContactCard; meeting?: Conversation; notes?: CardHistory['notes'];
  saving: boolean; openMail: () => void;
}) {
  // 端末の録音と手入力メモは登録時の記録だけに属し、サーバーのメモは名刺全体で共有する。
  const original = meeting?.id === 0;
  const note = original ? card.note?.trim() : meeting?.note?.trim();
  const serverId = card.serverCardId && meeting?.id ? meeting.id : undefined;
  const audioId = serverId && meeting?.audio_url === '/conversations/' + serverId + '/audio'
    ? serverId : undefined;
  return <View>
    <Section title="文字起こし原文">
      {serverId && meeting?.transcript !== undefined
        ? <Text selectable style={styles.body}>{meeting.transcript?.trim() || '文字起こしは未生成です。'}</Text>
        : serverId && card.serverCardId
        ? <Transcript session={session} expired={expired} cardId={card.serverCardId} id={serverId} />
        : <Text style={styles.body}>文字起こしは未生成です。</Text>}
    </Section>
    <Section title="メモ" initial={!!note || !!notes?.length}>
      {!!note && <>
        <Text style={styles.label}>{original ? '自分のメモ' : '会話のメモ'}</Text>
        <Text selectable style={styles.body}>{note}</Text>
      </>}
      {!!notes?.length && <>
        <Text style={styles.label}>名刺のメモ（全会話共通）</Text>
        {notes.map(item => <Text key={item.id} selectable style={styles.body}>{item.body}</Text>)}
      </>}
      {!note && !notes?.length && <Text style={styles.body}>メモはありません。</Text>}
    </Section>
    <Section title="録音">
      {active && <Recordings session={session} expired={expired} audioId={audioId} recordings={meeting?.recordings}
        clips={original ? card.audioClips : undefined} />}
    </Section>
    {!card.isSample && <Section title="その他の操作">
      {!serverId ? <Text style={styles.body}>{!card.serverCardId
        ? 'メールの下書きは、サーバーに保存した名刺の会話で作成できます。'
        : 'メールの下書きには「＋ 会話を追加」で保存した会話を選んでください。'}</Text>
        : !meeting?.summary?.trim() ? <Text style={styles.body}>
          メールの下書きには会話の要約が必要です。「編集」で要約を入力してください。
        </Text> : <Pressable accessibilityRole="button" onPress={openMail} disabled={saving} style={styles.mail}>
          <Text style={styles.action}>フォローメールの下書き</Text>
        </Pressable>}
    </Section>}
  </View>;
}

const styles = StyleSheet.create({
  mail: { minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e2e8e0', borderRadius: 10 },
  toggle: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#bdc8be',
  },
  title: { fontSize: 18, fontWeight: '600', color: '#172f28' },
  action: { fontSize: 16, color: '#205c4a', fontWeight: '600' },
  content: { gap: 6, paddingBottom: 14 },
  label: { fontSize: 15, color: '#4f655a' },
  body: { fontSize: 17, lineHeight: 27, color: '#172f28' },
});
