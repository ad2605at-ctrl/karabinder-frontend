export type CardInfo = {
  name: string;
  company: string;
  department?: string;
  industry?: string;
  job_title: string;
  email: string;
  phone: string;
};

export const emptyCardInfo: CardInfo = { name: '', company: '', job_title: '', email: '', phone: '' };

export function normalizeIndustry(value?: string | null) {
  const name = value?.trim() ?? '';
  return name === '未設定' ? '' : name;
}

export function isCardInfo(value: unknown): value is CardInfo {
  if (!value || typeof value !== 'object') return false;
  const fields = value as Record<string, unknown>;
  return (fields.department === undefined || typeof fields.department === 'string') &&
    (fields.industry === undefined || typeof fields.industry === 'string') &&
    Object.keys(emptyCardInfo).every(key => typeof fields[key] === 'string');
}

export type CardReader = (photoUri: string, signal: AbortSignal) => Promise<CardInfo>;

// 画像の送信に必要な仮登録は、確定するまでサーバー側の名刺一覧から除外する。
export const pendingNamePrefix = '読み取り下書き-';
export function isPendingName(name: string) {
  return name.startsWith(pendingNamePrefix) &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(name.slice(pendingNamePrefix.length));
}
