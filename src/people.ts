import type { CardInfo } from './cardInfo';
import type { ContactCard } from './sampleCards';

export type Person = { id: string; cards: ContactCard[] };
export type Candidate = { person: Person; matched: ContactCard };

// 名刺のIDは変えず、利用者が明示的に選んだ人物IDだけでまとめる。
export function collectPeople(cards: ContactCard[]): Person[] {
  const groups = new Map<string, Person>();
  for (const card of cards) {
    if (card.isDraft || card.isSample) continue;
    const id = card.personId ?? String(card.id);
    const group = groups.get(id);
    if (group) group.cards.push(card);
    else groups.set(id, { id, cards: [card] });
  }
  for (const person of groups.values()) {
    person.cards.sort((a, b) =>
      Date.parse(b.capturedAt ?? b.lastMetOn) - Date.parse(a.capturedAt ?? a.lastMetOn));
  }
  return [...groups.values()];
}

function normalize(value?: string | null) {
  return (value ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

export function findCandidates(info: CardInfo, people: Person[]): Candidate[] {
  const name = normalize(info.name);
  const email = normalize(info.email);
  if (!name && !email) return [];
  const candidates: Candidate[] = [];
  for (const person of people) {
    // 改姓・転職前の名刺も調べ、同じ人物を複数回表示しない。
    const matched = person.cards.find(card => email && email === normalize(card.email))
      ?? person.cards.find(card => name && name === normalize(card.name));
    if (matched) candidates.push({ person, matched });
  }
  return candidates;
}
