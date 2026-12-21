import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { conversationDate } from './conversations';
import { Recordings } from './Recordings';
import { ApiError, Unauthorized, type Session } from './session';
import { Action, s } from './SharingEditor';
import { changeTeam, getShared, getTeam, listShared, pageSize, SharingChanged,
  type SharedConversation, type Team, type TeamAction } from './team';

type Props = { session: Session; expired: () => void; close: () => void };
type Page = 'list' | 'members' | number;

function actionMessage(action: TeamAction, team: Team, email: string) {
  switch (action.kind) {
    case 'add': return action.email + ' を「' + team.name + '」に追加します。すでに共有された会話や共有録音も閲覧できるようになります。';
    case 'remove': return (action.member.email === email ? 'チームから退出します。' : action.member.email + ' をチームから外します。') +
      '退出した人の共有はすべて「自分のみ」に戻ります。';
    case 'delete': return '「' + team.name + '」を解散します。全員の共有が解除されます。各自の会話や録音は残ります。';
    case 'create': return '';
  }
}

function Members({ team, email, submit, busy }: {
  team: Team; email: string; submit: (action: TeamAction) => void; busy: boolean;
}) {
  const [input, setInput] = useState('');
  const [pending, setPending] = useState<TeamAction>();
  const admin = team.my_role === 'admin';
  const address = input.trim().toLowerCase();
  const joined = team.members.some(m => m.email === address);
  if (pending) return <View style={s.panel}>
    <Text style={s.title}>メンバー変更の確認</Text>
    <Text style={s.body}>{actionMessage(pending, team, email)}</Text>
    <Action label={busy ? '処理中…' : pending.kind === 'add' ? '追加を確定' :
      pending.kind === 'delete' ? '解散を確定' : admin ? 'メンバーを外す' : '退出を確定'}
      primary={pending.kind === 'add'} danger={pending.kind !== 'add'} disabled={busy} onPress={() => submit(pending)} />
    <Action label="キャンセル" disabled={busy} onPress={() => setPending(undefined)} />
  </View>;
  return <>
    {admin && <View style={s.panel}>
      <Text style={s.title}>メンバーを追加</Text>
      <Text style={s.hint}>登録済みのメールアドレスを入力してください。追加するとすぐに共有が始まります。</Text>
      <TextInput accessibilityLabel="追加するメールアドレス" keyboardType="email-address" autoCapitalize="none"
        autoCorrect={false} style={styles.input} value={input} onChangeText={setInput} placeholder="name@example.com"
        placeholderTextColor="#50665a" />
      {joined && <Text style={s.hint}>すでに参加しています。</Text>}
      <Action label="追加する相手を確認" primary disabled={joined || !address || busy}
        onPress={() => setPending({ kind: 'add', email: address })} />
    </View>}
    <View style={s.panel}>
      <Text style={s.title}>メンバー {team.members.length}人</Text>
      {team.members.map(member => {
        const me = member.email === email;
        return <View key={member.user_id} style={styles.member}>
          <View style={{ flex: 1 }}>
            <Text style={s.hint}>{member.role === 'admin' ? '管理者' : 'メンバー'}{me && '（自分）'}</Text>
            <Text style={s.body}>{member.email}</Text>
          </View>
          {member.role !== 'admin' && (admin || me) && <Action label={me ? '退出' : '外す'} danger
            onPress={() => setPending({ kind: 'remove', member })} />}
        </View>;
      })}
    </View>
    {admin && <Action label="チームを解散" danger onPress={() => setPending({ kind: 'delete' })} />}
  </>;
}

