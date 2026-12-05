# Karabinder

名刺交換で話した内容を振り返るためのスマホアプリです。Expo・React Native・TypeScript を使っています。

## 開発環境の準備

- PC に Git と Node.js 24.16.0（npm 同梱）をインストールします。
- iPhone または Android に、Expo SDK 58 に対応した [Expo Go](https://expo.dev/go) をインストールします。
- PC とスマホを、端末同士で通信できる同じ Wi-Fi に接続します。

## 初回の起動

リポジトリをクローンし、確認したいブランチで次のコマンドを実行します。

```sh
git clone https://github.com/ad2605at-ctrl/karabinder-frontend.git
cd karabinder-frontend
```

```sh
npm ci
```

1. iPhone を使う場合は、PC で `npx expo login` を実行し、iPhone の Expo Go にも同じ Expo アカウントでログインします。
2. PC で `npm start` を実行し、ターミナルに QR コードが表示されるまで待ちます。
3. iPhone は標準のカメラで、Android は Expo Go の QR コード読み取り機能でスキャンします。
4. Expo Go が開き、**名刺一覧** に青井 葵、森 直人、岸 結衣の順で3件表示されれば起動成功です。各行に最後に会った日・氏名・会社名があり、画像のある2件には右側に名刺のサムネイルが表示されます。

PC のターミナルで `Ctrl+C` を押すと開発サーバーが停止します。次回はリポジトリのディレクトリで `npm start` を実行します。

0件の表示を試すには、[確認用の名刺データ](src/sampleCards.ts) で `sampleCards` の値を一時的に `[]` にして保存します。「登録された名刺はまだありません」と表示されたら、編集を元に戻します。

## 新規登録画面の動作確認（Issue #7）

1. 名刺一覧の下部にある「＋ 登録」をタップします。
2. 新規登録画面の右上に「完了」、下部に「録音」「撮影」が表示されることを確認します。「録音」「撮影」は後続Issueで有効にします。
3. 「完了」をタップし、同じ名刺一覧に戻ることを確認します。もう一度「＋ 登録」をタップすると、新規登録画面が再び開きます。

## 型チェック

```sh
npm run typecheck
```

## バックエンドとの関係

この起動画面はフロントエンド単体で動作します。API とデータベースは [karabinder-backend](https://github.com/O-tea11/karabinder-backend) が管理します。
