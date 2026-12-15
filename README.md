# doomread

**ADHD medicine for the reading block social media gave you.**

**English** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

**[Try it → miazhang2025.github.io/doomread](https://miazhang2025.github.io/doomread/)**

Do you also feel like finishing a book keeps getting harder? Is it that your willpower got worse? No, it’s the times we live in! If you can’t beat it, join it! Upload your ebooks and we’ll turn them into the posts you know so well. Your attention and your potential shouldn’t be limited by format!

doomread is an ebook reader that lays out EPUB and Markdown books as a social media feed. Each book is an account, each chapter is a post, and the rest of the chapter follows as replies, in order. Not a word of the original text is changed. Only how it is split into posts and laid out.

| For you | Classic, dark | Cards |
| :---: | :---: | :---: |
| <img src="docs/screenshots/home.png" width="260" alt="Home feed with the pinned intro post"> | <img src="docs/screenshots/chapter-classic-dark.png" width="260" alt="A chapter of Alice in the Classic style, dark theme"> | <img src="docs/screenshots/chapter-cards.png" width="260" alt="A chapter of A Madman's Diary in the Cards style"> |

## Features

- **For you**: random posts from the books on your shelf. Tap one to keep reading from there.
- **Following**: your shelf, sorted by what you read last. Each book has a profile with a pinned table of contents.
- **Like, comment, repost**: like highlights a post, comment adds a note, repost turns one or more posts into a quote card image. Select text to highlight or annotate part of a post. Bookmarks too.
- **Your notes stay put**: highlights and notes are anchored to the text, so they survive changing the post length or re-importing the book.
- **Reading density**: 100 to 800 characters per post. Chinese, Japanese and Korean characters count double.
- **Three styles**: Minimal, Classic and Cards, each with light and dark themes (Classic also has Dim).
- **Interface in five languages**: 简体中文, 繁體中文, English, 日本語, 한국어. Book text is never translated.
- **Works offline**: install it as an app (PWA) and read without a connection.
- **Private by design**: books and notes are stored in your browser (IndexedDB) and never uploaded. Export a JSON backup from Settings to move to another device.

## Supported formats

- **EPUB 2 and 3.** Tested with Standard Ebooks and Project Gutenberg. Footnotes, poems, tables and images are supported.
- **Markdown.** The single top-level heading is the book title and the next level down are chapters. Supports YAML frontmatter (`title`, `author`, `date`, `description`, `cover`), footnotes (`[^1]`), GFM tables and `:::poem` blocks.
- **PDF** support is coming soon.

## Run locally

Requires Node.js 22 or later.

```sh
npm install
npm run dev        # personal version: starts with an empty shelf
npm run dev:demo   # demo version: sample books preloaded
npm test           # unit tests
npm run build      # or: npm run build:demo
```

The personal and demo versions are the same code, switched by `VITE_DEMO=true` (see `.env.demo`). The demo opens with the sample books already on the shelf and caches them for offline use.

## Deploy

Every push to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): it runs the tests, builds the demo version and publishes it to GitHub Pages.

Before the first deploy, go to **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.

The site is served under `/<repo-name>/`. The workflow sets this automatically through `BASE_PATH`. Set it yourself if you deploy somewhere else.

## Project layout

```
src/core      chunking, sentence splitting, character weights, text anchors, feed picker
src/parsers   EPUB and Markdown parsers (run in a Web Worker)
src/app       storage (IndexedDB), library, settings, routing
src/ui        pages and components
src/styles    base styles plus one stylesheet per style
src/i18n      interface translations
```

## Sample books

- **狂人日记 (A Madman's Diary)** by Lu Xun, 1918. Text from Wikisource, public domain.
- **Alice's Adventures in Wonderland** by Lewis Carroll, [Standard Ebooks](https://standardebooks.org/) edition (CC0), with John Tenniel's illustrations converted to WebP.

## Disclaimer

The styles are inspired by social media apps. doomread is not affiliated with, endorsed by or connected to any of them.

## Contact

- Instagram: [@cabbageblame](https://www.instagram.com/cabbageblame/)
- Website: [cabbageblame.com](https://cabbageblame.com)
- Email: [miazhang2025@gmail.com](mailto:miazhang2025@gmail.com)
- GitHub: [miazhang2025/doomread](https://github.com/miazhang2025/doomread)
