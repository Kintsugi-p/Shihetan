# 第三方数据、字体与工具许可说明

本仓库的自研源代码采用根目录 [LICENSE](LICENSE) 中的 MIT 协议；所引用的第三方词典、古诗文语料、格律资料、字体与开发工具均各自保留原始许可协议。

## 词典与语言数据

构建 Android 安装包或运行桌面端时，词典与语料从以下上游来源本地准备（不随源码仓库提交原始大体积数据）：

| 数据 | 来源 | 许可协议 | 说明 |
| --- | --- | --- | --- |
| CC-CEDICT | [MDBG / CC-CEDICT contributors](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) | CC BY-SA 4.0 | 中文基础词条与读音 |
| jieba (`dict.txt`) | [fxsjy/jieba](https://github.com/fxsjy/jieba) | MIT | 中文词频与词性参考 |
| CMUdict | [Carnegie Mellon University / CMUSphinx](https://github.com/cmusphinx/cmudict) | BSD-2-Clause | 英文音素发音词典 |
| Open English Wordnet 2025 / Princeton WordNet | [Open English Wordnet](https://en-word.net/) | CC BY 4.0 / WordNet License | 英文释义与近义扩充 |
| JMdict | [EDRDG / James William Breen](https://www.edrdg.org/edrdg/licence.html) | CC BY-SA 4.0 | 日文词条与假名读音 |

## 古典诗词、辞典与格律资料

| 数据 | 来源 | 许可协议 | 说明 |
| --- | --- | --- | --- |
| 《诗经》《楚辞》、唐诗、宋诗、宋词原文 | [chinese-poetry](https://github.com/chinese-poetry/chinese-poetry) | MIT | 诗词原文检索、搭配统计与引证 |
| 《重編國語辭典修訂本》 | [教育部國語辭典公眾授權網](https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/index.html) / [g0v moedict-data](https://github.com/g0v/moedict-data) | CC BY-ND 3.0 TW | 原始繁體詞目、讀音、釋義與書證保持原樣（介面預設折疊顯示，未直接改寫原文） |
| Chinese Open Wordnet (COW) | [bond-lab/cow](https://github.com/bond-lab/cow) / [OMW Data](https://github.com/omwn/omw-data/tree/main/wns/cow) | OMW / WordNet License | 中文近义词义集合辅助 |
| 《御定词谱》/《钦定词谱》 | 四库全书本 / 殆知阁整理 | 公有领域古籍 | 仓库内 `lite/data/ci-forms-expanded.json`；详情见 [METRICAL-NOTICE.txt](lite/data/METRICAL-NOTICE.txt) |
| 《词林正韵》 | [维基文库转录（修订 12977287）](https://zh.wikisource.org/w/index.php?title=詞林正韻&oldid=12977287) | CC BY-SA 4.0 | 仓库内 `lite/data/cilin.json` |

> 诗鹤滩内置的 159 条简体古典用法速览卡、词频/噪声重排规则与搭配统计由项目脚本独立整理生成，不修改《重編國語辭典修訂本》原始条目。

## 内置字体（SIL OFL 1.1）

仓库 `lite/data/fonts/` 随附以下字体的 WOFF2 版本与完整 OFL 许可文本：

| 字体 | 上游项目 | 许可文件 |
| --- | --- | --- |
| 昭源宋体（Chiron Sung HK） | [chiron-fonts/chiron-sung-hk](https://github.com/chiron-fonts/chiron-sung-hk) | [ChironSung-LICENSE.txt](lite/data/fonts/ChironSung-LICENSE.txt) |
| 朱雀仿宋（0.212） | [TrionesType/zhuque](https://github.com/TrionesType/zhuque/releases/tag/v0.212) | [Zhuque-LICENSE.txt](lite/data/fonts/Zhuque-LICENSE.txt) |
| 霞鹜文楷（LXGW WenKai） | [lxgw/LxgwWenKai](https://github.com/lxgw/LxgwWenKai) | [WenKai-OFL.txt](lite/data/fonts/WenKai-OFL.txt) |
| 思源黑体（Source Han Sans CN） | [adobe-fonts/source-han-sans](https://github.com/adobe-fonts/source-han-sans) | [SourceHanSans-LICENSE.txt](lite/data/fonts/SourceHanSans-LICENSE.txt) |
| 思源宋体（Source Han Serif CN） | [adobe-fonts/source-han-serif](https://github.com/adobe-fonts/source-han-serif) | [SourceHanSerif-LICENSE.txt](lite/data/fonts/SourceHanSerif-LICENSE.txt) |
| 马善政（Ma Shan Zheng） | [google/fonts](https://github.com/google/fonts/tree/main/ofl/mashanzheng) | [MaShanZheng-OFL.txt](lite/data/fonts/MaShanZheng-OFL.txt) |

## 开发与构建依赖

- [esbuild](https://github.com/evanw/esbuild)（MIT License）
- [linkedom](https://github.com/WebReflection/linkedom)（ISC License）
