// Transcribed constraints of the public domain 御定詞譜 (10 hand-verified core forms).
// p 平, z 仄, * 可平可仄. A dot marks a 讀 (internal phrase boundary).

const wikisource='https://zh.wikisource.org/wiki/御定詞譜_(四庫全書本)/卷';
const version='qinding-1';
function form(id,name,author,volume,aliases,sections,settings={}) {
  const lines=[];
  for(const [section,rows] of sections.entries())for(const row of rows) {
    const [pattern,example,group='',repeat='',rests]=row;
    const slots=pattern.replaceAll('.','');
    const chars=example.match(/\p{Script=Han}/gu)||[];
    if(slots.length!==chars.length)throw new Error(name+' '+author+'：'+example+' 与谱格字数不符');
    const stops=[];
    for(const [i,part] of pattern.split('.').slice(0,-1).entries())stops.push((stops[i-1]||0)+part.length);
    lines.push({slots,stops,example,section,...(group?{group,tone:slots.at(-1)}:{}),
      ...(repeat?{repeat,repeatFrom:lines.length-1}:{}),...(rests?{restAlternatives:rests}:{})});
  }
  return {id,name,author,version,aliases,source:wikisource+volume,lines,
    length:lines.reduce((sum,line)=>sum+line.slots.length,0),...settings};
}

