import { localDay, normalizeTag, parseMeeting, type Conversation } from './conversations';
import { localHits, matchesContact, type ConversationHit } from './cardSearch';
import type { ContactCard } from './sampleCards';

export type CardFilter = { industry: string; tag: string; from: string; to: string };
export const emptyFilter: CardFilter = { industry: '', tag: '', from: '', to: '' };
export type TagIndex = Map<string, Map<number, string[]>>;
export type MeetingDates = Map<number, Pick<Conversation, 'id' | 'met_at' | 'tags'>[]>;
export type CardMatch = { card: ContactCard; day: string; meetingId?: number; hit?: ConversationHit };
export type AppliedFilter = { filter: CardFilter; index: TagIndex; history: MeetingDates };

export function filterDay(input: string) {
  if (!input.trim()) return '';
  const value = parseMeeting(input, '12:00');
  return value && localDay(new Date(value));
}

export function filterLabel(filter: CardFilter) {
  const { industry, tag, from, to } = filter;
  const period = from === to ? from : from + '〜' + to;
  return [industry, tag && '#' + tag, period].filter(Boolean).join('・');
}

function original(card: ContactCard) {
  return !!(card.summary || card.note || card.audioClips?.length);
}

export function filterChoices(cards: ContactCard[], index: TagIndex) {
  const industries = new Set<string>();
  const tags = new Set<string>();
  for (const card of cards) {
    if (card.industry) industries.add(card.industry);
    card.tags?.forEach(name => tags.add(name));
    for (const key of ['local-' + card.id, 'server-' + card.serverCardId]) {
      index.get(key)?.forEach(names => names.forEach(name => tags.add(name)));
    }
  }
  return { industries: [...industries].sort(), tags: [...tags].sort() };
}

function inRange(day: string, filter: CardFilter) {
  return (!filter.from || day >= filter.from) && (!filter.to || day <= filter.to);
}

function commonTag(card: ContactCard, tag: string) {
  return !tag || card.tags?.includes(tag);
}

// 一覧には名刺共通タグだけがある。会話タグや過去の日付の照合は履歴を使う。
export function needsMeetings(card: ContactCard, filter: CardFilter, index: TagIndex) {
  if (!card.serverCardId || (filter.industry && filter.industry !== card.industry)) return false;
  if (!commonTag(card, filter.tag)) {
    const saved = index.get('server-' + card.serverCardId);
    return !!card.lastConversationAt || !!saved && [...saved.values()].some(tags => tags.includes(filter.tag));
  }
  if (!filter.to || !card.lastConversationAt) return false;
  const last = localDay(new Date(card.lastConversationAt));
  // 登録時のメモが期間より新しい場合も、詳細で該当の会話を選べるようIDを取得する。
  return last > filter.to || (original(card) && card.lastMetOn > filter.to && inRange(last, filter));
}

function matchCard(card: ContactCard, filter: CardFilter, index: TagIndex, history: MeetingDates, hit?: ConversationHit) {
  if (card.shared || card.isDraft || card.isSample || (filter.industry && card.industry !== filter.industry)) return;
  const common = commonTag(card, filter.tag);
  const local = index.get('local-' + card.id);
  const server = card.serverCardId;
  const dates = server ? history.get(server) : card.conversations;
  const matches: CardMatch[] = [];
  const add = (day: string, meetingId?: number) => {
    if (hit && hit.meetingId !== meetingId) return;
    if (inRange(day, filter)) matches.push({ card, day, meetingId, hit });
  };
  const tags = server ? index.get('server-' + server) : local;
  const tagged = (item: Pick<Conversation, 'id' | 'tags'>) =>
    tags?.get(item.id)?.includes(filter.tag) || item.tags?.some(tag => tag.name === filter.tag);
  if (server && hit && hit.meetingId !== 0) {
    if (common || dates?.some(item => item.id === hit.meetingId && tagged(item))) {
      if (hit.day || (!filter.from && !filter.to)) add(hit.day ?? card.lastMetOn, hit.meetingId);
    }
    return matches[0];
  }
  for (const item of dates ?? []) {
    if (common || tagged(item)) add(localDay(new Date(item.met_at)), item.id);
  }
  if (!dates && common && card.lastConversationAt) add(localDay(new Date(card.lastConversationAt)));
  if (original(card)) {
    if (common || local?.get(0)?.includes(filter.tag)) add(card.lastMetOn, 0);
  } else if (common && !dates?.length && !card.lastConversationAt) {
    add(card.lastMetOn);
  }
  return matches.sort((a, b) => b.day.localeCompare(a.day))[0];
}

export function filterPeople(cards: ContactCard[], query: string, applied?: AppliedFilter,
  remote?: ReadonlyMap<number, ConversationHit>) {
  // 同じ人の古い名刺の業界と、新しい名刺の会話を組み合わせて一致させない。
  const result: { person: ContactCard; matches: CardMatch[] }[] = [];
  const filter = applied && { ...applied.filter, tag: normalizeTag(applied.filter.tag) };
  const keyword = query.trim().toLowerCase();
  // 氏名・会社名、端末内の部分一致、サーバーの類似度順。同じ人は先頭の一致から開く。
  const rank = (match: CardMatch) => match.hit?.rank ?? -2;
  const compare = (a: CardMatch, b: CardMatch) => rank(a) - rank(b) || (applied ? b.day.localeCompare(a.day) : 0);
  for (const person of cards) {
    const matches: CardMatch[] = [];
    for (const card of person.history ?? [person]) {
      const candidates: (ConversationHit | undefined)[] = localHits(card, keyword);
      const related = card.serverCardId && !card.isDraft && remote?.get(card.serverCardId);
      if (related) candidates.push(related);
      if (matchesContact(card, keyword)) candidates.push(undefined);
      for (const hit of candidates) {
        const match = applied && filter ? matchCard(card, filter, applied.index, applied.history, hit)
          : { card, day: card.lastMetOn, meetingId: hit?.meetingId, hit };
        if (match) { matches.push(match); break; }
      }
    }
    if (matches.length) {
      matches.sort(compare);
      result.push({ person, matches });
    }
  }
  return result.sort((a, b) => compare(a.matches[0], b.matches[0]));
}
