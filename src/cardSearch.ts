import type { ContactCard } from './sampleCards';

export function searchCards(cards: readonly ContactCard[], query: string) {
  const keyword = query.trim().toLowerCase();
  if (!keyword) return cards;
  const matches = (card: ContactCard) =>
    card.name.toLowerCase().includes(keyword) || card.company?.toLowerCase().includes(keyword);
  return cards.filter(card => matches(card) || card.history?.some(matches));
}
