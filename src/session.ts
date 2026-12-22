import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import type { ContactCard } from './sampleCards';
import type { ConversationHit } from './cardSearch';
import { includesCard, isCardIdList, isConversation, isTagList, localDay, newestFirst, validTag, type Conversation, type ConversationTag, type NewConversation } from './conversations';
import { contactFields, isPendingName, normalizeIndustry, type CardInfo, type Edit } from './cardInfo';

export type Session = {
  token: string;
  expiresAt: number;
  email: string;
  accountKey: string;
};

export class Unauthorized extends Error {}

export class ApiError extends Error {
  constructor(readonly status: number, readonly data?: unknown) {
    super(`APIがエラーを返しました（HTTP ${status}）。`);
  }
}

export function personIdOf(card: { person_id?: unknown }) {
  const id = card.person_id;
  if (id === undefined) return;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) throw new Error('人物IDを読み取れませんでした。');
  return id;
}

export type PersonTarget = { personId: number; cardId: number };

// 確認画面で見た追加先の名刺が、別の端末で既に移動していれば追加しない。
async function checkPersonTarget(session: Session, target: PersonTarget) {
  const person = await request('/people/' + target.personId, { headers: bearer(session.token) });
  if (person?.id !== target.personId || !Array.isArray(person.cards) ||
      !person.cards.some((card: { id: number; person_id: number }) =>
        card?.id === target.cardId && card.person_id === target.personId)) throw new ApiError(409);
}

export async function moveServerCard(session: Session, cardId: number, expected: number, target: PersonTarget | null) {
  if (target) await checkPersonTarget(session, target);
  const result = await request('/cards/' + cardId + '/person', {
    method: 'PATCH', headers: { ...bearer(session.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ expected_person_id: expected, person_id: target?.personId ?? null }),
  });
  if (result?.id !== cardId) throw new Error('名刺IDが一致しません。');
  const personId = personIdOf(result);
  if (!personId || (target && personId !== target.personId)) {
    throw new Error('人物の変更を確認できませんでした。');
  }
  return personId;
}

export function apiUrl() {
  const value = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (!value || !/^https?:\/\//i.test(value)) {
    throw new Error('接続先が未設定です。EXPO_PUBLIC_API_URL を設定してアプリを再起動してください。');
  }
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || (!__DEV__ && url.protocol !== 'https:')) {
    throw new Error('APIの接続先を確認してください。本番環境には HTTPS が必要です。');
  }
  return url.toString().replace(/\/+$/, '');
}

async function serverKey() {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, apiUrl());
}

export async function request(path: string, options: RequestInit,
  timeoutMs = options.body instanceof FormData ? 60000 : 15000) {
  const url = apiUrl() + path;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (options.signal?.aborted) cancel();
  options.signal?.addEventListener('abort', cancel);
  const timeout = setTimeout(cancel, timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (response.status === 401) throw new Unauthorized();
    if (!response.ok) {
      let data: unknown;
      if ((response.status === 409 && options.method === 'DELETE') ||
          (response.status === 404 && (path === '/teams/me' || (path === '/conversations' && options.method === 'POST')))) {
        try { data = await response.json(); } catch { /* 不明な競合では再送しない */ }
      }
      throw new ApiError(response.status, data);
    }
    if (response.status === 204) return;
    return await response.json();
  } catch (error) {
    if (error instanceof TypeError || controller.signal.aborted) {
      throw new Error('APIに接続できません。接続先とネットワークを確認して再試行してください。');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', cancel);
  }
}

export function bearer(token: string) {
  return { Authorization: 'Bearer ' + token };
}

export type MailPurpose = 'thanks' | 'meeting' | 'material';
export type MailDraft = { subject: string; body: string };

export async function generateMail(session: Session, conversationId: number,
  purpose: MailPurpose, signal: AbortSignal, recipientCardId?: number): Promise<MailDraft> {
  // CPUでの生成は数分かかるため、このリクエストだけサーバーの既定上限（600秒）より長く待つ。
  const result = await request('/conversations/' + conversationId + '/draft-message', {
    method: 'POST', headers: { ...bearer(session.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ purpose, recipient_card_id: recipientCardId }), signal,
  }, 630000);
  if (typeof result?.subject !== 'string' || !result.subject.trim() || /[\r\n]/.test(result.subject) ||
      typeof result.body !== 'string' || !result.body.trim()) {
    throw new Error('メールの下書きを読み取れませんでした。');
  }
  return { subject: result.subject, body: result.body };
}

async function identify(token: string, expiresAt: number, server: string): Promise<Session> {
  if (expiresAt <= Date.now()) throw new Unauthorized();
  const user = await request('/users/me', { headers: bearer(token) });
  if (!Number.isSafeInteger(user.id) || user.id < 1 || typeof user.email !== 'string') {
    throw new Error('アカウント情報を読み取れませんでした。');
  }
  return { token, expiresAt, email: user.email, accountKey: server + '-' + user.id };
}

const keyPrefix = 'karabinder.session.';

export async function signIn(email: string, password: string) {
  const server = await serverKey();
  const credentials = await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'username=' + encodeURIComponent(email.trim()) + '&password=' + encodeURIComponent(password),
  });
  const { access_token: token, expires_in: seconds } = credentials;
  if (typeof token !== 'string' || !token || credentials.token_type !== 'bearer' ||
      !Number.isSafeInteger(seconds) || seconds <= 0) throw new Error('認証の応答を読み取れませんでした。');
  const expiresAt = Date.now() + seconds * 1000;
  const session = await identify(token, expiresAt, server);
  await SecureStore.setItemAsync(keyPrefix + server, JSON.stringify({ token, expiresAt }), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return session;
}

