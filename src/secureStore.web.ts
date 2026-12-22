// 認証トークンの保存先（PC のブラウザ）。
//
// localStorage にした理由:
//   ブラウザには Keychain に当たる保管庫が無い。sessionStorage ではタブを閉じると
//   消えて毎回サインインになるため、localStorage に置く。
//   同じブラウザを使う人には読める点が端末版と違う。共用の PC では
//   「サインアウト」で消す運用になる。
//
// 値が JSON であることは呼び出し側（session.ts）が保証する。
const unavailable = 'このブラウザではサインイン状態を保存できません。';

function store() {
  // プライベートウィンドウや設定で localStorage が塞がれていると
  // 参照しただけで例外になることがあるので、ここで包む。
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export async function saveSecret(key: string, value: string) {
  const target = store();
  if (!target) throw new Error(unavailable);
  target.setItem(key, value);
}

export async function readSecret(key: string) {
  return store()?.getItem(key) ?? null;
}

export async function removeSecret(key: string) {
  store()?.removeItem(key);
}
