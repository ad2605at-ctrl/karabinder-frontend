import { useEffect, useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { participantLabel, ParticipantPicker, serverOptions } from './ParticipantPicker';
import { DeleteConfirmation } from './ServerCardDeletion';
import type { Person } from './people';
import type { ContactCard } from './sampleCards';
import { addServerConversation, ApiError, loadCardHistory, readParticipants, saveServerEdit, Unauthorized,
  updateCardIndustry, updateServerParticipants, type CardHistory, type Session, type SharedRegistration } from './session';
import { ConversationForm } from './ConversationForm';
import { ConversationDetails } from './ConversationDetails';
import { MailDraftScreen } from './MailDraftScreen';
import { PersonLinkScreen, type PersonActions } from './PersonLinkScreen';
import { ConversationTags } from './ConversationTags';
import { ConversationActions, actionCardKey, type ActionManager } from './NextActions';
import { conversationDate, newestFirst, type Conversation, type NewConversation } from './conversations';
import { normalizeIndustry, type CardInfo, type Edit } from './cardInfo';
import { DetailEditor } from './DetailEditor';
import { IndustryChoices } from './IndustryChoices';
import { AiProgress } from './AiProgress';
import { colors, Icon, ScreenTabs } from './Design';
import { SharingEditor } from './SharingEditor';
import type { Result } from './processing';

type AccountProps = { session: Session; expired: () => void };

function IndustryEditor({ value, save, setSaving, saving, expired }: {
  value: string; save: (industry: string) => Promise<void>; expired: () => void;
  saving: boolean; setSaving: (saving: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  async function submit() {
    if (saving || draft === null) return;
    setSaving(true);
    setFailed(false);
    try {
      await save(normalizeIndustry(draft));
      setDraft(null);
    } catch (error) {
      if (error instanceof Unauthorized) expired();
      else setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <View style={styles.industry}>
      <View style={styles.industryRow}>
        <Text style={styles.secondary}>業界</Text>
        <Text style={[styles.body, { flex: 1 }]}>{value || '未設定'}</Text>
        {draft === null && (
          <Pressable accessibilityRole="button" style={styles.change} onPress={() => setDraft(value)}>
            <Text style={styles.backLabel}>業界を変更</Text>
          </Pressable>
        )}
      </View>
      {draft !== null && <>
        <IndustryChoices value={draft} onChange={setDraft} disabled={saving} />
        {failed && <Text accessibilityRole="alert" style={styles.error}>
          業界を保存できませんでした。もう一度「業界を保存」を押してください。
        </Text>}
        <View style={styles.industryRow}>
          <Pressable accessibilityRole="button" disabled={saving} style={styles.back}
            onPress={() => { setDraft(null); setFailed(false); }}>
            <Text style={styles.backLabel}>キャンセル</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={saving} style={[styles.back, styles.save]} onPress={submit}>
            <Text style={styles.saveLabel}>{saving ? '保存中…' : '業界を保存'}</Text>
          </Pressable>
        </View>
      </>}
    </View>
  );
}

function useServerHistory(session: Session, id: number | undefined, expired: () => void) {
  const [loaded, setLoaded] = useState<{ id: number; detail: CardHistory }>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setLoaded(undefined);
    setFailed(false);
    if (!id) return;
    const controller = new AbortController();
    loadCardHistory(session, id, controller.signal).then(result => {
      if (!controller.signal.aborted) setLoaded({ id, detail: result });
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof Unauthorized) expired();
      else setFailed(true);
    });
    return () => controller.abort();
  }, [session, id, expired, attempt]);
  return {
    detail: loaded && loaded.id === id ? loaded.detail : undefined,
    setDetail: (detail: CardHistory) => { if (id) setLoaded({ id, detail }); },
    reflectClassification: ({ autoTags, tags, industry }: CardHistory) => setLoaded(current => {
      if (!current || current.id !== id) return current;
      return { ...current, detail: { ...current.detail, autoTags, tags, industry } };
    }),
    reflectResult: (value: Result) => setLoaded(current => {
      if (!current || current.id !== id) return current;
      const conversations = current.detail.conversations.map(item => item.id === value.id ?
        { ...item, summary: value.summary, transcript: value.transcript, pain_points: value.pain_points,
          tags: value.tags ?? item.tags } : item);
      return { ...current, detail: { ...current.detail, conversations } };
    }),
    failed, retry: () => setAttempt(value => value + 1),
  };
}

type DetailTab = 'history' | 'profile' | 'photo';

// 編集途中の値や処理状況の自動更新をタブ切替で失わないようにする。
function TabPanel({ active, children }: { active: boolean; children: React.ReactNode }) {
  return <View style={active ? styles.summary : styles.hidden} accessibilityElementsHidden={!active}
    importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}>{children}</View>;
}

