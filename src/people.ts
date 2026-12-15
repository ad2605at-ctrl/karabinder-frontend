import type { CardInfo } from './cardInfo';
import type { ContactCard } from './sampleCards';

export type Person = { id: string; cards: ContactCard[] };
export type Candidate = { person: Person; matched: ContactCard };

// 名刺のIDは変えず、利用者が明示的に選んだ人物IDだけでまとめる。
export function collectPeople(cards: ContactCard[]): Person[] {
  const groups = new Map<string, Person>();
  for (const card of cards) {
    if (card.isDraft || card.isSample || card.record?.cardDeleted || card.record?.conversationOnly) continue;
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

// 人物の名刺と会話履歴を分離する。共有先の連絡先や写真は本人のものを使う。
export function buildPersonCards(people: Person[], local: ContactCard[]): ContactCard[] {
  const histories = new Map(people.map(person => [person.id, [...person.cards]]));
  for (const { record, isDraft } of local) {
    if (!record || isDraft) continue;
    const targets = new Set(record.participantIds);
    const owner = record.personId ?? record.id;
    if (record.cardDeleted) targets.add(owner);
    else targets.delete(owner);
    for (const id of targets) {
      const history = histories.get(id);
      if (!history) continue;
      history.push({
        ...history[0], id: record.id, record, shared: true, note: record.note,
        audioCount: record.audio.length, lastMetOn: record.lastMetOn, capturedAt: record.capturedAt,
        dateLabel: '会話日', serverCardId: undefined, summary: undefined,
      });
    }
  }
  return people.map(person => {
    const history = histories.get(person.id)!;
    history.sort((a, b) => Date.parse(b.capturedAt ?? b.lastMetOn) - Date.parse(a.capturedAt ?? a.lastMetOn));
    return {
      ...person.cards[0], id: person.id, history, lastMetOn: history[0].lastMetOn, dateLabel: history[0].dateLabel,
      name: person.cards.find(card => card.name)?.name || '氏名未登録',
    };
  });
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
