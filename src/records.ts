import { Directory, File, Paths } from 'expo-file-system';
import type { PersonLink } from './people';
import { isConversation, newestFirst, parseMeeting, validTag, type Conversation, type NewConversation } from './conversations';
import { emptyCardInfo, isCardInfo, normalizeIndustry, type CardInfo, type Edit } from './cardInfo';

export type AudioClip = { uri: string; durationMillis: number };
// 操作ごとのキーを送信前に保存する。登録時の会話の localId は 0。
export type SyncPlan = {
  startedAt: number;
  cardKey?: string;
  photoKey?: string;
  target?: { cardId: number; personId: number };
  createdPersonId?: number;
  guestIds: number[];
  missingGuestId?: number;
  meetings: { localId: number; key: string; serverId?: number }[];
  audioKeys: string[];
  uploaded: number;
  complete: boolean;
};
export type SavedRecord = {
  version: 1;
  id: string;
  capturedAt: string;
  lastMetOn: string;
  photo: string | null;
  audio: { file: string; durationMillis: number }[];
  note?: string;
  summary?: string;
  conversations?: Conversation[];
  status?: 'draft';
  storageKey?: string;
  cardInfo?: CardInfo;
  personId?: string;
  participantIds?: string[];
  cardDeleted?: true;
  conversationOnly?: boolean;
  serverCardId?: number;
  reservedPersonId?: number;
  photoUploaded?: boolean;
  sync?: SyncPlan;
};

function validParticipants(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.every(id => typeof id === 'string' && /^[a-zA-Z0-9-]+$/.test(id)) && new Set(ids).size === ids.length;
}

function validSync(plan: SyncPlan, record: SavedRecord) {
  const id = (value: number) => Number.isSafeInteger(value) && value > 0;
  if (!plan || !Number.isFinite(plan.startedAt) || typeof plan.complete !== 'boolean' ||
      !Array.isArray(plan.guestIds) || !plan.guestIds.every(id) || new Set(plan.guestIds).size !== plan.guestIds.length ||
      (plan.missingGuestId !== undefined && !plan.guestIds.includes(plan.missingGuestId)) ||
      !Array.isArray(plan.meetings) || !plan.meetings.every(task => task && (task.localId === 0 || id(task.localId)) &&
        ((!plan.complete && task.serverId === undefined) || (task.serverId !== undefined && id(task.serverId)))) ||
      !Number.isInteger(plan.uploaded) || plan.uploaded < 0 || plan.uploaded > record.audio.length ||
      !Array.isArray(plan.audioKeys) || plan.audioKeys.length !== record.audio.length ||
      (plan.target !== undefined && !(plan.target && id(plan.target.personId) && id(plan.target.cardId)))) return false;
  const keys = [...plan.audioKeys, ...plan.meetings.map(task => task.key)];
  if (plan.cardKey !== undefined) keys.push(plan.cardKey);
  if (plan.photoKey !== undefined) keys.push(plan.photoKey);
  return keys.every(key => typeof key === 'string' && key.length > 0) && new Set(keys).size === keys.length;
}

function accountDirectory(accountKey: string) {
  if (!/^[a-zA-Z0-9-]+$/.test(accountKey)) throw new Error('アカウントIDが不正です。');
  return new Directory(Paths.document, 'karabinder-accounts', accountKey);
}

function root(accountKey: string) {
  return new Directory(accountDirectory(accountKey), 'records');
}

export function recordFileUri(accountKey: string, id: string, name: string) {
  return new File(root(accountKey), id, name).uri;
}

export function savedMediaUri(accountKey: string, record: SavedRecord, name: string) {
  return recordFileUri(accountKey, record.storageKey ?? record.id, name);
}

function validPersonId(id: unknown) {
  return id === undefined || (typeof id === 'string' && /^[a-zA-Z0-9-]+$/.test(id));
}

function edits(directory: Directory) {
  return directory.list().filter((item): item is File => item instanceof File && /^edit-\d+\.json$/.test(item.name))
    .sort((a, b) => revisionOf(b) - revisionOf(a));
}

