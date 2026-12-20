import {fontStack,paperColors,paperFonts} from './paper-colors.mjs';
import {formatPieces,paragraphStart} from './text-format.mjs';

const WIDTH=1080,MAX_HEIGHT=3060,BASE_MARGIN=84;
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const backgroundTints={gallery:'#f6f7f8',mist:'#d8eaf2',warm:'#f1e4d3',gray:'#e6e7eb'};
function roundedRectPath(ctx,x,y,w,h,r) {
  const radius=Math.min(r,w/2,h/2);
  ctx.beginPath();
  ctx.moveTo(x+radius,y);
  ctx.arcTo(x+w,y,x+w,y+h,radius);
  ctx.arcTo(x+w,y+h,x,y+h,radius);
  ctx.arcTo(x,y+h,x,y,radius);
  ctx.arcTo(x,y,x+w,y,radius);
  ctx.closePath();
}
const loadImage=url=>new Promise((resolve,reject)=>{
  const image=new Image();
  image.onload=()=>resolve(image);
  image.onerror=()=>reject(new Error('底图无法读取。'));
  image.src=url;
});
export function croppedDraw(ctx,image,x,y,w,h,horizontal=.5,vertical=.5,zoom=1) {
  const originalWidth=image.naturalWidth||image.width,originalHeight=image.naturalHeight||image.height;
  const scale=Math.max(w/originalWidth,h/originalHeight)*zoom;
  const sourceWidth=w/scale,sourceHeight=h/scale;
  ctx.drawImage(image,(originalWidth-sourceWidth)*horizontal,(originalHeight-sourceHeight)*vertical,
    sourceWidth,sourceHeight,x,y,w,h);
}
export function canvasBlob(canvas,type='image/png',quality) {
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('无法生成这张图片。')),type,quality));
}
export function wrapPosterLines(text, width, measure) {
  const rows=[];
  for(const line of text.replace(/\r\n/g,'\n').split('\n')) {
    let current='';
    for(const {segment} of graphemes.segment(line)){
      if(current&&measure(current+segment)>width){rows.push(current);current=segment;}
      else current+=segment;
    }
    rows.push(current);
  }
  return rows;
}
function strokeTexture(ctx,name,w,h) {
  if(name==='plain')return;
  ctx.save();
  ctx.lineWidth=1;
  ctx.strokeStyle=name==='rice'?'#77644b14':'#37566b12';
  ctx.beginPath();
  const spacing=name==='fiber'?8:name==='rice'?23:34;
  for(let y=7;y<h;y+=spacing) {
    if(name==='water'){
      ctx.moveTo(0,y);
      ctx.bezierCurveTo(w*.27,y-18,w*.63,y+23,w,y-4);
      continue;
    }
    for(let x=(y*17)%31;x<w;x+=47){
      ctx.moveTo(x,y+(x%7));
      ctx.lineTo(x+(x+y)%17+3,y+(x%7)+(name==='rice'?4:1));
    }
  }
  ctx.stroke();ctx.restore();
}
export async function planPoster({text,source=text,start=0,typography,paper,layout,background,cover,watermark}) {
  const isGallery=layout==='gallery';
  const image=isGallery||layout==='cover'||background==='picture'?await loadImage(cover||'/cover.png'):null;
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  const margin=isGallery?88:layout==='left'?112:BASE_MARGIN;
  const maxWidth=WIDTH-margin-(isGallery?88:BASE_MARGIN);
  const hero=isGallery?936:layout==='cover'?285:0;
  const bottomMargin=isGallery?156:BASE_MARGIN;
  const maxContentHeight=MAX_HEIGHT-BASE_MARGIN-bottomMargin-hero-(watermark?60:0);
  const colors=background==='gallery'
    ?{ground:'#f6f7f8',ink:paperColors({...paper,tint:'#f6f7f8',depth:10}).ink}
    :paperColors(backgroundTints[background]?{...paper,tint:backgroundTints[background],depth:62}:paper);
  const typographyFor=run=>{
    const size=Math.round((run.size||paper.size)*(isGallery?2.15:2.4));
    const font=size+'px '+fontStack(run.font||paper.font);
    return {size,font,ink:run.ink||colors.ink};
  };
  const fonts=new Set([typographyFor({}).font]);
  for(const run of formatPieces(typography?.formats,start,start+text.length))fonts.add(typographyFor(run).font);
  await Promise.all([...fonts].map(font=>document.fonts.load(font,'远山渐入暮色 lyrics')));
  const paragraphs=new Map(typography?.paragraphs?.map(row=>[row.at,row]));
  const lines=[];
  let offset=start;
  for(const textLine of text.split('\n')){
    const paragraph=paragraphs.get(paragraphStart(source,offset));
    const align=paragraph?.align||(layout==='center'?'center':'left');
    const spacing=paragraph?.spacing||(isGallery?1.72:1.63);
    const baseSize=typographyFor({}).size;
    let row={align,width:0,ascent:baseSize,parts:[]};
    function completeRow() {
      lines.push({...row,height:Math.ceil(row.ascent*spacing)});
      row={align,width:0,ascent:baseSize,parts:[]};
    }
    for(const run of formatPieces(typography?.formats,offset,offset+textLine.length)){
      const style=typographyFor(run);
      ctx.font=style.font;
      for(const {segment} of graphemes.segment(source.slice(run.start,run.end))) {
        let last=row.parts.at(-1);
        let same=last?.font===style.font&&last.ink===style.ink;
        let width=ctx.measureText(same?last.text+segment:segment).width-(same?last.width:0);
        if(row.parts.length&&row.width+width>maxWidth){
          completeRow();last=null;same=false;width=ctx.measureText(segment).width;
        }
        if(same){last.text+=segment;last.width+=width;}
        else row.parts.push({...style,text:segment,width});
        row.width+=width;row.ascent=Math.max(row.ascent,style.size);
      }
    }
    completeRow();
    offset+=textLine.length+1;
  }
  const pages=[[]];
  let used=0;
  for(const line of lines){
    if(used+line.height>maxContentHeight){pages.push([]);used=0;}
    pages.at(-1).push(line);used+=line.height;
  }
  return {layout,background,colors,texture:paper.texture,image,useArtworkCrop:!cover,hero,margin,bottomMargin,pages,watermark};
}
export function drawPoster(canvas,plan,page) {
  const rows=plan.pages[page];
  const {colors,margin,bottomMargin=BASE_MARGIN,hero,layout,background,image,texture,watermark,useArtworkCrop}=plan;
  const isGallery=layout==='gallery';
  const textHeight=rows.reduce((sum,row)=>sum+row.height,0);
  const contentHeight=BASE_MARGIN+bottomMargin+hero+textHeight+(watermark?60:0);
  const height=Math.max(isGallery?1440:650,contentHeight);
  canvas.width=WIDTH;canvas.height=height;
  const ctx=canvas.getContext('2d');
  const drawArt=(x,y,w,h,fullSquare=false)=>{
    if(useArtworkCrop&&!fullSquare)ctx.drawImage(image,0,0,image.naturalWidth,Math.floor(image.naturalHeight*.30),x,y,w,h);
    else croppedDraw(ctx,image,x,y,w,h,.5,.48);
  };
  ctx.fillStyle=colors.ground;ctx.fillRect(0,0,WIDTH,height);
  if(background==='picture') {
    ctx.globalAlpha=.11;
    drawArt(0,0,WIDTH,height,true);
    ctx.globalAlpha=1;
  }
  strokeTexture(ctx,texture,WIDTH,height);
  if(isGallery&&image){
    const artX=margin,artY=BASE_MARGIN,artW=WIDTH-margin*2,artH=880,radius=26;
    // Ultra-subtle risograph / chromatic-aberration prismatic rim inspired by 诗鹤滩pv.png.
    ctx.save();
    ctx.shadowColor='rgba(26, 46, 57, 0.08)';
    ctx.shadowBlur=32;
    ctx.shadowOffsetY=12;
    roundedRectPath(ctx,artX,artY,artW,artH,radius);
    ctx.fillStyle=colors.ground;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.lineWidth=4;
    roundedRectPath(ctx,artX-3,artY-2,artW,artH,radius);
    ctx.strokeStyle='rgba(99, 191, 217, 0.34)';
    ctx.stroke();
    roundedRectPath(ctx,artX+3,artY+2,artW,artH,radius);
    ctx.strokeStyle='rgba(226, 134, 177, 0.36)';
    ctx.stroke();
    ctx.restore();

    ctx.save();
    roundedRectPath(ctx,artX,artY,artW,artH,radius);
    ctx.clip();
    drawArt(artX,artY,artW,artH,true);
    ctx.strokeStyle='rgba(255, 255, 255, 0.42)';
    ctx.lineWidth=2;
    roundedRectPath(ctx,artX+1,artY+1,artW-2,artH-2,radius-1);
    ctx.stroke();
    ctx.restore();
  }else if(hero&&image){
    ctx.save();
    roundedRectPath(ctx,40,40,WIDTH-80,hero-16,12);
    ctx.clip();
    drawArt(40,40,WIDTH-80,hero-16,false);
    ctx.restore();
  }
  if(!isGallery){
    ctx.strokeStyle='#4f657d2b';ctx.lineWidth=1.5;
    roundedRectPath(ctx,36,36,WIDTH-72,height-72,14);
    ctx.stroke();
  }
  const pageY=isGallery
    ?(BASE_MARGIN+hero)
    :(BASE_MARGIN+hero+Math.max(0,(height-contentHeight)/2));
  if(layout==='left'){
    ctx.strokeStyle='#4f657d40';ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(79,pageY+4);ctx.lineTo(79,pageY+textHeight-4);ctx.stroke();
  }
  const rightEdge=isGallery?margin:BASE_MARGIN;
  ctx.textBaseline='alphabetic';ctx.textAlign='left';
  let y=pageY;
  for(const row of rows){
    const free=Math.max(0,WIDTH-margin-rightEdge-row.width);
    let x=margin+(row.align==='center'?free/2:row.align==='right'?free:0);
    for(const part of row.parts){
      ctx.font=part.font;
      if(isGallery){
        ctx.save();
        ctx.globalAlpha=.2;
        ctx.fillStyle='#63bfd9';
        ctx.fillText(part.text,x-1.2,y+row.ascent,WIDTH-margin-rightEdge);
        ctx.fillStyle='#e286b1';
        ctx.fillText(part.text,x+1.2,y+row.ascent,WIDTH-margin-rightEdge);
        ctx.restore();
      }
      ctx.fillStyle=part.ink;
      ctx.fillText(part.text,x,y+row.ascent,WIDTH-margin-rightEdge);
      x+=part.width;
    }
    y+=row.height;
  }
  if(watermark||plan.pages.length>1) {
    ctx.save();
    ctx.font=(isGallery?'22px ':'24px ')+(isGallery?paperFonts.serif:paperFonts.sans);
    ctx.textBaseline='bottom';ctx.textAlign='right';
    ctx.fillStyle=colors.ink;
    ctx.globalAlpha=isGallery?.52:.78;
    const suffix=plan.pages.length>1?'  '+(page+1)+' / '+plan.pages.length:'';
    ctx.fillText(watermark+suffix,WIDTH-rightEdge,height-(isGallery?66:62),WIDTH-rightEdge*2);
    ctx.restore();
  }
}
