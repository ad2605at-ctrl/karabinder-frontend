import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { contactFields, type CardInfo } from './cardInfo';
import { getProgress, getResult, retryStep, type Progress, type Result, type Step, type Target } from './processing';
import { ApiError, loadCardHistory, Unauthorized, type CardHistory, type Session } from './session';

const label = { ocr: '名刺の読み取り（OCR）', transcription: '文字起こし', summary: '要約',
  pain_points: '課題の抽出', classification: '業界・タグの推定' };
const status = { queued: '待機中', running: '処理中', done: '完了', failed: '失敗',
  blocked: '未開始', skipped: '対象外' };

type Props = {
  session: Session; expired: () => void; target: Target;
  review?: (draft: CardInfo) => void; onResult?: (value: Result) => void; disabled?: boolean;
  onClassified?: (detail: CardHistory) => void;
  showResult?: boolean;
};

export function AiProgress(props: Props) {
  const { target, session } = props;
  const card = target.kind === 'conversation' ? target.cardId : undefined;
  return <Panel key={[session.accountKey, target.kind, target.id, String(card)].join('/')} {...props} />;
}

function Panel({ session, target, expired, review, onResult, onClassified, disabled, showResult = true }: Props) {
  const [progress, setProgress] = useState<Progress>();
  const [result, setResult] = useState<Result>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useRef<(step?: Step) => void>(() => {});
  const [autoTags, setAutoTags] = useState<string[]>();
  const [tagsFailed, setTagsFailed] = useState(false);
  const saveVersion = useRef(0);
  useEffect(() => { saveVersion.current++; }, [disabled]);
  const callbacks = useRef({ expired, onResult, onClassified, disabled });
  useEffect(() => { callbacks.current = { expired, onResult, onClassified, disabled }; });
  // Panelはアカウント・対象・表示元の名刺が変わると作り直す。
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = AppState.currentState !== 'background';
    let pending = false;
    let previous = '';
    let grace = 2;
    const keys = new Map<string, string>();

    async function check(step?: Step) {
      if (pending || signal.aborted) return;
      if (timer) clearTimeout(timer);
      pending = true;
      setBusy(true);
      setError('');
      let more = false;
      let readingResult = false;
      try {
        if (step) {
          const attempt = step.name + '/' + step.attempt;
          const key = keys.get(attempt) ?? randomUUID();
          keys.set(attempt, key);
          try {
            await retryStep(session, target, step, signal, key);
            keys.delete(attempt);
          } catch (reason) {
            if (signal.aborted || reason instanceof Unauthorized) throw reason;
            if (reason instanceof ApiError) keys.delete(attempt);
            if (reason instanceof ApiError && reason.status === 409) {
              setError('処理状況が変わりました。最新の状態を表示します。');
            } else {
              setError('再試行の受付を確認できませんでした。状態を確認してください。');
            }
          }
        }
        if (signal.aborted) return;
        const next = await getProgress(session, target, signal);
        if (signal.aborted) return;
        setProgress(next);
        more = next.steps.some(row => row.status === 'queued' || row.status === 'running');
        // 前工程の完了と後工程の受付の間だけ、未開始でも短時間再確認する。
        if (more) grace = 2;
        else if (next.steps.some(row => row.status === 'blocked') &&
            !next.steps.some(row => row.status === 'failed') && grace-- > 0) more = true;
        const done = next.steps.filter(row => row.status === 'done').map(row => row.name + row.attempt).join('/');
        if (target.kind === 'conversation' && done && done !== previous) {
          readingResult = true;
          const version = saveVersion.current;
          const value = await getResult(session, target, signal);
          if (signal.aborted) return;
          previous = done;
          setResult(value);
          if (callbacks.current.disabled || version !== saveVersion.current) {
            // 保存中の古い結果が、確定した手動変更を上書きしないように再取得する。
            previous = '';
            more = true;
            return;
          }
          callbacks.current.onResult?.(value);
          // 会話の課題タグは上の結果に含まれる。名刺共通の自動タグだけ表示中の名刺から補う。
          if (target.cardId && callbacks.current.onClassified &&
              next.steps.some(row => row.name === 'classification' && row.status === 'done')) {
            try {
              const detail = await loadCardHistory(session, target.cardId, signal);
              if (signal.aborted) return;
              setAutoTags(detail.autoTags);
              setTagsFailed(false);
              if (!callbacks.current.disabled && version === saveVersion.current) {
                callbacks.current.onClassified?.(detail);
              } else {
                previous = '';
                more = true;
              }
            } catch (reason) {
              if (signal.aborted) return;
              if (reason instanceof Unauthorized) throw reason;
              setTagsFailed(true);
            }
          } else {
            setAutoTags(undefined);
            setTagsFailed(false);
          }
        } else if (!done) {
          previous = '';
          setResult(undefined);
        }
      } catch (reason) {
        if (signal.aborted) return;
        if (reason instanceof Unauthorized) return callbacks.current.expired();
        setResult(undefined);
        if (!readingResult) setProgress(undefined);
        setError(reason instanceof ApiError && reason.status === 404 ? '対象の処理が見つかりません。' :
          (readingResult ? '結果' : '処理状況') + 'を取得できませんでした。接続を確認して更新してください。');
      } finally {
        pending = false;
        if (!signal.aborted) {
          setBusy(false);
          if (active && more) timer = setTimeout(check, 3000);
        }
      }
    }
    refresh.current = step => { if (!pending) { previous = ''; void check(step); } };
    const listener = AppState.addEventListener('change', state => {
      active = state === 'active';
      if (active) refresh.current();
      else if (timer) clearTimeout(timer);
    });
    void check();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
      listener.remove();
    };
  }, [session.token]);

  const draft = progress?.draft;
  const fields = contactFields.filter(({ key }) => draft?.[key]);
  const waiting = progress?.steps.some(row => row.status === 'queued' || row.status === 'running');
  return <View style={styles.box}>
    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.title}>
        {target.kind === 'ocr' ? '名刺' : '会話'} #{target.id} のAI処理
      </Text>
      <Pressable accessibilityRole="button" style={styles.button} disabled={busy} onPress={() => refresh.current()}>
        <Text style={styles.link}>{busy ? '確認中…' : '状態を更新'}</Text>
      </Pressable>
    </View>
    {progress?.steps.map(row => <View key={row.name} style={styles.row}>
      <Text accessibilityLiveRegion="polite" style={[styles.text, row.status === 'failed' && styles.error]}>
        {label[row.name]}　{status[row.status]}
      </Text>
      {row.retryable && <Pressable accessibilityRole="button" disabled={busy || disabled}
        style={styles.button} onPress={() => refresh.current(row)}>
        <Text style={styles.link}>{label[row.name]}を再試行</Text>
      </Pressable>}
    </View>)}
    {waiting && <Text style={styles.hint}>自動で更新します。戻って次の登録を始めても処理は続きます。</Text>}
    {progress?.steps.some(row => row.status === 'blocked') &&
      <Text style={styles.hint}>未開始の工程は録音の送信状況や前の工程を確認してください。</Text>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {progress?.steps.some(row => row.name === 'classification' && row.status === 'done') && (
      tagsFailed ? <Text style={styles.error}>名刺の自動タグを取得できませんでした。「状態を更新」で再確認できます。</Text> :
      autoTags && <Text selectable style={styles.hint}>{autoTags.length
        ? '名刺の自動タグ（全会話共通）　' + autoTags.map(name => '#' + name).join('　')
        : 'この名刺の自動タグはありません。'}</Text>
    )}
    {draft && <>
      <Text style={styles.hint}>読み取り候補です。名刺の内容は自動で変更されません。</Text>
      {fields.map(({ key, label }) => <Text selectable key={key} style={styles.text}>{label}　{draft[key]}</Text>)}
      {!fields.length && <Text style={styles.text}>項目を抽出できませんでした。</Text>}
      {!!progress.lines?.length && <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
        style={styles.button} onPress={() => setOpen(!open)}>
        <Text style={styles.link}>{open ? '読み取り原文を閉じる' : '読み取り原文を表示'}</Text>
      </Pressable>}
      {open && <Text selectable style={styles.text}>{progress.lines?.join('\n')}</Text>}
      {review && !!fields.length && <Pressable accessibilityRole="button" disabled={disabled}
        style={styles.button} onPress={() => review(draft)}>
        <Text style={styles.link}>空欄に反映して確認</Text>
      </Pressable>}
      {!review && <Text style={styles.hint}>名刺の詳細で候補を確認・編集できます。</Text>}
    </>}
    {showResult && progress && result && <>
      {!!result.summary && <Text selectable style={styles.text}>要約　{result.summary}</Text>}
      {!!result.tags?.length && <Text selectable style={styles.text}>
        会話の課題タグ　{result.tags.map(tag => '#' + tag.name).join('　')}
      </Text>}
      {!!result.transcript && <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
        style={styles.button} onPress={() => setOpen(!open)}>
        <Text style={styles.link}>{open ? '文字起こし原文を閉じる' : '文字起こし原文を表示'}</Text>
      </Pressable>}
      {open && <Text selectable style={styles.text}>{result.transcript}</Text>}
      {!!result.pain_points?.length && <Text selectable style={styles.text}>課題　{result.pain_points.join('、')}</Text>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  box: { padding: 12, gap: 8, backgroundColor: '#fff', borderRadius: 12, borderColor: '#b8c7bc', borderWidth: 1 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  title: { fontSize: 17, color: '#172f28', fontWeight: '700' },
  text: { fontSize: 16, lineHeight: 24, color: '#172f28' },
  hint: { fontSize: 15, lineHeight: 22, color: '#40574b' },
  button: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: 16, fontWeight: '700', color: '#205c4a' },
  error: { fontSize: 16, color: '#942e23' },
});