function revisionOf(file: File) {
  return Number(file.name.slice('edit-'.length, -'.json'.length));
}

function hasContent(record: SavedRecord) {
  return record.photo || record.audio.length || record.note?.trim() || record.summary?.trim() || record.conversations?.length ||
    record.cardInfo?.name.trim() || record.cardInfo?.email.trim();
}

async function readRecord(directory: Directory, id = directory.name, latest = edits(directory)[0]): Promise<SavedRecord> {
  const conversation = new File(directory, 'conversation.json');
  const detached = conversation.exists;
  const metadata = detached ? conversation : latest ?? new File(directory, 'record.json');
  const record = JSON.parse(await metadata.text()) as SavedRecord;
  if (record.version !== 1 || record.id !== id ||
      typeof record.capturedAt !== 'string' || typeof record.lastMetOn !== 'string' ||
      (record.photo !== null && record.photo !== 'photo.jpg') || !Array.isArray(record.audio) ||
      (record.note !== undefined && typeof record.note !== 'string') ||
      (record.summary !== undefined && typeof record.summary !== 'string') ||
      (record.conversations !== undefined && (!Array.isArray(record.conversations) ||
        !record.conversations.every(isConversation))) ||
      !validPersonId(record.personId) ||
      (detached ? record.cardDeleted !== true || record.photo !== null || record.cardInfo !== undefined : record.cardDeleted !== undefined) ||
      (record.participantIds !== undefined && !validParticipants(record.participantIds)) ||
      (record.conversationOnly !== undefined && typeof record.conversationOnly !== 'boolean') ||
      (record.serverCardId !== undefined && (!Number.isSafeInteger(record.serverCardId) || record.serverCardId <= 0)) ||
      (record.reservedPersonId !== undefined && (!Number.isSafeInteger(record.reservedPersonId) || record.reservedPersonId <= 0)) ||
      (record.photoUploaded !== undefined && typeof record.photoUploaded !== 'boolean') ||
      (record.sync !== undefined && !validSync(record.sync, record)) ||
      (record.cardInfo !== undefined && !isCardInfo(record.cardInfo))) {
    throw new Error('記録の形式を読み取れません。');
  }
  for (const clip of record.audio) {
    if (!/^audio-\d+\.m4a$/.test(clip.file) || !Number.isFinite(clip.durationMillis)) {
      throw new Error('音声の情報を読み取れません。');
    }
  }
  const files = record.audio.map(clip => clip.file);
  if (record.photo) files.push(record.photo);
  if ((!detached && !hasContent(record)) || files.some(name => !new File(directory, name).exists)) {
    throw new Error('記録のファイルが見つかりません。');
  }
  // #25 の旧形式で保存された業界は、初回編集時に新しい版に引き継ぐ。
  if (!detached && !latest && !record.serverCardId && !record.status) {
    const industryFile = industryFiles(directory)[0];
    if (industryFile) {
      const industry = JSON.parse(await industryFile.text());
      if (typeof industry !== 'string') throw new Error('業界の形式を読み取れません。');
      record.cardInfo = { ...(record.cardInfo ?? emptyCardInfo), industry };
    }
  }
  const changes = new Directory(directory, 'participants');
  // 同期開始後は送信履歴と一緒に保存した参加者を使う。古い端末編集で上書きしない。
  if (changes.exists && !record.sync) {
    const versions = changes.list().filter(item => item instanceof File && /^\d+\.json$/.test(item.name))
      .sort((a, b) => Number(b.name.slice(0, -5)) - Number(a.name.slice(0, -5)));
    if (versions.length) {
      const ids: unknown = JSON.parse(await (versions[0] as File).text());
      if (!validParticipants(ids)) throw new Error('参加者の情報を読み取れません。');
      record.participantIds = ids;
    }
  }
  return record;
}

