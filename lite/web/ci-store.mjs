import {coreCiForms} from '../data/ci-core.mjs';

const popularList='忆江南 如梦令 长相思 浣溪沙 菩萨蛮 卜算子 西江月 虞美人 贺新郎 清平乐 鹧鸪天 临江仙 念奴娇 水调歌头 一剪梅 蝶恋花 鹊桥仙 江城子 满江红 定风波 声声慢 雨霖铃 青玉案 采桑子 点绛唇 沁园春 永遇乐 苏幕遮 行香子 渔家傲 踏莎行 望海潮 归字谣 扬州慢 撷芳词 莺啼序'.split(' ');
const priority=new Map(popularList.map((name,index)=>[name,index]));
const collator=new Intl.Collator('zh-Hans-CN-u-co-pinyin');
const normalized=value=>String(value||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();

let allForms=coreCiForms;
let loaded=false;
let pending=null;
let byName=new Map();
let tunes=[];

function rebuild(forms){
  allForms=forms;
  byName=new Map();
  for(const form of allForms){
    if(!byName.has(form.name))byName.set(form.name,[]);
    byName.get(form.name).push(form);
  }
  tunes=[...byName].map(([name,list])=>{
    const lengths=list.map(item=>item.length);
    const minLen=Math.min(...lengths),maxLen=Math.max(...lengths);
    const primary=list[0];
    const rhymeTones=[...new Set(primary.lines.filter(l=>l.group).map(l=>l.tone))];
    const parts=primary.lines.at(-1).section+1;
    return {
      name,
      forms:list,
      aliases:[...new Set(list.flatMap(form=>form.aliases||[]))],
      popular:priority.has(name),
      minLen,maxLen,
      rhymeSummary:rhymeTones.length===1?(rhymeTones[0]==='p'?'平韵':'仄韵'):rhymeTones.length>1?'平仄通/换韵':'',
      partsLabel:parts===1?'单调':parts===2?'双调':parts+'片'
    };
  });
  tunes.sort((a,b)=>(priority.get(a.name)??Infinity)-(priority.get(b.name)??Infinity)||collator.compare(a.name,b.name));
}

rebuild(coreCiForms);

export function isCiCatalogLoaded(){return loaded;}
export function getLoadedCiForms(){return allForms;}
export function getLoadedCiTunes(){return tunes;}
export function getLoadedCiTuneCount(){return tunes.length;}

export async function loadAllCiForms(fetcher=globalThis.fetch){
  if(loaded)return allForms;
  if(!pending){
    pending=(async()=>{
      const response=await fetcher('/metrical/ci-forms-expanded.json');
      if(!response.ok)throw new Error('词谱数据未能载入，请重新安装完整更新。');
      const expanded=await response.json();
      rebuild([...coreCiForms,...expanded]);
      loaded=true;
      return allForms;
    })().catch(error=>{pending=null;throw error;});
  }
  return pending;
}

export function findLoadedForm(id,version){
  return allForms.find(form=>form.id===id&&form.version===version);
}

export async function findFormAsync(id,version,fetcher=globalThis.fetch){
  const quick=findLoadedForm(id,version);
  if(quick||loaded)return quick;
  await loadAllCiForms(fetcher);
  return findLoadedForm(id,version);
}

export function ciFormLabel(form){
  const label=form.author+' · '+form.length+' 字';
  const list=byName.get(form.name)||[form];
  const variants=list.filter(item=>item.author===form.author&&item.length===form.length);
  if(variants.length<=1)return label;
  const preview=item=>item.lines[0].example.slice(0,12);
  const duplicate=variants.filter(item=>preview(item)===preview(form));
  return label+' · '+preview(form)+(duplicate.length>1?' '+(duplicate.indexOf(form)+1):'');
}

export function filterCiTunes(query='',{category='all',favorites=new Set()}={}){
  const key=normalized(query);
  let pool=tunes;
  if(category==='popular')pool=pool.filter(t=>t.popular);
  else if(category==='favorite')pool=pool.filter(t=>favorites.has(t.name));
  else if(category==='short')pool=pool.filter(t=>t.minLen<=58);
  else if(category==='medium')pool=pool.filter(t=>t.forms.some(f=>f.length>=59&&f.length<=90));
  else if(category==='long')pool=pool.filter(t=>t.maxLen>=91);
  if(!key){
    if(favorites.size&&category==='all'){
      return [...pool].sort((a,b)=>(favorites.has(b.name)?1:0)-(favorites.has(a.name)?1:0));
    }
    return pool;
  }
  const exact=[],matches=[];
  for(const tune of pool){
    const names=[tune.name,...tune.aliases].map(normalized);
    if(names.includes(key))exact.push(tune);
    else if(names.some(name=>name.includes(key)))matches.push(tune);
    else{
      const forms=tune.forms.filter(form=>normalized(form.author).includes(key)||
        normalized(form.lines[0].example).includes(key));
      if(forms.length)matches.push({...tune,forms});
    }
  }
  return [
    ...exact.filter(tune=>normalized(tune.name)===key),
    ...exact.filter(tune=>normalized(tune.name)!==key),
    ...matches
  ];
}
