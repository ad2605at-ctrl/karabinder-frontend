import type { ContactCard } from './sampleCards';

export function searchCards(cards: readonly ContactCard[], query: string) {
  const keyword = query.trim().toLowerCase();
  if (!keyword) return cards;
  return cards.filter(card =>
    card.name.toLowerCase().includes(keyword) || card.company?.toLowerCase().includes(keyword)
  );
}