export async function restoreSession() {
  const server = await serverKey();
  const raw = await SecureStore.getItemAsync(keyPrefix + server);
  if (raw === null) return null;
  let saved;
  try { saved = JSON.parse(raw); } catch { throw new Unauthorized(); }
  if (typeof saved?.token !== 'string' || !saved.token || !Number.isFinite(saved.expiresAt)) throw new Unauthorized();
  return identify(saved.token, saved.expiresAt, server);
}

export async function forgetSession() {
  await SecureStore.deleteItemAsync(keyPrefix + await serverKey());
}

export type CardHistory = {
  info: CardInfo;
  industry: string;
  tags: string[];
  autoTags: string[];
  conversations: Conversation[];
  notes: { id: number; body: string }[];
};

function serverInfo(card: Record<string, string | null>): CardInfo {
  if (!card.name?.trim()) throw new Error('名刺情報を取得できませんでした。');
  return {
    name: card.name, company: card.company ?? '', department: card.department ?? '',
    job_title: card.job_title ?? '', email: card.email ?? '', phone: card.phone ?? '',
  };
}

function cardTags(tags: unknown, autoOnly = false): string[] {
  return Array.isArray(tags) ? tags.flatMap(tag =>
    typeof tag?.name === 'string' && validTag(tag.name) && (!autoOnly || tag.source === 'auto') ? [tag.name] : []) : [];
}

export async function loadMeetingDates(session: Session, cardId: number, signal?: AbortSignal) {
  const items: unknown = await request('/cards/' + cardId + '/conversations', { headers: bearer(session.token), signal });
  if (!Array.isArray(items) || !items.every(item => isConversation(item) && includesCard(item, cardId))) {
    throw new Error('会話履歴を確認できませんでした。');
  }
  return items.map(({ id, met_at, tags }: Conversation) => ({ id, met_at, tags }));
}

export async function searchConversations(session: Session, query: string, signal: AbortSignal, needDates: boolean) {
  // 検索APIのOllama待ち上限は30秒。端末側で先にタイムアウトさせない。
  const rows = await request('/search?q=' + encodeURIComponent(query) + '&limit=50',
    { headers: bearer(session.token), signal }, 40000);
  const hits = new Map<number, ConversationHit>();
  const invalid = new Error('検索結果を読み取れませんでした。');
  if (!Array.isArray(rows) || rows.length > 50) throw invalid;
  for (const row of rows) {
    const id = row?.card?.id;
    const match = row?.match;
    if (!Number.isSafeInteger(id) || id < 1 || hits.has(id) ||
        !Number.isSafeInteger(match?.conversation_id) || match.conversation_id < 1 ||
        !['summary', 'pain_point'].includes(match.kind) || typeof match.text !== 'string' ||
        !match.text.trim()) throw invalid;
    hits.set(id, { meetingId: match.conversation_id, label: match.kind === 'summary' ? '関連する要約' : '関連する課題',
      text: match.text.trim().replace(/\s+/g, ' '), rank: hits.size });
  }
  // 検索結果には会話日時がない。期間指定時だけ該当会話の日付を確認する。
  if (needDates) {
    const entries = hits.entries();
    async function read() {
      for (const [id, hit] of entries) {
        if (signal.aborted) return;
        const dates = await loadMeetingDates(session, id, signal);
        const meeting = dates.find(item => item.id === hit.meetingId);
        if (meeting) hit.day = localDay(new Date(meeting.met_at));
        else hits.delete(id);
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, hits.size) }, read));
  }
  return hits;
}

