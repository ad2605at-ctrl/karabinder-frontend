import { Directory, File, Paths } from 'expo-file-system';
import { isCardInfo, type CardInfo } from './cardInfo';

export type AudioClip = { uri: string; durationMillis: number };
export type SavedRecord = {
  version: 1;
  id: string;
  capturedAt: string;
  lastMetOn: string;
  photo: string | null;
  audio: { file: string; durationMillis: number }[];
  note?: string;
  status?: 'draft';
  storageKey?: string;
  cardInfo?: CardInfo;
  personId?: string;
  participantIds?: string[];
  cardDeleted?: true;
};

function validParticipants(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.every(id => typeof id === 'string' && /^[a-zA-Z0-9-]+$/.test(id)) && new Set(ids).size === ids.length;
}

function root() {
  return new Directory(Paths.document, 'karabinder-records');
}

export function recordFileUri(id: string, name: string) {
  return new File(root(), id, name).uri;
}

export function savedMediaUri(record: SavedRecord, name: string) {
  return recordFileUri(record.storageKey ?? record.id, name);
}

async function readRecord(directory: Directory, id = directory.name): Promise<SavedRecord> {
  const conversation = new File(directory, 'conversation.json');
  const detached = conversation.exists;
  const metadata = detached ? conversation : new File(directory, 'record.json');
  const record = JSON.parse(await metadata.text()) as SavedRecord;
  if (record.version !== 1 || record.id !== id ||
      (detached ? record.cardDeleted !== true || record.photo !== null || record.cardInfo !== undefined : record.cardDeleted !== undefined) ||
      typeof record.capturedAt !== 'string' || typeof record.lastMetOn !== 'string' ||
      (record.photo !== null && record.photo !== 'photo.jpg') || !Array.isArray(record.audio) ||
      (record.note !== undefined && typeof record.note !== 'string') ||
      (record.cardInfo !== undefined && !isCardInfo(record.cardInfo)) ||
      (record.participantIds !== undefined && !validParticipants(record.participantIds)) ||
      (record.personId !== undefined && !/^[a-zA-Z0-9-]+$/.test(record.personId))) {
    throw new Error('記録の形式を読み取れません。');
  }
  for (const clip of record.audio) {
    if (!/^audio-\d+\.m4a$/.test(clip.file) || !Number.isFinite(clip.durationMillis)) {
      throw new Error('音声の情報を読み取れません。');
    }
  }
  const files = record.audio.map(clip => clip.file);
  if (record.photo) files.push(record.photo);
  if ((!files.length && !record.note?.trim() && !record.cardInfo?.name.trim() && !record.cardDeleted) || files.some(name => !new File(directory, name).exists)) {
    throw new Error('記録のファイルが見つかりません。');
  }
  const changes = new Directory(directory, 'participants');
  if (changes.exists) {
    const versions = changes.list().filter(item => item instanceof File && /^\d+\.json$/.test(item.name))
      .sort((a, b) => b.name.localeCompare(a.name));
    if (versions.length) {
      const ids: unknown = JSON.parse(await (versions[0] as File).text());
      if (!validParticipants(ids)) throw new Error('参加者の情報を読み取れません。');
      record.participantIds = ids;
    }
  }
  return record;
}

function removeCardFiles(directory: Directory) {
  for (const name of ['record.json', 'photo.jpg']) {
    const file = new File(directory, name);
    if (file.exists) file.delete();
  }
}

// Rename first so a partial media cleanup can never expose a half-deleted record.
async function removeDirectory(directory: Directory) {
  const removed = new Directory(root(), '.removed-' + directory.name);
  await directory.move(removed);
  removed.delete();
}

export async function deleteCard(id: string) {
  if (!/^[a-zA-Z0-9-]+$/.test(id) || id.toLowerCase() === 'drafts') throw new Error('記録IDが不正です。');
  const directory = new Directory(root(), id);
  if (!directory.exists) {
    const removed = new Directory(root(), '.removed-' + id);
    if (removed.exists) removed.delete();
    return;
  }
  const record = await readRecord(directory);
  // Completion shadows older draft revisions. Remove those before publishing deletion.
  const drafts = new Directory(root(), 'drafts', id);
  if (drafts.exists) drafts.delete();
  if (!record.cardDeleted) {
    let keepConversation = false;
    const participants = record.participantIds ?? [];
    if (participants.length) {
      const { records, unreadable } = await loadRecords();
      keepConversation = unreadable > 0 || records.some(other => !other.status && !other.cardDeleted &&
        participants.includes(other.personId ?? other.id));
    }
    if (!keepConversation) {
      await removeDirectory(directory);
      return;
    }
    const conversation: SavedRecord = { ...record, cardInfo: undefined, photo: null, cardDeleted: true };
    const pending = new File(directory, '.pending-conversation');
    await pending.write(JSON.stringify(conversation));
    await pending.move(new File(directory, 'conversation.json'));
  }
  removeCardFiles(directory);
}

