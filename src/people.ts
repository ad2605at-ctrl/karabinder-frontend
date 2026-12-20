import type { ContactCard } from './sampleCards';

export type Person = { id: string; cards: ContactCard[] };
export type Candidate = { person: Person; matched: ContactCard };
export type PersonLink = { personId: string; previousId: string; participantAliases?: string[] };

export function serverPersonKey(card: ContactCard) {
  return card.serverPersonId ? 'person-' + card.serverPersonId : undefined;
}

// 旧版で最初の名刺IDが人物IDになっている場合も、既存のまとまりを維持する。
export function collectPeople(cards: ContactCard[], links: ReadonlyMap<string, PersonLink> = new Map()): Person[] {
  const groups = new Map<string, Person>();
  const localGroups = new Set([...links.values()].flatMap(link => [link.personId, link.previousId]));
  for (const card of cards) {
    if (!card.isDraft && !card.isSample && !card.record?.cardDeleted && !card.record?.conversationOnly &&
        card.personId && !links.has(String(card.id))) localGroups.add(card.personId);
  }
  for (const card of cards) {
    if (card.isDraft || card.isSample || card.record?.cardDeleted || card.record?.conversationOnly) continue;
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

// 今も存在する人物を優先する。最後の名刺が移った場合は、その名刺の現在の所属を使う。
export function participantIndex(people: Person[], links: ReadonlyMap<string, PersonLink>) {
  const ids = new Map<string, string>();
  for (const person of people) {
    for (const card of person.cards) {
      const link = links.get(String(card.id));
      for (const alias of link?.participantAliases ?? []) ids.set(alias, person.id);
    }
  }
  for (const person of people) ids.set(person.id, person.id);
  return ids;
}

// 参加者の連絡先と、登録時の共有メモ・録音だけを組み合わせる。別の面談やサーバーの履歴は含めない。
export function buildPersonCards(people: Person[], local: ContactCard[], links: ReadonlyMap<string, PersonLink> = new Map()) {
  const histories = new Map(people.map(person => [person.id, [...person.cards]]));
  const owners = new Map(people.flatMap(person => person.cards.map(card => [String(card.id), person.id] as const)));
  const index = participantIndex(people, links);
  for (const item of local) {
    const { record } = item;
    if (!record || item.isDraft) continue;
    const owner = record.conversationOnly ? undefined :
      owners.get(record.id) ?? links.get(record.id)?.personId ?? record.personId ?? record.id;
    const targets = new Set(record.participantIds?.map(id => index.get(id) ?? id));
    if (owner) targets.delete(owner);
    const guests = [...targets];
    if (owner && record.cardDeleted) targets.add(owner);
    for (const id of targets) {
      const history = histories.get(id);
      if (!history) continue;
      const { name, company, email, phone, department, jobTitle, thumbnail } = history[0];
      history.push({
        name, company, email, phone, department, jobTitle, thumbnail,
        id: record.id, record, shared: true, participantIds: guests, ownerId: owner,
        note: record.note, summary: record.summary, audioClips: item.audioClips,
        lastMetOn: record.lastMetOn, capturedAt: record.capturedAt, dateLabel: '会話日',
      });
    }
    const primary = owner && histories.get(owner);
    if (primary) {
      const position = primary.findIndex(card => card.id === record.id);
      if (position >= 0) primary[position] = { ...primary[position], ownerId: owner, participantIds: guests };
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
