import { Platform, Share } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import * as Sharing from 'expo-sharing';

export async function shareCsv(csv: string, signal: AbortSignal) {
  const file = new File(Paths.cache, 'karabinder-' + randomUUID() + '.csv');
  const cleanup = () => {
    try { if (file.exists) file.delete(); } catch { /* OSのキャッシュ削除に委ねる */ }
  };
  let deferred = false;
  try {
    file.create();
    await file.write(csv);
    if (signal.aborted) return '';
    if (Platform.OS === 'ios') {
      // 保存先を選んでから取り消した場合、iOSから完了通知が届かないことがある。
      // 共有画面を閉じた利用者がアプリ側で待機を終了できるようにする。
      const cancelled = new Promise<null>(resolve => {
        signal.addEventListener('abort', () => resolve(null), { once: true });
      });
      const result = await Promise.race([Share.share({ url: file.uri }), cancelled]);
      if (!result) return '';
      return result.action === Share.dismissedAction
        ? '共有をキャンセルしました。選択内容はそのままです。'
        : 'CSVを共有先に渡しました。';
    }
    await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'CSVを保存・共有' });
    // Android は共有先の読み込み完了前に戻ることがある。キャンセルと完了も区別できない。
    deferred = true;
    setTimeout(cleanup, 5 * 60 * 1000);
    return '共有画面を閉じました。保存状況は共有先で確認してください。';
  } finally {
    if (!deferred) cleanup();
  }
}
