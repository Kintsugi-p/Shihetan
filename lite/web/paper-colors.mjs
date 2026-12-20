export const paperFonts={
  serif:'"ShiheTan Song","ShiheTan Source Serif",serif',
  sans:'"ShiheTan Source Sans",sans-serif',
  kai:'"ShiheTan Brush","Kaiti SC",serif',
  mono:'ui-monospace,"Noto Sans Mono",monospace',
  fangsong:'"ShiheTan FangSong","ShiheTan Source Serif",serif',
  wenkai:'"ShiheTan WenKai","ShiheTan Source Serif",serif',
  'source-serif':'"ShiheTan Source Serif",serif'
};
export const fontStack=key=>paperFonts[key]||(/^font-[0-9a-f]{64}$/.test(key)?'"'+key+'",'+paperFonts.serif:paperFonts.serif);
export const paperTints=[
  ['#e7f1f6','雾蓝'],['#e7edde','浅苔'],['#ece4f0','烟紫'],['#f1e8d9','暖纸']
];
export const textures=[['plain','无纹'],['fiber','细纸纹'],['rice','宣纸纹'],['water','淡水纹']];

const channels=hex=>hex.slice(1).match(/../g).map(value=>parseInt(value,16));
const hex=rgb=>'#'+rgb.map(value=>Math.round(value).toString(16).padStart(2,'0')).join('');
const mix=(left,right,factor)=>left.map((value,i)=>value+(right[i]-value)*factor);
const white=[255,255,255],black=[0,0,0];
function luminance(rgb){
  const weights=[.2126,.7152,.0722];
  return rgb.reduce((sum,channel,i)=>{
    const x=channel/255;
    return sum+weights[i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  },0);
}
const contrast=(a,b)=>{
  const from=luminance(a),to=luminance(b);
  return (Math.max(from,to)+.05)/(Math.min(from,to)+.05);
};
export function contrastInk(value,ground) {
  const chosen=channels(value),paper=channels(ground);
  let ink=chosen;
  for(let amount=.1;contrast(ink,paper)<5&&amount<=1.01;amount+=.1)ink=mix(chosen,black,Math.min(1,amount));
  return hex(ink);
}
export const swatchLabel=tint=>contrast(black,channels(tint))>=contrast(white,channels(tint))?'#202522':'#fff';
export function paperColors(paper) {
  const tint=channels(paper.tint);
  const depth=paper.depth/100;
  const average=tint.reduce((a,b)=>a+b,0)/3;
  const hue=mix([average,average,average],tint,.35+.65*depth);
  let ground=mix(white,hue,.12+.58*depth);
  while(luminance(ground)<.40)ground=mix(ground,white,.12);
  const background=hex(ground);
  return {ground:background,ink:contrastInk(paper.ink,background)};
}
