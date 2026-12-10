import { Directory, File, Paths } from 'expo-file-system';

export type AudioClip = { uri: string; durationMillis: number };
export type SavedRecord = {
  version: 1;
  id: string;
  capturedAt: string;
  lastMetOn: string;
  photo: string | null;
  audio: { file: string; durationMillis: number }[];
  note?: string;
};

function root(accountKey: string) {
  if (!/^[a-zA-Z0-9-]+$/.test(accountKey)) throw new Error('アカウントIDが不正です。');
  return new Directory(Paths.document, 'karabinder-accounts', accountKey, 'records');
}

export function recordFileUri(accountKey: string, id: string, name: string) {
  return new File(root(accountKey), id, name).uri;
}

async function readRecord(directory: Directory): Promise<SavedRecord> {
  const record = JSON.parse(await new File(directory, 'record.json').text()) as SavedRecord;
  if (record.version !== 1 || record.id !== directory.name ||
      typeof record.capturedAt !== 'string' || typeof record.lastMetOn !== 'string' ||
      (record.photo !== null && record.photo !== 'photo.jpg') || !Array.isArray(record.audio) ||
      (record.note !== undefined && typeof record.note !== 'string')) {
    throw new Error('記録の形式を読み取れません。');
  }
  for (const clip of record.audio) {
    if (!/^audio-\d+\.m4a$/.test(clip.file) || !Number.isFinite(clip.durationMillis)) {
      throw new Error('音声の情報を読み取れません。');
    }
  }
  const files = record.audio.map(clip => clip.file);
  if (record.photo) files.push(record.photo);
  if ((!files.length && !record.note?.trim()) || files.some(name => !new File(directory, name).exists)) {
    throw new Error('記録のファイルが見つかりません。');
  }
  return record;
}

export async function loadRecords(accountKey: string) {
  const directory = root(accountKey);
  if (!directory.exists) return { records: [] as SavedRecord[], unreadable: 0 };
  const records: SavedRecord[] = [];
  let unreadable = 0;
  for (const entry of directory.list()) {
    if (!(entry instanceof Directory) || entry.name.startsWith('.pending-')) continue;
    try {
      records.push(await readRecord(entry));
    } catch {
      unreadable += 1;
    }
  }
  records.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  return { records, unreadable };
}

export async function saveRecord(
  accountKey: string, id: string, capturedAt: Date, photoUri: string | null, audio: AudioClip[], note = '',
): Promise<SavedRecord> {
  if (!/^[a-zA-Z0-9-]+$/.test(id) || (!photoUri && audio.length === 0 && !note.trim())) {
    throw new Error('保存する写真または音声が必要です。');
  }
  const directory = root(accountKey);
  directory.create({ intermediates: true, idempotent: true });
  const destination = new Directory(directory, id);
  if (destination.exists) return readRecord(destination);
  const pending = new Directory(directory, '.pending-' + id);
  // A retry replaces only this registration's incomplete copy.
  if (pending.exists) pending.delete();
  pending.create();
  const record: SavedRecord = {
    version: 1, id, capturedAt: capturedAt.toISOString(), note,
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
