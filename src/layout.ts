// 画面の広さに応じた一覧のレイアウト。
//
// なぜこのファイルがあるか:
//   スマホは 1 カラムのままでよいが、PC のブラウザでは 640px の 1 カラムが
//   中央に出るだけで、左右が大きく空き、一度に 6 件ほどしか見えない。
//   幅から「何カラムにするか」「本文の幅をいくつにするか」を決める。
//
// React を使わない純粋な関数にしてあるのは、境目の値をテストで押さえるため。
import { useWindowDimensions } from 'react-native';

/** カラムを増やす境目。端末の論理ピクセルで見る。 */
export const TWO_COLUMNS = 1000;
export const THREE_COLUMNS = 1400;

/** 一覧を何カラムで出すか。 */
export function columnsFor(width: number) {
  if (width >= THREE_COLUMNS) return 3;
  if (width >= TWO_COLUMNS) return 2;
  return 1;
}

/**
 * 本文の幅の上限。
 *
 * 1 カラムで 640 のままにしているのは、1 行が長すぎると読みにくいため。
 * カラムが増えるぶんだけ広げる。
 */
export function pageWidthFor(width: number) {
  const columns = columnsFor(width);
  if (columns === 1) return 640;
  // カラムあたり 440 を目安にし、画面からはみ出さないようにする。
  return Math.min(columns * 440, width - 80);
}

export function useListLayout() {
  const { width } = useWindowDimensions();
  return { columns: columnsFor(width), pageWidth: pageWidthFor(width) };
}