function removeCardFiles(directory: Directory) {
  for (const file of [...edits(directory), ...industryFiles(directory)]) file.delete();
  for (const name of ['record.json', 'photo.jpg', '.pending-edit']) {
    const file = new File(directory, name);
    if (file.exists) file.delete();
  }
}

// Rename first so a partial media cleanup can never expose a half-deleted record.
async function removeDirectory(accountKey: string, directory: Directory) {
  const removed = new Directory(root(accountKey), '.removed-' + directory.name);
  await directory.move(removed);
  removed.delete();
}

export function detachedRecord(record: SavedRecord): SavedRecord {
  return { ...record, serverCardId: undefined, reservedPersonId: undefined, photoUploaded: undefined,
    cardInfo: undefined, photo: null, cardDeleted: true, sync: undefined };
}

// サーバーで削除が確定した後だけ、端末にあるOCR名刺から登録時の記録を分離する。
export async function detachServerCard(accountKey: string, id: string, serverId: number) {
  if (!/^[a-zA-Z0-9-]+$/.test(id) || id.toLowerCase() === 'drafts' ||
      !Number.isSafeInteger(serverId) || serverId <= 0) throw new Error('記録IDが不正です。');
  const directory = new Directory(root(accountKey), id);
  const record = await readRecord(directory);
  if (record.serverCardId !== serverId || record.status) throw new Error('削除した名刺と記録が一致しません。');
  const drafts = new Directory(root(accountKey), 'drafts', id);
  if (drafts.exists) drafts.delete();
  const pending = new File(directory, '.pending-conversation');
  await pending.write(JSON.stringify(detachedRecord(record)));
  await pending.move(new File(directory, 'conversation.json'));
  removeCardFiles(directory);
}

export async function deleteCard(accountKey: string, id: string) {
  if (!/^[a-zA-Z0-9-]+$/.test(id) || id.toLowerCase() === 'drafts') throw new Error('記録IDが不正です。');
  const directory = new Directory(root(accountKey), id);
  if (!directory.exists) {
    const removed = new Directory(root(accountKey), '.removed-' + id);
    if (removed.exists) removed.delete();
    return;
  }
  const record = await readRecord(directory);
  if (record.serverCardId || record.conversationOnly) throw new Error('端末内の名刺だけを削除できます。');
  // Completion shadows older draft revisions. Remove those before publishing deletion.
  const drafts = new Directory(root(accountKey), 'drafts', id);
  if (drafts.exists) drafts.delete();
  const links = await loadPersonLinks(accountKey);
  const { records, unreadable } = await loadRecords(accountKey);
  const owner = links.get(id)?.personId ?? record.personId ?? id;
  // サーバーにしか存在しない名刺はローカルの records に現れない。
  const remaining = new Set(records.filter(other => other.id !== id && !other.status &&
    !other.cardDeleted && !other.conversationOnly).map(other => links.get(other.id)?.personId ?? other.personId ?? other.id));
  for (const [key, link] of links) {
    if (key.startsWith('server-')) remaining.add(link.personId);
  }
  const mayRemain = (personId: string) => remaining.has(personId) || /^(server|person)-[0-9]+$/.test(personId);
  // 読み込み時には会話を削除しない。今回の削除で最後の参照が消えると確認できた場合だけ片付ける。
  const orphans = !unreadable && !mayRemain(owner) ? records.filter(other => {
    if (other.status || other.id === id || !(other.cardDeleted || other.conversationOnly)) return false;
    const readers = new Set(other.participantIds);
    if (other.cardDeleted && other.personId && (other.personId === owner || mayRemain(other.personId))) {
      readers.add(other.personId);
    }
    return readers.size === 1 && readers.has(owner);
  }) : [];
  if (!record.cardDeleted && !record.participantIds?.length) {
    await removeDirectory(accountKey, directory);
  } else {
    if (!record.cardDeleted) {
      const conversation: SavedRecord = {
        ...record, personId: owner, cardInfo: undefined, photo: null, cardDeleted: true,
        conversations: undefined, // 追加の面談は登録時の共有会話とは別の記録。
      };
      const pending = new File(directory, '.pending-conversation');
      await pending.write(JSON.stringify(conversation));
      await pending.move(new File(directory, 'conversation.json'));
    }
    // 共有する登録時のアクションだけを残し、削除した名刺に後で追加された面談分は除く。
    const actions = new Directory(directory, 'next-actions');
    if (actions.exists) {
      const previous = edits(actions);
      const items = await readActions('local-' + id, previous[0]);
      const shared = items.filter(item => item.meetingId === 0);
      if (items.length !== shared.length) await saveRevision(actions, previous, shared);
    }
    removeCardFiles(directory);
  }
  for (const other of orphans) await removeDirectory(accountKey, new Directory(root(accountKey), other.id));
}

