import { File } from 'expo-file-system';
import { bearer, personIdOf, request, type Session } from './session';
import { normalizeIndustry, pendingNamePrefix, type CardInfo } from './cardInfo';

// 画像APIは名刺IDを要求する。作成応答が途切れた場合も登録ごとのUUIDで同じ下書きを探す。
export async function reserveCard(session: Session, id: string, capturedAt: Date, signal?: AbortSignal) {
  const headers = bearer(session.token);
  const name = pendingNamePrefix + id;
  const matches = await request('/cards?q=' + encodeURIComponent(name), { headers, signal });
  if (signal?.aborted) throw new Error('読み取りを中止しました。');
  // 作成開始後は中止時も応答を待ってIDを端末の下書きに保存する。
  const existing = matches.find((card: { name: string }) => card.name === name);
  const card = existing ?? await request('/cards', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': id },
    body: JSON.stringify({ name, captured_at: capturedAt.toISOString() }),
  });
  if (!Number.isSafeInteger(card.id) || card.id < 1) throw new Error('名刺IDを取得できませんでした。');
  return { id: card.id as number, personId: personIdOf(card) };
}

export async function uploadPhoto(session: Session, cardId: number, uri: string, signal?: AbortSignal) {
  const body = new FormData();
  // Expo の fetch は multipart の作成時に File.bytes() から画像を読み込む。
  body.append('file', new File(uri));
  await request(`/cards/${cardId}/image`, {
    method: 'POST', headers: bearer(session.token), body, signal,
  });
}

function waitForWorker(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    function cancel() {
      clearTimeout(timer);
      reject(new Error('読み取りを中止しました。'));
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, 2000);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
  });
}

export async function readOcr(session: Session, cardId: number, signal: AbortSignal): Promise<CardInfo> {
  const deadline = Date.now() + 180000;
  while (!signal.aborted && Date.now() < deadline) {
    const { status, draft } = await request(`/cards/${cardId}/ocr`, { headers: bearer(session.token), signal });
    if (status === 'done' && draft) {
      return {
        name: draft.name ?? '', company: draft.company ?? '', department: draft.department ?? '',
        job_title: draft.job_title ?? '', phone: draft.phone ?? '', email: draft.email ?? '',
      };
    }
    if (status !== 'queued' && status !== 'running') throw new Error('読み取りに失敗しました。');
    await waitForWorker(signal);
  }
  throw new Error('読み取りが時間内に完了しませんでした。');
}

export function cardFields(info: CardInfo) {
  return {
    name: info.name.trim(), company: info.company.trim() || null,
    department: info.department?.trim() || null, job_title: info.job_title.trim() || null,
    phone: info.phone.trim() || null, email: info.email.trim() || null,
    industry: info.industry === undefined ? undefined : normalizeIndustry(info.industry) || null,
  };
}

export async function confirmCard(session: Session, cardId: number, info: CardInfo) {
  const fields = cardFields(info);
  const confirmed = await request(`/cards/${cardId}`, {
    method: 'PATCH', headers: { ...bearer(session.token), 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  });
  if (confirmed?.id !== undefined && confirmed.id !== cardId) throw new Error('名刺IDが一致しません。');
  return personIdOf(confirmed);
}
