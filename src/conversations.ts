export type ConversationTag = { id: number; name: string };
export type Recording = { id: number; position: number; audio_url: string };

export type Conversation = {
  id: number;
  card_id?: number | null;
  participant_card_ids?: number[];
  note?: string | null;
  tags?: ConversationTag[];
  audio_url?: string | null;
  recording_count?: number;
  recordings?: Recording[];
  pain_points?: string[];
  transcript?: string | null;
  met_at: string;
  event_name?: string | null;
  summary?: string | null;
};

export type NewConversation = {
  met_at: string;
  event_name: string | null;
  summary: string | null;
};

// バックエンドのタグと同じく全半角と前後の空白を統一し、英字の大小は区別する。
export function normalizeTag(name: string) {
  return name.normalize('NFKC').trim();
}

export function validTag(name: string) {
  return !!name && name === normalizeTag(name) && [...name].length <= 50 && !/[\r\n\0]/.test(name);
}

export function isTagList(value: unknown): value is ConversationTag[] {
  return Array.isArray(value) && value.every(tag =>
    Number.isSafeInteger(tag?.id) && tag.id > 0 && typeof tag.name === 'string' && validTag(tag.name)) &&
    new Set(value.map(tag => tag.id)).size === value.length &&
    new Set(value.map(tag => tag.name)).size === value.length;
}

export function tagSuggestions(meeting: Conversation, originalNote?: string) {
  const text = [meeting.summary, meeting.id === 0 ? originalNote : ''].join('\n').normalize('NFKC');
  const hashtags = Array.from(text.matchAll(/#([^\s#、。！？,!?]+)/gu), match => match[1]);
  return [...new Set([...(meeting.pain_points ?? []), ...hashtags].map(normalizeTag).filter(Boolean))];
}

export function newestFirst(a: Conversation, b: Conversation) {
  return Date.parse(b.met_at) - Date.parse(a.met_at) || b.id - a.id;
}

function two(value: number) {
  return String(value).padStart(2, '0');
}

// APIのUTC日時を端末の暦日に戻す。深夜の会話も一覧と詳細で同じ日に表示する。
export function localDay(date: Date) {
  return [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
}

export function localTime(date: Date) {
  return two(date.getHours()) + ':' + two(date.getMinutes());
}

export function conversationDate(value: string) {
  const date = new Date(value);
  return localDay(date).replace(/-/g, '/') + ' ' + localTime(date);
}

export function parseMeeting(day: string, time: string) {
  const parts = /^(\d{4})[-/]?(\d{2})[-/]?(\d{2})$/.exec(day.normalize('NFKC').trim());
  const clock = /^(\d{1,2}):?(\d{2})$/.exec(time.normalize('NFKC').trim());
  if (!parts || !clock) return null;
  const [, year, month, date] = parts.map(Number);
  const [, hour, minute] = clock.map(Number);
  const meeting = new Date(year, month - 1, date, hour, minute);
  if (meeting.getFullYear() !== year || meeting.getMonth() !== month - 1 || meeting.getDate() !== date ||
      meeting.getHours() !== hour || meeting.getMinutes() !== minute) return null;
  return meeting.toISOString();
}

export function isCardIdList(ids: unknown): ids is number[] {
  return Array.isArray(ids) && ids.every(id => Number.isSafeInteger(id) && id > 0) &&
    new Set(ids).size === ids.length;
}

// 会話単体の応答では card_id は最小の名刺ID。旧APIだけは単一の card_id で照合する。
export function includesCard(item: Pick<Conversation, 'card_id' | 'participant_card_ids'>, cardId: number) {
  const ids = item.participant_card_ids;
  return ids === undefined ? item.card_id === cardId : isCardIdList(ids) && ids.includes(cardId);
}

export function isConversation(value: unknown): value is Conversation {
  if (!value || typeof value !== 'object') return false;
  const item = value as Conversation;
  return Number.isSafeInteger(item.id) && item.id > 0 &&
    (item.recording_count === undefined || (Number.isSafeInteger(item.recording_count) && item.recording_count >= 0)) &&
    (item.recordings === undefined || (Array.isArray(item.recordings) && item.recordings.every(clip =>
      Number.isSafeInteger(clip?.id) && clip.id > 0 && Number.isSafeInteger(clip.position) && clip.position > 0 &&
      clip.audio_url === '/conversations/' + item.id + '/recordings/' + clip.id))) &&
    (item.participant_card_ids === undefined || isCardIdList(item.participant_card_ids)) &&
    (item.note == null || typeof item.note === 'string') &&
    (item.transcript == null || typeof item.transcript === 'string') &&
    (item.tags === undefined || isTagList(item.tags)) &&
    (item.pain_points === undefined || (Array.isArray(item.pain_points) &&
      item.pain_points.every(point => typeof point === 'string'))) &&
    typeof item.met_at === 'string' && Number.isFinite(Date.parse(item.met_at)) &&
    (item.event_name == null || typeof item.event_name === 'string') &&
    (item.summary == null || typeof item.summary === 'string');
}