// Metadata revisions share the original conversation ID and media files.
export async function updateParticipants(accountKey: string, id: string, participantIds: string[]): Promise<SavedRecord> {
  if (!/^[a-zA-Z0-9-]+$/.test(id) || id === 'drafts' || !validParticipants(participantIds)) throw new Error('参加者IDが不正です。');
  const directory = new Directory(root(accountKey), id);
  const record = await readRecord(directory);
  if (record.sync) throw new Error('同期を開始した会話の参加者はサーバーで変更してください。');
  const links = await loadPersonLinks(accountKey);
  const owner = links.get(id)?.personId ?? record.personId ?? id;
  const ids = participantIds.filter(value => value !== owner);
  if ((record.conversationOnly || record.cardDeleted) && !ids.length) {
    const ownerExists = record.cardDeleted && (await loadRecords(accountKey)).records.some(other =>
      !other.status && !other.cardDeleted && !other.conversationOnly &&
      (links.get(other.id)?.personId ?? other.personId ?? other.id) === owner);
    if (!ownerExists) throw new Error('参加者を選んでください。');
  }
  const changes = new Directory(directory, 'participants');
  changes.create({ intermediates: true, idempotent: true });
  const previous = changes.list().filter(item => /^\d+\.json$/.test(item.name)).map(item => Number(item.name.slice(0,-5)));
  lastRevision = Math.max(Date.now(), lastRevision + 1, ...previous.map(value => value + 1));
  const key = String(lastRevision);
  const pending = new File(changes, '.pending-' + key);
  try {
    await pending.write(JSON.stringify(ids));
    await pending.move(new File(changes, key + '.json'));
  } catch (error) {
    if (pending.exists) pending.delete();
    throw error;
  }
  return { ...record, participantIds: ids };
}

function industryFiles(directory: Directory) {
  return directory.list().filter((file): file is File => file instanceof File && /^industry-\d+\.json$/.test(file.name))
    .sort((a, b) => industryRevision(b) - industryRevision(a));
}

function industryRevision(file: File) {
  return Number(file.name.slice('industry-'.length, -'.json'.length));
}

export function updateLocalIndustry(accountKey: string, id: string, value: string) {
  return updateLocalRecord(accountKey, id, { kind: 'industry', text: value });
}

// 写真や録音は元のファイルを参照し続け、書き終わったメタデータだけを公開する。
export async function updateLocalRecord(
  accountKey: string, id: string, edit: Edit | { kind: 'industry'; text: string } |
    { kind: 'conversation'; value: NewConversation },
): Promise<SavedRecord> {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new Error('記録IDが不正です。');
  const directory = new Directory(root(accountKey), id);
  const previous = edits(directory);
  const record = await readRecord(directory, id, previous[0]);
  if (record.sync) throw new Error('同期を開始した記録は送信を完了してからサーバーで編集してください。');
  if (record.status || record.cardDeleted || record.conversationOnly || (record.serverCardId && edit.kind !== 'note') ||
      (edit.kind === 'note' && edit.id !== undefined)) throw new Error('端末内の編集対象ではありません。');
  if (edit.kind === 'conversation') {
    const items = record.conversations ?? [];
    const newId = items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
    const item = { ...edit.value, id: newId };
    if (!isConversation(item)) throw new Error('会話の内容を確認してください。');
    record.conversations = [item, ...items].sort(newestFirst);
  } else if (edit.kind === 'summary' && edit.id !== undefined) {
    const item = record.conversations?.find(conversation => conversation.id === edit.id);
    if (!item) throw new Error('会話が見つかりません。');
    item.summary = edit.text.trim() || null;
  } else if (edit.kind === 'industry') {
    record.cardInfo = { ...(record.cardInfo ?? emptyCardInfo), industry: normalizeIndustry(edit.text) };
  } else if (edit.kind === 'card') {
    record.cardInfo = { ...edit.info, industry: record.cardInfo?.industry };
  } else {
    record[edit.kind] = edit.text;
  }
  if (!hasContent(record)) throw new Error('記録の内容をすべて消すことはできません。');
  await saveRevision(directory, previous, record);
  return record;
}

