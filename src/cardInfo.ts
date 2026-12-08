export type CardInfo = {
  name: string;
  company: string;
  job_title: string;
  email: string;
  phone: string;
};

export const emptyCardInfo: CardInfo = { name: '', company: '', job_title: '', email: '', phone: '' };

export function isCardInfo(value: unknown): value is CardInfo {
  if (!value || typeof value !== 'object') return false;
  return Object.keys(emptyCardInfo).every(key => typeof (value as Record<string, unknown>)[key] === 'string');
}

// The backend currently has no OCR route. An agreed API adapter can implement this interface.
export type CardReader = (photoUri: string, signal: AbortSignal) => Promise<CardInfo>;
