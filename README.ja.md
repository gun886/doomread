# doomread

**SNS がもたらした読書障害に効く、ADHD の特効薬。**

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · **日本語** · [한국어](README.ko.md)

**[試してみる → miazhang2025.github.io/doomread](https://miazhang2025.github.io/doomread/)**

本を一冊読み切るのが、どんどん難しくなっていると感じませんか？意志が弱くなったから？いいえ、これは時代のせいです！勝てないなら乗っかろう！電子書籍をアップロードすれば、見慣れた投稿の形に変えます。あなたの集中力も可能性も、形式に縛られるべきじゃない！

doomread は、EPUB と Markdown の本を SNS のタイムラインのように表示する電子書籍リーダーです。1冊の本が1つのアカウント、1章が1つの投稿で、章の残りは返信として順番に続きます。原文は一字も変えません。変わるのは投稿への区切り方とレイアウトだけです。

| おすすめ | クラシック・ダーク | カード |
| :---: | :---: | :---: |
| <img src="docs/screenshots/home.png" width="260" alt="ホームのおすすめと固定された紹介投稿"> | <img src="docs/screenshots/chapter-classic-dark.png" width="260" alt="クラシックスタイル・ダークテーマで表示した『アリス』の章"> | <img src="docs/screenshots/chapter-cards.png" width="260" alt="カードスタイルで表示した『狂人日記』の章"> |

## 機能

- **おすすめ**：本棚の本からランダムに投稿を表示。タップするとそこから続きを読めます。
- **フォロー中**：あなたの本棚。最近読んだ順に並びます。本ごとにプロフィールページがあり、目次は固定投稿になっています。
- **いいね・コメント・転送**：いいねはハイライト、コメントはメモ、転送は1件または連続する複数の投稿を引用カード画像にします。本文の一部を選択して、その部分だけハイライトやメモもできます。しおりも挟めます。
- **メモがずれない**：ハイライトとメモは本文に紐づいているので、1投稿の文字数を変えても、同じ本を読み込み直しても位置がずれません。
- **表示密度**：1投稿あたり 100〜800 字。中国語・日本語・韓国語の文字は 2 文字として数えます。
- **3つのスタイル**：ミニマル、クラシック、カード。それぞれライトとダークがあります（クラシックにはブルーグレーも）。
- **5つの表示言語**：简体中文、繁體中文、English、日本語、한국어。本文は翻訳しません。
- **オフライン対応**：アプリとしてインストール（PWA）でき、オフラインでも読めます。
- **プライバシー**：本とメモはブラウザ内（IndexedDB）に保存され、アップロードされません。別の端末に移すときは、設定から JSON バックアップを書き出して読み込みます。

## 対応フォーマット

- **EPUB 2 / 3**：Standard Ebooks とプロジェクト・グーテンベルクの本で確認済み。脚注、詩、表、挿絵に対応しています。
- **Markdown**：唯一のレベル1見出しが書名、その次のレベルの見出しが章になります。YAML frontmatter（`title`、`author`、`date`、`description`、`cover`）、脚注（`[^1]`）、GFM の表、`:::poem` ブロックに対応しています。
- **PDF** 対応は近日公開予定です。

## ローカルで動かす

Node.js 22 以降が必要です。

```sh
npm install
npm run dev        # 個人版：本棚は空の状態で始まります
npm run dev:demo   # デモ版：サンプルの本を読み込み済み
npm test           # 単体テスト
npm run build      # または npm run build:demo
```

個人版とデモ版は同じコードで、`VITE_DEMO=true` で切り替えます（`.env.demo` を参照）。デモ版は開いた時点で本棚にサンプルの本があり、オフライン用にキャッシュされます。

## デプロイ

`main` に push するたびに [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) が実行され、テスト、デモ版のビルド、GitHub Pages への公開を行います。

初回のデプロイ前に、リポジトリの **Settings → Pages → Build and deployment** で **Source** を **GitHub Actions** に設定してください。

サイトは `/<リポジトリ名>/` の下で公開されます。ワークフローが `BASE_PATH` で自動的に設定します。別の場所にデプロイする場合は自分で設定してください。

## ディレクトリ構成

```
src/core      投稿への分割、文の区切り、文字数の計算、本文アンカー、おすすめの抽出
src/parsers   EPUB と Markdown のパーサー（Web Worker で実行）
src/app       保存（IndexedDB）、ライブラリ、設定、ルーティング
src/ui        ページとコンポーネント
src/styles    基本スタイルと、スタイルごとのスタイルシート
src/i18n      表示言語の翻訳
```

## サンプルの本

- **『狂人日記』** 魯迅、1918年。本文はウィキソースより、パブリックドメイン。
- **『不思議の国のアリス』** ルイス・キャロル、[Standard Ebooks](https://standardebooks.org/) 版（CC0）。ジョン・テニエルの挿絵を WebP に変換しています。

## 免責事項

スタイルは SNS アプリを参考にしています。doomread はそれらのサービスとは一切関係がなく、承認も受けていません。

## 連絡先

- Instagram：[@cabbageblame](https://www.instagram.com/cabbageblame/)
- ウェブサイト：[cabbageblame.com](https://cabbageblame.com)
- メール：[miazhang2025@gmail.com](mailto:miazhang2025@gmail.com)
- GitHub：[miazhang2025/doomread](https://github.com/miazhang2025/doomread)