function ConversationHistory({ items, selected, select, add, saving, children }: {
  children: React.ReactNode;
  items: Conversation[]; selected?: Conversation; select: (id: number) => void; add: () => void; saving: boolean;
}) {
  return <>
    <View style={styles.industryRow}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>会話履歴</Text>
      <Pressable accessibilityRole="button" disabled={saving} onPress={add} style={styles.change}>
        <Text style={styles.backLabel}>＋ 会話を追加</Text>
      </Pressable>
    </View>
    {selected ?
      <View style={styles.current}>
        <Text style={styles.secondary}>{conversationDate(selected.met_at)}　{selected.event_name}</Text>
        <Text accessibilityRole="header" style={styles.sectionTitle}>会話の要約</Text>
        <Text selectable style={styles.body}>{selected.summary?.trim() || '要約はまだ生成されていません。'}</Text>
      </View>
      : <Text style={styles.secondary}>まだ会話がありません。</Text>}
    {children}
    {selected && items.length > 1 && items.map(item => {
        const active = item.id === selected.id;
        return (
          <Pressable key={item.id} accessibilityRole="button" disabled={saving}
            accessibilityState={{ selected: active }} style={styles.sectionButton} onPress={() => select(item.id)}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.body}>{conversationDate(item.met_at)}</Text>
              <Text numberOfLines={1} style={styles.secondary}>{item.event_name || item.summary || '会話'}</Text>
            </View>
            <Text style={styles.backLabel}>{active ? '表示中' : '表示する'}</Text>
          </Pressable>
        );
      })}
  </>;
}

