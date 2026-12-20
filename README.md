<p align="center">
  <img src="public/cover.png" alt="诗鹤滩" width="120" />
</p>

<h1 align="center">诗鹤滩（Shihetan）</h1>

<p align="center">
  离线优先的中 · 英 · 日三语作词工作台<br />
  雾蓝山水纸面 · 跨语言韵色 · 古典诗词典故 · 词牌格律 · 伴奏标点
</p>

<p align="center">
  <a href="https://github.com/Kintsugi-p/Shihetan/releases/latest">下载 Android 安装包 (v0.11.1)</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="docs/ANDROID_LITE_GUIDE.md">使用指南</a> ·
  <a href="THIRD_PARTY_LICENSES.md">数据与字体许可</a>
</p>

---

## 简介

**诗鹤滩**是一款为流行歌词、说唱与古典填词设计的三语创作工具。界面以雾蓝山水为灵感，保持近白稿纸、青灰控件与淡紫点缀的克制视觉风格；核心能力基于真实发音规则与本地语料离线运行，作品、备忘与备份均保存在你自己的设备上。

- **Android 独立版（`v0.11.1`）**：内置中、英、日三语词典、古诗文、词谱、词林正韵与 6 款中文字体，安装即用，无广告、无联网依赖、无云端账号。
- **桌面浏览器工作台（`v0.11.1`）**：与 Android 版完全对齐的功能与界面（宽屏三栏自适应，已移除旧版 Ollama 模型与聊天助手入口），通过本地 Node.js 服务运行；作品、配图、字体与伴奏直接保存在本机 `data/` 目录，并可通过完整备份 JSON 与手机互导。

## Android 下载与安装

