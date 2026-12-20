export function applyPersonalFeedback(result,feedback=[],enabled=true) {
  if(!enabled)return result;
  const relevant=feedback.filter(f=>f.query===result.target.text&&f.language===result.language),verdict=new Map(relevant.map(f=>[f.candidate+'|'+(f.candidateLanguage||''),f.verdict]));
  const results=result.results.map((item,index)=>({...item,personalVerdict:verdict.get(item.text+'|'+(item.language||''))||verdict.get(item.text+'|')||'',_order:index})).sort((a,b)=>({yes:100,maybe:-10,no:-100}[b.personalVerdict]||0)-({yes:100,maybe:-10,no:-100}[a.personalVerdict]||0)||a._order-b._order).map(({_order,...item})=>item);
  return {...result,results};
}
