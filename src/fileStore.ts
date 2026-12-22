// 端末内の保存に使うファイル API（iOS / Android）。
//
// expo-file-system をそのまま流す。web では fileStore.web.ts が選ばれる。
// 呼ぶ側は 'expo-file-system' ではなく、このファイルから import する。
export { Directory, File, Paths } from 'expo-file-system';
