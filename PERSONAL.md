# 个人版说明（中英对照）

这是 [miazhang2025/doomread](https://github.com/miazhang2025/doomread) 的一个个人 Fork，
在原作基础上加了中英对照功能，供自己阅读使用。原作的全部功劳归原作者，
本 Fork 不是原作的官方版本；如原作者希望下架，请联系仓库所有者，将立即处理。

## 新增功能

- 设置里「中英对照」开关（默认开）：英文片段帖子后紧跟一条带「译文」标记的中文译文帖子，
  章节顺读和首页推荐都适用；书主页的章节列表不显示译文。
- 译文滚到附近时才联网生成，生成后缓存到浏览器 IndexedDB，之后离线也能读；
  备份导出/导入包含译文缓存。
- 翻译引擎顺序：DeepSeek（可选，设置里填自己的 API key，只存本机 localStorage，
  不进备份/同步）→ 火山翻译网页接口 → Google 翻译公开端点 → MyMemory，
  前一个失败自动切下一个，失败的引擎冷却几分钟跳过。
- MyMemory 匿名有每日免费额度；设置里填一个邮箱可提高额度（只存本地，生成译文时发送给 MyMemory）。
- 生成译文时，片段原文会发送给翻译服务；书文件、书单、进度和高亮本身不上传，
  仍只存在本地浏览器。


## 本地运行

```sh
npm ci
npm run dev        # 开发版 http://localhost:5173
npm test
npm run build      # 构建到 dist/
npm run preview    # 预览构建结果
```

## 装到手机

用 Safari 打开 GitHub Pages 链接 → 分享 → 添加到主屏幕，即可作为 PWA 离线使用。
