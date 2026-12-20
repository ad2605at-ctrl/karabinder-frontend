import { parse } from 'csv-parse/browser/esm/sync';
import { newestFirst, type Conversation } from './conversations';
import type { ContactCard } from './sampleCards';
import { apiUrl, bearer, Unauthorized, type Session } from './session';

export const groups = {
  identity: ['氏名', '会社名'],
  position: ['部署', '役職', '業界'],
  contact: ['電話番号', 'メールアドレス'],
  meeting: ['会話日時（日本時間）', '会話の要約'],
} as const;
export type Group = keyof typeof groups;
export type Fields = Record<Group, boolean>;
export const defaultFields: Fields = { identity: true, position: false, contact: false, meeting: true };
export const groupKeys = Object.keys(groups) as Group[];

export type Meeting = { id: number; date: string; summary: string; event?: string | null };
export type ExportCard = {
  card: ContactCard;
  identity: string[];
  position: string[];
  contact: string[];
  meetings: Meeting[];
  history?: Meeting[];
};

function jst(value: string) {
  return new Date(Date.parse(value) + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
}

export function meetingOptions(card: ContactCard, conversations: Conversation[]) {
  const items = [...conversations];
  if (card.summary || card.note || card.audioClips?.length) {
    items.push({ id: 0, event_name: '登録時の記録', summary: card.summary,
      met_at: card.capturedAt ?? card.lastMetOn + 'T00:00:00+09:00' });
  }
  return items.sort(newestFirst).map(item => ({
    id: item.id, date: jst(item.met_at), summary: item.summary ?? '', event: item.event_name,
  }));
}

function localRow(card: ContactCard): ExportCard {
  const history = meetingOptions(card, card.conversations ?? []);
  return {
    card, identity: [card.name, card.company ?? ''],
    position: [card.department ?? '', card.jobTitle ?? '', card.industry ?? ''],
    contact: [card.phone ?? '', card.email ?? ''],
    history, meetings: history.slice(0, 1),
  };
}

export class ExportUnavailable extends Error {}

// API は全名刺を返す。表示名が同じ名刺も ID で照合し、選択外の行と列をファイルに残さない。
function serverRows(csv: string, selected: Map<number, ContactCard>) {
  const [header, ...rows] = parse(csv, { bom: true, skip_empty_lines: true });
  const required = ['ID', ...groups.identity, ...groups.position, ...groups.contact,
    '最後に会った日時', '最新の会話の要約'];
  if (!header || new Set(header).size !== header.length || !required.every(name => header.includes(name))) {
    throw new Error('CSVの列を確認できません。');
  }
  const result = new Map<number, ExportCard>();
  for (const row of rows) {
    const get = (name: string) => row[header.indexOf(name)];
    const id = Number(get('ID'));
    const card = selected.get(id);
    if (!card) continue;
    if (String(id) !== get('ID') || result.has(id)) throw new Error('名刺IDが不正です。');
    const date = get('最後に会った日時');
    const latest = date ? [{ id: -1, date, summary: get('最新の会話の要約') }] : [];
    const original = meetingOptions(card, []);
    result.set(id, {
      card, identity: groups.identity.map(get), position: groups.position.map(get),
      contact: groups.contact.map(get),
      meetings: original.length && original[0].date > date ? original : latest,
    });
  }
  if (result.size !== selected.size) throw new Error('対象の名刺が見つかりません。');
  return result;
}

export async function prepareExport(cards: ContactCard[], session: Session, signal: AbortSignal) {
  if (!cards.length || cards.some(card => card.isDraft || card.isSample)) throw new Error('出力対象が不正です。');
  const selected = new Map<number, ContactCard>();
  for (const card of cards) {
    if (card.serverCardId) selected.set(card.serverCardId, card);
  }
  if (!selected.size) return cards.map(localRow);
  const response = await fetch(apiUrl() + '/exports/cards.csv', {
    headers: { ...bearer(session.token), Accept: 'text/csv' }, signal,
  });
  if (response.status === 401) throw new Unauthorized();
  if (response.status === 404) throw new ExportUnavailable();
  if (!response.ok || !response.headers.get('content-type')?.startsWith('text/csv')) {
    throw new Error('CSVの取得に失敗しました。');
  }
  const remote = serverRows(await response.text(), selected);
  return cards.map(card => card.serverCardId ? remote.get(card.serverCardId)! : localRow(card));
}

function values(row: ExportCard, fields: Fields) {
  const base = [...(fields.identity ? row.identity : []), ...(fields.position ? row.position : []),
    ...(fields.contact ? row.contact : [])];
  if (!fields.meeting) return [base];
  if (!row.meetings.length) return [[...base, '', '']];
  return row.meetings.map(item => [...base, item.date, item.summary]);
}

function cell(text: string) {
  // 表計算ソフトの数式と解釈される先頭文字を無効化する。API で対策済みの値はそのまま使う。
  const safe = /^[\t\r\n]|^\s*[=+@\-＝＋＠－]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function makeCsv(rows: ExportCard[], fields: Fields) {
  const header = groupKeys.flatMap(key => fields[key] ? [...groups[key]] : []);
  if (!rows.length || !header.length) throw new Error('出力対象を選んでください。');
  const lines = [header, ...rows.flatMap(row => values(row, fields))];
  return '\uFEFF' + lines.map(line => line.map(cell).join(',')).join('\r\n') + '\r\n';
}