1. 前往 [Releases 最新版本](https://github.com/Kintsugi-p/Shihetan/releases/latest) 下载 `shihetan-0.11.1.apk`（约 155 MB，含全部离线词典、古诗文与字体）。
2. 系统要求：**Android 8.0+**，且系统 WebView 支持 Chrome 110 及以上。
3. 打开 APK 按提示完成安装。从旧版（`com.shihetan.lite`）升级时可直接覆盖安装，建议升级前先在应用内「词典与备份 → 导出完整备份」留存一份 JSON 备份。

> 完整发布包 SHA-256 校验值见对应 Release 说明页。

## 核心功能

### 1. 三语押韵与跨语言韵色
- **中文**按普通话十三辙及声韵母比较；**英文**从末个主重读元音起按 CMUdict 音素比较；**日文**按音拍与母音序列比较，保留拗音、长音、促音与拨音。
- **跨语言演唱韵色**：写作页开启「韵色」即可高亮中 / 日 / 英混写押韵（如中文「糯」、日文「の」与英文「no」），虚线下划线区分跨语言押韵；支持**单押 / 双押 / 三押**与**句中韵**扫描。
- **精细校音**：支持罗马音识别、点击着色韵脚查看押韵依据与同韵行、多音字逐字选音及逐行手动指定语言（自动 / 中文 / 日语 / 英语）。
- **重心多押与逐位对照**：可指定锚点与允许弱化的局部位置，整段自动分析韵式（如 AA / AABB / ABAB）。

### 2. 白话词库与多押拼词灵感
- 结合 `jieba` 词频、COW 词义与噪声过滤规则对中文词条重排，默认「白话」视图剔除生僻/专名/公文等噪声词并自动去重。
- 支持**词性筛选**（名词 / 动词 / 形容词 / 短语），内置口语与歌词常用短语。
- 提供**多押拼词灵感**（2–4 字），支持「锁前半 / 锁后半」组合并一键替换或插入正文。

### 3. 古典表达与诗词典故
- 接入《诗经》《楚辞》、唐诗、宋诗、宋词原文检索（共 33 万余首）及《重編國語辭典修訂本》。
- 默认**简体中文**展示，详情与诗词阅读页支持一键切换「原字 / 简体」。
- 内置 **159 条精选典故与意象速览卡**（意境、出处、用法与现代歌词例句），附带**古诗入句规律**（句首/句中/句尾占比与可点击左右高频搭配词）及名家优先原文引证；原始繁体辞典条目按许可要求保持原样并折叠保留。

### 4. 词牌格律填词
- 内置 **614 个词牌、1,331 个谱体**（源自《御定词谱》/《钦定词谱》）与《词林正韵》字表。
- 支持按牌名、别名、字数与收藏筛选，既可独立填词，也可在普通原稿中局部套谱，字顶实时显示平仄与韵位圈记。

### 5. 伴奏播放与哼唱备忘
- 支持导入本机伴奏（`mp3` / `wav` / `m4a` / `ogg` / `webm`，单文件上限 20 MB），Android 端支持 HTTP Range 分段流，点击或拖动进度条精准跳转。
- 内置倍速切换（`0.8x / 1.0x / 1.25x`）、**A-B 循环**与**段落标点**（前奏 / 主歌 / 副歌 / 桥段等一键跳段）。
- 支持一键录制哼唱语音备忘，与作品元数据一并纳入完整备份。

### 6. 纸面排版、拾遗与导出
- 内置 6 款 OFL 中文字体（支持导入 32 MB 以内自用 TTF / OTF），可调字号、字色、纸面纹理、作品封面与局部排版。
- **拾遗（灵感池）**支持「按韵筛」，可一键取当前句反查匹配的收藏片段。
- 支持导出 TXT / Markdown、**1080px 宽长图海报 PNG**，以及包含作品、版本、配图、字体、伴奏与语音的**完整 JSON 备份**。

## 桌面端本地运行

需要 **Node.js 22+**（运行期无额外 npm 依赖；构建 Android 需安装开发依赖）。

```bash
npm install
npm run dictionaries        # 下载公开词典至 data/dictionaries/
npm run data:chinese        # 补充中文词频与短语（可选）
npm run data:classical      # 收集古典诗词与辞典（可选）
npm run data:classical-guide
npm start                   # 启动本地服务，默认 http://127.0.0.1:4321
```

桌面端与 Android 端共用同一套无 AI 功能核心与数据格式（宽屏下自动展开左作品 / 中稿纸 / 右工具三栏，窄屏自动退回手机布局）；作品、配图、字体与伴奏支持完整备份 JSON 手动互导。

## 从源码构建 Android APK

```powershell
# 1. 准备本地词典与语料（需要联网）
npm install
npm run dictionaries
npm run data:chinese
npm run data:english
npm run data:classical
npm run data:classical-guide

# 2. 首次构建：准备 Android SDK / JDK 工具链（Windows）
powershell -ExecutionPolicy Bypass -File scripts/setup-android-tools.ps1

# 3. 运行单元测试与构建签名 APK
npm test
npm run build:android
```

产物输出至 `dist/shihetan-<version>.apk`。签名密钥位于本地 `signing/`（已加入 `.gitignore`，切勿提交或泄露）；若要发布可覆盖升级的新版本，请妥善保留同一个 `signing/shihetan-lite.p12`、`signing/keystore-password.txt` 与应用标识 `com.shihetan.lite`。

## 测试

```bash
npm test
```

当前包含 **81 项**自动化单元测试，覆盖三语发音规则、跨语言韵色与句中韵、古典速览卡与简繁映射、十三辙/多押重心算法、词谱格律、备份完整性与并发写入保护。

## 项目文档

- [更新日志（CHANGELOG.md）](CHANGELOG.md)
- [Android 安装、使用与备份指南](docs/ANDROID_LITE_GUIDE.md)
- [产品设计与三语押韵规格](docs/RHYME_SPEC.md) · [跨语言押韵说明](docs/CROSS_LANGUAGE.md) · [多押重心算法](docs/RHYME_PROMINENCE.md)
- [古典表达与规则换词](docs/CLASSICAL_EXPRESSIONS.md) · [古典数据来源核查](docs/CLASSICAL_DATA_SOURCES.md)
- [基础词库与词频核查](docs/BASIC_LEXICON_DATA.md) · [桌面端聊天协作指南](docs/ASSISTANT_GUIDE.md)
- [第三方数据、字体与工具许可说明](THIRD_PARTY_LICENSES.md)

## 许可协议

- 诗鹤滩自研代码：[MIT License](LICENSE)
- 第三方词典、古诗文语料、格律资料与内置字体分别遵循其原始开源/授权协议，详见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。