export async function syncSource(accountKey: string, id: string) {
  if (!/^[a-zA-Z0-9-]+$/.test(id) || id.toLowerCase() === 'drafts') throw new Error('記録IDが不正です。');
  const record = await readRecord(new Directory(root(accountKey), id));
  if (record.status || record.cardDeleted) throw new Error('この記録は送信できません。');
  return record;
}

export async function saveSyncProgress(accountKey: string, record: SavedRecord) {
  const directory = new Directory(root(accountKey), record.id);
  if (!directory.exists || new File(directory, 'conversation.json').exists) throw new Error('記録が見つかりません。');
  await saveRevision(directory, edits(directory), record);
}

async function saveRevision(directory: Directory, previous: File[], data: unknown) {
  const revision = previous.length ? revisionOf(previous[0]) + 1 : 1;
  const pending = new File(directory, '.pending-edit');
  await pending.write(JSON.stringify(data));
  await pending.move(new File(directory, 'edit-' + revision + '.json'));
  for (const file of previous) {
    try { file.delete(); } catch { /* 古い版が残っても最新の版を優先する。 */ }
  }
}

export type NextAction = {
  id: number;
  cardKey: string;
  meetingId: number;
  text: string;
  due: string;
  done: boolean;
};

function checkActions(value: unknown, key: string): asserts value is NextAction[] {
  if (!Array.isArray(value) || value.some(item =>
    !item || item.cardKey !== key || !Number.isSafeInteger(item.id) || item.id < 1 ||
    !Number.isSafeInteger(item.meetingId) || item.meetingId < 0 ||
    (key.startsWith('server-') && item.meetingId === 0) ||
    typeof item.text !== 'string' || !item.text.trim() || item.text.length > 200 ||
    typeof item.due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.due) || !parseMeeting(item.due, '12:00') ||
    typeof item.done !== 'boolean') || new Set(value.map(item => item.id)).size !== value.length) {
    throw new Error('アクションの形式を確認してください。');
  }
}

async function readActions(key: string, file?: File): Promise<NextAction[]> {
  if (!file) return [];
  const items = JSON.parse(await file.text());
  checkActions(items, key);
  return items;
}

// 端末のアクションは記録と一緒に削除・保持する。APIの会話分も端末のアカウント内だけに保存する。
export async function loadNextActions(accountKey: string) {
  const items: NextAction[] = [];
  let unreadable = false;
  for (const parent of [root(accountKey), new Directory(accountDirectory(accountKey), 'server-actions')]) {
    if (!parent.exists) continue;
    const local = parent.name === 'records';
    for (const entry of parent.list()) {
      if (!(entry instanceof Directory) || entry.name === 'drafts' || !/^[a-zA-Z0-9-]+$/.test(entry.name)) continue;
      const directory = local ? new Directory(entry, 'next-actions') : entry;
      try {
        if (!directory.exists) continue;
        const rows = await readActions(local ? 'local-' + entry.name : entry.name, edits(directory)[0]);
        const detached = local && new File(entry, 'conversation.json').exists;
        items.push(...(detached ? rows.filter(row => row.meetingId === 0) : rows));
      } catch { unreadable = true; }
    }
  }
  return { items, unreadable };
}

