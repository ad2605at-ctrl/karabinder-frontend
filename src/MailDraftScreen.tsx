import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { conversationDate, type Conversation } from './conversations';
import type { ContactCard } from './sampleCards';
import { ApiError, generateMail, Unauthorized, type MailDraft, type MailPurpose, type Session } from './session';

const choices = [
  ['thanks', 'お礼'], ['meeting', '打ち合わせの依頼'], ['material', '資料の送付'],
] as const;

export function MailDraftScreen({ session, expired, card, meeting, close }: {
  session: Session; expired: () => void; card: ContactCard; meeting: Conversation; close: () => void;
}) {
  const [purpose, setPurpose] = useState<MailPurpose>('thanks');
  const [draft, setDraft] = useState<MailDraft>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copyResult, setCopyResult] = useState<{ field: keyof MailDraft; ok: boolean }>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function generate() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const mail = await generateMail(session, meeting.id, purpose, controller.signal,
        meeting.participant_card_ids ? card.serverCardId : undefined);
      if (!controller.signal.aborted) setDraft(mail);
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (reason instanceof Unauthorized) expired();
      else if (reason instanceof ApiError && reason.status === 404) {
        setError('会話または要約が見つかりません。詳細を開き直して確認してください。');
      } else if (reason instanceof ApiError && reason.status === 503) {
        setError('メールを生成できませんでした。時間をおいて再試行してください。');
      } else {
        setError('下書きを取得できませんでした。接続を確認して再試行してください。');
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  function stop() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
  }
  async function copy(key: keyof MailDraft, value: string) {
    try {
      setCopyResult({ field: key, ok: await Clipboard.setStringAsync(value) });
    } catch {
      setCopyResult({ field: key, ok: false });
    }
  }
  function field(key: keyof MailDraft, label: string) {
    if (!draft) return null;
    const value = draft[key];
    return <View>
      <View style={styles.row}>
        <Text style={styles.label}>{label}</Text>
        <Pressable accessibilityRole="button" disabled={!value.trim()} onPress={() => copy(key, value)}
          style={styles.button}><Text style={[styles.link, !value.trim() && styles.dim]}>{label + 'をコピー'}</Text></Pressable>
      </View>
      <TextInput accessibilityLabel={'メールの' + label} value={value} multiline={key === 'body'}
        textAlignVertical={key === 'body' ? 'top' : 'center'} scrollEnabled={false}
        style={[styles.input, key === 'body' && styles.body]} onChangeText={text => {
          setCopyResult(undefined);
          setDraft({ ...draft, [key]: text });
        }} />
      {copyResult?.field === key && (copyResult.ok
        ? <Text accessibilityLiveRegion="polite" style={styles.hint}>{label + 'をコピーしました。'}</Text>
        : <Text accessibilityRole="alert" style={styles.error}>コピーできませんでした。入力欄を長押ししてコピーしてください。</Text>)}
    </View>;
  }
  return <>
    <View style={styles.row}>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => { stop(); close(); }}>
        <Text style={styles.link}>詳細に戻る</Text>
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>メールの下書き</Text>
    </View>
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}>
      <View style={styles.target}>
        {!!meeting.participant_card_ids && meeting.participant_card_ids.length > 1 &&
          <Text style={styles.hint}>この名刺の方を宛先にします。</Text>}
        <Text style={styles.label}>{card.name}　{card.company}</Text>
        <Text style={styles.hint}>{conversationDate(meeting.met_at)}　{meeting.event_name}</Text>
        <Text style={styles.text} numberOfLines={4}>{meeting.summary}</Text>
      </View>
      {!draft ? <>
        <Text style={styles.label}>メールの目的</Text>
        {choices.map(([id, label]) => {
          const selected = purpose === id;
          return <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: selected }}
            disabled={busy} onPress={() => { setPurpose(id); setError(''); }}
            style={[styles.option, selected && styles.selected]}>
            <Text style={styles.text}>{label}</Text>
            {selected && <Text style={styles.link}>✓</Text>}
          </Pressable>;
        })}
        <Text style={styles.hint}>名刺情報と会話の要約からAIが件名と本文を作成します。自動で送信・保存されることはありません。</Text>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        {busy ? <>
          <Text accessibilityLiveRegion="polite" style={styles.label}>生成中… 1分以上かかる場合があります。</Text>
          <Pressable accessibilityRole="button" onPress={stop} style={styles.button}>
            <Text style={styles.link}>待機をやめる</Text>
          </Pressable>
        </> : <Pressable accessibilityRole="button" style={styles.primary} onPress={generate}>
          <Text style={styles.white}>{error ? '再試行' : '下書きを作成'}</Text>
        </Pressable>}
      </> : <>
        <Text style={styles.hint}>宛名や内容を確認し、必要に応じて編集してください。詳細に戻ると下書きは消えます。</Text>
        {field('subject', '件名')}
        {field('body', '本文')}
        <Pressable accessibilityRole="button" style={styles.button}
          onPress={() => { setCopyResult(undefined); setDraft(undefined); }}>
          <Text style={styles.link}>下書きを破棄して目的を選び直す</Text>
        </Pressable>
      </>}
    </ScrollView>
  </>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 4 },
  title: { color: '#172f28', fontSize: 21, fontWeight: '700', flexShrink: 1 },
  content: { gap: 12, paddingTop: 10, paddingBottom: 38 },
  target: { gap: 6, padding: 14, borderRadius: 12, backgroundColor: '#e2e8e0' },
  text: { color: '#172f28', fontSize: 17, lineHeight: 25 },
  label: { color: '#172f28', fontSize: 18, fontWeight: '600' },
  hint: { color: '#4f655a', fontSize: 15, lineHeight: 23 },
  error: { color: '#96342b', fontSize: 16, lineHeight: 23 },
  option: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    borderRadius: 10, padding: 14, borderWidth: 1, borderColor: '#85988a' },
  selected: { borderColor: '#205c4a', backgroundColor: '#e2e8e0' },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  primary: { minHeight: 50, justifyContent: 'center', alignItems: 'center', backgroundColor: '#205c4a', borderRadius: 25 },
  white: { color: '#fff', fontSize: 17, fontWeight: '600' },
  link: { color: '#205c4a', fontSize: 16, fontWeight: '600' },
  dim: { opacity: 0.5 },
  input: { minHeight: 48, padding: 12, fontSize: 16, color: '#172f28', borderWidth: 1,
    borderRadius: 8, borderColor: '#85988a', backgroundColor: '#fff' },
  body: { minHeight: 230, lineHeight: 25 },
});
