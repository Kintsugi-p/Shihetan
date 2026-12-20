import {rhymeSegments} from '../../src/query-segments.mjs';

export function fixedRanges(content,count) {
  const lines=content.split('\n');
  let start=0;
  return Array.from({length:count},(_,line)=>{
    // Preserve every character if the draft contains extra lines from an older edit.
    const text=line===count-1?lines.slice(line).join('\n'):lines[line]||'';
    start=Math.min(start,content.length);
    const range={line,start,end:start+text.length};
    start=range.end+1;
    return range;
  });
}
export function suggestedRanges(source,lines) {
  let spans=rhymeSegments(source.text);
  if(spans.length!==lines.length){
    const stretches=/[^\n。！？；;.!?、，,]+/g;
    const split=[...source.text.matchAll(stretches)].filter(match=>match[0].trim()).map(match=>{
      const text=match[0].trim(),start=match.index+match[0].length-match[0].trimStart().length;
      return {text,start,end:start+text.length};
    });
    if(split.length===lines.length)spans=split;
  }
  if(spans.length!==lines.length)return [];
  return spans.map(({start,end},i)=>({line:lines[i],start:source.start+start,end:source.start+end}));
}
