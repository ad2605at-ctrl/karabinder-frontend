// CSV の書き出し（PC のブラウザ）。
//
// なぜ native 版と分けるか:
//   csvFile.ts は端末のキャッシュにファイルを作り、expo-sharing の共有画面に渡す。
//   web では expo-sharing が navigator.share を呼ぶだけで、PC のブラウザには
//   基本的に無い。あっても「保存」ではなく他アプリへの共有になる。
//   ブラウザで保存するなら Blob を作って <a download> を踏ませるのが普通の方法。
//
// 文字コード:
//   BOM は makeCsv（csvExport.ts）が既に付けているので、ここでは付けない。
//   二重に付くと Excel が 1 列目の見出しを読み違える。

/** 保存されるファイル名。利用者が目にするので、日付が分かる形にする。 */
function fileName(now: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `karabinder-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
}

export async function shareCsv(csv: string, signal: AbortSignal) {
  if (signal.aborted) return '';
  if (typeof document === 'undefined') throw new Error('このブラウザでは保存できません。');

  // text/csv を指定すると、ブラウザが拡張子と中身を整合させて保存してくれる。
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName(new Date());
    // Firefox は、本文につながっていない要素の click を無視する。
    document.body.appendChild(link);
    link.click();
    link.remove();
    return 'CSVをダウンロードしました。ブラウザの保存先を確認してください。';
  } finally {
    // click の直後に revoke すると、保存が始まる前に中身が消えることがある。
    // 1 分だけ残してから片付ける。
    setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
  }
}