export async function loadCardHistory(session: Session, id: number, signal?: AbortSignal): Promise<CardHistory> {
  const detail = await request('/cards/' + id, { headers: bearer(session.token), signal });
  if (detail.id !== id || !Array.isArray(detail.conversations) ||
      !detail.conversations.every((item: unknown) => isConversation(item) && includesCard(item, id)) ||
      !Array.isArray(detail.notes)) {
    throw new Error('名刺の履歴を読み取れませんでした。');
  }
  return { info: serverInfo(detail), industry: normalizeIndustry(detail.industry),
    tags: cardTags(detail.tags),
    autoTags: cardTags(detail.tags, true),
    conversations: detail.conversations.sort(newestFirst), notes: detail.notes };
}

export async function attachCardTag(session: Session, cardId: number, name: string) {
  if (!validTag(name)) throw new Error('タグ名を確認してください。');
  const result = await request('/cards/' + cardId + '/tags', {
    method: 'POST', headers: { ...bearer(session.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (result.name !== name || !Number.isSafeInteger(result.id) || result.id <= 0) {
    throw new Error('名刺への追加を確認できませんでした。');
  }
}

export async function loadTagNames(session: Session, signal: AbortSignal) {
  const tags: unknown = await request('/tags', { headers: bearer(session.token), signal });
  if (!isTagList(tags)) throw new Error('タグ一覧を確認できませんでした。');
  return tags.map(tag => tag.name);
}

export async function readServerTags(session: Session, cardId: number, meetingId: number) {
  const meetings = await loadMeetingDates(session, cardId);
  const tags = meetings.find(item => item.id === meetingId)?.tags;
  if (!tags) throw new Error('会話のタグを確認できませんでした。');
  return tags;
}

// APIは1タグずつ更新する。応答が途切れたときも、再取得して未反映の変更だけ送る。
export async function saveServerTags(session: Session, cardId: number, meetingId: number,
  original: ConversationTag[], selected: string[], attempted: Set<string>) {
  if (!selected.every(validTag) || !meetingId) throw new Error('会話とタグを確認してください。');
  const path = '/conversations/' + meetingId + '/tags';
  const headers = bearer(session.token);
  const current = await readServerTags(session, cardId, meetingId);
  const existing = new Set(current.map(tag => tag.name));
  const wanted = new Set(selected);
  // 他端末で解除・改名されたタグを古い選択状態のまま復活させない。
  if (original.some(old => wanted.has(old.name) && !existing.has(old.name))) throw new EditConflict();
  // 他端末の追加分は保持する。前回の送信中に選択を変えた場合は、反映済みの追加分も解除できる。
  const remove = current.filter(tag => !wanted.has(tag.name) &&
    (original.some(old => old.id === tag.id && old.name === tag.name) || attempted.has(tag.name)));
  const add = selected.filter(name => !existing.has(name));
  for (const name of add) {
    attempted.add(name);
    const tag = await request(path, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }) });
    if (tag?.name !== name || !Number.isSafeInteger(tag.id) || tag.id < 1) throw new Error('タグの追加を確認できませんでした。');
  }
  for (const { id } of remove) {
    try {
      await request(path + '/' + id, { method: 'DELETE', headers });
    } catch (error) {
      // 他端末で解除済みの場合もあるため、404は最後の再取得で判定する。
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
  }
  const saved = add.length || remove.length ? await readServerTags(session, cardId, meetingId) : current;
  if (selected.some(name => !saved.some(tag => tag.name === name)) ||
      remove.some(old => saved.some(tag => tag.id === old.id))) throw new Error('タグの保存を確認できませんでした。');
  return saved;
}

export async function loadTranscript(session: Session, cardId: number, id: number, signal: AbortSignal) {
  const detail = await request('/conversations/' + id, { headers: bearer(session.token), signal });
  if (detail.id !== id || !includesCard(detail, cardId) ||
      (detail.transcript !== null && typeof detail.transcript !== 'string')) {
    throw new Error('会話の原文を確認できませんでした。');
  }
  return detail.transcript as string | null;
}

export async function readParticipants(session: Session, id: number, signal?: AbortSignal): Promise<number[]> {
  const result = await request('/conversations/' + id + '/participants', { headers: bearer(session.token), signal });
  if (result?.conversation_id !== id || !isCardIdList(result.card_ids)) {
    throw new Error('参加者を取得できませんでした。');
  }
  return result.card_ids;
}

function checkParticipants(result: unknown, ids: number[]) {
  if (!isConversation(result)) throw new Error('会話の保存を確認できませんでした。');
  const saved = result.participant_card_ids;
  if (!saved || saved.length !== ids.length || !ids.every(id => saved.includes(id))) {
    throw new Error('保存された参加者を確認できませんでした。');
  }
  return { ...result, participant_card_ids: saved };
}

export async function updateServerParticipants(session: Session, id: number, before: number[], ids: number[]) {
  if (!isCardIdList(before) || !isCardIdList(ids) || !ids.length) throw new Error('参加者を確認してください。');
  const result = await request('/conversations/' + id + '/participants', {
    method: 'PUT', headers: { ...bearer(session.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ expected_card_ids: before, card_ids: ids, keep_unassigned: false }),
  });
  if (result?.id !== id) throw new Error('会話IDが一致しません。');
  return checkParticipants(result, ids);
}

export type SharedRegistration = { ids: number[]; key: string };

export async function addServerConversation(
  session: Session, cardId: number, before: CardHistory, value: NewConversation, retry: boolean,
  shared?: SharedRegistration,
) {
  const path = '/cards/' + cardId + '/conversations';
  const headers = bearer(session.token);
  let items = before.conversations;
  if (shared) {
    // 参加者を含めて1件を作成する。応答が途切れても同じ登録キーで再試行する。
    if (!isCardIdList(shared.ids) || !shared.ids.includes(cardId)) throw new Error('追加先を確認してください。');
    const result = await request('/conversations', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': shared.key },
      body: JSON.stringify({ ...value, participant_card_ids: shared.ids }),
    });
    const added = checkParticipants(result, shared.ids);
    return { conversations: [added, ...items.filter(item => item.id !== added.id)].sort(newestFirst),
      selectedId: added.id, sharedMeeting: added };
  }
  // 従来の単独登録は応答だけが届かなかった場合、再試行前に新しく増えた会話を照合する。
  if (retry) {
    const latest = await request(path, { headers });
    if (!Array.isArray(latest) || !latest.every(item => isConversation(item) && includesCard(item, cardId))) {
      throw new Error('会話履歴を確認できませんでした。');
    }
    items = latest.sort(newestFirst);
    const known = new Set(before.conversations.map(item => item.id));
    const found = items.find(item => !known.has(item.id) && Date.parse(item.met_at) === Date.parse(value.met_at)
      && item.event_name === value.event_name && item.summary === value.summary);
    if (found) return { conversations: items, selectedId: found.id };
  }
  const result = await request(path, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(value),
  });
  if (!isConversation(result) || !includesCard(result, cardId) || items.some(item => item.id === result.id)) {
    throw new Error('会話の登録を確認できませんでした。');
  }
  return { conversations: [result, ...items].sort(newestFirst), selectedId: result.id };
}

