import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { ApiError, Unauthorized, type Session } from './session';
import { getSharing, getTeam, privateSharing, sameSharing, saveSharing, SharingChanged,
  type Sharing, type Team } from './team';

export function Action({ label, onPress, disabled, primary, danger, selected }: {
  label: string; onPress: () => void; disabled?: boolean; primary?: boolean; danger?: boolean; selected?: boolean;
}) {
  return <Pressable accessibilityRole={selected === undefined ? 'button' : 'radio'}
    accessibilityState={{ checked: selected, disabled }} disabled={disabled}
    onPress={onPress} style={[s.action, (primary || selected) && s.primary, disabled && s.disabled]}>
    <Text style={[s.label, (primary || selected) && s.light, danger && s.error]}>{label}</Text>
  </Pressable>;
}

type Props = {
  session: Session; expired: () => void; conversation: number; saving: boolean; setSaving: (busy: boolean) => void;
};

function describe(value: Sharing) {
  if (value.share_scope === 'private') return '自分のみ（録音・文字起こしも非公開）';
  return value.recording_share_scope === 'team' ? '社内チーム（録音・文字起こしを含む）' : '社内チーム（録音・文字起こしは非公開）';
}

export function SharingEditor(props: Props) {
  return <Editor key={props.session.accountKey + '/' + props.conversation} {...props} />;
}

