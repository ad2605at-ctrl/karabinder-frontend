import { emptyCardInfo, type CardInfo } from './cardInfo';
import type { SavedRecord } from './records';

export type Person = { id: string; info: CardInfo; records: SavedRecord[] };

export function collectPeople(records: SavedRecord[]): Person[] {
  const people = new Map<string, Person>();
  const ordered = [...records].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  for (const record of ordered) {
    if (record.status === 'draft') continue;
    const id = record.personId ?? record.id;
    const person = people.get(id);
    if (person) person.records.push(record);
    else people.set(id, { id, info: record.cardInfo ?? emptyCardInfo, records: [record] });
  }
  return [...people.values()];
}

function normalize(value: string) {
  return value.normalize('NFKC').replace(/\s+/g, '').toLocaleLowerCase();
}

export function findCandidates(info: CardInfo, people: Person[]) {
  const name = normalize(info.name);
  const email = normalize(info.email);
  return people.filter(person =>
    (name !== '' && name === normalize(person.info.name)) ||
    (email !== '' && email === normalize(person.info.email)));
}
