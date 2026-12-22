// 認証トークンの保存先（PC のブラウザ）。
//
// sessionStorage にした理由:
//   ブラウザには Keychain に当たる保管庫が無く、どこに置いても
//   同じオリジンで動くスクリプトからは読める。せめて「残り続けない」
//   ようにしたいので、タブを閉じると消える sessionStorage を使う。
//
//   localStorage だと、共用の PC でサインアウトを忘れたときに、
//   次に使う人がそのままサインイン状態になる。PC は閲覧が主な用途で、
//   毎日何度も開くものではないため、「ブラウザを閉じたら再サインイン」
//   の手間よりも消えることを優先した。
//
//   同じタブでの再読み込みでは消えないので、操作中にサインインが
//   切れることはない。
//
// 値が JSON であることは呼び出し側（session.ts）が保証する。
const unavailable = 'このブラウザではサインイン状態を保存できません。';

function store() {
  // プライベートウィンドウや設定で塞がれていると、
  // 参照しただけで例外になることがあるので、ここで包む。
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    return window.sessionStorage;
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