export async function saveNextActions(accountKey: string, key: string, expected: NextAction[], items: NextAction[]) {
  if (!/^(local-[a-zA-Z0-9-]+|server-[1-9]\d*)$/.test(key) || key === 'local-drafts') {
    throw new Error('保存先を確認してください。');
  }
  checkActions(items, key);
  const local = key.startsWith('local-');
  const parent = local ? new Directory(root(accountKey), key.slice(6)) : undefined;
  if (parent && !parent.exists) throw new Error('記録が見つかりません。');
  const directory = parent ? new Directory(parent, 'next-actions')
    : new Directory(accountDirectory(accountKey), 'server-actions', key);
  if (!directory.exists) directory.create({ intermediates: !local });
  const previous = edits(directory);
  const rows = await readActions(key, previous[0]);
  const detached = parent && new File(parent, 'conversation.json').exists;
  if (detached && items.some(row => row.meetingId !== 0)) throw new Error('会話が見つかりません。');
  const current = detached ? rows.filter(row => row.meetingId === 0) : rows;
  if (JSON.stringify(current) !== JSON.stringify(expected)) throw new Error('一覧を読み直してください。');
  await saveRevision(directory, previous, items);
}

// APIだけにある名刺も扱えるよう、名刺本体には書き込まず、変更した所属だけを保存する。
async function readPersonLinks(latest?: File): Promise<Map<string, PersonLink>> {
  const links = new Map<string, PersonLink>();
  if (!latest) return links;
  const rows = JSON.parse(await latest.text());
  if (!Array.isArray(rows)) throw new Error('人物の関連付けを読み取れません。');
  for (const row of rows) {
    const { cardId, personId, previousId, participantAliases, serverManaged } = row ?? {};
    if (![cardId, personId, previousId].every(id => typeof id === 'string' && validPersonId(id)) ||
        (participantAliases !== undefined && !validParticipants(participantAliases)) ||
        (serverManaged !== undefined && typeof serverManaged !== 'boolean') ||
        links.has(cardId)) throw new Error('人物の関連付けを読み取れません。');
    links.set(cardId, { personId, previousId, participantAliases, ...(serverManaged && { serverManaged }) });
  }
  return links;
}

export async function loadPersonLinks(accountKey: string) {
  const directory = new Directory(accountDirectory(accountKey), 'person-links');
  return readPersonLinks(directory.exists ? edits(directory)[0] : undefined);
}

export class PersonLinksChanged extends Error {}

export async function savePersonLink(
  accountKey: string, cardId: string, link: PersonLink, expected: ReadonlyMap<string, PersonLink>,
  lastCard = false,
) {
  if (![cardId, link.personId, link.previousId].every(id => typeof id === 'string' && validPersonId(id)) ||
      link.personId === link.previousId) throw new Error('人物の変更先を確認してください。');
  const directory = new Directory(accountDirectory(accountKey), 'person-links');
  if (!directory.exists) directory.create({ intermediates: true });
  const previous = edits(directory);
  const links = await readPersonLinks(previous[0]);
  if (links.size !== expected.size || [...links].some(([key, value]) => expected.get(key)?.personId !== value.personId)) {
    throw new PersonLinksChanged();
  }
  // 人物の最後の1枚が移るとき、既存の参加者と下書きからも移動先をたどれるようにする。
  const aliases = new Set(links.get(cardId)?.participantAliases);
  if (lastCard) aliases.add(link.previousId);
  links.set(cardId, { ...link, participantAliases: [...aliases] });
  await saveRevision(directory, previous, [...links].map(([cardId, value]) => ({ cardId, ...value })));
  return links;
}

// サーバーの会話IDと端末の会話IDは別の体系。登録時の記録（0）はOCR名刺でも端末に属する。
function tagDirectory(accountKey: string, cardKey: string, meetingId: number) {
  if (!/^(server-[1-9]\d*|local-[a-zA-Z0-9-]+)$/.test(cardKey) ||
      !Number.isSafeInteger(meetingId) || meetingId < 0) throw new Error('会話を確認してください。');
  return new Directory(accountDirectory(accountKey), 'conversation-tags', cardKey, String(meetingId));
}

