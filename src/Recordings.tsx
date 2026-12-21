import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import type { AudioClip } from './records';
import type { Recording } from './conversations';
import { apiUrl, bearer, Unauthorized, type Session } from './session';

function removeTemporary(file?: File) {
  try { if (file?.exists) file.delete(); } catch { /* OSが管理するキャッシュ内のみ */ }
}

// 音声APIはRange非対応。認証付きで取得し、端末のプレーヤーには一時ファイルだけを渡す。
async function download(session: Session, path: string, signal: AbortSignal) {
  const response = await fetch(apiUrl() + path, {
    headers: bearer(session.token), signal,
  });
  if (response.status === 401) throw new Unauthorized();
  const type = response.headers.get('content-type')?.split(';')[0].trim();
  const ext = type === 'audio/mp4' ? 'm4a' : type === 'audio/mpeg' ? 'mp3' : type === 'audio/wav' ? 'wav' : null;
  if (!response.ok || !ext || !response.body || signal.aborted) throw new Error('録音を取得できません。');
  const file = new File(Paths.cache, 'playback-' + randomUUID() + '.' + ext);
  try {
    file.create();
    await response.body.pipeTo(file.writableStream());
    if (!file.size || signal.aborted) throw new Error('録音を取得できません。');
    return file;
  } catch (error) {
    removeTemporary(file);
    throw error;
  }
}

function duration(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export function Recordings({ session, expired, audioId, teamAudioId, clips, recordings }: {
  session: Session; expired: () => void; audioId?: number; teamAudioId?: number; clips?: AudioClip[]; recordings?: Recording[];
}) {
  const [index, setIndex] = useState<number>();
  const [failed, setFailed] = useState<number>();
  const [playing, setPlaying] = useState<boolean>();
  const [elapsed, setElapsed] = useState(0);
  const [length, setLength] = useState(0);
  const player = useRef<AudioPlayer | null>(null);
  const uri = index === undefined ? undefined : clips?.[index]?.uri;
  const ordered = recordings?.length ? [...recordings].sort((a, b) => a.position - b.position) : undefined;
  const path = teamAudioId ? '/team/conversations/' + teamAudioId + '/audio'
    : audioId ? '/conversations/' + audioId + '/audio' : index !== undefined ? ordered?.[index]?.audio_url : undefined;

  useEffect(() => {
    if (index === undefined) return;
    const controller = new AbortController();
    const { signal } = controller;
    let temporary: File | undefined;
    let subscription: { remove: () => void } | undefined;
    const stop = () => {
      if (signal.aborted) return;
      controller.abort();
      subscription?.remove();
      player.current?.pause();
      player.current?.release();
      player.current = null;
      removeTemporary(temporary);
    };
    function fail(error?: unknown) {
      if (signal.aborted) return;
      setIndex(undefined);
      if (error instanceof Unauthorized) expired();
      else setFailed(index);
      stop();
    }
    const timeout = setTimeout(fail, 60000);
    const appState = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        setIndex(undefined);
        stop();
      }
    });
    async function start() {
      if (path) temporary = await download(session, path, signal);
      if (signal.aborted) return removeTemporary(temporary);
      const source = temporary?.uri ?? uri;
      if (!source) throw new Error('録音が見つかりません。');
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldPlayInBackground: false });
      if (signal.aborted) return;
      const audio = createAudioPlayer(source, { allowsExternalPlayback: false });
      player.current = audio;
      subscription = audio.addListener('playbackStatusUpdate', status => {
        if (signal.aborted) return;
        if (status.error || status.playbackState === 'failed') return fail();
        if (status.didJustFinish) return setIndex(undefined);
        if (status.isLoaded) {
          clearTimeout(timeout);
          setElapsed(status.currentTime);
          setLength(status.duration);
          setPlaying(status.playing);
        }
      });
      audio.play();
    }
    start().catch(fail);
    return () => {
      clearTimeout(timeout);
      appState.remove();
      stop();
    };
  }, [index, uri, path, session, expired]);

  function toggle(i: number) {
    if (i === index && player.current) {
      if (playing) player.current.pause();
      else player.current.play();
      return;
    }
    setFailed(undefined);
    setPlaying(undefined);
    setLength(0);
    setElapsed(0);
    setIndex(i);
  }

  const count = audioId || teamAudioId ? 1 : ordered?.length ?? clips?.length ?? 0;
  if (!count) return <Text style={styles.label}>録音はありません。</Text>;
  return Array.from({ length: count }, (_, i) => {
    const current = i === index;
    const total = (current && length) || (clips?.[i]?.durationMillis ?? 0) / 1000;
    const loading = current && playing === undefined;
    const action = !current ? '再生' : loading ? '読み込み中…' : playing ? '一時停止' : '再開';
    return <View key={i}>
      <View style={styles.row}>
        <Text style={styles.label}>録音 {i + 1}</Text>
        <Text style={styles.time}>{duration(current ? elapsed : 0)}{total ? ' / ' + duration(total) : ''}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={'録音 ' + (i + 1) + ' ' + action}
          disabled={loading} onPress={() => toggle(i)} style={styles.button}>
          <Text style={styles.action}>{action}</Text>
        </Pressable>
      </View>
      {failed === i && <Text accessibilityRole="alert" style={styles.error}>
        録音を再生できませんでした。もう一度「再生」を押してください。
      </Text>}
    </View>;
  });
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingVertical: 4 },
  label: { fontSize: 17, color: '#172f28' },
  time: { flex: 1, fontSize: 15, fontVariant: ['tabular-nums'], color: '#4f655a' },
  button: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 24, backgroundColor: '#205c4a' },
  action: { color: '#fff', fontSize: 17, fontWeight: '600' },
  error: { color: '#96342b', fontSize: 15 },
});
