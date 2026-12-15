import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useRef, useState } from 'react';
import type { AudioClip } from './records';

export function useConversationRecording(
  onDone: (clips: AudioClip[], action: 'done' | 'draft') => Promise<void>, initialClips: AudioClip[] = [],
) {
  const clips = useRef<AudioClip[]>(initialClips);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [stoppedDuration, setStoppedDuration] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY, (event) => {
    if (event.hasError || event.mediaServicesDidReset) {
      setSessionOpen(false);
      setStoppedDuration(null);
      setMessage('録音が中断されました。もう一度録音してください。');
    }
  });
  const state = useAudioRecorderState(recorder);

  async function handleAction(action: 'toggle' | 'done' | 'draft') {
    // The permission dialog and native start/stop calls can span several taps.
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage('');
    try {
      if (sessionOpen) {
        // Both native recorders can reset the duration when stop() finishes.
        const duration = recorder.getStatus().durationMillis;
        await recorder.stop();
        if (!recorder.uri) throw new Error('録音ファイルを取得できません。');
        clips.current.push({ uri: recorder.uri, durationMillis: duration });
        setStoppedDuration(duration);
        setSessionOpen(false);
        await setAudioModeAsync({ allowsRecording: false });
      } else if (action === 'toggle') {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) {
          setMessage('マイクの使用が許可されていないため録音できません。');
          return;
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setStoppedDuration(null);
        setSessionOpen(true);
      }
      if (action !== 'toggle') await onDone(clips.current, action);
    } catch {
      if (!recorder.isRecording) {
        setSessionOpen(false);
        await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      }
      setMessage(action !== 'toggle'
        ? '保存できませんでした。空き容量などを確認して、もう一度保存してください。'
        : sessionOpen
        ? '録音の停止に失敗しました。状態を確認してもう一度お試しください。'
        : '録音を開始できませんでした。もう一度お試しください。');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return {
    savedClips: clips,
    sessionOpen,
    isRecording: state.isRecording,
    durationMillis: sessionOpen ? state.durationMillis : stoppedDuration,
    busy,
    message,
    toggle: () => handleAction('toggle'),
    finish: () => handleAction('done'),
    saveDraft: () => handleAction('draft'),
  };
}