export function CardDetailScreen({ card: personCard, onBack, session, expired, saveLocalIndustry,
  saveLocalEdit, reflectServerInfo, addLocalConversation, reflectHistory, reflectTags, reflectParticipants,
  initialCardId, initialMeetingId, personActions, onUpdateParticipants, onDelete, onServerDeleted, reload,
  actionManager, fromPending }: AccountProps & {
  actionManager?: ActionManager; fromPending: boolean;
  personActions: PersonActions;
  onUpdateParticipants: (id: string, ids: string[]) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onServerDeleted: (card: ContactCard) => Promise<void>;
  reload: (message: string) => void;
  initialCardId?: ContactCard['id']; initialMeetingId?: number;
  addLocalConversation: (id: string, value: NewConversation) => Promise<number>;
  reflectHistory: (id: number, detail: CardHistory) => void;
  reflectParticipants: (before: number[], updated: Conversation) => void;
  reflectTags: (key: string, id: number, names: string[]) => void;
  card: ContactCard; onBack: () => void;
  saveLocalIndustry: (id: string, industry: string) => Promise<void>;
  saveLocalEdit: (id: string, edit: Edit) => Promise<void>;
  reflectServerInfo: (id: number, info: CardInfo) => void;
}) {
  const [selectedId, setSelectedId] = useState(initialCardId);
  const selected = personCard.history?.find(item => item.id === selectedId) ?? personCard.history?.[0] ?? personCard;
  const history = useServerHistory(session, selected.serverCardId, expired);
  useEffect(() => {
    if (selected.serverCardId && history.detail) reflectHistory(selected.serverCardId, history.detail);
  }, [selected.serverCardId, history.detail, reflectHistory]);
  const info = history.detail?.info;
  const card = info ? { ...selected, ...info, jobTitle: info.job_title } : selected;
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<'detail' | 'edit' | 'add' | 'mail' | 'person' | 'delete'>('detail');
  const [ocr, setOcr] = useState<CardInfo>();
  const [notice, setNotice] = useState('');
  const [meetingId, setMeetingId] = useState(initialMeetingId);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [editing, setEditing] = useState(false);
  const [baseline, setBaseline] = useState<number[]>();
  const [stale, setStale] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const [deleteError, setDeleteError] = useState('');
  const people = personActions.people;
  const options = serverOptions(people);
  const record = card.record;
  const ownsCard = record && !card.shared && !record.serverCardId;
  const canDeleteServer = !!card.serverCardId && !card.shared && !card.isDraft && !card.isSample && !!history.detail;
  const owner = record && !record.conversationOnly
    ? people.find(person => person.id === card.ownerId) : undefined;
  const nameFor = (person: Person) => {
    const name = person.cards.find(item => item.name)?.name || '氏名未登録';
    const company = person.cards[0].company;
    const namesake = people.some(other => other !== person && other.cards[0].name === name);
    return namesake && company ? name + '（' + company + '）' : name;
  };
  const guests = (card.participantIds ?? []).map(id => {
    const guest = people.find(person => person.id === id);
    return guest ? nameFor(guest) : '未取得の参加者';
  });
  const names = owner ? [nameFor(owner), ...guests] : guests;
  function confirmDelete() {
    if (!ownsCard || lock.current) return;
    const shared = !!record.participantIds?.length;
    const impact = shared
      ? '名刺情報・写真と追加の面談を削除します。他の参加者の会話履歴にはメモと録音が残ります。'
      : 'この登録の名刺情報・写真・メモ・録音と追加の面談を削除します。';
    const lastCard = people.find(person => person.id === personCard.id)?.cards.length === 1;
    const losesConversation = lastCard && personCard.history?.some(item => item.shared &&
      !people.some(person => person.id !== personCard.id && (item.participantIds?.includes(person.id)
        || person.id === item.ownerId)));
    const message = [card.name, card.company, card.lastMetOn, impact, '削除される会話のアクションも削除されます。',
      losesConversation && 'この人だけが参照できる過去の共有会話も削除されます。', '元に戻せません。'];
    Alert.alert('この名刺を削除しますか？', message.filter(Boolean).join('\n'), [
      { text: 'キャンセル', style: 'cancel' },
      { text: '削除する', style: 'destructive', onPress: async () => {
        if (lock.current) return;
        lock.current = true;
        setSaving(true);
        setDeleteError('');
        try { await onDelete(record.id); }
        catch { setDeleteError('名刺を削除できませんでした。もう一度お試しください。'); }
        finally { lock.current = false; setSaving(false); }
      } },
    ]);
  }
  async function saveParticipants() {
    if (lock.current || !record) return;
    if (ids.some(id => !people.some(person => person.id === id))) {
      setError('取得できない参加者がいます。選び直すか、キャンセルして一覧を確認してください。');
      return;
    }
    if (!owner && !ids.length) {
      setError('参加者を1人以上選んでください。');
      return;
    }
    lock.current = true; setSaving(true); setError('');
    try {
      await onUpdateParticipants(record.id, ids);
      if (card.shared && !ids.includes(String(personCard.id)) && owner?.id !== personCard.id) {
        setSelectedId(undefined); setMeetingId(undefined);
        setTab('history');
        setPhotoFailed(false);
      }
      setEditing(false);
      setNotice('参加者を保存しました');
    } catch { setError('参加者を保存できませんでした。もう一度お試しください。'); }
    finally { lock.current = false; setSaving(false); }
  }
  const [tab, setTab] = useState<DetailTab>('history');
  const [photoFailed, setPhotoFailed] = useState(false);
  const items = [...(history.detail?.conversations ?? card.conversations ?? [])];
  // ID 0 は端末の登録時の記録。従来のメモ・録音・要約を追加分と区別する。
  const synced = record?.sync?.complete;
  if ((!synced && (card.summary || card.note || card.audioClips?.length || card.participantIds?.length)) ||
      (!record?.sync?.meetings.some(task => task.localId === 0 && task.serverId) &&
       actionManager?.items.some(item => item.cardKey === actionCardKey(card, 0) && item.meetingId === 0))) {
    const original = new Date(card.capturedAt ?? card.lastMetOn + 'T00:00:00');
    original.setSeconds(0, 0);
    items.push({ id: 0, met_at: original.toISOString(),
      event_name: '登録時の記録', summary: card.summary });
    items.sort(newestFirst);
  }
  const requested = items.find(item => item.id === meetingId);
  const missing = meetingId !== undefined && !requested && (fromPending || !!history.detail);
  const meeting = requested ?? (missing ? undefined : items[0]);
  const serverIds = card.serverCardId && meeting?.id ? meeting.participant_card_ids : undefined;
  function participantFailure(reason: unknown) {
    if (reason instanceof Unauthorized) return expired();
    if (reason instanceof ApiError && reason.status === 409) {
      setStale('参加者が変更されました。会話を読み直して選び直してください。');
    } else if (reason instanceof ApiError && reason.status === 404) {
      setStale('会話または名刺が見つかりません。会話を読み直してください。');
    } else setStale('参加者の状態を確認できませんでした。接続を確認して会話を読み直してください。');
  }
  function closeEditor() {
    setEditing(false); setBaseline(undefined); setStale(''); setError('');
  }
  async function editServerParticipants() {
    if (lock.current || !meeting || !card.serverCardId) return;
    lock.current = true; setSaving(true); setNotice(''); setEditing(true);
    try {
      const current = await readParticipants(session, meeting.id);
      if (!current.includes(card.serverCardId)) throw new ApiError(409);
      setBaseline(current);
      setIds(current.map(String));
    } catch (reason) { participantFailure(reason); }
    finally { lock.current = false; setSaving(false); }
  }
  async function saveServerParticipants() {
    const detail = history.detail;
    if (lock.current || stale || !baseline || !meeting || !card.serverCardId || !detail) return;
    if (!ids.length) { setError('参加者を1人以上選んでください。'); return; }
    lock.current = true; setSaving(true); setError('');
    try {
      const saved = await updateServerParticipants(session, meeting.id, baseline, ids.map(Number).sort((a, b) => a - b));
      const retained = saved.participant_card_ids.includes(card.serverCardId);
      const conversations = detail.conversations.filter(item => item.id !== saved.id);
      if (retained) conversations.push(saved);
      history.setDetail({ ...detail, conversations: conversations.sort(newestFirst) });
      reflectParticipants(baseline, saved);
      setMeetingId(retained ? saved.id : undefined);
      setNotice(retained ? '参加者をサーバーに保存しました' : 'この名刺を参加者から外しました。会話は他の参加者に残ります。');
      closeEditor();
    } catch (reason) { participantFailure(reason); }
    finally { lock.current = false; setSaving(false); }
  }
  const nextActions = meeting && !card.isSample && (actionManager
    ? <ConversationActions manager={actionManager} key={'actions:' + actionCardKey(card, meeting.id) + ':' + meeting.id}
        card={card} meetingId={meeting.id} saving={saving} setSaving={setSaving} />
    : <Text style={styles.secondary}>アクションは一覧を読み直してから確認してください。</Text>);
  const details = <ConversationDetails key={card.id + ':' + (meeting?.id ?? 'none')}
    active={tab === 'history'} openMail={() => setMode('mail')} saving={saving}
    session={session} expired={expired} card={card} meeting={meeting} notes={history.detail?.notes} />;
  const conversations = <ConversationHistory items={items} selected={meeting} saving={saving}
    add={() => { setNotice(''); setMode('add'); }}
    select={id => { setMeetingId(id); setNotice(''); scroll.current?.scrollTo({ y: 0 }); }}>
    {missing && <Text accessibilityRole="alert" style={styles.error}>元の会話を確認できませんでした。</Text>}
    {!!card.serverCardId && !!meeting?.id && !card.shared && !card.isSample &&
      <SharingEditor session={session} expired={expired} conversation={meeting.id} saving={saving} setSaving={setSaving} />}
    {!!card.serverCardId && !!meeting?.id && !!(meeting.recording_count || meeting.recordings?.length || meeting.audio_url) &&
      <AiProgress session={session} expired={expired} disabled={saving} showResult={false} onResult={history.reflectResult}
        onClassified={history.reflectClassification}
        target={{ kind: 'conversation', id: meeting.id, cardId: card.serverCardId }} />}
    {serverIds && <View style={styles.industry}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>会話の参加者</Text>
      <Text style={styles.secondary}>サーバー保存　会話 #{meeting?.id}</Text>
      {serverIds.map(id => <Text key={id} style={styles.body}>{participantLabel(options, id)}</Text>)}
      <Pressable accessibilityRole="button" disabled={saving} onPress={editServerParticipants} style={styles.sectionButton}>
        <Text style={styles.backLabel}>参加者を変更</Text>
      </Pressable>
    </View>}
    {nextActions}
    {meeting && <ConversationTags key={'tags:' + card.id + ':' + meeting.id}
      session={session} expired={expired} card={card} meeting={meeting} onSaved={reflectTags}
      saving={saving} setSaving={setSaving} cardTags={history.detail?.tags ?? []}
      onServerTags={tags => {
        const detail = history.detail;
        if (detail) history.setDetail({ ...detail, conversations: detail.conversations.map(
          item => item.id === meeting.id ? { ...item, tags } : item) });
      }}
      onAttached={name => {
        const detail = history.detail;
        if (detail) history.setDetail({ ...detail, tags: [...new Set([...detail.tags, name])] });
      }} />}
    {details}
  </ConversationHistory>;
  async function add(value: NewConversation, retry: boolean, shared?: SharedRegistration) {
    if (card.serverCardId && history.detail) {
      const result = await addServerConversation(session, card.serverCardId, history.detail, value, retry, shared);
      if (result.sharedMeeting) reflectParticipants([], result.sharedMeeting);
      history.setDetail({ ...history.detail, conversations: result.conversations });
      setMeetingId(result.selectedId);
    } else if (!card.serverCardId && card.localRecordId) {
      setMeetingId(await addLocalConversation(card.localRecordId, value));
    } else {
      throw new Error('追加先の名刺が見つかりません。');
    }
    setNotice('会話を追加しました');
    setMode('detail');
  }
  async function save(edit: Edit) {
    if (card.serverCardId && (edit.kind === 'card' || edit.id !== undefined)) {
      if (!history.detail) throw new Error('名刺を読み込んでください。');
      const next = await saveServerEdit(session, card.serverCardId, history.detail, edit);
      history.setDetail(next);
      reflectServerInfo(card.serverCardId, next.info);
    } else {
      if (!card.localRecordId) throw new Error('端末に記録がありません。');
      await saveLocalEdit(card.localRecordId, edit);
    }
    if (edit.kind === 'summary' || (edit.kind === 'note' && edit.conversation)) setMeetingId(edit.id ?? 0);
    if (edit.kind === 'note' && edit.id === undefined) setMeetingId(0);
    setNotice('変更を保存しました');
    setMode('detail');
  }
  const cancel = () => setMode('detail');
  const loaded = history.detail;
  const canRead = !card.serverCardId || !!loaded;
  const loadingState = history.failed ? (
    <Pressable accessibilityRole="button" style={styles.sectionButton} onPress={history.retry}>
      <Text>業界・会話・メモを取得できませんでした。再読み込み</Text>
    </Pressable>
  ) : <Text>業界・会話・メモを読み込み中…</Text>;
  const registration = !meeting || meeting.id === 0;
  const participantControls = record && !record.sync && registration && (
    <View style={styles.summary}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>会話の参加者</Text>
      <Text style={styles.secondary}>登録時の参加者はこの端末に保存されます。</Text>
      <Text style={styles.body}>{names.join('、') || card.name}</Text>
      <Pressable accessibilityRole="button" disabled={saving} onPress={() => {
        setIds(card.participantIds ?? []); setError(''); setNotice(''); setEditing(true);
      }} style={styles.sectionButton}><Text style={styles.backLabel}>参加者を変更</Text></Pressable>
    </View>
  );
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen"
      onRequestClose={() => {
        if (saving || lock.current) return;
        if (editing) closeEditor();
        else (mode === 'detail' ? onBack : cancel)();
      }}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.screen}>
          <View style={styles.page}>
            {editing ? <>
              <View style={styles.header}>
                <Pressable accessibilityRole="button" disabled={saving} onPress={closeEditor} style={styles.back}>
                  <Text style={styles.backLabel}>キャンセル</Text>
                </Pressable>
                {!stale && (!serverIds || baseline) && <Pressable accessibilityRole="button" disabled={saving}
                  onPress={serverIds ? saveServerParticipants : saveParticipants} style={[styles.back, styles.save]}>
                  <Text style={styles.saveLabel}>{saving ? '保存中…' : '参加者を保存'}</Text>
                </Pressable>}
              </View>
              {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
              <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={styles.content}>
                {stale ? <>
                  <Text accessibilityRole="alert" style={styles.error}>{stale}</Text>
                  <Pressable accessibilityRole="button" style={styles.back} onPress={() => {
                    closeEditor(); setMeetingId(meeting?.id); history.retry();
                  }}><Text style={styles.backLabel}>会話を再読み込み</Text></Pressable>
                </> : serverIds ? baseline ? <>
                  <Text style={styles.sectionTitle}>{meeting?.event_name || '会話'}　#{meeting?.id}</Text>
                  <Text style={styles.secondary}>参加者だけを変更します。会話の内容や録音はそのまま残ります。</Text>
                  {!ids.includes(String(card.serverCardId)) && <Text style={styles.error}>
                    保存すると、開いている名刺の履歴からこの会話が外れます。
                  </Text>}
                  <ParticipantPicker server people={options} selected={ids}
                    onChange={next => { setError(''); setIds(next); }} disabled={saving} />
                </> : <Text>参加者を読み込み中…</Text> :
                  <ParticipantPicker people={people} primaryId={owner?.id} primaryName={owner && nameFor(owner)}
                    selected={ids} onChange={setIds} disabled={saving} />}
              </ScrollView>
            </> : mode === 'delete' && canDeleteServer ? <DeleteConfirmation key={card.id} card={card}
              items={items} session={session} expired={expired} saving={saving} setSaving={setSaving}
              close={cancel} done={onServerDeleted} reload={reload} />
            : mode === 'person' ? <PersonLinkScreen key={card.id} card={card} currentId={String(personCard.id)}
              actions={personActions} saving={saving} setSaving={setSaving} cancel={cancel} expired={expired} />
            : mode === 'mail' && meeting ? <MailDraftScreen key={card.id + ':' + meeting.id}
              session={session} expired={expired} card={card} meeting={meeting} close={cancel} />
            : mode === 'add' ? <ConversationForm card={card} save={add} cancel={cancel}
              options={card.serverPersonId || history.detail?.conversations.some(item => item.participant_card_ids) ? options : []}
              saving={saving} setSaving={setSaving} expired={expired} />
            : mode === 'edit' ? <DetailEditor card={card} detail={history.detail} save={save} cancel={cancel} ocr={ocr}
              saving={saving} setSaving={setSaving} expired={expired} /> : <>
            <View style={styles.header}>
              <Pressable accessibilityRole="button" disabled={saving} onPress={onBack} style={styles.headerAction}>
                <Icon name="back" /><Text style={styles.backLabel}>戻る</Text>
              </Pressable>
              <Text accessibilityRole="header" style={styles.title}>名刺の詳細</Text>
              {!card.shared && !card.isSample && canRead ? (
                <Pressable accessibilityRole="button" disabled={saving} style={styles.headerAction}
                  onPress={() => { setNotice(''); setOcr(undefined); setMode('edit'); }}>
                  <Text style={styles.backLabel}>編集</Text>
                </Pressable>
              ) : <View style={styles.headerAction} />}
            </View>
            <View style={styles.profile}>
              <Text accessible={false} style={styles.avatar}>{Array.from(card.name.trim())[0] || '―'}</Text>
              <View style={{ flex: 1, gap: 3 }}>
                <Text selectable numberOfLines={2} style={styles.name}>{card.name.trim() || '氏名未登録'}</Text>
                <Text selectable numberOfLines={2} style={styles.company}>{card.company?.trim() || '会社名未登録'}</Text>
              </View>
            </View>
            <ScreenTabs value={tab} disabled={saving} select={(value: DetailTab) => {
              setTab(value);
              scroll.current?.scrollTo({ y: 0, animated: false });
            }} tabs={[['history', '会話履歴'], ['profile', '基本情報'], ['photo', '名刺・OCR']]} />
            {!!notice && <Text accessibilityLiveRegion="polite" style={styles.secondary}>{notice}</Text>}
            <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets>
              {card.isSample && <Text style={styles.secondary}>サンプルデータ</Text>}
              <TabPanel active={tab === 'history'}>
                {card.shared ? <>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>共有の会話</Text>
                  {!!card.summary && <Text selectable style={styles.body}>{card.summary}</Text>}
                  {nextActions}
                  {details}
                </> : !canRead ? loadingState : card.isSample ? <>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>会話の要約</Text>
                  <Text selectable style={styles.body}>{card.summary || '要約はまだ生成されていません。'}</Text>
                  {details}
                </> : conversations}
                {participantControls}
                {!!personCard.history && personCard.history.length > 1 && (
                  <View style={styles.summary}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>名刺・会話の履歴</Text>
                    {personCard.history.map((item, index) => (
                      <Pressable key={item.id} accessibilityRole="button"
                        accessibilityState={{ selected: card.id === item.id }}
                        disabled={saving}
                        onPress={() => {
                          setSelectedId(item.id); setMeetingId(undefined); setDeleteError(''); setNotice('');
                          setTab('history'); setPhotoFailed(false);
                          scroll.current?.scrollTo({ y: 0 });
                        }}
                        style={styles.sectionButton}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.secondary}>{item.lastMetOn.replace(/-/g, '/')}　記録 {personCard.history!.length - index}</Text>
                          <Text numberOfLines={2} style={styles.body}>
                            {item.shared ? '共有の会話　' + (item.note?.trim() || '録音・参加者を確認')
                              : (item.name || '氏名未登録') + '　' + (item.company || '会社名未登録')}
                          </Text>
                        </View>
                        <Text style={styles.secondary}>{card.id === item.id ? '表示中' : '開く'}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </TabPanel>
              <TabPanel active={tab === 'profile'}>
                <Text style={styles.secondary}>{card.dateLabel ?? '会った日'}　{card.lastMetOn.replace(/-/g, '/')}</Text>
                {!!card.serverCardId && <Text style={styles.secondary}>サーバー名刺 #{card.serverCardId}</Text>}
                <Text style={styles.secondary}>氏名</Text>
                <Text selectable style={styles.body}>{card.name.trim() || '氏名未登録'}</Text>
                <Text style={styles.secondary}>会社名</Text>
                <Text selectable style={styles.body}>{card.company?.trim() || '会社名未登録'}</Text>
                {!!card.department && <Text selectable style={styles.company}>{card.department}</Text>}
                {!!card.jobTitle && <Text selectable style={styles.company}>{card.jobTitle}</Text>}
                <Text accessibilityRole="header" style={styles.sectionTitle}>連絡先</Text>
                <Text style={styles.secondary}>メールアドレス</Text>
                <Text selectable style={styles.body}>{card.email?.trim() || '未登録'}</Text>
                <Text style={styles.secondary}>電話番号</Text>
                <Text selectable style={styles.body}>{card.phone?.trim() || '未登録'}</Text>
                {!card.shared && !card.isSample && !card.isDraft && <>
                  {!canRead ? loadingState : <IndustryEditor key={card.id} value={loaded?.industry ?? card.industry ?? ''}
                    saving={saving} setSaving={setSaving} expired={expired}
                    save={async industry => {
                      if (card.serverCardId && loaded) {
                        await updateCardIndustry(session, card.serverCardId, industry);
                        history.setDetail({ ...loaded, industry });
                      } else await saveLocalIndustry(String(card.id), industry);
                    }} />}
                  {!!loaded?.tags.length && <View style={styles.summary}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>名刺の共通タグ</Text>
                    {loaded.tags.map(name => <Text key={name} selectable style={styles.body}>
                      {(loaded.autoTags.includes(name) ? 'AI自動　#' : '#') + name}
                    </Text>)}
                    <Text style={styles.secondary}>この名刺の全会話に共通です。会話ごとの課題タグは「会話履歴」で確認できます。</Text>
                  </View>}
                  <Pressable accessibilityRole="button" disabled={saving || (!canRead && !history.failed)}
                    style={styles.sectionButton} onPress={() => setMode('person')}>
                    <Text style={styles.backLabel}>人物の整理</Text>
                    <Text style={styles.secondary}>名刺 {people.find(person => person.id === personCard.id)?.cards.length ?? 1}件</Text>
                  </Pressable>
                </>}
                {canDeleteServer && <Pressable accessibilityRole="button" disabled={saving}
                  onPress={() => setMode('delete')} style={styles.sectionButton}>
                  <Text style={styles.deleteLabel}>サーバーの名刺を削除</Text>
                </Pressable>}
                {ownsCard && (
                  <View>
                    {!!deleteError && <Text accessibilityRole="alert">{deleteError}</Text>}
                    <Pressable accessibilityRole="button" disabled={saving} onPress={confirmDelete} style={styles.sectionButton}>
                      <Text style={styles.deleteLabel}>この名刺を削除</Text>
                    </Pressable>
                  </View>
                )}
              </TabPanel>
              <TabPanel active={tab === 'photo'}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>名刺写真</Text>
                {card.thumbnail && !photoFailed ? (
                  tab === 'photo' && <Image accessible accessibilityLabel="名刺写真" source={card.thumbnail}
                    resizeMode="contain" onError={() => setPhotoFailed(true)} style={styles.photo} />
                ) : <Text style={styles.body}>
                  {photoFailed ? '写真を読み込めませんでした。' : '名刺写真は登録されていません。'}
                </Text>}
                {!card.shared && !!card.serverCardId && !!card.thumbnail && record?.photoUploaded !== false &&
                  (!canRead ? loadingState : <AiProgress key={card.serverCardId} session={session}
                    expired={expired} disabled={saving} target={{ kind: 'ocr', id: card.serverCardId }}
                    review={draft => { setOcr(draft); setNotice(''); setMode('edit'); }} />)}
                {!!card.thumbnail && !card.isSample && (!card.serverCardId || record?.photoUploaded === false) &&
                  <Text style={styles.secondary}>写真をサーバーに同期すると、ここで読み取り結果を確認できます。</Text>}
              </TabPanel>
            </ScrollView>
            </>}
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  deleteLabel: { fontSize: 17, fontWeight: '600', color: '#992e2e' },
  screen: { flex: 1, backgroundColor: '#fff' },
  hidden: { display: 'none' },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 15, paddingVertical: 15 },
  avatar: { width: 56, height: 56, borderRadius: 28, overflow: 'hidden', backgroundColor: colors.mint, color: colors.green,
    fontSize: 22, lineHeight: 56, textAlign: 'center', fontWeight: '700' },
  headerAction: { minWidth: 58, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  page: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 8 },
  back: {
    minHeight: 48, justifyContent: 'center', paddingHorizontal: 18,
    borderRadius: 24, borderWidth: 1, borderColor: '#205c4a',
  },
  backLabel: { fontSize: 17, fontWeight: '600', color: '#205c4a' },
  title: { flex: 1, textAlign: 'center', fontSize: 19, fontWeight: '700', color: '#172f28' },
  content: { gap: 12, paddingTop: 12, paddingBottom: 28 },
  name: { fontSize: 24, fontWeight: '700', color: '#172f28' },
  company: { fontSize: 15, color: '#364d41' },
  secondary: { fontSize: 15, color: '#4f655a' },
  summary: { gap: 12 },
  current: { gap: 8, paddingBottom: 14, borderBottomWidth: 1, borderColor: colors.line },
  industry: { gap: 12, paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#bdc8be' },
  industryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  change: { minHeight: 44, justifyContent: 'center' },
  save: { backgroundColor: colors.green },
  saveLabel: { color: '#fff', fontWeight: '600', fontSize: 17 },
  error: { color: '#96342b', fontSize: 15 },
  sectionTitle: { fontSize: 19, fontWeight: '600', color: '#172f28' },
  body: { fontSize: 17, lineHeight: 28, color: '#172f28' },
  sectionButton: {
    minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#bdc8be',
  },
  pressed: { backgroundColor: '#e1e9e2' },

  photo: { width: '100%', height: 280, backgroundColor: '#e2e8e0', borderRadius: 8 },
});
