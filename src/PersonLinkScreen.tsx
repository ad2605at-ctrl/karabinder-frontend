import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { findCandidates, serverMove, serverPersonKey, type Person, type PersonLink } from './people';
import { PersonLinksChanged } from './records';
import type { ContactCard } from './sampleCards';
import { ApiError, Unauthorized } from './session';

export type PersonActions = {
  people: Person[];
  links: ReadonlyMap<string, PersonLink>;
  available: boolean;
  save: (card: ContactCard, targetId: string | null) => Promise<void>;
  reload: () => void;
};

function CardLabel({ card }: { card: ContactCard }) {
  return <View style={styles.label}>
    <Text style={styles.name}>{card.name || '氏名未登録'}　{card.company || '会社名未登録'}</Text>
    {!!card.email && <Text style={styles.body}>{card.email}</Text>}
    {!!card.phone && <Text style={styles.body}>{card.phone}</Text>}
    <Text style={styles.hint}>{card.lastMetOn.replace(/-/g, '/')}</Text>
  </View>;
}

export function PersonLinkScreen({ card, currentId, actions, saving, setSaving, cancel, expired }: {
  card: ContactCard; currentId: string; actions: PersonActions;
  saving: boolean; setSaving: (saving: boolean) => void; cancel: () => void; expired: () => void;
}) {
  const [choice, setChoice] = useState<string | null>();
  const [error, setError] = useState('');
  const [stale, setStale] = useState('');
  const busy = useRef(false);
  const current = actions.people.find(person => person.id === currentId);
  const others = actions.people.filter(person => person !== current);
  const candidates = findCandidates(card, others);
  const previousId = actions.links.get(String(card.id))?.previousId;
  const serverId = serverPersonKey(card);
  // 改姓などで一致しなくなった場合も、直前の所属へ戻せるようにする。
  for (const person of others) {
    if ((person.id === previousId || person.id === serverId) && !candidates.some(item => item.person === person)) {
      candidates.push({ person, matched: person.cards[0] });
    }
  }
  const target = candidates.find(item => item.person.id === choice)?.person;
  const toServer = current && choice !== undefined && serverMove(card, current, target) !== undefined;
  const remaining = current?.cards.filter(item => item.id !== card.id) ?? [];
  const unavailable = stale || (!actions.available || !current?.cards.some(item => item.id === card.id) ||
    (choice === null && !remaining.length) || (choice && !target)
    ? '人物の情報を確認できません。一覧を読み直してください。' : '');

  async function confirm() {
    if (busy.current || saving || unavailable || choice === undefined) return;
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      await actions.save(card, choice);
    } catch (cause) {
      if (cause instanceof Unauthorized) expired();
      else if (cause instanceof ApiError && cause.status === 404) setStale('名刺または追加先が見つかりません。');
      else if (cause instanceof PersonLinksChanged || (cause instanceof ApiError && cause.status === 409)) {
        setStale('人物の情報が変わりました。一覧を読み直して選び直してください。');
      } else if (toServer) setStale('サーバーの保存結果を確認できませんでした。一覧を読み直して確認してください。');
      else setError('変更を保存できませんでした。内容を確認してもう一度お試しください。');
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  function button(label: string, onPress: () => void, primary = false) {
    return <Pressable accessibilityRole="button" disabled={saving} onPress={onPress}
      style={[styles.button, primary && styles.primary, saving && styles.disabled]}>
      <Text style={[styles.action, primary && styles.white]}>{label}</Text>
    </Pressable>;
  }

  return <>
    <View style={styles.header}>
      {button('戻る', cancel)}
      <Text accessibilityRole="header" style={styles.title}>人物の整理</Text>
    </View>
    <ScrollView key={choice === undefined ? 'choose' : 'confirm'} contentContainerStyle={styles.content}>
      <Text style={styles.hint}>{choice === undefined && card.serverPersonId
        ? 'サーバー上の名刺を整理できます。確定前に保存先を確認してください。'
        : toServer ? '保存先　サーバー（同じアカウントの端末に反映）'
        : 'この端末の現在のアカウントにだけ反映されます。'}</Text>
      <Text style={styles.name}>対象の名刺</Text>
      <CardLabel card={card} />
      {unavailable ? <>
        <Text accessibilityRole="alert" style={styles.error}>{unavailable}</Text>
        {button('一覧を再読み込み', actions.reload)}
      </> : choice !== undefined ? <>
        <Text accessibilityRole="header" style={styles.name}>
          {target ? 'この人物に追加しますか？' : 'この名刺を別人に分けますか？'}
        </Text>
        {target ? <CardLabel card={target.cards[0]} /> :
          <Text style={styles.body}>残りの名刺 {remaining.length}件は元の人物に残ります。</Text>}
        <Text style={styles.body}>対象の1枚だけを移動します。名刺や会話は削除されません。写真・録音・メモも名刺に残ります。</Text>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        {button(saving ? '保存中…' : target ? '追加する' : '分ける', confirm, true)}
        {button('キャンセル', () => { setChoice(undefined); setError(''); })}
      </> : <>
        {remaining.length > 0 && <>
          <Text style={styles.body}>同じ人物にほかの名刺が {remaining.length}件あります。</Text>
          {button('この名刺を別人に分ける', () => setChoice(null))}
        </>}
        <Text accessibilityRole="header" style={styles.name}>同じ人物の候補</Text>
        {!candidates.length && <Text style={styles.hint}>氏名またはメールアドレスが一致する別の人物はいません。</Text>}
        {candidates.map(({ person, matched }) => <View key={person.id} style={styles.candidate}>
          {person.id === previousId && <Text style={styles.hint}>変更前の人物</Text>}
          {person.id === serverId && <Text style={styles.hint}>サーバーでの所属</Text>}
          <CardLabel card={person.cards[0]} />
          {matched !== person.cards[0] && <Text style={styles.hint}>
            過去の名刺と一致　{[matched.name, matched.company, matched.email].filter(Boolean).join('　')}
          </Text>}
          <Text style={styles.hint}>名刺 {person.cards.length}件</Text>
          {button('この人物に追加', () => setChoice(person.id))}
        </View>)}
      </>}
    </ScrollView>
  </>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 12 },
  content: { gap: 16, paddingBottom: 32 },
  title: { fontSize: 22, fontWeight: '700', color: '#172f28', flexShrink: 1 },
  label: { gap: 4, padding: 14, borderRadius: 12, backgroundColor: '#e2e8e0' },
  name: { fontSize: 18, fontWeight: '600', color: '#172f28' },
  body: { fontSize: 16, color: '#172f28', lineHeight: 24 },
  hint: { fontSize: 15, color: '#4f655a', lineHeight: 22 },
  candidate: { gap: 8, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#bdc8be' },
  button: { minHeight: 48, borderRadius: 24, borderWidth: 1, borderColor: '#205c4a',
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, paddingVertical: 10 },
  action: { fontSize: 16, fontWeight: '600', color: '#205c4a' },
  primary: { backgroundColor: '#205c4a' },
  white: { color: '#fff' },
  disabled: { opacity: 0.6 },
  error: { color: '#9c3427', fontSize: 15 },
});
