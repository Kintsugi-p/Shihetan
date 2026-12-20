"""Build Chinese frequency ranking, noise classification, and modern vernacular phrases."""
from __future__ import annotations

import gzip
import importlib.util
import json
import math
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("audit", Path(__file__).with_name("audit-classical-data.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
audit.RAW = ROOT / "artifacts" / "basic-lexicon-audit" / "raw"

HAN = re.compile(r"^[\u3400-\u4dbf\u4e00-\u9fff]+$")
HAN_PUNCT = re.compile(r"^[\u3400-\u4dbf\u4e00-\u9fff·]+$")
NOISE_DEF = re.compile(
    r"surname|county|province|prefecture|district in|district of|town in|township in|city in|autonomous region|"
    r"variant of|old variant|archaic|obsolete|Taiwan pr\.|pr\. \[|abbr\. for|abbr\. of|see also|erhua variant|"
    r"Japanese|Korean|transliteration|dynasty|Emperor |emperor of|mytholog|Buddhis|Taois|chem\.|astron\.|"
    r"zool\.|bot\.|med\.|math\.|phys\.|elec\.|comp\.|slang \(TW\)|dialect|cantonese",
    re.IGNORECASE,
)
SOLE_CLASSIFIER = re.compile(r"^classifier for\b", re.IGNORECASE)
USED_IN = re.compile(r"^(?:only )?used in\b", re.IGNORECASE)
PROPER_GLOSS = re.compile(r"^[A-Z][a-z]+")
BUREAU_CHEM_NOISE = re.compile(
    r"委员长|书记|党委|省委|市委|县委|区委|乡委|村委|国务院|委员会|副主席|副总理|副部长|副省长|秘书长|"
    r"检察院|法院|公安局|民政局|财政局|外交部|国防部|全党|党建|党组|党员|党委|党支部|支部|人大|政协|公社|大队|地委|"
    r"党|政权|税|财政|股份|证券|基金|期货|债券|控股|上市|营业部|开发区|管委会|办公室|局长|厅长|院长|部长|省长|市长|县长|书记处|"
    r"[甲乙丙丁戊己庚辛壬癸][烷烯炔醇醛酮酸酯醚酚胺]|"
    r"[氢氧氮硫磷氯溴碘钠钾钙镁铝铁铜锌银金铅汞][化酸]|"
    r"醛糖|酮糖|氨基|羧基|羟基|苯[酚胺环]|聚[乙丙氯苯]"
)

EVERYDAY_WHITELIST = set(
    "中国 北京 上海 南京 西安 江南 长安 人间 天下 世界 太阳 月亮 星辰 银河 青春 少年 故乡 远方 "
    "天堂 地狱 春天 夏天 秋天 冬天 早上 晚上 今天 明天 昨天 从前 以后 以前 自己 别人 大家 彼此 "
    "朋友 恋人 家人 母亲 父亲 孩子 大人 城市 乡村 小镇 街道 港口 车站 机场 校园 家乡 山海 森林 "
    "大海 江河 湖泊 星空 宇宙 地球 阳光 月光 星光 灯光 晚风 春风 秋风 北风 细雨 大雨 暴雨 大雪 "
    "落叶 繁星 朝霞 晚霞 黄昏 黎明 清晨 深夜 午夜 午后 傍晚 春节 中秋 七夕 元宵 清明 端午"
    .split()
)

NOISE_POS = {"nr", "ns", "nt", "nz", "nrt", "nrfg", "eng", "x"}
ALLOWED_ADD_POS = {
    "n": "现代常用名词",
    "v": "现代常用动词",
    "a": "现代常用形容词",
    "d": "现代常用副词",
    "i": "现代常用成语",
    "l": "现代常用短语",
    "vn": "现代常用动名词",
    "an": "现代常用名形词",
    "ad": "现代常用副形词",
}

CURATED_PHRASES = [
    # 动补 / 否定 / 口语高频表达
    ("放不下", "fang4 bu4 xia4", "难以释怀、舍不得放弃"),
    ("来不及", "lai2 bu4 ji2", "赶不上时间、已经迟了"),
    ("没关系", "mei2 guan1 xi5", "不要紧、不必在意"),
    ("说出口", "shuo1 chu1 kou3", "把心里的话讲出来"),
    ("舍不得", "she3 bu4 de5", "依恋、不忍心放弃或离开"),
    ("忍不住", "ren3 bu4 zhu4", "无法抑制情绪或动作"),
    ("忘不掉", "wang4 bu4 diao4", "始终留在记忆中无法忘记"),
    ("留不住", "liu2 bu4 zhu4", "挽留不了、终究会流逝"),
    ("等不到", "deng3 bu4 dao4", "盼望却始终没能迎来"),
    ("睡不着", "shui4 bu4 zhao2", "失眠、难以入睡"),
    ("听不见", "ting1 bu4 jian4", "声音太小或距离太远听不到"),
    ("看不清", "kan4 bu4 qing1", "模糊、难以看明白"),
    ("想不通", "xiang3 bu4 tong1", "心里困惑、无法理解或释怀"),
    ("走不远", "zou3 bu4 yuan3", "无法继续走得更远"),
    ("逃不开", "tao2 bu4 kai1", "无法摆脱或躲避"),
    ("躲不过", "duo3 bu4 guo4", "难以避开宿命或现实"),
    ("撑不住", "cheng1 bu4 zhu4", "快要坚持不下去"),
    ("说不清", "shuo1 bu4 qing1", "难以用语言准确讲明白"),
    ("猜不透", "cai1 bu4 tou4", "看不穿、琢磨不定"),
    ("抓不住", "zhua1 bu4 zhu4", "握不紧、终究溜走"),
    ("回不去", "hui2 bu4 qu4", "再也无法回到从前"),
    ("停不下来", "ting2 bu4 xia4 lai2", "持续不停、难以止住"),
    ("算了吧", "suan4 le5 ba5", "放弃计较或接受现实"),
    ("别回头", "bie2 hui2 tou2", "不要再留恋过去"),
    ("别在意", "bie2 zai4 yi4", "不用放在心上"),
    ("慢慢来", "man4 man4 lai2", "不着急、一步一步来"),
    ("往前走", "wang3 qian2 zou3", "朝前走、不再停留"),
    ("回头看", "hui2 tou2 kan4", "回望过往"),
    ("好想你", "hao3 xiang3 ni3", "非常思念你"),
    ("爱上你", "ai4 shang4 ni3", "开始深爱上你"),
    ("想起你", "xiang3 qi3 ni3", "突然在心里浮现出你"),
    ("梦到你", "meng4 dao4 ni3", "在梦里遇见你"),
    ("抱紧你", "bao4 jin3 ni3", "紧紧拥抱你"),
    ("陪着你", "pei2 zhe5 ni3", "一直陪伴在你身边"),
    ("错过你", "cuo4 guo4 ni3", "擦肩而过、没能把握住你"),
    ("失去你", "shi1 qu4 ni3", "不再拥有你"),
    ("离开你", "li2 kai1 ni3", "从你身边走开"),
    ("遇见你", "yu4 jian4 ni3", "与你相遇"),
    ("相信你", "xiang1 xin4 ni3", "信赖你"),
    ("告诉你", "gao4 su4 ni3", "向你倾诉或说明"),
    ("跟着我", "gen1 zhe5 wo3", "随我同行"),
    ("看着我", "kan4 zhe5 wo3", "注视着我"),
    ("听我说", "ting1 wo3 shuo1", "倾听我的心声"),
    ("记不清", "ji4 bu4 qing1", "记忆模糊、记不真切"),
    ("认不出", "ren4 bu4 chu1", "变化太大以致辨认不出来"),
    ("改不掉", "gai3 bu4 diao4", "习惯太深难以改变"),
    ("戒不掉", "jie4 bu4 diao4", "像瘾一样无法摆脱"),
    ("熬不过", "ao2 bu4 guo4", "难以忍受并度过"),
    ("躲起来", "duo3 qi3 lai2", "藏匿或逃避起来"),
    ("亮起来", "liang4 qi3 lai2", "光芒渐渐照亮"),
    ("慢下来", "man4 xia4 lai2", "放缓脚步或节奏"),
    ("安静下来", "an1 jing4 xia4 lai2", "情绪或四周趋于平静"),
    ("好起来", "hao3 qi3 lai2", "情况逐渐变好"),
    # 时间 / 人生 / 空间常用词组
    ("一个人", "yi1 ge4 ren2", "独自一人"),
    ("两个人", "liang3 ge4 ren2", "彼此相伴的二人"),
    ("这一生", "zhe4 yi1 sheng1", "这一辈子、整个人生"),
    ("那一年", "na4 yi1 nian2", "记忆里的某一年"),
    ("每一天", "mei3 yi1 tian1", "日复一日的每一天"),
    ("多少年", "duo1 shao3 nian2", "漫长而难计数的岁月"),
    ("一瞬间", "yi1 shun4 jian1", "极短的片刻"),
    ("一转眼", "yi1 zhuan3 yan3", "形容时间过得很快"),
    ("半辈子", "ban4 bei4 zi5", "人生的大半时光"),
    ("后半生", "hou4 ban4 sheng1", "余下的后半段人生"),
    ("下辈子", "xia4 bei4 zi5", "来生"),
    ("那时候", "na4 shi2 hou5", "过去的那个时期"),
    ("小时候", "xiao3 shi2 hou5", "童年时期"),
    ("很久以前", "hen3 jiu3 yi3 qian2", "遥远的过去"),
    ("从今以后", "cong2 jin1 yi3 hou4", "从现在开始往后"),
    ("天亮以前", "tian1 liang4 yi3 qian2", "黎明到来之前"),
    ("天黑以后", "tian1 hei1 yi3 hou4", "夜幕降临之后"),
    ("日落之前", "ri4 luo4 zhi1 qian2", "黄昏太阳落下前"),
    ("晚风里", "wan3 feng1 li3", "傍晚轻柔的微风之中"),
    ("人海里", "ren2 hai3 li3", "茫茫人群之中"),
    ("风声里", "feng1 sheng1 li3", "伴随风声的氛围中"),
    ("雨声里", "yu3 sheng1 li3", "伴随雨声的夜或画面中"),
    ("梦境里", "meng4 jing4 li3", "梦里的世界"),
    ("回忆里", "hui2 yi4 li3", "过往的记忆之中"),
    ("夜色里", "ye4 se4 li3", "沉静的夜幕之中"),
    ("时光里", "shi2 guang1 li3", "流逝的光阴之中"),
    ("岁月里", "sui4 yue4 li3", "漫长年岁之中"),
    ("人群里", "ren2 qun2 li3", "熙攘众人之中"),
    ("星光里", "xing1 guang1 li3", "微亮星辉之中"),
    ("城市里", "cheng2 shi4 li3", "现代都市之中"),
    ("街角处", "jie1 jiao3 chu4", "街道拐角的地方"),
    ("屋檐下", "wu1 yan2 xia4", "躲雨或停留的房檐之下"),
    ("月光下", "yue4 guang1 xia4", "清冷或温柔的月色之中"),
    ("灯光下", "deng1 guang1 xia4", "昏黄或明亮的灯光之中"),
    ("树影下", "shu4 ying3 xia4", "摇曳的树荫之下"),
    ("山海间", "shan1 hai3 jian1", "山川与大海之间"),
    ("天地间", "tian1 di4 jian1", "辽阔天地之中"),
    ("云端上", "yun2 duan1 shang4", "高空云层之上"),
    ("海岸线", "hai3 an4 xian4", "陆地与大海交界的线"),
    ("地平线", "di4 ping2 xian4", "天地相接的远方边界"),
    ("时间线", "shi2 jian1 xian4", "时间推进的脉络"),
    # 现代生活 / 流行意象 / 氛围词
    ("橘子海", "ju2 zi5 hai3", "落日余晖映照成橘色的海面"),
    ("烟火气", "yan1 huo3 qi4", "日常市井温暖真实的生活气息"),
    ("便利店", "bian4 li4 dian4", "深夜仍亮着灯的街角小店"),
    ("霓虹灯", "ni2 hong2 deng1", "城市夜晚五彩闪烁的街灯"),
    ("晚班车", "wan3 ban1 che1", "夜里开出的公交或地铁"),
    ("末班车", "mo4 ban1 che1", "一天中最后一趟车"),
    ("红绿灯", "hong2 lv4 deng1", "路口的交通信号灯"),
    ("斑马线", "ban1 ma3 xian4", "街口白色的人行横道线"),
    ("天桥上", "tian1 qiao2 shang4", "横跨马路的行人天桥之上"),
    ("站台边", "zhan4 tai2 bian1", "车站月台边上"),
    ("咖啡馆", "ka1 fei1 guan3", "安静小坐的咖啡店"),
    ("电影院", "dian4 ying3 yuan4", "放映电影的影院"),
    ("唱片机", "chang4 pian4 ji1", "播放黑胶唱片的机器"),
    ("收音机", "shou1 yin1 ji1", "接收电台广播的机器"),
    ("旧照片", "jiu4 zhao4 pian4", "泛黄的过往留影"),
    ("明信片", "ming2 xin4 pian4", "寄托远方思念的卡片"),
    ("备忘录", "bei4 wang4 lu4", "记下零碎心事的手机笔记"),
    ("朋友圈", "peng2 you3 quan1", "记录与分享日常的社交圈"),
    ("耳机里", "er3 ji1 li3", "戴上耳机后独处的声音世界"),
    ("单曲循环", "dan1 qu3 xun2 huan2", "一遍遍重复播放同一首歌"),
    ("微醺感", "wei1 xun1 gan3", "似醉非醉、柔和松弛的状态"),
    ("少年感", "shao4 nian2 gan3", "干净热烈、仍怀赤诚的气质"),
    ("破碎感", "po4 sui4 gan3", "脆弱易碎又动人的美感"),
    ("松弛感", "song1 chi2 gan3", "从容不迫、自在放松的状态"),
    ("宿命感", "su4 ming4 gan3", "仿佛冥冥中注定的感觉"),
    ("安全感", "an1 quan2 gan3", "踏实安稳、不必提防的心境"),
    ("归属感", "gui1 shu3 gan3", "觉得属于某人或某地的安顿感"),
    ("仪式感", "yi2 shi4 gan3", "认真对待日常时刻的郑重感"),
    ("存在感", "cun2 zai4 gan3", "被看见、被记住的感觉"),
    ("氛围感", "fen1 wei2 gan3", "画面或情绪营造出的独特气息"),
    ("分寸感", "fen1 cun4 gan3", "言行留有余地的克制与恰当"),
    ("距离感", "ju4 li2 gan3", "人与人之间难以靠近的间隔"),
    ("孤独感", "gu1 du2 gan3", "无人理解或独处时的寂寞感"),
    ("无力感", "wu2 li4 gan3", "想改变却做不到的疲惫感"),
    ("失重感", "shi1 zhong4 gan3", "悬空下坠般的不真实感"),
    ("小确幸", "xiao3 que4 xing4", "微小而确定的幸福瞬间"),
    ("慢半拍", "man4 ban4 pai1", "节奏略慢于旁人的温柔从容"),
    ("半透明", "ban4 tou4 ming2", "若隐若现、似有还无的质感"),
    ("白日梦", "bai2 ri4 meng4", "清醒时的漫无边际幻想"),
    ("暴风雨", "bao4 feng1 yu3", "猛烈的风雨，常喻剧烈波折"),
    ("流星雨", "liu2 xing1 yu3", "划破夜空成群坠落的流星"),
    ("太阳雨", "tai4 yang2 yu3", "晴日阳光下飘落的细雨"),
    ("梅雨季", "mei2 yu3 ji4", "阴雨连绵潮湿的初夏时节"),
    ("毕业季", "bi4 ye4 ji4", "告别校园与同窗的季节"),
    ("樱花季", "ying1 hua1 ji4", "樱花盛放又纷纷飘落的春天"),
    ("霓虹夜", "ni2 hong2 ye4", "被城市灯火照亮的夜晚"),
    ("不夜城", "bu4 ye4 cheng2", "彻夜灯火通明的繁华都市"),
    ("乌托邦", "wu1 tuo1 bang1", "理想化的避世乐土"),
    ("平行宇宙", "ping2 xing2 yu3 zhou4", "另一种可能存在的另一重时空"),
    ("山海之间", "shan1 hai3 zhi1 jian1", "山川湖海相隔或相伴的辽阔处"),
    # 常用口语情绪 / 动作 / 收尾韵脚（覆盖全部十三辙）
    ("吹晚风", "chui1 wan3 feng1", "在傍晚吹着风散步或发呆"),
    ("淋过雨", "lin2 guo4 yu3", "曾经历过雨水或挫折"),
    ("看过海", "kan4 guo4 hai3", "曾一起或独自看过大海"),
    ("听过风", "ting1 guo4 feng1", "曾静静听过风吹过的声音"),
    ("走过路", "zou3 guo4 lu4", "一起或独自走过的路途"),
    ("做过梦", "zuo4 guo4 meng4", "曾怀抱过的梦与幻想"),
    ("发着呆", "fa1 zhe5 dai1", "走神静坐、放空思绪"),
    ("红着眼", "hong2 zhe5 yan3", "强忍泪水、眼眶泛红"),
    ("笑着哭", "xiao4 zhe5 ku1", "百感交集、含泪微笑"),
    ("咽下泪", "yan4 xia4 lei4", "把委屈和眼泪默默忍回心里"),
    ("藏心底", "cang2 xin1 di3", "把心事深埋在内心最深处"),
    ("放心上", "fang4 xin1 shang4", "真正放在心里牵挂和在乎"),
    ("挂嘴边", "gua4 zui3 bian1", "经常挂在口头上提起"),
    ("落满灰", "luo4 man3 hui1", "久置不用而积起灰尘"),
    ("生了锈", "sheng1 le5 xiu4", "岁月久远或关系疏远生涩"),
    ("褪了色", "tui4 le5 se4", "色彩或记忆慢慢变淡"),
    ("起了雾", "qi3 le5 wu4", "视野或玻璃蒙上一层雾气"),
    ("下了雪", "xia4 le5 xue3", "天空飘落起雪花"),
    ("开了花", "kai1 le5 hua1", "花朵绽放或心事有结果"),
    ("散了场", "san4 le5 chang3", "聚会、电影或一段关系结束"),
    ("熄了灯", "xi1 le5 deng1", "关掉灯火归于黑暗安静"),
    ("关上门", "guan1 shang4 men2", "关上房门隔绝喧嚣"),
    ("推开窗", "tui1 kai1 chuang1", "打开窗户迎接风或晨光"),
    ("抬起头", "tai2 qi3 tou2", "仰望天空或振作起来"),
    ("闭上眼", "bi4 shang4 yan3", "合上眼睛安静感受或入睡"),
    ("伸出手", "shen1 chu1 shou3", "主动触碰或给出依靠"),
    ("转过身", "zhuan3 guo4 shen1", "转身面向或背对某人"),
    ("别难过", "bie2 nan2 guo4", "安慰他人不要伤心"),
    ("别害怕", "bie2 hai4 pa4", "安抚他人不要畏惧"),
    ("没必要", "mei2 bi4 yao4", "不需要再这样去做"),
    ("无所谓", "wu2 suo3 wei4", "不在乎、看得开"),
    ("不值得", "bu4 zhi2 de2", "不值得再去付出或难过"),
    ("太可惜", "tai4 ke3 xi1", "令人惋惜遗憾"),
    ("很温柔", "hen3 wen1 rou2", "柔和体贴、让人安心"),
    ("很安静", "hen3 an1 jing4", "静谧没有喧闹"),
    ("太匆忙", "tai4 cong1 mang2", "脚步或岁月太急促"),
    ("真好看", "zhen1 hao3 kan4", "由衷赞美美好"),
    ("慢一点", "man4 yi1 dian3", "放慢一些节奏"),
    ("轻一点", "qing1 yi1 dian3", "柔和一些、小心一些"),
    ("近一点", "jin4 yi1 dian3", "距离再靠近一些"),
    ("远一点", "yuan3 yi1 dian3", "保持或走向更远的距离"),
    ("再见吧", "zai4 jian4 ba5", "道别、放手离开"),
    ("别哭啦", "bie2 ku1 la5", "轻声哄慰不要再流泪"),
    ("傻瓜啊", "sha3 gua1 a5", "带点宠溺或无奈的称呼"),
    ("风吹过", "feng1 chui1 guo4", "微风轻拂而过"),
    ("雨停了", "yu3 ting2 le5", "阴雨终于结束"),
    ("天晴了", "tian1 qing2 le5", "云散天开、心情放晴"),
    ("天亮了", "tian1 liang4 le5", "熬过长夜迎来黎明"),
    ("夜深了", "ye4 shen1 le5", "到了万籁俱寂的深夜"),
    ("起风了", "qi3 feng1 le5", "风开始吹起、气氛微动"),
    ("别忘了", "bie2 wang4 le5", "叮嘱不要忘记"),
    ("要幸福", "yao4 xing4 fu2", "真诚祝愿对方过得好"),
    ("会好的", "hui4 hao3 de5", "安慰一切都会慢慢变好"),
    ("都怪你", "dou1 guai4 ni3", "半带撒娇或埋怨地责怪"),
    ("好不好", "hao3 bu4 hao3", "轻声商量与征询"),
    ("对不对", "dui4 bu4 dui4", "向对方确认心意"),
    ("能不能", "neng2 bu4 neng2", "试探或恳求可不可以"),
    ("是不是", "shi4 bu4 shi4", "反问或确认事实"),
    ("为什么", "wei4 shen2 me5", "追问缘由"),
    ("怎么了", "zen3 me5 le5", "关切询问发生了什么"),
    ("去哪里", "qu4 na3 li3", "寻找或询问去向"),
    ("在这里", "zai4 zhe4 li3", "停留守候在此处"),
    ("在路上", "zai4 lu4 shang4", "正奔赴远方或前行的途中"),
    ("风自由", "feng1 zi4 you2", "如风一般无拘无束"),
    ("心事重", "xin1 shi4 zhong4", "内心压着很多想说的话"),
    ("不散场", "bu4 san4 chang3", "约定长久相伴不分开"),
    ("小宇宙", "xiao3 yu3 zhou4", "内心独一无二的小世界"),
    ("碎碎念", "sui4 sui4 nian4", "日常温柔而琐碎的絮叨"),
    ("悄悄话", "qiao1 qiao1 hua4", "压低声音只对一人说的话"),
    ("心头肉", "xin1 tou2 rou4", "极其珍视舍不得伤害的人"),
    ("梦中人", "meng4 zhong1 ren2", "频频出现在梦里牵挂的人"),
    ("意中人", "yi4 zhong1 ren2", "心里爱慕与倾心的人"),
    ("同路人", "tong2 lu4 ren2", "并肩走过一段人生的人"),
    ("局外人", "ju2 wai4 ren2", "置身事外冷眼旁观的人"),
    ("过来人", "guo4 lai2 ren2", "经历过沧桑懂得体谅的人"),
    ("摆渡人", "bai3 du4 ren2", "陪伴渡过低谷迷茫的人"),
    ("追光者", "zhui1 guang1 zhe3", "朝着希望和光芒奔跑的人"),
    ("失眠夜", "shi1 mian2 ye4", "辗转难眠的夜晚"),
    ("慢热型", "man4 re4 xing2", "需要时间才会敞开心扉的性格"),
    ("孩子气", "hai2 zi5 qi4", "保留着天真率直的一面"),
    ("烟花易冷", "yan1 hua1 yi4 leng3", "绚烂美好却容易消散"),
    ("纸短情长", "zhi3 duan3 qing2 chang2", "篇幅有限而深情说不尽"),
    ("来日方长", "lai2 ri4 fang1 chang2", "未来还有很长的日子可以相伴"),
    ("人山人海", "ren2 shan1 ren2 hai3", "人群熙攘拥挤"),
    ("熙熙攘攘", "xi1 xi1 rang3 rang3", "街头人来人往的热闹景象"),
    ("磕磕绊绊", "ke1 ke1 ban4 ban4", "走得不算顺利却仍前行"),
    ("跌跌撞撞", "die1 die1 zhuang4 zhuang4", "青涩摸索着成长前行"),
    ("兜兜转转", "dou1 dou1 zhuan3 zhuan3", "绕了一大圈又回到原点或彼此身边"),
    ("平平淡淡", "ping2 ping2 dan4 dan4", "安稳朴素没有波澜"),
    ("简简单单", "jian3 jian3 dan1 dan1", "纯粹直接没有负担"),
    ("明明白白", "ming2 ming2 bai2 bai2", "清清楚楚毫不遮掩"),
    ("稀里糊涂", "xi1 li5 hu2 tu5", "迷迷糊糊说不清缘由"),
    ("一如既往", "yi1 ru2 ji4 wang3", "和从前一样始终未变"),
    ("念念不忘", "nian4 nian4 bu4 wang4", "心里始终挂念不曾淡忘"),
    ("心照不宣", "xin1 zhao4 bu4 xuan1", "不用说破就彼此默契明白"),
    ("似曾相识", "si4 ceng2 xiang1 shi2", "好像以前就曾见过或经历过"),
    ("恍然大悟", "huang3 ran2 da4 wu4", "突然一下明白过来"),
    ("不知所措", "bu4 zhi1 suo3 cuo4", "心里慌乱不知道该怎么办"),
    ("莫名其妙", "mo4 ming2 qi2 miao4", "没有缘由地产生情绪或发生事情"),
    ("无可奈何", "wu2 ke3 nai4 he2", "没有办法只好接受"),
    ("理所当然", "li3 suo3 dang1 ran2", "把一切看作本就应该如此"),
    ("义无反顾", "yi4 wu2 fan3 gu4", "下定决心不留退路地奔赴"),
    ("半途而废", "ban4 tu2 er2 fei4", "没走到终点就中途放弃"),
    ("擦肩而过", "ca1 jian1 er2 guo4", "近在咫尺却彼此错过"),
    ("后知后觉", "hou4 zhi1 hou4 jue2", "事情过去很久才真正反应过来"),
    ("若有似无", "ruo4 you3 si4 wu2", "淡淡的仿佛存在又似消散"),
    ("忽冷忽热", "hu1 leng3 hu1 re4", "态度时而亲近时而疏离"),
    ("若即若离", "ruo4 ji2 ruo4 li2", "保持微妙的距离感"),
    ("口是心非", "kou3 shi4 xin1 fei1", "嘴上说的和心里想的相反"),
    ("言不由衷", "yan2 bu4 you2 zhong1", "话语并非发自真心"),
    ("心猿意马", "xin1 yuan2 yi4 ma3", "心思飘忽难定"),
    ("彻夜难眠", "che4 ye4 nan2 mian2", "整晚醒着无法入睡"),
    ("辗转反侧", "zhan3 zhuan3 fan3 ce4", "躺着翻来覆去思念或发愁"),
    ("烟消云散", "yan1 xiao1 yun2 san4", "烦恼或过往彻底散尽"),
    ("沧海桑田", "cang1 hai3 sang1 tian1", "世事变迁巨大"),
    ("星辰大海", "xing1 chen2 da4 hai3", "辽阔遥远又令人向往的远方"),
    ("山川湖海", "shan1 chuan1 hu2 hai3", "大自然辽阔的山水风景"),
    ("人间烟火", "ren2 jian1 yan1 huo3", "普通生活里平凡温暖的气息"),
    ("柴米油盐", "chai2 mi3 you2 yan2", "琐碎真实的日常烟火生活"),
    ("朝九晚五", "zhao1 jiu3 wan3 wu3", "日复一日上班奔波的节奏"),
    ("灯火阑珊", "deng1 huo3 lan2 shan1", "喧闹散尽后稀疏宁静的灯火"),
    ("人海茫茫", "ren2 hai3 mang2 mang2", "广阔难寻的人潮之中"),
    ("漫漫长夜", "man4 man4 chang2 ye4", "漫长寂寞的夜晚"),
    ("浩瀚宇宙", "hao4 han4 yu3 zhou4", "无边无际的星空宇宙"),
    ("无边无际", "wu2 bian1 wu2 ji4", "辽阔得看不到尽头"),
    ("落落大方", "luo4 luo4 da4 fang1", "举止自然坦荡"),
    ("风尘仆仆", "feng1 chen2 pu2 pu2", "长途奔波带着旅途疲惫"),
    ("小心翼翼", "xiao3 xin1 yi4 yi4", "生怕打破美好而极其谨慎"),
    ("理直气壮", "li3 zhi2 qi4 zhuang4", "坦然坚定地表达态度"),
    ("兴高采烈", "xing4 gao1 cai3 lie4", "满心欢喜充满热情"),
    ("无精打采", "wu2 jing1 da3 cai3", "疲倦失落提不起劲"),
    ("鬼使神差", "gui3 shi3 shen2 chai1", "连自己也说不清为何就这样做了"),
    ("情不自禁", "qing2 bu4 zi4 jin1", "控制不住内心的情感流露"),
    ("不由自主", "bu4 you2 zi4 zhu3", "下意识地做出反应"),
    ("朝思暮想", "zhao1 si1 mu4 xiang3", "从早到晚一直思念"),
    ("日思夜想", "ri4 si1 ye4 xiang3", "白天黑夜都放在心上牵挂"),
    ("风轻云淡", "feng1 qing1 yun2 dan4", "经历过后内心平静释然"),
    ("岁月静好", "sui4 yue4 jing4 hao3", "生活安稳恬静"),
    ("繁花似锦", "fan2 hua1 si4 jin3", "美好热闹如繁花盛开"),
    ("秋高气爽", "qiu1 gao1 qi4 shuang3", "秋天晴朗清爽的天气"),
    ("春暖花开", "chun1 nuan3 hua1 kai1", "春天回暖万物复苏的美好景象"),
    ("冰天雪地", "bing1 tian1 xue3 di4", "寒冷被冰雪覆盖的冬景"),
    ("微风不燥", "wei1 feng1 bu4 zao4", "风很柔和温度刚刚好"),
    ("阳光正好", "yang2 guang1 zheng4 hao3", "日光温暖晴朗的时刻"),
    ("未来可期", "wei4 lai2 ke3 qi1", "对往后满怀期待"),
    ("各自安好", "ge4 zi4 an1 hao3", "分开后彼此都过得平顺安稳"),
    ("各自奔赴", "ge4 zi4 ben1 fu4", "走上属于自己不同的前路"),
    ("山水一程", "shan1 shui3 yi1 cheng2", "彼此陪伴走过人生一程"),
    ("山河远阔", "shan1 he2 yuan3 kuo4", "天地辽阔壮丽"),
    ("万家灯火", "wan4 jia1 deng1 huo3", "夜幕下千家万户亮起的温暖灯光"),
    ("灯红酒绿", "deng1 hong2 jiu3 lv4", "夜晚喧闹浮华的都市景象"),
    ("车水马龙", "che1 shui3 ma3 long2", "街头车辆川流不息的热闹景象"),
    ("川流不息", "chuan1 liu2 bu4 xi1", "人潮车流不断流动"),
    ("熙熙嚷嚷", "xi1 xi1 rang3 rang3", "热闹嘈杂的街头人流"),
    ("孤身一人", "gu1 shen1 yi1 ren2", "独自一人没有陪伴"),
    ("形影不离", "xing2 ying3 bu4 li2", "时刻相伴在一起"),
    ("形单影只", "xing2 dan1 ying3 zhi1", "孤单一人身影寂寥"),
    ("两小无猜", "liang3 xiao3 wu2 cai1", "从小一起长大的纯真情谊"),
    ("青梅竹马", "qing1 mei2 zhu2 ma3", "童年相识相伴长大的伙伴"),
    ("白头偕老", "bai2 tou2 xie2 lao3", "相爱相守直到年老"),
    ("海誓山盟", "hai3 shi4 shan1 meng2", "庄重炽热的爱情誓言"),
    ("天长地久", "tian1 chang2 di4 jiu3", "情意绵长永不改变"),
    ("天涯海角", "tian1 ya2 hai3 jiao3", "无论多遥远的地方"),
    ("咫尺天涯", "zhi3 chi3 tian1 ya2", "距离很近心却相隔很远"),
    ("萍水相逢", "ping2 shui3 xiang1 feng2", "偶然相遇的缘分"),
    ("久别重逢", "jiu3 bie2 chong2 feng2", "分开很久之后再次遇见"),
    ("不期而遇", "bu4 qi1 er2 yu4", "没有约定却意外相遇"),
    ("失而复得", "shi1 er2 fu4 de2", "失去之后又重新找回"),
    ("破镜重圆", "po4 jing4 chong2 yuan2", "分开后重新和好"),
    ("物是人非", "wu4 shi4 ren2 fei1", "景物依旧而故人已不在"),
    ("时过境迁", "shi2 guo4 jing4 qian1", "时间过去一切都发生了变化"),
    ("瞬息万变", "shun4 xi1 wan4 bian4", "转眼间变化万千"),
    ("一去不返", "yi1 qu4 bu4 fan3", "逝去就再也回不来"),
    ("无可取代", "wu2 ke3 qu3 dai4", "独一无二不可替代"),
    ("恰如其分", "qia4 ru2 qi2 fen4", "刚刚好、不偏不倚"),
    ("恰逢其时", "qia4 feng2 qi2 shi2", "正好赶上最合适的时刻"),
    ("适可而止", "shi4 ke3 er2 zhi3", "懂得停在合适的界限"),
    ("得过且过", "de2 guo4 qie3 guo4", "暂且应付眼前"),
    ("随遇而安", "sui2 yu4 er2 an1", "无论身处何地都能安然接受"),
    ("顺其自然", "shun4 qi2 zi4 ran2", "不强求、顺着事情本身发展"),
    ("随波逐流", "sui2 bo1 zhu2 liu2", "跟着人群或环境飘荡"),
    ("孤注一掷", "gu1 zhu4 yi1 zhi4", "赌上全部勇往直前"),
    ("奋不顾身", "fen4 bu4 gu4 shen1", "不顾一切地投入或付出"),
    ("勇往直前", "yong3 wang3 zhi2 qian2", "勇敢地向前走"),
    ("一往无前", "yi1 wang3 wu2 qian2", "毫不退缩地前行"),
    ("心甘情愿", "xin1 gan1 qing2 yuan4", "发自内心地愿意接受"),
    ("乐此不疲", "le4 ci3 bu4 pi2", "投入其中不知疲倦"),
    ("甘之如饴", "gan1 zhi1 ru2 yi2", "哪怕辛苦也觉得甘甜"),
    ("乐在其中", "le4 zai4 qi2 zhong1", "沉浸在当下的乐趣中"),
]


def load_jieba():
    try:
        raw_dict, _ = audit.download(
            "https://raw.githubusercontent.com/fxsjy/jieba/master/jieba/dict.txt",
            "jieba-dict.txt",
        )
        raw_lic, _ = audit.download(
            "https://raw.githubusercontent.com/fxsjy/jieba/master/LICENSE",
            "jieba-LICENSE.txt",
        )
        (ROOT / "data" / "dictionaries" / "jieba-license.txt").write_bytes(raw_lic)
        table = {}
        for line in raw_dict.decode("utf-8").splitlines():
            parts = line.strip().split()
            if len(parts) < 2:
                continue
            word = parts[0]
            try:
                freq = int(parts[1])
            except ValueError:
                continue
            pos = parts[2] if len(parts) >= 3 else ""
            if word not in table or freq > table[word][0]:
                table[word] = (freq, pos)
        return table, True
    except Exception as error:
        print(f"Warning: jieba download skipped ({error}); using local COW/MOE ranking.", flush=True)
        return {}, False


def load_cow():
    path = ROOT / "data" / "classical" / "synsets.json"
    if not path.exists():
        return set()
    groups = json.loads(path.read_text("utf-8"))
    words = set()
    for _, items in groups:
        for word in items:
            words.add(word)
    return words


def load_moe_stats():
    path = ROOT / "data" / "classical" / "words.json"
    if not path.exists():
        return {}
    data = json.loads(path.read_text("utf-8"))
    stats = {}
    for row in data.get("rows", []):
        text = row[0]
        freq = row[4] or 0
        senses = row[8] if len(row) > 8 else 0
        prev = stats.get(text)
        if not prev or senses > prev[0]:
            stats[text] = (senses, freq)
    return stats


def normalize_pinyin_key(reading: str) -> str:
    return reading.lower().replace("u:", "v").replace("ü", "v").strip()


def main():
    jieba, has_jieba = load_jieba()
    cow = load_cow()
    moe = load_moe_stats()

    cedict_lines = []
    with gzip.open(ROOT / "data" / "dictionaries" / "cedict.txt.gz", "rt", encoding="utf-8") as stream:
        for line in stream:
            if line.startswith("#"):
                continue
            m = re.match(r"^(\S+) (\S+) \[([^\]]+)\] /(.*)/$", line.rstrip("\r\n"))
            if not m:
                continue
            _, text, reading, definition = m.groups()
            if not HAN_PUNCT.fullmatch(text) or len(text) > 16:
                continue
            cedict_lines.append((text, reading, definition))

    # Build unambiguous single-character pinyin map from clean CC-CEDICT entries.
    char_readings = defaultdict(set)
    for text, reading, definition in cedict_lines:
        if len(text) != 1 or not HAN.fullmatch(text):
            continue
        if re.search(r"variant of|old variant|surname|Taiwan pr\.|archaic|obsolete", definition, re.I):
            continue
        char_readings[text].add(normalize_pinyin_key(reading))
    unambiguous_char = {ch: next(iter(rs)) for ch, rs in char_readings.items() if len(rs) == 1}

    cedict_words = defaultdict(list)
    for text, reading, definition in cedict_lines:
        cedict_words[text].append((reading, definition))

    ranks = {}
    noise_count = 0
    for text, entries in cedict_words.items():
        j_info = jieba.get(text)
        j_freq, j_pos = j_info if j_info else (0, "")
        in_cow = text in cow
        m_senses, _ = moe.get(text, (0, 0))
        whitelisted = text in EVERYDAY_WHITELIST

        defs = [d for _, d in entries]
        joined_defs = " / ".join(defs)
        first_two = defs[0].split("/")[:2]
        has_cl = "CL:" in joined_defs
        has_coll_fig = bool(re.search(r"\b(?:coll\.|fig\.)", joined_defs))

        all_defs_noise = all(
            bool(NOISE_DEF.search(d))
            or bool(USED_IN.search(d))
            or (bool(SOLE_CLASSIFIER.search(d)) and "/" not in d.strip("/"))
            for d in defs
        )
        proper_only = (
            not whitelisted
            and not in_cow
            and not has_cl
            and j_pos not in {"n", "v", "a", "d", "i", "l", "vn", "an", "ad"}
            and all(bool(PROPER_GLOSS.match(g.strip())) for g in first_two if g.strip())
            and any(bool(PROPER_GLOSS.match(g.strip())) for g in first_two if g.strip())
        )
        pos_noise = (
            not whitelisted
            and j_pos in NOISE_POS
            and not has_cl
            and not (in_cow and j_freq >= 500)
        )
        bureau_chem_noise = (not whitelisted) and bool(BUREAU_CHEM_NOISE.search(text))
        is_noise = (not whitelisted) and (all_defs_noise or pos_noise or proper_only or bureau_chem_noise)

        if j_freq > 0:
            score = round(math.log10(j_freq + 1) * 24)
        elif in_cow:
            score = 35
        else:
            score = 8

        if in_cow:
            score += 18
        if has_cl:
            score += 12
        if has_coll_fig:
            score += 10
        if m_senses >= 3:
            score += 10
        char_len = len(text)
        if char_len == 2:
            score += 6
        elif char_len == 3:
            score += 3
        elif char_len > 4 and j_pos not in {"i", "l"}:
            score -= 12

        if is_noise:
            score = min(score, 0) - 55
            noise_count += 1

        ranks[text] = [int(score), j_pos, 1 if is_noise else 0]

    # Add curated vernacular lyric phrases (skip if identical text+reading already exists; update rank if text exists).
    added = []
    existing_pairs = {(t, normalize_pinyin_key(r)) for t, r, _ in cedict_lines}
    curated_texts = set()
    for text, reading, definition in CURATED_PHRASES:
        curated_texts.add(text)
        if (text, normalize_pinyin_key(reading)) in existing_pairs:
            ranks[text] = [max(ranks.get(text, [0])[0], 115), "l", 0]
            continue
        added.append({
            "text": text,
            "reading": reading,
            "definition": definition,
            "rank": 115,
            "pos": "l",
            "source": "现代白话常用表达",
        })

    # Add high-frequency unambiguous 2-4 char words from jieba not already covered.
    jieba_added = 0
    if has_jieba:
        candidates = [
            (freq, word, pos)
            for word, (freq, pos) in jieba.items()
            if freq >= 200
            and pos in ALLOWED_ADD_POS
            and 2 <= len(word) <= 4
            and HAN.fullmatch(word)
            and word not in cedict_words
            and word not in curated_texts
            and not BUREAU_CHEM_NOISE.search(word)
            and all(ch in unambiguous_char for ch in word)
        ]
        candidates.sort(key=lambda item: (-item[0], item[1]))
        for freq, word, pos in candidates[:15000]:
            reading = " ".join(unambiguous_char[ch] for ch in word)
            score = round(math.log10(freq + 1) * 24) + (6 if len(word) == 2 else 3 if len(word) == 3 else 0)
            added.append({
                "text": word,
                "reading": reading,
                "definition": ALLOWED_ADD_POS[pos],
                "rank": int(score),
                "pos": pos,
                "source": "现代词频词表 · 单音字拼读",
            })
            jieba_added += 1

    payload = {
        "version": "zh-freq-20261127-1",
        "ranks": ranks,
        "added": added,
    }
    dest = ROOT / "data" / "dictionaries" / "chinese-extra.json"
    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    dest.write_bytes(encoded)

    report = {
        "version": payload["version"],
        "hasJieba": has_jieba,
        "jiebaEntries": len(jieba),
        "cedictDistinctWords": len(cedict_words),
        "rankedWords": len(ranks),
        "noiseWords": noise_count,
        "curatedAdded": len(added) - jieba_added,
        "jiebaUnambiguousAdded": jieba_added,
        "extraBytes": len(encoded),
    }
    audit_dir = ROOT / "artifacts" / "basic-lexicon-audit"
    audit_dir.mkdir(parents=True, exist_ok=True)
    (audit_dir / "chinese-expansion.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), "utf-8")
    print(json.dumps(report, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