function checkTags(value: unknown): asserts value is string[] {
  if (!Array.isArray(value) || !value.every(name => typeof name === 'string' && validTag(name)) ||
      new Set(value).size !== value.length) throw new Error('課題タグの形式を確認してください。');
}

export async function loadConversationTags(accountKey: string, cardKey: string, meetingId: number): Promise<string[]> {
  const directory = tagDirectory(accountKey, cardKey, meetingId);
  const latest = directory.exists && edits(directory)[0];
  if (!latest) return [];
  const tags: unknown = JSON.parse(await latest.text());
  checkTags(tags);
  return tags;
}

// 絞込では保存済みのタグだけを読む。下書きや撮影画像、音声は読み込まない。
export async function loadTagIndex(accountKey: string) {
  const root = new Directory(accountDirectory(accountKey), 'conversation-tags');
  const index = new Map<string, Map<number, string[]>>();
  if (!root.exists) return index;
  for (const card of root.list()) {
    if (!(card instanceof Directory)) continue;
    const meetings = new Map<number, string[]>();
    for (const entry of card.list()) {
      if (!(entry instanceof Directory) || !/^\d+$/.test(entry.name)) continue;
      const id = Number(entry.name);
      const tags = await loadConversationTags(accountKey, card.name, id);
      if (tags.length) meetings.set(id, tags);
    }
    if (meetings.size) index.set(card.name, meetings);
  }
  return index;
}

export async function saveConversationTags(accountKey: string, cardKey: string, meetingId: number, tags: string[]) {
  checkTags(tags);
  const directory = tagDirectory(accountKey, cardKey, meetingId);
  if (!directory.exists) directory.create({ intermediates: true });
  await saveRevision(directory, edits(directory), tags);
}

export async function loadRecords(accountKey: string) {
  const directory = root(accountKey);
  if (!directory.exists) return { records: [] as SavedRecord[], unreadable: 0 };
  const records: SavedRecord[] = [];
  let unreadable = 0;
  for (const entry of directory.list()) {
    if (!(entry instanceof Directory) || entry.name.startsWith('.pending-') || entry.name === 'drafts') continue;
    try {
      if (entry.name.startsWith('.removed-')) {
        entry.delete();
        continue;
      }
      const record = await readRecord(entry);
      records.push(record);
      if (record.cardDeleted) removeCardFiles(entry);
    } catch {
      unreadable += 1;
    }
  }
  const drafts = new Directory(directory, 'drafts');
  // 既存の下書きも、撮影日時ではなく保存時刻（リビジョン番号）の新しい順に復元する。
  const draftRevisions = new Map<string, number>();
  if (drafts.exists) {
    for (const entry of drafts.list()) {
      if (!(entry instanceof Directory) || records.some(record => record.id === entry.name)) continue;
      const revisions = entry.list().filter(item => item instanceof Directory && /^\d+$/.test(item.name))
        .sort((a, b) => Number(b.name) - Number(a.name));
      if (!revisions.length) continue;
      try {
        const latest = revisions[0] as Directory;
        const record = await readRecord(latest, entry.name);
        draftRevisions.set(record.id, Number(latest.name));
        records.push({ ...record, status: 'draft', storageKey: 'drafts/' + entry.name + '/' + latest.name });
      } catch {
        unreadable += 1;
      }
    }
  }
  records.sort((a, b) => (draftRevisions.get(b.id) ?? 0) - (draftRevisions.get(a.id) ?? 0)
    || b.capturedAt.localeCompare(a.capturedAt));
  return { records, unreadable };
}

