import { useEffect, useRef, useState } from 'react';
import type { ConversationHit } from './cardSearch';
import { ApiError, searchConversations, Unauthorized, type Session } from './session';

export function useConversationSearch(session: Session, expired: () => void, needDates: boolean) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Map<number, ConversationHit>>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);

  function change(value: string) {
    current.current?.abort();
    current.current = null;
    setBusy(false);
    setHits(undefined);
    setError('');
    setQuery(value);
  }
  async function submit(withDates = needDates) {
    const term = query.trim();
    if (!term || current.current) return;
    if ([...term].length > 200) return setError('会話の検索語は200文字以内にしてください。');
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setError('');
    setHits(undefined);
    try {
      const results = await searchConversations(session, term, controller.signal, withDates);
      if (!controller.signal.aborted) setHits(results);
    } catch (reason) {
      if (controller.signal.aborted) return;
      controller.abort();
      if (reason instanceof Unauthorized) expired();
      else if (reason instanceof ApiError && reason.status === 503)
        setError('会話の検索を利用できません。少し待って再試行してください。');
      else setError('サーバーの会話を検索できませんでした。接続を確認してください。');
    } finally {
      if (current.current === controller) {
        current.current = null;
        setBusy(false);
      }
    }
  }
  return { query, change, hits, error, busy, submit };
}
