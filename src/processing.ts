import { randomUUID } from 'expo-crypto';
import { contactFields, emptyCardInfo, type CardInfo } from './cardInfo';
import { includesCard, isConversation, type Conversation } from './conversations';
import { bearer, request, type Session } from './session';

const steps = ['transcription', 'summary', 'pain_points', 'classification'] as const;
const states = ['queued', 'running', 'done', 'failed', 'blocked', 'skipped'] as const;
export type Target = { kind: 'ocr'; id: number } |
  { kind: 'conversation'; id: number; cardId?: number | null };
export type Step = {
  name: typeof steps[number] | 'ocr'; status: typeof states[number]; attempt: number; retryable: boolean;
};
export type Progress = { steps: Step[]; draft?: CardInfo; lines?: string[] };
export type Result = Conversation & { transcript: string | null };

function path(target: Target) {
  if (!Number.isSafeInteger(target.id) || target.id < 1) throw new Error('対象を確認できません。');
  return target.kind === 'ocr' ? '/cards/' + target.id + '/ocr' : '/conversations/' + target.id + '/processing';
}

export async function getProgress(session: Session, target: Target, signal: AbortSignal): Promise<Progress> {
  const data = await request(path(target), { headers: bearer(session.token), signal });
  const invalid = new Error('処理状況を確認できません。');
  if (target.kind === 'ocr') {
    // OCR応答にはIDが含まれない。リクエストの名刺IDと画面の寿命を一緒に管理する。
    if (!['queued', 'running', 'done', 'failed'].includes(data?.status) ||
        (data.card_id !== undefined && data.card_id !== target.id)) throw invalid;
    const progress: Progress = { steps: [
      { name: 'ocr', status: data.status, attempt: 0, retryable: data.status === 'failed' },
    ] };
    if (data.status === 'done') {
      if (!data.draft || typeof data.draft !== 'object' || Array.isArray(data.draft)) throw invalid;
      const info = { ...emptyCardInfo };
      for (const { key } of contactFields) {
        const value = data.draft[key] ?? '';
        if (typeof value !== 'string') throw invalid;
        info[key] = value.trim();
      }
      const lines = data.draft.lines ?? [];
      if (!Array.isArray(lines) || !lines.every(line => typeof line === 'string')) throw invalid;
      return { ...progress, draft: info, lines };
    }
    return progress;
  }
  if (data?.conversation_id !== target.id) throw invalid;
  return { steps: steps.map(name => {
    const row = data.steps?.[name];
    if (!states.includes(row?.status) || !Number.isSafeInteger(row.attempt) || row.attempt < 0 ||
        typeof row.retryable !== 'boolean') throw invalid;
    return { name, status: row.status, attempt: row.attempt, retryable: row.status === 'failed' && row.retryable };
  }) };
}

export async function retryStep(session: Session, target: Target, step: Step, signal: AbortSignal, key = randomUUID()) {
  if (step.status !== 'failed' || !step.retryable || (target.kind === 'ocr') !== (step.name === 'ocr')) {
    throw new Error('再試行できない工程です。');
  }
  const headers = { ...bearer(session.token), 'Idempotency-Key': key };
  // 202は受付のみ。再送で古い受付結果が返っても、表示には必ず次のGETを使う。
  await request(path(target) + '/retry', { method: 'POST', signal, ...(target.kind === 'ocr' ? { headers } : {
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ step: step.name, expected_attempt: step.attempt }),
  }) });
}

export async function getResult(session: Session, target: Extract<Target, { kind: 'conversation' }>,
  signal: AbortSignal): Promise<Result> {
  const value = await request('/conversations/' + target.id, { headers: bearer(session.token), signal });
  const transcript = value?.transcript;
  if (!isConversation(value) || value.id !== target.id || (transcript !== null && typeof transcript !== 'string') ||
      (target.cardId === null ? value.card_id !== null || value.participant_card_ids?.length !== 0 :
        target.cardId !== undefined && !includesCard(value, target.cardId))) {
    throw new Error('会話の結果を確認できません。');
  }
  return { ...value, transcript };
}
