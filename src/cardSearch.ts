import type { ContactCard } from './sampleCards';

export type ConversationHit = {
  meetingId: number;
  label: string;
  text: string;
  rank: number;
  day?: string;
};

export function matchesContact(card: ContactCard, keyword: string) {
  return !keyword || card.name.toLowerCase().includes(keyword) || !!card.company?.toLowerCase().includes(keyword);
}

// 登録時の会話はID 0。共有先の履歴には、その会話だけが含まれる。
export function localHits(card: ContactCard, keyword: string): ConversationHit[] {
  const hits: ConversationHit[] = [];
  if (!keyword || card.isDraft || card.isSample) return hits;
  function add(meetingId: number, label: string, text?: string | null) {
    if (!text) return;
    const start = text.toLowerCase().indexOf(keyword);
    if (start < 0) return;
    const excerpt = start > 15 ? '…' + text.slice(start - 12) : text;
    hits.push({ meetingId, label, text: excerpt.trim().replace(/\s+/g, ' '), rank: -1 });
  }
  add(0, 'メモ', card.note);
  add(0, '要約', card.summary);
  for (const meeting of card.conversations ?? []) {
    add(meeting.id, '要約', meeting.summary);
    add(meeting.id, 'イベント', meeting.event_name);
  }
  return hits;
}

export function searchCards(cards: readonly ContactCard[], query: string) {
  const keyword = query.trim().toLowerCase();
  if (!keyword) return cards;
  const matches = (card: ContactCard) => matchesContact(card, keyword);
  return cards.filter(card => matches(card) || card.history?.some(matches));
}