// Metadata revisions share the original conversation ID and media files.
export async function updateParticipants(id: string, participantIds: string[]): Promise<SavedRecord> {
  if (!/^[a-zA-Z0-9-]+$/.test(id) || !validParticipants(participantIds)) throw new Error('参加者IDが不正です。');
  const directory = new Directory(root(), id);
  const record = await readRecord(directory);
  const ids = participantIds.filter(value => value !== (record.personId ?? record.id));
  const changes = new Directory(directory, 'participants');
  changes.create({intermediates:true, idempotent:true});
  const previous = changes.list().filter(item => /^\d+\.json$/.test(item.name)).map(item => Number(item.name.slice(0,-5)));
  lastRevision = Math.max(Date.now(), lastRevision + 1, ...previous.map(value => value + 1));
  const key = String(lastRevision);
  const pending = new File(changes, '.pending-' + key);
  await pending.write(JSON.stringify(ids));
  await pending.move(new File(changes, key + '.json'));
  return {...record, participantIds:ids};
}

export async function loadRecords() {
  const directory = root();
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
  // A retained conversation has no remaining readers after the last participant's
  // last card is deleted. Only discard it when all completed records were readable.
  const people = new Set(records.filter(record => !record.cardDeleted).map(record => record.personId ?? record.id));
  if (!unreadable) {
    for (const record of records.filter(record => record.cardDeleted)) {
      if ([record.personId ?? record.id, ...record.participantIds ?? []].some(id => people.has(id))) continue;
      try {
        await removeDirectory(new Directory(directory, record.id));
        records.splice(records.indexOf(record), 1);
      } catch {
        unreadable += 1;
      }
    }
  }
  const drafts = new Directory(directory, 'drafts');
  if (drafts.exists) {
    for (const entry of drafts.list()) {
      if (!(entry instanceof Directory) || records.some(record => record.id === entry.name)) continue;
      const revisions = entry.list().filter(item => item instanceof Directory && /^\d+$/.test(item.name))
        .sort((a, b) => b.name.localeCompare(a.name));
      if (!revisions.length) continue;
      try {
        const latest = revisions[0] as Directory;
        const record = await readRecord(latest, entry.name);
        records.push({ ...record, status: 'draft', storageKey: 'drafts/' + entry.name + '/' + latest.name });
      } catch {
        unreadable += 1;
      }
    }
  }
  records.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  return { records, unreadable };
}

export async function saveRecord(
  id: string, capturedAt: Date, photoUri: string | null, audio: AudioClip[], note = '', cardInfo?: CardInfo, personId?: string, participantIds: string[] = [],
): Promise<SavedRecord> {
  return writeRecord(root(), id, id, capturedAt, photoUri, audio, note, cardInfo, personId, participantIds);
}

let lastRevision = 0;
export async function saveDraft(
  id: string, capturedAt: Date, photoUri: string | null, audio: AudioClip[], note: string, cardInfo?: CardInfo, personId?: string, participantIds: string[] = [],
): Promise<SavedRecord> {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new Error('記録IDが不正です。');
  const directory = new Directory(root(), 'drafts', id);
  const previous = directory.exists
    ? directory.list().filter(item => /^\d+$/.test(item.name)).map(item => Number(item.name)) : [];
  lastRevision = Math.max(Date.now(), lastRevision + 1, ...previous.map(value => value + 1));
  const revision = String(lastRevision);
  const record = await writeRecord(directory, revision, id, capturedAt, photoUri, audio, note, cardInfo, personId, participantIds);
  return { ...record, status: 'draft', storageKey: 'drafts/' + id + '/' + revision };
}

async function writeRecord(
  directory: Directory, key: string, id: string, capturedAt: Date,
  photoUri: string | null, audio: AudioClip[], note: string, cardInfo?: CardInfo, personId?: string, participantIds: string[] = [],
): Promise<SavedRecord> {
  if (personId !== undefined && !/^[a-zA-Z0-9-]+$/.test(personId)) throw new Error('人物IDが不正です。');
  if (!validParticipants(participantIds)) throw new Error('参加者IDが不正です。');
  if (!/^[a-zA-Z0-9-]+$/.test(id) || (!photoUri && audio.length === 0 && !note.trim() && !cardInfo?.name.trim())) {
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
    version: 1, id, capturedAt: capturedAt.toISOString(), note, cardInfo, personId,
    participantIds: participantIds.filter(value => value !== (personId ?? id)),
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
