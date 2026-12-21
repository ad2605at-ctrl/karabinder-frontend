import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Image, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { randomUUID } from 'expo-crypto';
import { RegistrationScreen } from './src/RegistrationScreen';
import { CardDetailScreen } from './src/CardDetailScreen';
import { UnassignedConversations } from './src/ServerCardDeletion';
import { SyncScreen } from './src/SyncScreen';
import { TeamScreen } from './src/TeamScreen';
import { syncLabel } from './src/cloudSync';
import { PendingActions, pendingActions, type ActionManager } from './src/NextActions';
import { ExportScreen } from './src/ExportScreen';
import { CardFilterScreen } from './src/CardFilterScreen';
import { emptyFilter, filterLabel, filterPeople, type AppliedFilter } from './src/cardFilters';
import { sampleCards, type ContactCard } from './src/sampleCards';
import { deleteCard, detachedRecord, detachServerCard, loadNextActions, loadPersonLinks, loadRecords, PersonLinksChanged, saveNextActions, savePersonLink, savedMediaUri,
  updateLocalIndustry, updateLocalRecord, updateParticipants, type SavedRecord } from './src/records';
import { normalizeIndustry, type CardInfo, type Edit } from './src/cardInfo';
import { useConversationSearch } from './src/useConversationSearch';
import { buildPersonCards, collectPeople, participantIndex, serverMove, type PersonLink } from './src/people';
import { localDay, type Conversation, type NewConversation } from './src/conversations';
import { AccountGate } from './src/AccountGate';
import { loadAccountCards, moveServerCard, Unauthorized, type CardHistory, type Session } from './src/session';

function savedCard(accountKey: string, record: SavedRecord): ContactCard {
  return {
    id: record.id, localRecordId: record.id, name: record.cardInfo?.name.trim() || '',
    personId: record.personId, serverCardId: record.serverCardId, capturedAt: record.capturedAt,
    audioClips: record.audio?.map(clip => ({
      uri: savedMediaUri(accountKey, record, clip.file), durationMillis: clip.durationMillis,
    })),
    company: record.cardInfo?.company.trim() || null, lastMetOn: record.lastMetOn,
    email: record.cardInfo?.email, phone: record.cardInfo?.phone, jobTitle: record.cardInfo?.job_title,
    department: record.cardInfo?.department,
    industry: normalizeIndustry(record.cardInfo?.industry),
    thumbnail: record.photo ? { uri: savedMediaUri(accountKey, record, record.photo) } : undefined,
    isDraft: record.status === 'draft',
    note: record.note, record,
    summary: record.summary,
    conversations: record.conversations,
    lastConversationAt: record.conversations?.[0]?.met_at,
  };
}

function CardRow({ card, excerpt, onPress }: { card: ContactCard; excerpt?: string; onPress: () => void }) {
  const day = card.lastMetOn.replace(/-/g, '/');
  const company = card.company ?? '会社名未登録';
  const name = card.name || (card.isDraft && card.record?.conversationOnly ? '会話の下書き' : '氏名未登録');
  const count = card.history?.length ?? 1;
  return (
    <Pressable
      accessible
      accessibilityRole="button"
      accessibilityLabel={card.isDraft ? `下書き、${name}、${company}、${day}`
        : `${name}、${company}、${card.dateLabel ?? '最後に会った日'} ${day}、履歴${count}件` + (excerpt ? '、' + excerpt : '')}
      accessibilityHint={card.isDraft ? '下書きの編集を再開します' : '名刺の詳細を開きます'}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.details}>
        <View style={styles.rowHeader}>
          {card.isDraft && <Text style={styles.draftBadge}>下書き</Text>}
          <Text style={styles.date}>{card.dateLabel && card.dateLabel + '　'}{day}</Text>
        </View>
        <Text style={styles.name}>{name}</Text>
        <Text numberOfLines={2} style={styles.company}>
          {card.isDraft && card.record?.conversationOnly ? card.note?.trim() || '録音あり' : company}
        </Text>
        {count > 1 && <Text style={styles.date}>名刺・会話の履歴 {count}件</Text>}
        {!!card.record && !card.isDraft && !card.shared && <Text style={styles.date}>{syncLabel(card.record)}</Text>}
        {!!excerpt && <Text numberOfLines={3} style={styles.excerpt}>{excerpt}</Text>}
      </View>
      {card.thumbnail && (
        <Image accessible={false} source={card.thumbnail} resizeMode="contain" style={styles.thumbnail} />
      )}
      {card.isDraft && <Text style={styles.resume}>再開</Text>}
    </Pressable>
  );
}

