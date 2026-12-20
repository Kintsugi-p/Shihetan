import {ciForms} from '../data/ci-forms.mjs';

const popular='忆江南 如梦令 长相思 浣溪沙 菩萨蛮 卜算子 西江月 虞美人 贺新郎 清平乐 鹧鸪天 临江仙 念奴娇 水调歌头 一剪梅 蝶恋花 鹊桥仙 江城子 满江红 定风波 声声慢 雨霖铃 青玉案 采桑子 点绛唇 沁园春 永遇乐 苏幕遮 行香子 渔家傲 踏莎行 望海潮 归字谣 扬州慢 撷芳词 莺啼序'.split(' ');
const priority=new Map(popular.map((name,index)=>[name,index]));
const collator=new Intl.Collator('zh-Hans-CN-u-co-pinyin');
const normalized=value=>value.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const byName=new Map();
for(const form of ciForms){
  if(!byName.has(form.name))byName.set(form.name,[]);
  byName.get(form.name).push(form);
}
const tunes=[...byName].map(([name,forms])=>({name,forms,aliases:[...new Set(forms.flatMap(form=>form.aliases))]}));
tunes.sort((a,b)=>(priority.get(a.name)??Infinity)-(priority.get(b.name)??Infinity)||collator.compare(a.name,b.name));
export const ciTuneCount=tunes.length;

export function searchCiTunes(query=''){
  const key=normalized(query);
  if(!key)return tunes;
  const exact=[],matches=[];
  for(const tune of tunes){
    const names=[tune.name,...tune.aliases].map(normalized);
    if(names.includes(key))exact.push(tune);
    else if(names.some(name=>name.includes(key)))matches.push(tune);
    else{
      const forms=tune.forms.filter(form=>normalized(form.author).includes(key)||
        normalized(form.lines[0].example).includes(key));
      if(forms.length)matches.push({...tune,forms});
    }
  }
  return [...exact.filter(tune=>normalized(tune.name)===key),
    ...exact.filter(tune=>normalized(tune.name)!==key),...matches];
}

export function ciFormLabel(form){
  const label=form.author+' · '+form.length+' 字';
  const variants=byName.get(form.name).filter(item=>item.author===form.author&&item.length===form.length);
  if(variants.length===1)return label;
  const preview=item=>item.lines[0].example.slice(0,12);
  const duplicate=variants.filter(item=>preview(item)===preview(form));
  return label+' · '+preview(form)+(duplicate.length>1?' '+(duplicate.indexOf(form)+1):'');
}
