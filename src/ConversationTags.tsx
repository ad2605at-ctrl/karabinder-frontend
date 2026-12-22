import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { normalizeTag, tagSuggestions, validTag, type Conversation, type ConversationTag } from './conversations';
import { loadConversationTags, saveConversationTags } from './records';
import type { ContactCard } from './sampleCards';
import { attachCardTag, EditConflict, readServerTags, saveServerTags, Unauthorized, type Session } from './session';

export function ConversationTags({ session, expired, card, meeting, cardTags, onAttached, onSaved, onServerTags, saving, setSaving }: {
  session: Session; expired: () => void; card: ContactCard; meeting: Conversation;
  cardTags: string[]; onAttached: (name: string) => void;
  onSaved: (key: string, id: number, names: string[]) => void;
  onServerTags: (tags: ConversationTag[]) => void;
  saving: boolean; setSaving: (value: boolean) => void;
}) {
  const serverId = meeting.id > 0 ? card.serverCardId : undefined;
  const localId = card.record?.sync?.complete
    ? card.record.sync.meetings.find(row => row.serverId === meeting.id)?.localId : undefined;
  const cardKey = serverId && localId === undefined ? 'server-' + serverId : 'local-' + card.id;
  const storageId = localId ?? meeting.id;
  const [local, setLocal] = useState<string[]>();
  const remote = serverId ? meeting.tags : undefined;
  const confirmed = remote?.map(tag => tag.name) ?? [];
  const saved = local && [...new Set([...confirmed, ...local])];
  const attempted = useRef(new Set<string>());
  // 編集中にAIや別端末が追加したタグは、未選択でも削除対象に含めない。
  const baseline = useRef<ConversationTag[]>([]);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [draft, setDraft] = useState<string[]>();
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  const busy = useRef(false);
  const suggestions = tagSuggestions(meeting, card.note);

  useEffect(() => {
    let active = true;
    setError('');
    loadConversationTags(session.accountKey, cardKey, storageId).then(tags => {
      if (active) setLocal(tags);
    }).catch(() => {
      if (active) setError('課題タグを読み込めませんでした。');
    });
    return () => { active = false; };
  }, [session.accountKey, cardKey, storageId, attempt]);

  function edit(value?: string[]) {
    if (value && !draft) baseline.current = remote ?? [];
    setError('');
    setNotice('');
    setInput('');
    setDraft(value);
  }

  function add() {
    if (!draft) return;
    const name = normalizeTag(input);
    if (!validTag(name)) return setError('タグ名を1〜50文字で入力してください。');
    if (draft.includes(name)) return setError('同じタグが選択されています。');
    edit([...draft, name]);
  }

  async function cancelEdit() {
    if (busy.current) return;
    if (serverId && needsRefresh) {
      busy.current = true;
      setSaving(true);
      try {
        onServerTags(await readServerTags(session, serverId, meeting.id));
        setNeedsRefresh(false);
      } catch (reason) {
        if (reason instanceof Unauthorized) expired();
        else setError('最新のタグを取得できませんでした。接続を確認してもう一度お試しください。');
        return;
      } finally {
        busy.current = false;
        setSaving(false);
      }
    }
    attempted.current.clear();
    edit();
  }

  async function submit(attach?: string) {
    if (saving || busy.current) return;
    if (draft && input.trim()) return setError('入力中のタグを「追加」するか、入力欄を空にしてください。');
    busy.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      if (attach && card.serverCardId) {
        await attachCardTag(session, card.serverCardId, attach);
        onAttached(attach);
        setNotice('名刺にも追加しました。');
      } else if (draft && serverId && remote) {
        const tags = await saveServerTags(session, serverId, meeting.id, baseline.current, draft, attempted.current);
        onServerTags(tags);
        attempted.current.clear();
        setNeedsRefresh(false);
        edit();
        setNotice('この会話の課題タグをサーバーに保存しました。');
        // 旧版の端末タグは、利用者の確定とサーバーの保存確認が済むまで保持する。
        if (local?.length) {
          try {
            await saveConversationTags(session.accountKey, cardKey, storageId, []);
            setLocal([]);
            onSaved(cardKey, storageId, []);
          } catch {
            setError('以前の端末タグが残っています。もう一度編集して保存してください。');
          }
        }
      } else if (draft) {
        await saveConversationTags(session.accountKey, cardKey, storageId, draft);
        onSaved(cardKey, storageId, draft);
        setLocal(draft);
        edit();
        setNotice('この会話の課題タグを端末に保存しました。');
      }
    } catch (reason) {
      if (reason instanceof Unauthorized) expired();
      else if (!attach && remote) {
        setNeedsRefresh(true);
        setError(reason instanceof EditConflict
          ? 'ほかの端末でタグが変更されました。「最新のタグを読み直す」で確認してください。'
          : '保存を確認できませんでした。一部反映された可能性があります。接続を確認し、もう一度「タグを保存」を押してください。');
      } else setError(attach ? '名刺への追加を確認できませんでした。再度お試しください。'
        : '保存できませんでした。もう一度「タグを保存」を押してください。');
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  function choices(names: string[]) {
    return <View style={styles.wrap}>{names.map(name => {
      const checked = !!draft?.includes(name);
      const long = !validTag(name);
      return <Pressable key={name} disabled={saving} accessibilityRole={long ? 'button' : 'checkbox'}
        accessibilityState={long ? undefined : { checked }} style={[styles.chip, checked && styles.active]}
        onPress={() => {
          if (!draft) return;
          if (long) {
            if (input.trim()) return setError('入力中のタグを追加するか、入力欄を空にしてください。');
            setInput(name);
            return setError('候補を50文字以内に編集して「追加」を押してください。');
          }
          setError('');
          setDraft(checked ? draft.filter(tag => tag !== name) : [...draft, name]);
        }}>
        <Text style={checked ? styles.white : styles.action}>{checked ? '✓ ' : ''}{name}{long ? '（編集）' : ''}</Text>
      </Pressable>;
    })}</View>;
  }

  const cardOptions = cardTags.filter(tag => !suggestions.includes(tag));
  const custom = [...new Set([...(saved ?? []), ...(draft ?? [])])]
    .filter(tag => !suggestions.includes(tag) && !cardTags.includes(tag));
  return <View style={styles.section}>
    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.heading}>課題タグ</Text>
      {saved && !draft && <Pressable accessibilityRole="button" disabled={saving}
        style={styles.button} onPress={() => edit(saved)}>
        <Text style={styles.action}>タグを編集</Text>
      </Pressable>}
    </View>
    {saved && <Text style={styles.hint}>{remote ? '保存先　サーバー（この会話のみ）'
      : serverId ? '保存先　この端末（接続先のAPIは会話タグ未対応）' : '保存先　この端末'}</Text>}
    {remote && !!local?.length && <Text style={styles.hint}>
      以前この端末に保存したタグがあります。「タグを保存」で選択中のタグをサーバーに移します。
    </Text>}
    {!saved && (error ? <Pressable accessibilityRole="button" style={styles.button}
      onPress={() => setAttempt(value => value + 1)}><Text style={styles.action}>タグを再読み込み</Text>
    </Pressable> : <Text style={styles.hint}>読み込み中…</Text>)}
    {saved && !draft && <>
      {!saved.length && <Text style={styles.hint}>{suggestions.length
        ? '候補が' + suggestions.length + '件あります。「タグを編集」で確認できます。'
        : 'この会話のタグは未設定です。'}</Text>}
      {saved.map(name => <View style={styles.row} key={name}>
        <Text style={styles.name}>{name}{remote && !confirmed.includes(name) ? '（端末のみ）' : ''}</Text>
        {!!card.serverCardId && (cardTags.includes(name)
          ? <Text style={styles.hint}>名刺に追加済み</Text>
          : <Pressable accessibilityRole="button" accessibilityLabel={name + 'を名刺にも追加'}
            disabled={saving} style={styles.button} onPress={() => submit(name)}>
            <Text style={styles.action}>名刺にも追加</Text>
          </Pressable>)}
      </View>)}
      {!!saved.length && !!card.serverCardId && saved.some(name => !cardTags.includes(name)) && <Text style={styles.hint}>
        「名刺にも追加」を押すと、サーバーでこの名刺の全会話に共通のタグになります。
      </Text>}
    </>}
    {draft && <>
      {remote?.some(tag => !baseline.current.some(old => old.id === tag.id) && !attempted.current.has(tag.name)) &&
        <Text style={styles.hint}>編集中に追加されたタグは残ります。外す場合は保存後にもう一度編集してください。</Text>}
      <Text style={styles.hint}>候補をタップして選択・解除します。チェックしたタグだけを保存します。</Text>
      {!!suggestions.length && choices(suggestions)}
      {!!cardOptions.length && <>
        <Text style={styles.hint}>この名刺のタグ（全会話共通）</Text>
        {choices(cardOptions)}
      </>}
      {!suggestions.length && !cardOptions.length && <Text style={styles.hint}>候補がありません。手入力で追加できます。</Text>}
      {!!custom.length && choices(custom)}
      <View style={styles.row}>
        <TextInput accessibilityLabel="課題タグ名" placeholder="例　二重入力" placeholderTextColor="#4f655a"
          style={styles.input} value={input} editable={!saving} autoCapitalize="none"
          onChangeText={value => { setInput(value); setError(''); }} onSubmitEditing={add} />
        <Pressable accessibilityRole="button" disabled={saving} style={styles.button} onPress={add}>
          <Text style={styles.action}>追加</Text>
        </Pressable>
      </View>
      {!!cardTags.length && <Text style={styles.hint}>会話から外しても名刺の共通タグは残ります。</Text>}
      <View style={styles.wrap}>
        <Pressable accessibilityRole="button" disabled={saving} style={styles.button} onPress={cancelEdit}>
          <Text style={styles.action}>{needsRefresh ? '最新のタグを読み直す' : '編集をやめる'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={saving} style={[styles.chip, styles.active]} onPress={() => submit()}>
          <Text style={styles.white}>タグを保存</Text>
        </Pressable>
      </View>
    </>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.hint}>{notice}</Text>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 8, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  heading: { fontSize: 18, color: '#172f28', fontWeight: '600' },
  name: { flex: 1, fontSize: 17, color: '#172f28' },
  hint: { fontSize: 15, lineHeight: 22, color: '#4f655a' },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  chip: { minHeight: 44, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 14,
    paddingVertical: 8, borderRadius: 22, borderWidth: 1, borderColor: '#205c4a' },
  active: { backgroundColor: '#205c4a' },
  action: { color: '#205c4a', fontSize: 16, fontWeight: '600' },
  white: { color: '#fff', fontSize: 16, fontWeight: '600' },
  input: { flex: 1, minHeight: 48, paddingHorizontal: 12, fontSize: 17, color: '#172f28',
    backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#85988a' },
  error: { color: '#96342b', fontSize: 15 },
});
