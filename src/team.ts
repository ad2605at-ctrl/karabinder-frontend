import { isTagList, type Recording } from './conversations';
import { ApiError, bearer, request, type Session } from './session';

type Role = 'admin' | 'member';
export type Member = { user_id: number; email: string; role: Role };
export type Team = { id: number; name: string; my_role: Role; members: Member[] };
export type TeamAction = { kind: 'create'; name: string } | { kind: 'add'; email: string } |
  { kind: 'remove'; member: Member } | { kind: 'delete' };
export type Sharing = { share_scope: 'private' | 'team'; recording_share_scope: 'private' | 'team' };
export const privateSharing: Sharing = { share_scope: 'private', recording_share_scope: 'private' };
export class SharingChanged extends Error {}

function validId(n: number) {
  return Number.isSafeInteger(n) && n > 0;
}

function id(n: number) {
  if (!validId(n)) throw new Error('IDを確認できません。');
  return n;
}

export async function getTeam(session: Session, signal: AbortSignal): Promise<Team | null> {
  let team;
  try {
    team = await request('/teams/me', { headers: bearer(session.token), signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 &&
        (error.data as { detail?: string })?.detail === 'チームに入っていません') return null;
    throw error;
  }
  if (!validId(team?.id) || typeof team.name !== 'string' || !team.name.trim() || !Array.isArray(team.members) ||
      !team.members.every((m: Member) => validId(m.user_id) && typeof m.email === 'string' && m.email &&
        (m.role === 'admin' || m.role === 'member')) ||
      !team.members.some((m: Member) => m.email === session.email && m.role === team.my_role) ||
      team.members.filter((m: Member) => m.role === 'admin').length !== 1) throw new Error('チームを確認できません。');
  return team;
}

function body(session: Session, data: object, signal: AbortSignal, method = 'POST') {
  return { method, signal, headers: { ...bearer(session.token), 'Content-Type': 'application/json' },
    body: JSON.stringify(data) };
}

// 確認画面を開いてから所属や共有先が変わっていたら、送信前に選択をやり直す。
async function verifyTeam(session: Session, team: Team, signal: AbortSignal) {
  const current = await getTeam(session, signal);
  const recipients = (value: Team) => value.members.map(m => [m.user_id, m.email, m.role]);
  if (current?.id !== team.id || current.name !== team.name || current.my_role !== team.my_role ||
      JSON.stringify(recipients(current)) !== JSON.stringify(recipients(team))) throw new SharingChanged();
}

export async function changeTeam(session: Session, team: Team | null, action: TeamAction, signal: AbortSignal) {
  if (action.kind === 'create') {
    const name = action.name.trim();
    if (team || !name || [...name].length > 100) throw new SharingChanged();
    await request('/teams', body(session, { name }, signal));
    return;
  }
  if (!team || (team.my_role !== 'admin' && action.kind !== 'remove')) throw new SharingChanged();
  await verifyTeam(session, team, signal);
  if (action.kind === 'add') {
    await request('/teams/me/members', body(session, { email: action.email.trim().toLowerCase() }, signal));
    return;
  }
  let path = '/teams/me';
  if (action.kind === 'remove') {
    const member = team.members.find(m => m.user_id === action.member.user_id && m.email === action.member.email);
    if (!member || member.role === 'admin' || (team.my_role !== 'admin' && member.email !== session.email)) {
      throw new SharingChanged();
    }
    path += '/members/' + id(member.user_id);
  }
  await request(path, { method: 'DELETE', headers: bearer(session.token), signal });
}

function checkSharing(value: Sharing): Sharing {
  if ((value.share_scope !== 'private' && value.share_scope !== 'team') ||
      (value.recording_share_scope !== 'private' && value.recording_share_scope !== 'team') ||
      (value.share_scope === 'private' && value.recording_share_scope === 'team')) throw new Error('共有範囲が不正です。');
  return { share_scope: value.share_scope, recording_share_scope: value.recording_share_scope };
}

export function sameSharing(a: Sharing, b: Sharing) {
  return a.share_scope === b.share_scope && a.recording_share_scope === b.recording_share_scope;
}

export async function getSharing(session: Session, conversation: number, signal: AbortSignal): Promise<Sharing> {
  return checkSharing(await request('/conversations/' + id(conversation) + '/sharing',
    { headers: bearer(session.token), signal }));
}

export async function saveSharing(session: Session, conversation: number, before: Sharing, desired: Sharing,
  team: Team | null, signal: AbortSignal) {
  const next = checkSharing(desired);
  const current = await getSharing(session, conversation, signal);
  if (next.share_scope === 'team') {
    if (!team) throw new SharingChanged();
    await verifyTeam(session, team, signal);
  }
  if (sameSharing(current, next)) return current;
  if (!sameSharing(current, before)) throw new SharingChanged();
  const saved = checkSharing(await request('/conversations/' + id(conversation) + '/sharing',
    body(session, next, signal, 'PUT')));
  if (!sameSharing(saved, next)) throw new SharingChanged();
  return saved;
}

type Participant = { name: string; company: string | null; department: string | null; job_title: string | null };
export type SharedConversation = {
  id: number; met_at: string; event_name: string | null; owner: { user_id: number; email: string };
  participants: Participant[]; summary: string | null; note: string | null; tags: { name: string }[];
  pain_points: string[]; recording_shared: boolean; recordings: Recording[];
  audio_url: string | null; transcript?: string | null;
};

const optionalText = (s: unknown) => s === null || typeof s === 'string';

function shared(value: SharedConversation, expected?: number): SharedConversation {
  const base = '/team/conversations/' + id(value.id);
  if ((expected !== undefined && expected !== value.id) || !validId(value.owner.user_id) ||
      typeof value.owner.email !== 'string' || typeof value.met_at !== 'string' || !Number.isFinite(Date.parse(value.met_at)) ||
      ![value.event_name, value.note, value.summary].every(optionalText) || !isTagList(value.tags) ||
      !Array.isArray(value.pain_points) || !value.pain_points.every(s => typeof s === 'string') ||
      !Array.isArray(value.participants) || !value.participants.every(p => typeof p.name === 'string' &&
        [p.company, p.department, p.job_title].every(optionalText)) || typeof value.recording_shared !== 'boolean') {
    throw new Error('共有された会話を確認できません。');
  }
  // 本人用の音声URLは受け付けない。非公開なら応答の内容にかかわらず原文と録音を捨てる。
  if (!value.recording_shared) return { ...value, recordings: [], audio_url: null, transcript: null };
  if ((expected !== undefined && !optionalText(value.transcript)) ||
      (value.audio_url !== null && value.audio_url !== base + '/audio') ||
      !Array.isArray(value.recordings) || !value.recordings.every(r =>
        validId(r.position) && r.audio_url === base + '/recordings/' + id(r.id))) throw new Error('共有録音を確認できません。');
  return value;
}

export const pageSize = 30;
export async function listShared(session: Session, offset: number, signal: AbortSignal) {
  const rows: unknown = await request('/team/conversations?limit=' + pageSize + '&offset=' + offset,
    { headers: bearer(session.token), signal });
  if (!Array.isArray(rows)) throw new Error('共有一覧を取得できません。');
  return rows.map(row => shared(row));
}

export async function getShared(session: Session, conversation: number, signal: AbortSignal) {
  return shared(await request('/team/conversations/' + id(conversation),
    { headers: bearer(session.token), signal }), conversation);
}