export default function App() {
  return <SafeAreaProvider><AccountGate>{(session, signOut, expired) =>
    <AccountList key={session.accountKey} session={session} signOut={signOut} expired={expired} />
  }</AccountGate></SafeAreaProvider>;
}

function AccountList({ session, signOut, expired }: {
  session: Session; signOut: () => void; expired: () => void;
}) {
  const list = useRef<FlatList<ContactCard>>(null);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [activeDraft, setActiveDraft] = useState<SavedRecord | undefined>();
  const [filterOpen, setFilterOpen] = useState(false);
  const [applied, setApplied] = useState<AppliedFilter>();
  const needDates = !!(applied?.filter.from || applied?.filter.to);
  const search = useConversationSearch(session, expired, needDates);
  const { query } = search;
  const [selected, setSelected] = useState<{ id: ContactCard['id']; cardId?: ContactCard['id']; meetingId?: number }>();
  const [records, setRecords] = useState<SavedRecord[]>([]);
  const [serverCards, setServerCards] = useState<ContactCard[]>([]);
  const [personLinks, setPersonLinks] = useState(new Map<string, PersonLink>());
  const [showPending, setShowPending] = useState(false);
  const [showUnassigned, setShowUnassigned] = useState(false);
  const [showSync, setShowSync] = useState(false);
  const [showTeam, setShowTeam] = useState(false);
  const [hasServerList, setHasServerList] = useState(false);
  const [actions, setActions] = useState<ActionManager['items']>([]);
  const [actionError, setActionError] = useState(false);
  const writing = useRef(false);
  const manager: ActionManager = {
    items: actions,
    async save(key, items) {
      if (writing.current) throw new Error('保存中です。');
      writing.current = true;
      try {
        await saveNextActions(session.accountKey, key, actions.filter(row => row.cardKey === key),
          items.filter(row => row.cardKey === key));
        setActions(items);
      } finally { writing.current = false; }
    },
  };
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const generation = useRef(0);
  const refreshParticipants = useRef(false);
  const reloadRecords = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    setLoadError('');
    const [local, remote, links, tasks] = await Promise.allSettled([
      loadRecords(session.accountKey), loadAccountCards(session), loadPersonLinks(session.accountKey), loadNextActions(session.accountKey),
    ]);
    if (current !== generation.current) return;
    if (remote.status === 'rejected' && remote.reason instanceof Unauthorized) { expired(); return; }
    const errors: string[] = [];
    if (local.status === 'fulfilled') {
      setRecords(local.value.records);
      if (local.value.unreadable) errors.push('一部の記録を読み込めませんでした。');
    } else errors.push('端末の記録を読み込めませんでした。');
    if (remote.status === 'fulfilled') {
      setServerCards(remote.value);
      setHasServerList(true);
    }
    else errors.push('サーバーの名刺を取得できませんでした。');
    if (links.status === 'fulfilled') setPersonLinks(links.value);
    else errors.push('人物の関連付けを読み込めませんでした。');
    if (tasks.status === 'fulfilled') setActions(tasks.value.items);
    setActionError(tasks.status === 'rejected' || tasks.value.unreadable);
    setLoadError(errors.join(' '));
    setLoading(false);
  }, [session, expired]);
  useEffect(() => {
    void reloadRecords();
    return () => { generation.current++; };
  }, [reloadRecords]);
  const linked = new Set(records.map(record => record.serverCardId).filter(id => id !== undefined));
  const remoteOnly = serverCards.filter(card => !card.serverCardId || !linked.has(card.serverCardId));
  const byServerId = new Map(serverCards.map(card => [card.serverCardId, card]));
  const localCards = records.map(record => {
    const local = savedCard(session.accountKey, record);
    const remote = record.serverCardId && !local.isDraft ? byServerId.get(record.serverCardId) : undefined;
    // 別端末で削除された名刺は一覧に復元しない。取得結果だけでファイルを消さない。
    if (hasServerList && record.serverCardId && !local.isDraft && !remote && (!record.sync || record.sync.complete)) {
      return savedCard(session.accountKey, detachedRecord(record));
    }
    // OCR確定後はサーバーの訂正を優先し、端末の写真・録音・メモと人物IDを維持する。
    return remote ? { ...local, name: remote.name, company: remote.company, department: remote.department,
      jobTitle: remote.jobTitle, email: remote.email, phone: remote.phone, serverPersonId: remote.serverPersonId,
      industry: remote.industry, tags: remote.tags, lastConversationAt: remote.lastConversationAt } : local;
  });
  const people = collectPeople([...localCards, ...remoteOnly], personLinks);
  const personCards = buildPersonCards(people, localCards, personLinks).map(person => {
    const latest = person.history.reduce((last, card) =>
      card.lastConversationAt ? Math.max(last, Date.parse(card.lastConversationAt)) : last, -Infinity);
    const day = Number.isFinite(latest) ? localDay(new Date(latest)) : '';
    return {
      ...person,
      ...(day >= person.lastMetOn ? { lastMetOn: day, dateLabel: '最後に会った日' } : {}),
    };
  });
  const completed = [...personCards, ...sampleCards]
    .sort((a, b) => b.lastMetOn.localeCompare(a.lastMetOn));
  const cards = [...localCards.filter(card => card.isDraft), ...completed];
  function refreshAfterDelete(message: string) {
    refreshParticipants.current = false;
    setSelected(undefined);
    setShowPending(false);
    setApplied(undefined);
    search.change('');
    setNotice(message);
    void reloadRecords();
  }
  async function onServerDeleted(card: ContactCard) {
    const id = card.serverCardId;
    if (!id) return;
    let message = 'サーバーの名刺を削除しました。会話と録音は残ります。';
    if (card.record) {
      try {
        await detachServerCard(session.accountKey, card.record.id, id);
      } catch {
        message = 'サーバーの名刺は削除しましたが、この端末に写真や名刺情報が残っている可能性があります。';
      }
      setRecords(current => current.map(record => record.id === card.record?.id ? detachedRecord(record) : record));
    }
    setServerCards(current => current.filter(item => item.serverCardId !== id));
    refreshAfterDelete(message);
  }
  const individual = completed.flatMap(person => person.history?.filter(card => !card.shared) ?? []);
  const results = filterPeople(cards, query, applied, search.hits);
  const visible = results.map(({ person, matches }) => {
    const { card, day, hit } = matches[0];
    if (!applied || (hit && hit.rank >= 0 && !hit.day)) return person;
    return { ...card, id: person.id, history: person.history, lastMetOn: day, dateLabel: '一致した日' };
  });
  const hasConversation = results.some(row => row.matches.some(match => match.hit));
  const selectedCard = completed.find(card => card.id === selected?.id);
  const pending = pendingActions(actions, completed);
  async function changePerson(card: ContactCard, targetId: string | null) {
    const current = people.find(person => person.id === selectedCard?.id);
    const target = people.find(person => person.id === targetId);
    if (!current?.cards.some(item => item.id === card.id) || (targetId && !target)) throw new PersonLinksChanged();
    const previousId = current.id;
    const move = serverMove(card, current, target);
    const lastCard = current.cards.length === 1;
    // 最初の名刺を分ける場合も、元の人物IDは残りの名刺が使い続ける。
    let personId = targetId ?? 'local-person-' + randomUUID();
    if (move !== undefined && card.serverCardId && card.serverPersonId) {
      const updated = await moveServerCard(session, card.serverCardId, card.serverPersonId, move);
      if (!move && updated === card.serverPersonId) throw new PersonLinksChanged();
      personId = targetId ?? 'person-' + updated;
      setServerCards(cards => cards.map(item => item.serverCardId === card.serverCardId
        ? { ...item, serverPersonId: updated } : item));
    }
    const link = { previousId, personId, ...(move !== undefined && { serverManaged: true }) };
    let notice = targetId ? 'この人物に名刺を追加しました' : '名刺を別人に分けました';
    try {
      setPersonLinks(await savePersonLink(session.accountKey, String(card.id), link, personLinks, lastCard));
      if (move !== undefined) notice += '（サーバーに保存済み）';
    } catch (error) {
      if (move === undefined) throw error;
      // サーバーで確定済みの操作を、端末側の書き込み失敗で再送させない。
      notice = 'サーバーに保存しました。端末の参加者との関連付けを保存できませんでした。';
      void reloadRecords();
    }
    setSelected(undefined);
    setNotice(notice);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }
  function applyFilter(value?: AppliedFilter) {
    if (!needDates && (value?.filter.from || value?.filter.to) && (search.hits || search.busy)) {
      search.change(query);
      void search.submit(true);
    }
    setApplied(value);
    setFilterOpen(false);
    setNotice('');
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }
  const reflectTags = useCallback((key: string, id: number, names: string[]) => {
    setApplied(previous => {
      if (!previous) return previous;
      const index = new Map(previous.index);
      index.set(key, new Map(index.get(key)).set(id, names));
      return { ...previous, index };
    });
  }, []);
  async function addLocalConversation(id: string, value: NewConversation) {
    const updated = await updateLocalRecord(session.accountKey, id, { kind: 'conversation', value });
    setRecords(current => current.map(record => record.id === id ? updated : record));
    return updated.conversations!.reduce((max, item) => Math.max(max, item.id), 0);
  }
  const reflectHistory = useCallback((id: number, detail: CardHistory) => {
    const { industry, tags, conversations } = detail;
    const fields = { industry, tags, lastConversationAt: conversations[0]?.met_at };
    setApplied(previous => {
      if (!previous) return previous;
      const history = new Map(previous.history);
      history.set(id, conversations.map(({ id, met_at, tags }) => ({ id, met_at, tags })));
      return { ...previous, history };
    });
    setServerCards(current => {
      if (current.some(card => card.serverCardId === id)) {
        return current.map(card => card.serverCardId === id ? { ...card, ...fields } : card);
      }
      // OCR確定直後はサーバー一覧の再取得前でも端末側の名刺へ変更を反映する。
      const { name, company, department, job_title, email, phone } = detail.info;
      return [...current, { id: 'server-' + id, serverCardId: id, name, company, department,
        jobTitle: job_title, email, phone, lastMetOn: '', ...fields }];
    });
  }, []);
  function reflectParticipants(before: number[], updated: Conversation) {
    // 参加者を外すと最終面談日も変わるため、一覧へ戻る際に最新の名刺を読み直す。
    refreshParticipants.current = true;
    if (search.hits || search.busy) search.change(search.query);
    setApplied(previous => {
      if (!previous) return previous;
      const history = new Map(previous.history);
      const ids = updated.participant_card_ids ?? [];
      for (const id of new Set([...before, ...ids])) {
        const rows = history.get(id);
        if (!rows) continue;
        const next = rows.filter(row => row.id !== updated.id);
        if (ids.includes(id)) next.push({ id: updated.id, met_at: updated.met_at, tags: updated.tags });
        history.set(id, next);
      }
      return { ...previous, history };
    });
  }
  async function saveLocalIndustry(id: string, industry: string) {
    const updated = await updateLocalIndustry(session.accountKey, id, industry);
    setRecords(current => current.map(record => record.id === id ? updated : record));
  }
  async function saveLocalEdit(id: string, edit: Edit) {
    const updated = await updateLocalRecord(session.accountKey, id, edit);
    setRecords(current => current.map(record => {
      if (record.id !== id) return record;
      // OCR名刺の端末メモを変更しても、直前のサーバー側の訂正を古い値に戻さない。
      return record.serverCardId ? { ...record, note: updated.note } : updated;
    }));
  }
  function reflectServerInfo(id: number, info: CardInfo) {
    const fields = { name: info.name, company: info.company || null, department: info.department,
      jobTitle: info.job_title, email: info.email, phone: info.phone };
    setServerCards(current => current.map(card => card.serverCardId === id ? { ...card, ...fields } : card));
    // 新しくOCRで確定した名刺は次回の一覧取得までは端末側だけにある。
    setRecords(current => current.map(record => record.serverCardId === id && !record.status
      ? { ...record, cardInfo: { ...record.cardInfo, ...info } } : record));
  }
  const closeRegistration = (record?: SavedRecord, serverPersonId?: number) => {
    if (record) {
      if (!record.status && record.serverCardId) {
        const confirmed = { ...savedCard(session.accountKey, record), serverPersonId };
        setServerCards(cards => [confirmed, ...cards.filter(item => item.serverCardId !== record.serverCardId)]);
      }
      setRecords(current => [record, ...current.filter(item => item.id !== record.id)]);
      if (record.status === 'draft') {
        if (record.serverCardId) void reloadRecords();
        search.change('');
        setApplied(undefined);
        list.current?.scrollToOffset({ offset: 0, animated: false });
      }
      setNotice(record.status === 'draft' ? '下書きを保存しました' : '保存しました');
    }
    setRegistrationOpen(false);
    setActiveDraft(undefined);
  };

  return (
    <>
      <SafeAreaView style={styles.screen}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.page}>
          {showTeam ? <TeamScreen session={session} expired={expired} close={() => setShowTeam(false)} />
          : showSync ? <SyncScreen records={localCards.flatMap(card => card.record ? [card.record] : [])} people={people} links={personLinks}
            session={session} expired={expired} reload={reloadRecords}
            update={saved => {
              if (saved.serverCardId && !byServerId.has(saved.serverCardId)) {
                setServerCards(current => [savedCard(session.accountKey, saved), ...current]);
              }
              setRecords(current => current.map(row => row.id === saved.id ? saved : row));
            }}
            close={() => { setShowSync(false); search.change(''); setApplied(undefined); void reloadRecords(); }} />
          : showUnassigned ? <UnassignedConversations session={session} expired={expired} people={people}
            local={localCards.filter(card => !card.isDraft && !card.record?.sync?.complete && (card.record?.cardDeleted || card.record?.conversationOnly)
              && (card.note || card.summary || card.audioClips?.length)
              && !personCards.some(person => person.history.some(entry => entry.id === card.id)))}
            close={() => { setShowUnassigned(false); void reloadRecords(); }} />
          : showPending ? !selectedCard && <PendingActions rows={pending} manager={manager}
            close={() => setShowPending(false)} open={target => setSelected(target)} /> : <>
          <View style={styles.account}>
            <Text numberOfLines={2} style={styles.accountEmail}>{session.email}</Text>
            <Pressable accessibilityRole="button" style={styles.retry} onPress={() => { setNotice(''); setShowTeam(true); }}>
              <Text style={styles.exportLabel}>社内共有</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={signOut} style={styles.retry}><Text>サインアウト</Text></Pressable>
          </View>
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" style={styles.title}>名刺一覧</Text>
            <Pressable accessibilityRole="button" disabled={loading} style={styles.retry}
              onPress={() => { setNotice(''); setShowUnassigned(true); }}>
              <Text style={styles.exportLabel}>未割当</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={loading || actionError} style={styles.exportButton}
              onPress={() => { setNotice(''); setShowPending(true); }}>
              <Text style={styles.exportLabel}>{actionError ? '未対応 —' : '未対応 ' + pending.length + '件'}</Text>
            </Pressable>
          </View>
          <View style={styles.searchRow}>
            <TextInput
              accessibilityLabel="氏名・会社名・会話で検索"
              placeholder="氏名・会社名・会話で検索"
              placeholderTextColor="#4f655a"
              value={query}
              onChangeText={value => {
                search.change(value);
                setNotice('');
                list.current?.scrollToOffset({ offset: 0, animated: false });
              }}
              onSubmitEditing={() => search.submit()}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              clearButtonMode="while-editing"
              style={styles.search}
            />
            <Pressable accessibilityRole="button" accessibilityState={{ selected: !!applied }}
              disabled={loading} onPress={() => setFilterOpen(true)} style={styles.filterButton}>
              <Text style={styles.exportLabel}>絞込</Text>
            </Pressable>
          </View>
          {!!query.trim() && <>
            <View style={styles.searchRow}>
              <Text accessibilityLiveRegion="polite" style={styles.criteria}>
                {search.busy ? '会話を検索中…' : search.hits ? '会話を含む検索結果　' + visible.length + '件'
                  : '氏名・会社名と端末の記録を検索'}
              </Text>
              <Pressable accessibilityRole="button" style={styles.retry}
                onPress={search.busy ? () => search.change(query) : () => search.submit()}>
                <Text style={styles.exportLabel}>{search.busy ? '中止' : search.error ? '再試行' : '会話を検索'}</Text>
              </Pressable>
            </View>
            {!!search.error && <Text accessibilityRole="alert" style={styles.searchError}>{search.error}</Text>}
          </>}
          {applied && <View style={styles.searchRow}>
            <Text style={styles.criteria} numberOfLines={2} accessibilityLiveRegion="polite">
              {visible.length}人　{filterLabel(applied.filter)}
            </Text>
            <Pressable accessibilityRole="button" style={styles.retry} onPress={() => applyFilter()}>
              <Text style={styles.exportLabel}>絞込解除</Text>
            </Pressable>
          </View>}
          {loading && <Text>読み込み中…</Text>}
          {notice !== '' && <Text accessibilityLiveRegion="polite">{notice}</Text>}
          {(loadError !== '' || actionError) && (
            <View>
              {!!loadError && <Text accessibilityRole="alert">{loadError}</Text>}
              {actionError && <Text accessibilityRole="alert">アクションを読み込めませんでした。</Text>}
              <Pressable accessibilityRole="button" disabled={loading} onPress={reloadRecords} style={styles.retry}>
                <Text>再読み込み</Text>
              </Pressable>
            </View>
          )}
          <FlatList
            ref={list}
            data={visible}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(card) => String(card.id)}
            renderItem={({ item, index }) => {
              const match = results[index]?.matches[0];
              const hit = match?.hit;
              return <CardRow card={item} excerpt={hit && hit.label + '　' + hit.text} onPress={() => {
                if (item.isDraft) {
                  const draft = records.find(record => record.id === item.id);
                  const participants = participantIndex(people, personLinks);
                  setActiveDraft(draft?.participantIds ? { ...draft,
                    participantIds: [...new Set(draft.participantIds.map(id => participants.get(id) ?? id))],
                  } : draft);
                  setRegistrationOpen(true);
                } else {
                  setSelected({ id: item.id, cardId: applied || hit ? match?.card.id : undefined, meetingId: match?.meetingId });
                }
              }} />;
            }}
            ListEmptyComponent={loading || search.busy || search.error ? undefined : (
              <Text accessibilityLiveRegion="polite" style={styles.empty}>
                {applied ? '条件に一致する名刺がありません' :
                  query.trim() && !search.hits ? '端末に一致する記録がありません。「会話を検索」でサーバーの要約や課題も探せます。' :
                  cards.length ? '一致する名刺がありません' : '登録された名刺はまだありません'}
              </Text>
            )}
          />
          <View style={styles.footer}>
            <Pressable accessibilityRole="button" disabled={loading} style={styles.retry}
              onPress={() => { setNotice(''); setShowSync(true); }}>
              <Text style={styles.exportLabel}>同期</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={loading} style={styles.exportButton}
              onPress={() => { setNotice(''); setExportOpen(true); }}>
              <Text style={styles.exportLabel}>CSV出力</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={loading}
              onPress={() => { setNotice(''); setRegistrationOpen(true); }}
              style={({ pressed }) => [styles.registerButton, pressed && styles.registerPressed]}
            >
              <Text style={styles.registerLabel}>＋ 登録</Text>
            </Pressable>
          </View>
          </>}
        </View>
      </SafeAreaView>
      {filterOpen && <CardFilterScreen cards={individual} session={session} expired={expired}
        initial={applied?.filter ?? emptyFilter} apply={applyFilter} cancel={() => setFilterOpen(false)} />}
      {exportOpen && <ExportScreen cards={applied || hasConversation ? results.flatMap(row => row.matches
        .map(match => match.card).filter(card => !card.shared && !card.isDraft && !card.isSample)) : individual}
        session={session} expired={expired} initialQuery={hasConversation ? '' : query}
        close={message => { setExportOpen(false); setNotice(message); }} />}
      {registrationOpen && <RegistrationScreen draft={activeDraft} people={people} session={session}
        expired={expired} onDone={closeRegistration} />}
      {selectedCard && (
          <CardDetailScreen key={selectedCard.id} card={selectedCard} session={session}
            onServerDeleted={onServerDeleted} reload={refreshAfterDelete}
            actionManager={loading || actionError ? undefined : manager} fromPending={showPending}
            onUpdateParticipants={async (id, ids) => {
              const updated = await updateParticipants(session.accountKey, id, ids);
              setRecords(current => current.map(record => record.id === id
                ? { ...record, participantIds: updated.participantIds } : record));
            }}
            onDelete={async id => {
              await deleteCard(session.accountKey, id);
              const result = await loadRecords(session.accountKey);
              setRecords(result.records);
              const retained = new Map(result.records.map(record => ['local-' + record.id, record]));
              setActions(current => current.filter(item => {
                if (!item.cardKey.startsWith('local-')) return true;
                const record = retained.get(item.cardKey);
                return record ? !record.cardDeleted || item.meetingId === 0 : !!result.unreadable;
              }));
              if (result.unreadable) setLoadError('一部の記録を読み込めませんでした。');
              setSelected(undefined);
              setNotice('名刺を削除しました');
            }}
            personActions={{ people, links: personLinks, available: !loading && !loadError, save: changePerson,
              reload: () => { setSelected(undefined); setNotice(''); void reloadRecords(); } }}
            initialCardId={selected?.cardId} initialMeetingId={selected?.meetingId}
            addLocalConversation={addLocalConversation} reflectHistory={reflectHistory} reflectTags={reflectTags}
            saveLocalEdit={saveLocalEdit} reflectServerInfo={reflectServerInfo}
            reflectParticipants={reflectParticipants}
            expired={expired} saveLocalIndustry={saveLocalIndustry} onBack={() => {
              setSelected(undefined);
              if (refreshParticipants.current) {
                refreshParticipants.current = false;
                void reloadRecords();
              }
            }} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  account: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  accountEmail: { flex: 1, color: '#4f655a' },
  retry: { minHeight: 44, justifyContent: 'center' },
  screen: {
    flex: 1,
    backgroundColor: '#f8f7f1',
  },
  page: {
    flex: 1,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: 20,
  },
  titleRow: { marginTop: 14, paddingBottom: 14, borderBottomWidth: 1, borderColor: '#a8b7ac',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  title: {
    fontSize: 30,
    fontWeight: '700',
    color: '#172f28',
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  filterButton: { minHeight: 48, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 8,
    borderWidth: 1, borderColor: '#205c4a' },
  criteria: { flex: 1, color: '#205c4a', fontSize: 15, fontWeight: '600' },
  excerpt: { marginTop: 6, color: '#205c4a', fontSize: 15, lineHeight: 22 },
  searchError: { color: '#932d24', marginVertical: 6 },
  search: {
    flex: 1,
    minHeight: 48, marginVertical: 12, paddingHorizontal: 14,
    borderWidth: 1, borderColor: '#85988a', borderRadius: 8,
    backgroundColor: '#ffffff', color: '#172f28', fontSize: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#bdc8be',
  },
  rowPressed: { backgroundColor: '#e1e9e2' },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  draftBadge: {
    backgroundColor: '#205c4a', color: '#ffffff', fontSize: 14, fontWeight: '600',
    paddingHorizontal: 9, paddingVertical: 3, borderRadius: 6, overflow: 'hidden',
  },
  resume: { fontSize: 16, fontWeight: '600', color: '#205c4a' },
  details: {
    flex: 1,
    gap: 4,
  },
  date: {
    fontSize: 14,
    color: '#4f655a',
    fontVariant: ['tabular-nums'],
  },
  name: {
    fontSize: 21,
    fontWeight: '600',
    color: '#172f28',
  },
  company: {
    fontSize: 16,
    color: '#364d41',
  },
  thumbnail: {
    width: 88,
    aspectRatio: 8 / 5,
    borderRadius: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#bdc8be',
  },
  empty: {
    marginTop: 36,
    textAlign: 'center',
    fontSize: 16,
    color: '#4f655a',
  },
  footer: {
    flexDirection: 'row', justifyContent: 'center', gap: 12, flexWrap: 'wrap',
    alignItems: 'center',
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: '#bdc8be',
  },
  exportButton: {
    minHeight: 48, justifyContent: 'center', paddingHorizontal: 18,
    borderRadius: 24, borderWidth: 1, borderColor: '#205c4a',
  },
  exportLabel: { fontSize: 17, fontWeight: '600', color: '#205c4a' },
  registerButton: {
    minHeight: 48,
    minWidth: 136,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    borderRadius: 24,
    backgroundColor: '#205c4a',
  },
  registerPressed: {
    backgroundColor: '#174737',
  },
  registerLabel: {
    fontSize: 18,
    fontWeight: '600',
    color: '#ffffff',
  },
});