function Detail({ item, session, expired }: Pick<Props, 'session' | 'expired'> & { item: SharedConversation }) {
  const participants = item.participants.map(p => [p.name, p.company, p.department, p.job_title].filter(Boolean).join('　'));
  return <>
    <View style={s.panel}>
      <Text style={s.hint}>会話 #{item.id}　{conversationDate(item.met_at)}</Text>
      <Text style={s.title}>{item.event_name || '共有された会話'}</Text>
      <Text style={s.body}>共有者　{item.owner.email}</Text>
      <Text style={s.title}>参加者</Text>
      <Text style={s.body}>{participants.join('\n') || '参加者なし'}</Text>
      <Text style={s.title}>要約</Text>
      <Text style={s.body}>{item.summary || '要約はありません。'}</Text>
      {!!item.note && <><Text style={s.title}>会話のメモ</Text><Text style={s.body}>{item.note}</Text></>}
      {!!item.pain_points.length && <Text style={s.body}>課題　{item.pain_points.join('、')}</Text>}
      {!!item.tags.length && <Text style={s.body}>タグ　{item.tags.map(tag => tag.name).join('、')}</Text>}
    </View>
    <View style={s.panel}>
      <Text style={s.title}>録音・文字起こし</Text>
      {item.recording_shared ? <>
        <Recordings session={session} expired={expired} teamAudioId={item.audio_url ? item.id : undefined}
          recordings={item.recordings} />
        <Text style={s.title}>文字起こし原文</Text>
        <Text style={s.body}>{item.transcript || '文字起こしはありません。'}</Text>
      </> : <Text style={s.hint}>録音・文字起こしは共有されていません。</Text>}
    </View>
  </>;
}

function explain(reason: unknown, action?: TeamAction) {
  if (reason instanceof SharingChanged) return 'メンバーが変わりました。更新してからやり直してください。';
  if (reason instanceof ApiError) {
    if (reason.status === 403) return 'この操作を行う権限がありません。';
    if (reason.status === 404) return action?.kind === 'add' ? '登録済みのメールアドレスと所属を確認してください。'
      : '共有の解除や所属の変更により表示できません。最新の状態に更新してください。';
    if (reason.status === 409) return action?.kind === 'add' ? 'このユーザーは別のチームに所属しています。'
      : 'チームの所属を確認してください。';
    if (reason.status === 422) return '入力内容を確認してください。';
  }
  return action ? '変更結果を確認できません。更新して現在の状態を確認してください。'
    : '社内共有を読み込めません。接続を確認して更新してください。';
}