export class EditConflict extends Error {}

// 同じ項目の変更だけを競合として扱う。応答が途切れた後、既に反映済みなら再送しない。
export async function saveServerEdit(session: Session, cardId: number, before: CardHistory, edit: Edit): Promise<CardHistory> {
  const current = await loadCardHistory(session, cardId);
  async function patch(path: string, body: Record<string, string | null>) {
    return request(path, {
      method: 'PATCH', headers: { ...bearer(session.token), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
  if (edit.kind === 'card') {
    const changes: Record<string, string | null> = {};
    for (const { key } of contactFields) {
      const value = edit.info[key]?.trim() ?? '';
      if (value === before.info[key] || value === current.info[key]) continue;
      if (before.info[key] !== current.info[key]) throw new EditConflict();
      changes[key] = value || null;
    }
    if (!Object.keys(changes).length) return current;
    const saved = await patch('/cards/' + cardId, changes);
    if (saved.id !== cardId || Object.keys(changes).some(key => saved[key] !== changes[key])) {
      throw new Error('名刺の保存を確認できませんでした。');
    }
    return { ...current, info: serverInfo(saved), industry: normalizeIndustry(saved.industry) };
  }
  const { id, text } = edit;
  if (!id) throw new Error('対象のIDがありません。');
  if (edit.kind === 'summary' || edit.conversation) {
    const old = before.conversations.find(item => item.id === id);
    const target = current.conversations.find(item => item.id === id);
    if (!old || !target) throw new EditConflict();
    const field = edit.kind;
    const value = text.trim() || null;
    if (target[field] === value) return current;
    if (target[field] !== old[field]) throw new EditConflict();
    // 原文・録音・日時には触れない。
    const saved = await patch('/conversations/' + id, { [field]: value });
    if (saved.id !== id || !includesCard(saved, cardId) || saved[field] !== value) {
      throw new Error(field === 'summary' ? '要約の保存を確認できませんでした。' : '会話メモの保存を確認できませんでした。');
    }
    target[field] = value;
  } else {
    const old = before.notes.find(item => item.id === id);
    const target = current.notes.find(item => item.id === id);
    if (!old || !target) throw new EditConflict();
    const body = text.trim();
    if (target.body === body) return current;
    if (target.body !== old.body) throw new EditConflict();
    const saved = await patch('/notes/' + id, { body });
    if (saved.id !== id || saved.card_id !== cardId || saved.body !== body) {
      throw new Error('メモの保存を確認できませんでした。');
    }
    target.body = body;
  }
  return current;
}

export async function updateCardIndustry(session: Session, id: number, value: string) {
  const industry = normalizeIndustry(value) || null;
  const card = await request('/cards/' + id, {
    method: 'PATCH', headers: { ...bearer(session.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ industry }),
  });
  if (card.id !== id || card.industry !== industry) throw new Error('業界の保存を確認できませんでした。');
}

// 通常は204。最後の参加者が外れる場合だけ、再確認が必要な会話IDを返す。
export async function deleteServerCard(session: Session, id: number, keepUnassigned = false): Promise<number[] | undefined> {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('名刺IDが不正です。');
  const path = '/cards/' + id + (keepUnassigned ? '?keep_unassigned=true' : '');
  try {
    const result = await request(path, { method: 'DELETE', headers: bearer(session.token) });
    if (result !== undefined) throw new Error('削除を確認できませんでした。');
  } catch (error) {
    if (!keepUnassigned && error instanceof ApiError && error.status === 409) {
      const body = error.data as { code?: unknown; conversation_ids?: unknown } | undefined;
      if (body?.code === 'last_participant' && isCardIdList(body.conversation_ids) && body.conversation_ids.length) {
        return body.conversation_ids;
      }
    }
    throw error;
  }
}

export async function loadUnassigned(session: Session, signal: AbortSignal) {
  const items = new Map<number, Conversation>();
  const limit = 100;
  for (let offset = 0; ; offset += limit) {
    const page = await request(`/conversations?unassigned=true&limit=${limit}&offset=${offset}`,
      { headers: bearer(session.token), signal });
    if (!Array.isArray(page)) throw new Error('未割当の会話を取得できませんでした。');
    for (const item of page) {
      if (!isConversation(item) || item.participant_card_ids?.length !== 0 || item.card_id !== null || items.has(item.id)) {
        throw new Error('未割当の会話を確認できませんでした。');
      }
      items.set(item.id, item);
    }
    if (page.length < limit) return [...items.values()];
  }
}

export async function loadAccountCards(session: Session): Promise<ContactCard[]> {
  const cards: ContactCard[] = [];
  const limit = 100;
  for (let offset = 0; ; offset += limit) {
    const page = await request(`/cards?limit=${limit}&offset=${offset}`, { headers: bearer(session.token) });
    if (!Array.isArray(page)) throw new Error('名刺一覧を読み取れませんでした。');
    for (const card of page) {
      if (isPendingName(card.name)) continue;
      cards.push({
        id: 'server-' + card.id, serverCardId: card.id, name: card.name, company: card.company,
        serverPersonId: personIdOf(card),
        department: card.department, jobTitle: card.job_title,
        industry: normalizeIndustry(card.industry), tags: cardTags(card.tags),
        email: card.email, phone: card.phone,
        capturedAt: card.captured_at ?? card.created_at,
        lastConversationAt: card.last_met_at ?? undefined,
        lastMetOn: localDay(new Date(card.captured_at ?? card.created_at)),
        dateLabel: card.captured_at ? '撮影日' : '登録日',
        thumbnail: card.image_url ? {
          uri: apiUrl() + '/cards/' + card.id + '/image', headers: bearer(session.token),
        } : undefined,
      });
    }
    if (page.length < limit) return cards;
  }
}
