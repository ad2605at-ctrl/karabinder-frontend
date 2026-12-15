import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import type { ContactCard } from './sampleCards';
import { isPendingName, normalizeIndustry } from './cardInfo';

export type Session = {
  token: string;
  expiresAt: number;
  email: string;
  accountKey: string;
};

export class Unauthorized extends Error {}

function apiUrl() {
  const value = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (!value || !/^https?:\/\//i.test(value)) {
    throw new Error('接続先が未設定です。EXPO_PUBLIC_API_URL を設定してアプリを再起動してください。');
  }
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || (!__DEV__ && url.protocol !== 'https:')) {
    throw new Error('APIの接続先を確認してください。本番環境には HTTPS が必要です。');
  }
  return url.toString().replace(/\/+$/, '');
}

async function serverKey() {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, apiUrl());
}

export async function request(path: string, options: RequestInit) {
  const url = apiUrl() + path;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (options.signal?.aborted) cancel();
  options.signal?.addEventListener('abort', cancel);
  const timeout = setTimeout(cancel, options.body instanceof FormData ? 60000 : 15000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (response.status === 401) throw new Unauthorized();
    if (!response.ok) throw new Error(`APIがエラーを返しました（HTTP ${response.status}）。`);
    return await response.json();
  } catch (error) {
    if (error instanceof TypeError || controller.signal.aborted) {
      throw new Error('APIに接続できません。接続先とネットワークを確認して再試行してください。');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', cancel);
  }
}

export function bearer(token: string) {
  return { Authorization: 'Bearer ' + token };
}

async function identify(token: string, expiresAt: number, server: string): Promise<Session> {
  if (expiresAt <= Date.now()) throw new Unauthorized();
  const user = await request('/users/me', { headers: bearer(token) });
  if (!Number.isSafeInteger(user.id) || user.id < 1 || typeof user.email !== 'string') {
    throw new Error('アカウント情報を読み取れませんでした。');
  }
  return { token, expiresAt, email: user.email, accountKey: server + '-' + user.id };
}

const keyPrefix = 'karabinder.session.';

export async function signIn(email: string, password: string) {
  const server = await serverKey();
  const credentials = await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'username=' + encodeURIComponent(email.trim()) + '&password=' + encodeURIComponent(password),
  });
  const { access_token: token, expires_in: seconds } = credentials;
  if (typeof token !== 'string' || !token || credentials.token_type !== 'bearer' ||
      !Number.isSafeInteger(seconds) || seconds <= 0) throw new Error('認証の応答を読み取れませんでした。');
  const expiresAt = Date.now() + seconds * 1000;
  const session = await identify(token, expiresAt, server);
  await SecureStore.setItemAsync(keyPrefix + server, JSON.stringify({ token, expiresAt }), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return session;
}

export async function restoreSession() {
  const server = await serverKey();
  const raw = await SecureStore.getItemAsync(keyPrefix + server);
  if (raw === null) return null;
  let saved;
  try { saved = JSON.parse(raw); } catch { throw new Unauthorized(); }
  if (typeof saved?.token !== 'string' || !saved.token || !Number.isFinite(saved.expiresAt)) throw new Unauthorized();
  return identify(saved.token, saved.expiresAt, server);
}

export async function forgetSession() {
  await SecureStore.deleteItemAsync(keyPrefix + await serverKey());
}

export type CardHistory = {
  industry: string;
  conversations: { id: number; met_at: string; event_name?: string | null; summary?: string | null }[];
  notes: { id: number; body: string }[];
};

export async function loadCardHistory(session: Session, id: number, signal: AbortSignal): Promise<CardHistory> {
  const detail = await request('/cards/' + id, { headers: bearer(session.token), signal });
  if (detail.id !== id || !Array.isArray(detail.conversations) || !Array.isArray(detail.notes)) {
    throw new Error('名刺の履歴を読み取れませんでした。');
  }
  return { industry: normalizeIndustry(detail.industry), conversations: detail.conversations, notes: detail.notes };
}

export async function updateCardIndustry(session: Session, id: number, value: string) {
  const industry = normalizeIndustry(value) || null;
  const card = await request('/cards/' + id, {
    method: 'PATCH', headers: { ...bearer(session.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ industry }),
  });
  if (card.id !== id || card.industry !== industry) throw new Error('業界の保存を確認できませんでした。');
}

export async function loadAccountCards(session: Session): Promise<ContactCard[]> {
  const cards: ContactCard[] = [];
  const limit = 100;
  for (let offset = 0; ; offset += limit) {
    const page = await request(`/cards?limit=${limit}&offset=${offset}`, { headers: bearer(session.token) });
    if (!Array.isArray(page)) throw new Error('名刺一覧を読み取れませんでした。');
    for (const card of page) {
      if (isPendingName(card.name)) continue;
      cards.push({
        id: 'server-' + card.id, serverCardId: card.id, name: card.name, company: card.company,
        department: card.department, jobTitle: card.job_title,
        email: card.email, phone: card.phone,
        capturedAt: card.captured_at ?? card.created_at,
        lastMetOn: (card.captured_at ?? card.created_at).slice(0, 10),
        dateLabel: card.captured_at ? '撮影日' : '登録日',
        thumbnail: card.image_url ? {
          uri: apiUrl() + '/cards/' + card.id + '/image', headers: bearer(session.token),
        } : undefined,
      });
    }
    if (page.length < limit) return cards;
  }
}