export function TeamScreen({ session, expired, close }: Props) {
  const [page, setPage] = useState<Page>('list');
  const [offset, setOffset] = useState(0);
  const [team, setTeam] = useState<Team | null>();
  const [rows, setRows] = useState<SharedConversation[]>();
  const [item, setItem] = useState<SharedConversation>();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [active, setActive] = useState(true);
  const write = useRef<AbortController | null>(null);
  const refresh = () => setRevision(value => value + 1);
  const detail = typeof page === 'number';

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => { listener.remove(); write.current?.abort(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setError('');
    setTeam(undefined);
    setRows(undefined);
    setItem(undefined);
    async function load() {
      try {
        const current = await getTeam(session, signal);
        if (signal.aborted) return;
        const shared = current && page === 'list' ? await listShared(session, offset, signal) : undefined;
        const conversation = current && typeof page === 'number' ? await getShared(session, page, signal) : undefined;
        if (signal.aborted) return;
        setTeam(current);
        setRows(shared);
        setItem(conversation);
        // 閲覧中の共有解除・退出にも追従し、録音の再生と表示を止める。
        if (current) timer = setTimeout(load, 15000);
      } catch (reason) {
        if (signal.aborted) return;
        setTeam(undefined);
        setRows(undefined);
        setItem(undefined);
        if (reason instanceof Unauthorized) expired();
        else setError(explain(reason));
      }
    }
    if (active) void load();
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [session, expired, page, offset, revision, active]);

  function navigate(next: Page, start = offset) {
    setError(''); setNotice(''); setTeam(undefined); setRows(undefined); setItem(undefined);
    setOffset(start); setPage(next); refresh();
  }

  async function submit(action: TeamAction) {
    if (write.current || team === undefined) return;
    const request = new AbortController();
    write.current = request;
    setBusy(true); setError(''); setNotice('');
    try {
      await changeTeam(session, team, action, request.signal);
      if (request.signal.aborted) return;
      const left = action.kind === 'delete' || (action.kind === 'remove' && action.member.email === session.email);
      navigate(left ? 'list' : 'members', 0);
      setName('');
      setNotice(action.kind === 'create' ? 'チームを作成しました。' : action.kind === 'add' ? 'メンバーを追加しました。' :
        action.kind === 'delete' ? 'チームを解散しました。' : left ? 'チームを退出しました。' : 'メンバーを外しました。');
    } catch (reason) {
      if (request.signal.aborted) return;
      if (reason instanceof Unauthorized) return expired();
      setNotice(explain(reason, action));
      refresh();
    } finally {
      write.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return <>
    <View style={styles.header}>
      <Action label="戻る" disabled={busy} onPress={() => page === 'list' ? close() : navigate('list')} />
      <Text accessibilityRole="header" style={styles.heading}>{detail ? '共有の詳細' : '社内共有'}</Text>
      <Action label="更新" disabled={busy} onPress={() => navigate(page)} />
    </View>
    <ScrollView key={page + '/' + offset} contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {!!notice && <Text accessibilityLiveRegion="polite" style={s.body}>{notice}</Text>}
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      {active && !error && (team === undefined ? <Text style={s.hint}>チームを確認中…</Text> :
        !team ? <View style={s.panel}>
          <Text style={s.title}>チームに所属していません</Text>
          <Text style={s.body}>チームを作るか、管理者に登録済みのメールアドレスを伝えてください。追加後は「更新」を押します。</Text>
          <Text style={s.hint}>参加できるチームは1つです。作成者が管理者になります。メールアドレスはメンバーに表示されます。</Text>
          <TextInput accessibilityLabel="チーム名" placeholder="チーム名" placeholderTextColor="#50665a"
            style={styles.input} maxLength={100} value={name} editable={!busy} onChangeText={setName} />
          <Action label="チームを作成" primary disabled={busy || !name.trim()} onPress={() => submit({ kind: 'create', name })} />
        </View> : <>
          <View style={styles.team}>
            <Text style={s.title}>{team.name}</Text>
            <Text style={s.hint}>{team.my_role === 'admin' ? '管理者' : 'メンバー'}　{team.members.length}人</Text>
            {!detail && <View style={s.row}>
              <Action label="共有された会話" selected={page === 'list'} disabled={busy} onPress={() => navigate('list', 0)} />
              <Action label="メンバー" selected={page === 'members'} disabled={busy} onPress={() => navigate('members', 0)} />
            </View>}
          </View>
          {page === 'members' && <Members key={[revision, team.id, ...team.members.map(m => m.user_id)].join('/')}
            team={team} email={session.email} submit={submit} busy={busy} />}
          {detail && item && <Detail key={item.id} item={item} session={session} expired={expired} />}
          {page === 'list' && rows && <>
            <Text style={s.hint}>閲覧専用です。共有範囲は名刺の詳細または「未割当」の会話から変更できます。</Text>
            {!rows.length && <Text style={s.body}>{offset ? 'これ以上会話はありません。' : 'まだ共有された会話はありません。'}</Text>}
            {rows.map(row => <Pressable key={row.id} accessibilityRole="button" style={s.panel} onPress={() => navigate(row.id)}>
              <Text style={s.hint}>{conversationDate(row.met_at)}　#{row.id}</Text>
              <Text style={s.title}>{row.event_name || row.participants.map(p => p.name).join('、') || '参加者なしの会話'}</Text>
              <Text style={s.hint}>{row.owner.email}</Text>
              <Text numberOfLines={2} style={s.body}>{row.summary || row.note || '内容を見る'}</Text>
              <Text style={s.label}>{row.recording_shared ? '録音・文字起こしも共有' : '会話のみ共有'}　›</Text>
            </Pressable>)}
            <View style={s.row}>
              {offset > 0 && <Action label="前のページ" onPress={() => navigate('list', offset - pageSize)} />}
              {rows.length === pageSize && <Action label="次のページ" onPress={() => navigate('list', offset + pageSize)} />}
            </View>
          </>}
        </>)}
    </ScrollView>
  </>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  heading: { flex: 1, fontSize: 23, fontWeight: '700', color: '#172f28' },
  content: { gap: 14, paddingBottom: 32 },
  team: { gap: 8, paddingVertical: 10 },
  member: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 6 },
  input: { borderColor: '#87988c', color: '#172f28', borderWidth: 1, borderRadius: 9, padding: 12, fontSize: 17 },
});
