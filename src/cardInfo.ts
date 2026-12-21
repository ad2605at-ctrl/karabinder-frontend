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

export type Edit =
  | { kind: 'card'; info: CardInfo }
  | { kind: 'note' | 'summary'; text: string; id?: number; conversation?: boolean };

export const contactFields = [
  { key: 'name', label: '氏名' }, { key: 'company', label: '会社名' },
  { key: 'department', label: '部署' }, { key: 'job_title', label: '役職' },
  { key: 'email', label: 'メールアドレス' }, { key: 'phone', label: '電話番号' },
] as const;

export function fillFromOcr(info: CardInfo, draft: CardInfo, placeholder = false) {
  const updated = { ...info };
  for (const { key } of contactFields) {
    const field = draft[key]?.trim();
    if (field && (!info[key]?.trim() || (placeholder && key === 'name' && info.name === '氏名未登録'))) {
      updated[key] = field;
    }
  }
  return updated;
}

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
