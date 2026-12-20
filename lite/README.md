# Android Lite

不再维护单独一份旧界面或业务代码。`web/mobile.js` 引用 `public/app.js`，构建脚本从 `public/index.html` 生成手机布局；共同的写作工具、发音、词典与备份逻辑来自 `public/` 和 `src/`。

- `web/platform.mjs`：应用内 API、Worker 与文件保存适配。
- `web/workspace.mjs`：Android 原生存储和浏览器预览的存储驱动，共用 `src/workspace-core.mjs`。
- `web/rhyme-worker.mjs`：离线查韵、混写与整段分析。
- `android/`：原生 WebView 容器、原子文件保存、Android 系统文件选择器。
- `../scripts/build-lite-assets.mjs`：移除 AI 模块，编译公共界面并转换公开词典。

运行和安装见 [Android 使用与更新](../docs/ANDROID_LITE_GUIDE.md)。旧的 `artifacts/prepare-lite-ui.mjs` 不属于构建流程。
