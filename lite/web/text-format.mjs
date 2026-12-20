const hexColor=/^#[0-9a-f]{6}$/i;
const customFont=/^font-[0-9a-f]{64}$/;
const builtinFonts=new Set(['serif','sans','kai','mono','fangsong','wenkai','source-serif']);
export const isFontKey=key=>builtinFonts.has(key)||typeof key==='string'&&customFont.test(key);
const isOffset=(value,text)=>Number.isInteger(value)&&value>=0&&value<=text.length&&
  !(value>0&&/[\uD800-\uDBFF]/.test(text[value-1])&&/[\uDC00-\uDFFF]/.test(text[value]||''));

function styleOf(value) {
  const style={};
  if(isFontKey(value.font))style.font=value.font;
  if(Number.isInteger(value.size)&&value.size>=14&&value.size<=48)style.size=value.size;
  if(typeof value.ink==='string'&&hexColor.test(value.ink))style.ink=value.ink.toLowerCase();
  return style;
}
const sameStyle=(a,b)=>a.font===b.font&&a.size===b.size&&a.ink===b.ink;
const hasStyle=style=>style.font!==undefined||style.size!==undefined||style.ink!==undefined;
const runStyle=({start,end,...style})=>style;
function addRun(runs,start,end,style) {
  if(end<=start||!hasStyle(style))return;
  const last=runs.at(-1);
  if(last?.end===start&&sameStyle(last,style))last.end=end;
  else runs.push({start,end,...style});
}

export function normalizeTextFormat(value,content) {
  const formats=[];
  if(Array.isArray(value.formats)){
    let end=0;
    for(const run of value.formats){
      if(!run||!isOffset(run.start,content)||!isOffset(run.end,content)||run.start<end||run.end<=run.start)continue;
      addRun(formats,run.start,run.end,styleOf(run));
      end=run.end;
    }
  }
  const paragraphs=new Map();
  if(Array.isArray(value.paragraphs))for(const row of value.paragraphs) {
    if(!row||!isOffset(row.at,content)||row.at>0&&content[row.at-1]!=='\n')continue;
    const paragraph={at:row.at};
    if(['left','center','right'].includes(row.align))paragraph.align=row.align;
    if([1.5,1.85,2.2].includes(row.spacing))paragraph.spacing=row.spacing;
    if(paragraph.align||paragraph.spacing)paragraphs.set(row.at,paragraph);
  }
  return {
    ...(formats.length?{formats}:{}),
    ...(paragraphs.size?{paragraphs:[...paragraphs.values()].sort((a,b)=>a.at-b.at)}:{})
  };
}

export const paragraphStart=(text,at)=>at>0?text.lastIndexOf('\n',at-1)+1:0;
export function* paragraphOffsets(text,start,end) {
  const last=paragraphStart(text,end>start?end-1:end);
  for(let at=paragraphStart(text,start);at<=last;at=text.indexOf('\n',at)+1) {
    yield at;
    if(at===last)break;
  }
}

// The run list is sorted and disjoint. Emit default gaps too so both the
// editor and the poster use the same offsets for unformatted text.
export function* formatPieces(runs,start,end) {
  let at=start;
  for(const run of runs||[]) {
    if(run.end<=at)continue;
    if(run.start>=end)break;
    if(run.start>at)yield {start:at,end:run.start};
    at=Math.min(run.end,end);
    yield {...run,start:Math.max(run.start,start),end:at};
  }
  if(at<end)yield {start:at,end};
}

export function selectionStyles(lite,content,start,end) {
  const result={};
  const runs=[...formatPieces(lite?.formats,start,end)];
  for(const key of ['font','size','ink']) {
    if(runs.length&&runs.every(run=>run[key]===runs[0][key]))result[key]=runs[0][key];
  }
  const byStart=new Map(lite?.paragraphs?.map(row=>[row.at,row]));
  const rows=[...paragraphOffsets(content,start,end)].map(at=>byStart.get(at));
  for(const key of ['align','spacing']) {
    if(rows.every(row=>row?.[key]===rows[0]?.[key]))result[key]=rows[0]?.[key];
  }
  return result;
}

export function changeTextFormat(lite,content,start,end,patch) {
  const formats=[];
  for(const piece of formatPieces(lite?.formats,0,start))
    addRun(formats,piece.start,piece.end,runStyle(piece));
  for(const piece of formatPieces(lite?.formats,start,end))
    addRun(formats,piece.start,piece.end,styleOf({...piece,...patch}));
  for(const piece of formatPieces(lite?.formats,end,content.length))
    addRun(formats,piece.start,piece.end,runStyle(piece));
  const paragraphs=new Map(lite?.paragraphs?.map(row=>[row.at,row]));
  if('align' in patch||'spacing' in patch){
    for(const at of paragraphOffsets(content,start,end)) {
      const row={...paragraphs.get(at),at};
      if('align' in patch)row.align=patch.align;
      if('spacing' in patch)row.spacing=patch.spacing;
      paragraphs.set(at,row);
    }
  }
  return {...lite,formats,paragraphs:[...paragraphs.values()]};
}

export function moveTextFormat(data,before,after,{start,end,newEnd}) {
  const delta=newEnd-end,formats=[];
  if(data.formats?.length){
    for(const run of data.formats)if(run.start<start)addRun(formats,run.start,Math.min(run.end,start),runStyle(run));
    // Replacements inherit their first character's style. At a plain boundary
    // typed text continues the preceding run on the same line.
    const run=data.formats.find(item=>item.start<=start&&item.end>start)||
      (start===end&&before[start-1]!=='\n'?data.formats.find(item=>item.end===start):null);
    if(run)addRun(formats,start,newEnd,runStyle(run));
    for(const item of data.formats)if(item.end>end)
      addRun(formats,Math.max(item.start,end)+delta,item.end+delta,runStyle(item));
  }
  const paragraphs=new Map();
  if(data.paragraphs?.length) {
    const current=paragraphStart(before,start);
    const inherited=data.paragraphs.find(row=>row.at===current);
    for(const row of data.paragraphs) {
      if(row.at<=current)paragraphs.set(row.at,row);
      else if(row.at>=end){
        const at=row.at+delta;
        if(at>0&&after[at-1]==='\n')paragraphs.set(at,{...row,at});
      }
    }
    if(inherited)for(let n=after.indexOf('\n',start);n!==-1&&n<newEnd;n=after.indexOf('\n',n+1)) {
      const at=n+1;
      if(!paragraphs.has(at))paragraphs.set(at,{...inherited,at});
    }
  }
  return {...data,formats,paragraphs:[...paragraphs.values()]};
}
