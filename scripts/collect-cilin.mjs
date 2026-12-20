import {readFile,writeFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';

// Source snapshot title 詞林正韻, Wikisource oldid 12977287.
// Usage: node scripts/collect-cilin.mjs artifacts/ci-sources/cilin.html
const source='https://zh.wikisource.org/w/index.php?title=詞林正韻&oldid=12977287';
const html=await readFile(process.argv[2],'utf8');
const {document}=parseHTML(html);
if(!document.querySelector('#t-permalink a')?.href.includes('oldid=12977287'))throw new Error('Use the recorded source revision.');
const {chars}=JSON.parse(await readFile('data/classical/words.json','utf8'));
const simplified=new Map(chars);
const compiled={source,license:'CC BY-SA 4.0 · 维基文库转录贡献者',groups:[],aliases:{}};
const root=document.getElementById('第一部').parentElement.parentElement;
let number=0,tone,heading,lines=0;
for(const element of root.children) {
  const section=element.querySelector?.('h2')?.textContent;
  if(section&&/^第.+部$/.test(section)){number++;tone=null;continue;}
  const subheading=element.querySelector?.('h3')?.textContent;
  if(subheading&&number){tone=subheading.startsWith('平聲')?'p':'z';heading=subheading;continue;}
  if(element.tagName!=='P'||!tone)continue;
  const text=element.textContent.trim().replace(/\s+/g,'');
  if(!text.startsWith('【'))continue;
  const sets=[...text.matchAll(/【([^】]+)】([^【]+)/g)];
  for(const [,label,symbols] of sets) {
    const characters=[...new Set(symbols.replace(/（[^）]*）|\([^)]*\)|〈[^〉]*〉|\[[^\]]*\]/g,'').match(/\p{Script=Han}/gu)||[])];
    if(!characters.length)throw new Error('Missing characters for '+label);
    for(const char of characters) {
      const simp=simplified.get(char);
      if(simp&&simp!==char)compiled.aliases[char]=simp;
    }
    compiled.groups.push({number,tone,heading,label,characters:characters.join('')});
    lines++;
  }
}
if(number!==19||lines<100)throw new Error('Incomplete 詞林正韻 transcription.');
await writeFile('lite/data/cilin.json',JSON.stringify(compiled)+'\n');
console.log(number+' 部、'+lines+' 条子韵。');
