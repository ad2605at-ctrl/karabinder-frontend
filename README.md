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
npm start
```

1. ターミナルに QR コードが表示されるまで待ちます。
2. iPhone は標準のカメラで、Android は Expo Go の QR コード読み取り機能でスキャンします。
3. Expo Go が開き、白い画面の中央に **Karabinder** と表示されれば起動成功です。

PC のターミナルで `Ctrl+C` を押すと開発サーバーが停止します。次回はリポジトリのディレクトリで `npm start` を実行します。

## 型チェック

```sh
npm run typecheck
```

## バックエンドとの関係

この起動画面はフロントエンド単体で動作します。API とデータベースは [karabinder-backend](https://github.com/O-tea11/karabinder-backend) が管理します。