export const coreCiForms=[
  form('yi-jiangnan-bai','忆江南','白居易','01',['望江南','江南好','梦江南','谢秋娘'],[[
    ['p*z','江南好'],['*zzpp','风景旧曾谙','A'],['*z*ppzz','日出江花红胜火'],
    ['*ppzzpp','春来江水绿如蓝','A'],['pzzpp','能不忆江南','A']
  ]]),
  form('ru-mengling-zhuangzong','如梦令','后唐庄宗','02',['忆仙姿','宴桃源','不见','无梦令'],[[
    ['*z*p*z','曾宴桃源深洞','A'],['*z*p*z','一曲舞鸾歌凤','A'],['*zzpp','长记别伊时'],
    ['*z*p*z','和泪出门相送','A'],['*z','如梦','A'],['*z','如梦','A','line'],
    ['*z*p*z','残月落花烟重','A']
  ]],{notes:'五、六句叠句。谱注举苏轼词「唤起百舌儿」为入声作平的例子。',
    exceptions:[{line:2,slot:3,char:'舌',note:'此格谱注许「舌」字以入作平。'}]}),
  form('chang-xiangsi-bai','长相思','白居易','02',['相思令','长相思令','吴山青'],[
    [['**p','汴水流','A'],['z*p','泗水流','A','tail'],['pzppzzp','流到瓜州古渡头','A'],['ppzzp','吴山点点愁','A']],
    [['zpp','思悠悠','A'],['*pp','恨悠悠','A','tail'],['zzpppzp','恨到归时方始休','A'],['zppzp','月明人倚楼','A']]
  ],{notes:'每片第二句复用第一句的韵脚。范词末两字亦相叠，谱标为叠韵。'}),
  form('huan-xisha-han','浣溪沙','韩偓','04',['小庭花','减字浣溪沙','试香罗'],[
    [['*z*p*zp','宿醉离愁慢髻鬟','A'],['*p*zzpp','六铢衣薄惹轻寒','A'],['*p*zzpp','慵红闷翠掩青鸾','A']],
    [['*z*ppzz','罗袜况兼金菡萏'],['*p*zzpp','雪肌仍是玉琅玕','A'],['*p*zzpp','骨香腰细更沈檀','A']]
  ]),
  form('pu-sa-man-li','菩萨蛮','李白（谱载）','05',['菩萨鬘','子夜歌','重叠金'],[
    [['*p*zppz','平林漠漠烟如织','A'],['*p*zppz','寒山一带伤心碧','A'],['*zzpp','暝色入高楼','B'],['*p*zp','有人楼上愁','B']],
    [['*ppzz','玉阶空伫立','C'],['*z*pz','宿鸟归飞急','C'],['*zzpp','何处是归程','D'],['*p*zp','长亭更短亭','D']]
  ],{changes:{B:'A',C:'B',D:'C'},notes:'每两句一组。后片另起仄韵和平韵，A 与 C 可以同属入声一部。'}),
  form('bu-suanzi-su','卜算子','苏轼','05',['缺月挂疏桐','百尺楼'],[
    [['****p','缺月挂疏桐'],['*zppz','漏断人初静','A'],['*zpp***','时见幽人独往来'],['*zppz','缥缈孤鸿影','A']],
    [['****p','惊起却回头'],['*zppz','有恨无人省','A'],['*zpp***','拣尽寒枝不肯栖'],['zzppz','寂寞沙洲冷','A']]
  ]),
  form('xi-jiangyue-liu','西江月','柳永','08',['白蘋香','步虚词','江月令'],[
    [['*z*p*z','凤额绣帘高卷'],['*p*zpp','兽镮朱户频摇','A'],['*p*zzpp','两竿红日上花梢','A'],['*z*p*z','春睡恹恹难觉','A']],
    [['*z*p*z','好梦枉随飞絮'],['*p*zpp','闲愁浓胜香醪','A'],['*p*zzpp','不成雨暮与云朝','A'],['*z*p*z','又是韶光过了','A']]
  ],{notes:'每片末句用同部仄声叶前面的平声韵。范词「觉」这里读睡觉的觉。'}),
  form('yu-meiren-li','虞美人','李煜','10',['虞美人令','忆柳曲','一江春水'],[
    [['*p*zppz','风回小院庭芜绿','A'],['*zppz','柳眼春相续','A'],['*p*zzpp','凭阑半日独无言','B'],['*z*p*z.zpp','依旧竹声新月、似当年','B','',[2,4,6]]],
    [['*pzzppz','笙歌未散尊罍在','C'],['*zppz','池面冰初解','C'],['zppzzpp','烛明香暗画阑深','D'],['*z*p*z.zpp','满鬓清霜残雪、思难禁','D','',[2,4,6]]]
  ],{changes:{B:'A',C:'B',D:'C'},notes:'两片各先仄后平，两结九字句的微读可在第 2、4 或 6 字后。'}),
  form('he-xinlang-ye','贺新郎','叶梦得','36',['贺新凉','金缕曲','金缕歌','金缕词','乳燕飞','貂裘换酒','风敲竹'],[
    [['*zppz','睡起流莺语','A'],['zpp.*p*z','掩苍苔、房栊向晓'],['*ppz','乱红无数','A'],['pzppppz','吹尽残花无人问'],['*z*p*z','惟有垂杨自舞','A'],
     ['**z.*p*z','渐暖霭、初回轻暑','A'],['*z*ppzz','宝扇重寻明月影'],['z*p.*zppz','暗尘侵、上有乘鸾女','A'],['*zz','惊旧恨'],['*pz','镇如许','A']],
    [['*p*zppz','江南梦断蘅皋渚','A'],['z**.****','浪黏天、蒲萄涨绿'],['*p*z','半空烟雨','A'],['pzpppp*','无限楼前沧波意'],['*z*p*z','谁采蘋花寄取','A'],
     ['z*z.*p*z','但怅望、兰舟容与','A'],['*z*pp*z','万里云帆何时到'],['z*p.*zppz','送孤鸿、目断千山阻','A'],['*zz','谁为我'],['*pz','唱金缕','A']]
  ],{notes:'一百十六字。前后各十句、六仄韵。原谱校例包括个别以入作平的字。',
    exceptions:[{line:0,slot:2,char:'雪',note:'宋自逊例「步自雪堂去」以入作平。'},{line:2,slot:2,char:'一',note:'辛弃疾例「清泉一勺」以入作平。'}]}),
  form('he-xinlang-su','贺新郎','苏轼','36',['贺新凉','金缕曲','金缕歌','金缕词','乳燕飞','风敲竹'],[
    [['zzppz','乳燕飞华屋','A'],['zpp.ppzz','悄无人、槐阴转午'],['zppz','晚凉新浴','A'],['zzppzpz','手弄生绡白团扇'],['zzzpzz','扇手一时似玉','A'],
     ['zzz.pppz','渐困倚、孤眠清熟','A'],['pzpppzz','帘外谁来推绣户'],['zpp.zzppz','枉教人、梦断瑶台曲','A'],['zzz','又却是'],['ppz','风敲竹','A']],
    [['zpzzppz','石榴半吐红巾蹙','A'],['zppzzpz','待浮花浪蕊都尽'],['zppz','伴君幽独','A'],['pzzpzzz','秾艳一枝细看取'],['pzppzz','芳意千重似束','A'],
     ['zzz.pppz','又恐被、秋风惊绿','A'],['zzzppzz','若待得君来向此'],['ppzzzzz','花前对酒不忍触','A'],['zzz','共粉泪'],['zpz','两簌簌','A']]
  ],{notes:'一百十五字。下片第八句比叶体少一字。谱注末句首个「簌」以入作平。',
    exceptions:[{line:19,slot:1,char:'簌',note:'谱注此字以入作平。'}]})
];