function Editor({ session, expired, conversation, saving, setSaving }: Props) {
  const [current, setCurrent] = useState<Sharing>();
  const [draft, setDraft] = useState<Sharing>();
  const [team, setTeam] = useState<Team | null>();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const writing = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const editing = !!draft;
  const reload = () => setRevision(n => n + 1);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active' && !writing.current) { setDraft(undefined); setNotice(''); reload(); }
    });
    return () => listener.remove();
  }, []);

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    const { signal } = request;
    setError('');
    setConfirm(false);
    setTeam(undefined);
    if (!editing) setCurrent(undefined);
    Promise.all([getSharing(session, conversation, signal), editing ? getTeam(session, signal) : undefined])
      .then(([scope, members]) => {
        if (signal.aborted) return;
        setCurrent(scope);
        if (editing) { setDraft(scope); setTeam(members); }
      }).catch(reason => {
        if (signal.aborted) return;
        if (reason instanceof Unauthorized) return expired();
        setError('共有範囲を確認できませんでした。接続と会話の保存状態を確認してください。');
      });
    return () => request.abort();
  }, [session, conversation, expired, revision, editing]);

  async function save() {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted || !current || !draft || !confirm || writing.current || saving) return;
    writing.current = true;
    setSaving(true);
    try {
      const saved = await saveSharing(session, conversation, current, draft, team ?? null, signal);
      if (signal.aborted) return;
      setCurrent(saved);
      setNotice('共有範囲を保存しました。');
      setDraft(undefined);
    } catch (reason) {
      if (signal.aborted) return;
      if (reason instanceof Unauthorized) return expired();
      setNotice(reason instanceof SharingChanged || (reason instanceof ApiError && reason.status === 409)
        ? '共有範囲またはチームが変わりました。最新の設定で選び直してください。'
        : '保存を確認できませんでした。現在の共有範囲を確認してください。');
      setDraft(undefined);
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  if (current && !draft && !error) return <View style={s.scope}>
    <View style={s.row}>
      <Text style={s.scopeLabel}>{describe(current)}</Text>
      <Pressable accessibilityRole="button" disabled={saving} style={[s.action, s.change, saving && s.disabled]}
        onPress={() => { setDraft(current); setNotice(''); }}>
        <Text style={s.label}>共有範囲を変更</Text>
      </Pressable>
    </View>
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.body}>{notice}</Text>}
  </View>;
  return <View style={s.panel}>
    <Text style={s.title}>共有範囲</Text>
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.body}>{notice}</Text>}
    {error ? <>
      <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      <Action label="共有範囲を再読み込み" onPress={reload} />
    </> : !current || !draft || (editing && team === undefined) ? <Text style={s.hint}>共有範囲を確認中…</Text>
    : <>
      {team ? <Text style={s.hint}>所属チーム　{team.name}（{team.members.length}人）</Text> :
        <Text style={s.hint}>名刺一覧の「社内共有」でチームを作成するか、管理者にメンバー追加を依頼してください。</Text>}
      {confirm ? <>
        <Text style={s.title}>会話 #{conversation} の変更内容</Text>
        <Text style={s.body}>{describe(draft)}</Text>
        {draft.share_scope === 'team' && team ? <>
          <Text style={s.body}>共有相手　{team.members.filter(m => m.email !== session.email).map(m => m.email).join('、') || '現在は自分だけ'}</Text>
          <Text style={s.hint}>今後加わるメンバーも閲覧できます。後から追加・更新される内容にもこの設定が適用されます。</Text>
          {draft.recording_share_scope === 'team' && <Text style={s.error}>すべての録音と文字起こし原文も共有します。</Text>}
        </> : <Text style={s.body}>チームからこの会話と録音を閲覧できなくなります。</Text>}
        <Action label={writing.current ? '保存中…' : '共有範囲を保存'} primary disabled={saving} onPress={save} />
        <Action label="選び直す" disabled={saving} onPress={() => setConfirm(false)} />
      </> : <>
        <Text style={s.title}>会話</Text>
        <Text style={s.hint}>共有すると、日時・イベント・要約・会話のメモ・課題・タグ・参加者の氏名や勤務先・共有者のメールアドレスをチーム全員が閲覧できます。</Text>
        <View style={s.row}>
          <Action label="自分のみ" selected={draft.share_scope === 'private'} onPress={() => setDraft(privateSharing)} />
          <Action label="社内チーム" selected={draft.share_scope === 'team'} disabled={!team}
            onPress={() => setDraft({ ...draft, share_scope: 'team' })} />
        </View>
        <Text style={s.title}>録音・文字起こし</Text>
        <View style={s.row}>
          <Action label="共有しない" selected={draft.recording_share_scope === 'private'}
            onPress={() => setDraft({ ...draft, recording_share_scope: 'private' })} />
          <Action label="録音も共有する" selected={draft.recording_share_scope === 'team'}
            disabled={!team || draft.share_scope === 'private'}
            onPress={() => setDraft({ share_scope: 'team', recording_share_scope: 'team' })} />
        </View>
        <Action primary label="変更内容を確認" disabled={saving || sameSharing(current, draft)} onPress={() => setConfirm(true)} />
      </>}
    </>}
    {editing && <Action label="変更をやめる" disabled={saving} onPress={() => setDraft(undefined)} />}
  </View>;
}

export const s = StyleSheet.create({
  scope: { gap: 8, paddingBottom: 12, borderBottomWidth: 1, borderColor: '#dfe8e3' },
  scopeLabel: { flexGrow: 1, flexBasis: 130, fontSize: 14, lineHeight: 21, color: '#455e52' },
  change: { borderRadius: 12, backgroundColor: '#e7f3ed' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  title: { color: '#172f28', fontSize: 18, fontWeight: '700' },
  body: { color: '#172f28', fontSize: 16, lineHeight: 24 },
  hint: { color: '#455e52', fontSize: 15, lineHeight: 22 },
  panel: { padding: 14, borderRadius: 14, gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: '#b7c8be' },
  action: { minHeight: 44, paddingVertical: 9, paddingHorizontal: 14, borderRadius: 22,
    backgroundColor: '#e2e8df', justifyContent: 'center', alignItems: 'center' },
  primary: { backgroundColor: '#205c4a' },
  disabled: { opacity: 0.48 },
  label: { color: '#205c4a', fontSize: 16, fontWeight: '600' },
  light: { color: '#fff' },
  error: { color: '#942e23', fontSize: 16, lineHeight: 24 },
});