export async function saveRecord(
  accountKey: string, id: string, capturedAt: Date, photoUri: string | null, audio: AudioClip[], note = '',
  cardInfo?: CardInfo, serverCardId?: number, personId?: string, participantIds: string[] = [],
  photoUploaded?: boolean,
): Promise<SavedRecord> {
  const directory = root(accountKey);
  const saved = await writeRecord(directory, id, id, capturedAt, photoUri, audio, note, cardInfo,
    { serverCardId, personId, participantIds, photoUploaded });
  // 完成版の公開後だけ、この登録の一時コピーを解放する。
  const drafts = new Directory(directory, 'drafts', id);
  try {
    if (drafts.exists) drafts.delete();
  } catch {
    // 片付けが失敗しても完成版が優先される。
  }
  return saved;
}

let lastRevision = 0;
export async function saveDraft(
  accountKey: string, id: string, capturedAt: Date, photoUri: string | null, audio: AudioClip[], note: string,
  cardInfo?: CardInfo, serverCardId?: number, photoUploaded?: boolean, personId?: string, participantIds: string[] = [],
  reservedPersonId?: number,
): Promise<SavedRecord> {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new Error('記録IDが不正です。');
  const directory = new Directory(root(accountKey), 'drafts', id);
  const previous = directory.exists
    ? directory.list().filter(item => /^\d+$/.test(item.name)).map(item => Number(item.name)) : [];
  lastRevision = Math.max(Date.now(), lastRevision + 1, ...previous.map(value => value + 1));
  const revision = String(lastRevision);
  const record = await writeRecord(directory, revision, id, capturedAt, photoUri, audio, note, cardInfo,
    { serverCardId, photoUploaded, personId, participantIds, reservedPersonId });
  return { ...record, status: 'draft', storageKey: 'drafts/' + id + '/' + revision };
}

async function writeRecord(
  directory: Directory, key: string, id: string, capturedAt: Date,
  photoUri: string | null, audio: AudioClip[], note: string, cardInfo: CardInfo | undefined,
  links: Pick<SavedRecord, 'serverCardId' | 'photoUploaded' | 'personId' | 'participantIds' | 'reservedPersonId'>,
): Promise<SavedRecord> {
  if (!validParticipants(links.participantIds)) throw new Error('参加者IDが不正です。');
  const participantIds = links.participantIds.filter(person => person !== (links.personId ?? id));
  if (!validPersonId(links.personId)) throw new Error('人物IDが不正です。');
  if (!/^[a-zA-Z0-9-]+$/.test(id) || (!photoUri && audio.length === 0 && !note.trim() && !cardInfo?.name.trim() && !cardInfo?.email.trim())) {
    throw new Error('保存する写真または音声が必要です。');
  }
  directory.create({ intermediates: true, idempotent: true });
  const destination = new Directory(directory, key);
  if (destination.exists) return readRecord(destination, id);
  const pending = new Directory(directory, '.pending-' + key);
  // A retry replaces only this registration's incomplete copy.
  if (pending.exists) pending.delete();
  pending.create();
  const record: SavedRecord = {
    version: 1, id, capturedAt: capturedAt.toISOString(), note, cardInfo, ...links,
    participantIds,
    conversationOnly: participantIds.length > 0 && !photoUri && !cardInfo?.name.trim() && !cardInfo?.email.trim(),
    lastMetOn: [
      capturedAt.getFullYear(), String(capturedAt.getMonth() + 1).padStart(2, '0'),
      String(capturedAt.getDate()).padStart(2, '0'),
    ].join('-'),
    photo: photoUri ? 'photo.jpg' : null,
    audio: audio.map((clip, index) => ({ file: 'audio-' + index + '.m4a', durationMillis: clip.durationMillis })),
  };
  if (photoUri) await new File(photoUri).copy(new File(pending, 'photo.jpg'));
  for (let index = 0; index < audio.length; index += 1) {
    await new File(audio[index].uri).copy(new File(pending, record.audio[index].file));
  }
  await new File(pending, 'record.json').write(JSON.stringify(record));
  // Publish the complete directory only after all media and metadata are written.
  await pending.move(destination);
  return record;
}
