# doomread

**ADHD良药，专治社交媒体带来的阅读障碍。**

[English](README.md) · **简体中文** · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

**[在线试用 → miazhang2025.github.io/doomread](https://miazhang2025.github.io/doomread/)**

你是不是也觉得读完一本书变得越来越困难了？是意志力变差了？明明是这个时代的问题！打不过就加入！上传你的电子书，我们来帮你把它变成你熟悉的帖子，你的注意力和潜力都不应该被形式限制！

doomread 是一个电子书阅读器，把 EPUB 和 Markdown 书排成社交媒体信息流：一本书是一个账号，一章是一条帖子，章节剩下的内容按顺序作为回复展开。原文一个字不改，变的只是怎么切成帖子、怎么排版。

| 推荐 | 经典，深色 | 卡片 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/home.png" width="260" alt="首页推荐和置顶介绍帖"> | <img src="docs/screenshots/chapter-classic-dark.png" width="260" alt="经典皮肤深色主题下的《爱丽丝》章节"> | <img src="docs/screenshots/chapter-cards.png" width="260" alt="卡片皮肤下的《狂人日记》章节"> |

## 功能

- **推荐**：从书架上的书里随机抽帖子，点开就从那里接着读。
- **关注**：你的书架，按最近阅读排序。每本书有自己的主页，目录是一条置顶帖。
- **点赞、评论、转发**：点赞是高亮，评论是批注，转发把一条或连续几条帖子做成引用卡片图片。选中一段文字可以只高亮或批注这一段。也可以加书签。
- **笔记不会跑丢**：高亮和批注锚定在原文上，改每帖字数或重新导入同一本书都不会错位。
- **阅读密度**：每帖 100 到 800 字，中日韩文字按 2 个字符计。
- **三种皮肤**：极简、经典、卡片，都有浅色和深色（经典另有暗蓝）。
- **五种界面语言**：简体中文、繁體中文、English、日本語、한국어。书的正文不翻译。
- **离线可用**：可以安装成应用（PWA），断网也能读。
- **隐私**：书和笔记存在你的浏览器里（IndexedDB），不上传。换设备时在设置里导出 JSON 备份再导入。

## 支持的格式

- **EPUB 2 / 3**：用 Standard Ebooks 和古腾堡计划的书测试过，支持脚注、诗歌、表格和插图。
- **Markdown**：唯一的一级标题是书名，下一级标题是章节。支持 YAML frontmatter（`title`、`author`、`date`、`description`、`cover`）、脚注（`[^1]`）、GFM 表格和 `:::poem` 诗歌块。
- **PDF** 适配即将推出。

## 本地运行

需要 Node.js 22 或更新版本。

```sh
npm install
npm run dev        # 个人版：书架是空的
npm run dev:demo   # 展示版：预置示例书
npm test           # 单元测试
npm run build      # 或 npm run build:demo
```

个人版和展示版是同一份代码，用 `VITE_DEMO=true` 切换（见 `.env.demo`）。展示版打开时书架上已有示例书，并会缓存下来供离线阅读。

## 部署

每次推送到 `main` 都会运行 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)：跑测试，构建展示版，发布到 GitHub Pages。

第一次部署前，在仓库 **Settings → Pages → Build and deployment** 里把 **Source** 设为 **GitHub Actions**。

网站挂在 `/<仓库名>/` 路径下，工作流会通过 `BASE_PATH` 自动设置。部署到别的地方时自己设置这个变量。

## 目录结构

```
src/core      切分、断句、字符计数、原文锚点、推荐抽取
src/parsers   EPUB 和 Markdown 解析（在 Web Worker 里运行）
src/app       存储（IndexedDB）、书库、设置、路由
src/ui        页面和组件
src/styles    基础样式，每种皮肤一个样式表
src/i18n      界面翻译
```

## 示例书

- **《狂人日记》**，鲁迅，1918 年。文本来自维基文库，公有领域。
- **《爱丽丝梦游仙境》**，刘易斯·卡罗尔，[Standard Ebooks](https://standardebooks.org/) 版（CC0），约翰·坦尼尔的插图转成了 WebP。

## 声明

皮肤的设计参考了社交媒体应用。doomread 与这些平台没有任何关联，也未获得它们的认可。

## 联系方式

- Instagram：[@cabbageblame](https://www.instagram.com/cabbageblame/)
- 网站：[cabbageblame.com](https://cabbageblame.com)
- 邮箱：[miazhang2025@gmail.com](mailto:miazhang2025@gmail.com)
- GitHub：[miazhang2025/doomread](https://github.com/miazhang2025/doomread)
