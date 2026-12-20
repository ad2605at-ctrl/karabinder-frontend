import { localDay, normalizeTag, parseMeeting, type Conversation } from './conversations';
import { searchCards } from './cardSearch';
import type { ContactCard } from './sampleCards';

export type CardFilter = { industry: string; tag: string; from: string; to: string };
export const emptyFilter: CardFilter = { industry: '', tag: '', from: '', to: '' };
export type TagIndex = Map<string, Map<number, string[]>>;
export type MeetingDates = Map<number, Pick<Conversation, 'id' | 'met_at'>[]>;
export type CardMatch = { card: ContactCard; day: string; meetingId?: number };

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

// 一覧の最終会話日だけでは判断できない名刺だけ、履歴のIDと日付を確認する。
export function needsMeetings(card: ContactCard, filter: CardFilter, index: TagIndex) {
  if (!card.serverCardId || (filter.industry && filter.industry !== card.industry)) return false;
  if (!commonTag(card, filter.tag)) {
    const saved = index.get('server-' + card.serverCardId);
    return !!saved && [...saved.values()].some(tags => tags.includes(filter.tag));
  }
  if (!filter.to || !card.lastConversationAt) return false;
  const last = localDay(new Date(card.lastConversationAt));
  // 登録時のメモが期間より新しい場合も、詳細で該当の会話を選べるようIDを取得する。
  return last > filter.to || (original(card) && card.lastMetOn > filter.to && inRange(last, filter));
}

function matchCard(card: ContactCard, filter: CardFilter, index: TagIndex, history: MeetingDates) {
  if (card.shared || card.isDraft || card.isSample || (filter.industry && card.industry !== filter.industry)) return;
  const common = commonTag(card, filter.tag);
  const local = index.get('local-' + card.id);
  const server = card.serverCardId;
  const dates = server ? history.get(server) : card.conversations;
  const matches: CardMatch[] = [];
  const add = (day: string, meetingId?: number) => {
    if (inRange(day, filter)) matches.push({ card, day, meetingId });
  };
  const tags = server ? index.get('server-' + server) : local;
  for (const item of dates ?? []) {
    if (common || tags?.get(item.id)?.includes(filter.tag)) add(localDay(new Date(item.met_at)), item.id);
  }
  if (!dates && common && card.lastConversationAt) add(localDay(new Date(card.lastConversationAt)));
  if (original(card)) {
    if (common || local?.get(0)?.includes(filter.tag)) add(card.lastMetOn, 0);
  } else if (common && !dates?.length && !card.lastConversationAt) {
    add(card.lastMetOn);
  }
  return matches.sort((a, b) => b.day.localeCompare(a.day))[0];
}

export function filterPeople(cards: ContactCard[], query: string, filter: CardFilter,
  index: TagIndex, history: MeetingDates) {
  // 同じ人の古い名刺の業界と、新しい名刺の会話を組み合わせて一致させない。
  const result: { person: ContactCard; matches: CardMatch[] }[] = [];
  const normalized = { ...filter, tag: normalizeTag(filter.tag) };
  for (const person of cards) {
    const matches: CardMatch[] = [];
    for (const card of searchCards(person.history ?? [person], query)) {
      const match = matchCard(card, normalized, index, history);
      if (match) matches.push(match);
    }
    if (matches.length) {
      matches.sort((a, b) => b.day.localeCompare(a.day));
      result.push({ person, matches });
    }
  }
  return result.sort((a, b) => b.matches[0].day.localeCompare(a.matches[0].day));
}
