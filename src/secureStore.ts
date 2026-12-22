// 認証トークンの保存先（iOS / Android）。
//
// なぜこのファイルがあるか:
//   expo-secure-store は web では中身が空のスタブで、呼ぶと落ちる。
//   Metro は web のときだけ secureStore.web.ts を選ぶので、
//   呼ぶ側（session.ts）はプラットフォームを意識しなくて済む。
import * as SecureStore from 'expo-secure-store';

export async function saveSecret(key: string, value: string) {
  // WHEN_UNLOCKED_THIS_DEVICE_ONLY: 端末がロック解除されている間だけ読め、
  // バックアップで他の端末へ渡らない。トークンは端末限りにしたいので使う。
  await SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function readSecret(key: string) {
  return SecureStore.getItemAsync(key);
}

export async function removeSecret(key: string) {
  await SecureStore.deleteItemAsync(key);
}
