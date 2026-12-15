# doomread

**ADHD良藥，專治社群媒體帶來的閱讀障礙。**

[English](README.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [日本語](README.ja.md) · [한국어](README.ko.md)

**[線上試用 → miazhang2025.github.io/doomread](https://miazhang2025.github.io/doomread/)**

你是不是也覺得讀完一本書變得越來越困難了？是意志力變差了？明明是這個時代的問題！打不贏就加入！上傳你的電子書，我們來幫你把它變成你熟悉的貼文，你的注意力和潛力都不應該被形式限制！

doomread 是一個電子書閱讀器，把 EPUB 和 Markdown 書排成社群媒體動態牆：一本書是一個帳號，一章是一則貼文，章節剩下的內容依序作為回覆展開。原文一個字都不改，變的只是怎麼切成貼文、怎麼排版。

| 推薦 | 經典，深色 | 卡片 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/home.png" width="260" alt="首頁推薦和置頂介紹貼文"> | <img src="docs/screenshots/chapter-classic-dark.png" width="260" alt="經典外觀深色主題下的《愛麗絲》章節"> | <img src="docs/screenshots/chapter-cards.png" width="260" alt="卡片外觀下的《狂人日記》章節"> |

## 功能

- **推薦**：從書架上的書隨機挑出貼文，點開就從那裡接著讀。
- **追蹤**：你的書架，依最近閱讀排序。每本書有自己的個人頁面，目錄是一則置頂貼文。
- **按讚、評論、轉發**：按讚是螢光筆，評論是註記，轉發把一則或連續幾則貼文做成引用卡片圖片。選取一段文字可以只畫螢光筆或寫註記。也可以加書籤。
- **筆記不會跑掉**：螢光筆和註記錨定在原文上，調整每則字數或重新匯入同一本書都不會錯位。
- **閱讀密度**：每則 100 到 800 字，中日韓文字以 2 個字元計算。
- **三種外觀**：極簡、經典、卡片，都有淺色和深色（經典另有暗藍）。
- **五種介面語言**：简体中文、繁體中文、English、日本語、한국어。書的正文不翻譯。
- **離線可用**：可以安裝成應用程式（PWA），沒有網路也能讀。
- **隱私**：書和筆記存在你的瀏覽器裡（IndexedDB），不會上傳。換裝置時在設定裡匯出 JSON 備份再匯入。

## 支援的格式

- **EPUB 2 / 3**：用 Standard Ebooks 和古騰堡計畫的書測試過，支援註腳、詩歌、表格和插圖。
- **Markdown**：唯一的一級標題是書名，下一級標題是章節。支援 YAML frontmatter（`title`、`author`、`date`、`description`、`cover`）、註腳（`[^1]`）、GFM 表格和 `:::poem` 詩歌區塊。
- **PDF** 適配即將推出。

## 在本機執行

需要 Node.js 22 或更新版本。

```sh
npm install
npm run dev        # 個人版：書架是空的
npm run dev:demo   # 展示版：預載範例書
npm test           # 單元測試
npm run build      # 或 npm run build:demo
```

個人版和展示版是同一份程式碼，用 `VITE_DEMO=true` 切換（見 `.env.demo`）。展示版開啟時書架上已有範例書，並會快取下來供離線閱讀。

## 部署

每次推送到 `main` 都會執行 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)：跑測試、建置展示版、發布到 GitHub Pages。

第一次部署前，在儲存庫 **Settings → Pages → Build and deployment** 把 **Source** 設為 **GitHub Actions**。

網站放在 `/<儲存庫名稱>/` 路徑下，工作流程會透過 `BASE_PATH` 自動設定。部署到其他地方時請自行設定這個變數。

## 目錄結構

```
src/core      切分、斷句、字元計算、原文錨點、推薦挑選
src/parsers   EPUB 和 Markdown 解析（在 Web Worker 裡執行）
src/app       儲存（IndexedDB）、書庫、設定、路由
src/ui        頁面和元件
src/styles    基礎樣式，每種外觀一個樣式表
src/i18n      介面翻譯
```

## 範例書

- **《狂人日記》**，魯迅，1918 年。文本來自維基文庫，屬於公有領域。
- **《愛麗絲夢遊仙境》**，路易斯·卡羅，[Standard Ebooks](https://standardebooks.org/) 版（CC0），約翰·坦尼爾的插圖轉成了 WebP。

## 聲明

外觀設計參考了社群媒體應用程式。doomread 與這些平台沒有任何關聯，也未獲得它們的認可。

## 聯絡方式

- Instagram：[@cabbageblame](https://www.instagram.com/cabbageblame/)
- 網站：[cabbageblame.com](https://cabbageblame.com)
- 電子郵件：[miazhang2025@gmail.com](mailto:miazhang2025@gmail.com)
- GitHub：[miazhang2025/doomread](https://github.com/miazhang2025/doomread)
