import type { ContactCard } from './sampleCards';

export type Person = { id: string; cards: ContactCard[] };
export type Candidate = { person: Person; matched: ContactCard };
export type PersonLink = { personId: string; previousId: string };

export function serverPersonKey(card: ContactCard) {
  return card.serverPersonId ? 'person-' + card.serverPersonId : undefined;
}

// 旧版で最初の名刺IDが人物IDになっている場合も、既存のまとまりを維持する。
export function collectPeople(cards: ContactCard[], links: ReadonlyMap<string, PersonLink> = new Map()): Person[] {
  const groups = new Map<string, Person>();
  const localGroups = new Set([...links.values()].flatMap(link => [link.personId, link.previousId]));
  for (const card of cards) {
    if (!card.isDraft && !card.isSample && card.personId && !links.has(String(card.id))) localGroups.add(card.personId);
  }
  for (const card of cards) {
    if (card.isDraft || card.isSample) continue;
    const key = String(card.id);
    const id = links.get(key)?.personId ?? card.personId ?? (localGroups.has(key) ? key : serverPersonKey(card) ?? key);
    const group = groups.get(id);
    if (group) group.cards.push(card);
    else groups.set(id, { id, cards: [card] });
  }
  for (const person of groups.values()) {
    person.cards.sort((a, b) =>
      Date.parse(b.capturedAt ?? b.lastMetOn) - Date.parse(a.capturedAt ?? a.lastMetOn) ||
      (b.serverCardId ?? 0) - (a.serverCardId ?? 0));
  }
  return [...groups.values()];
}

function normalize(value?: string | null) {
  return (value ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

export function findCandidates(info: Pick<ContactCard, 'name' | 'email'>, people: Person[]): Candidate[] {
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
