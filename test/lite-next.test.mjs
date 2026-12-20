import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {LiteStore} from '../lite/web/workspace.mjs';
import {remapLiteSong} from '../lite/web/song-data.mjs';
import {fixedRanges,suggestedRanges} from '../lite/web/ci-mapping.mjs';
import {checkCi,cilinIndex,ciRhymes} from '../lite/web/ci-rules.mjs';
import {ciForms,findForm} from '../lite/data/ci-forms.mjs';
import {ciTuneCount,searchCiTunes} from '../lite/web/ci-catalog.mjs';
import {LexiconCore,enrichChineseEntries,composeMultiRhymes} from '../src/lexicon-core.mjs';
import {analyzeLyrics} from '../src/writing-analysis.mjs';
import {rhymeSegments} from '../src/query-segments.mjs';
import {defaultPaper} from '../lite/web/song-data.mjs';
import {paperColors} from '../lite/web/paper-colors.mjs';
import {wrapPosterLines} from '../lite/web/poster.mjs';

const fixture=JSON.parse(await readFile(new URL('fixtures/lite-0.5.0.json',import.meta.url),'utf8'));
const historical=cilinIndex(JSON.parse(await readFile(new URL('../lite/data/cilin.json',import.meta.url),'utf8')));
const speech={
  '金秋雨露旱逢甘':'jin1 qiu1 yu3 lu4 han4 feng2 gan1',
  '轻舟已过万重山':'qing1 zhou1 yi3 guo4 wan4 chong2 shan1',
  '月光':'yue4 guang1','春光':'chun1 guang1','光':'guang1','远方':'yuan3 fang1','远':'yuan3','方':'fang1',
  '重':'zhong4','重重':'chong2 chong2','风':'feng1','花':'hua1','歌':'ge1',
  '芬':'fen1','忙':'mang2','声':'sheng1','送':'song4','山':'shan1',
  '月':'yue4','酒':'jiu3','舞':'wu3'
};
const build=({bulk=false}={})=>new LexiconCore(async()=>{
  const entries=Object.entries(speech).map(([text,reading])=>({text,reading,aliases:[],rank:0}));
  entries.push({text:'重',reading:'chong2',aliases:[],rank:0});
  if(bulk)for(let n=0;n<121;n++)entries.push({text:String.fromCodePoint(0x4e10+n)+'光',reading:'wan3 guang1',aliases:[],rank:n});
  return entries;
},{lite:true});

test('0.5.0 workspace is read without a rewrite and original data survives save, restart and backup',async()=>{
  let state=structuredClone(fixture.workspace),writes=0;
  const storage={read:async()=>structuredClone(state),write:async next=>{state=structuredClone(next);writes++;}};
  const old=state.songs[0],store=await new LiteStore(storage).init();
  assert.equal(writes,0);
  assert.deepEqual(store.song(old.id),old);
  const reading={at:old.content.indexOf('重'),char:'重',reading:'chong2'};
  await store.save(old.id,{revision:old.revision,lite:{readings:[reading]}});
  const reloaded=await new LiteStore(storage).init();
  const updated=reloaded.song(old.id);
  assert.deepEqual(updated.lite.readings,[reading]);
  for(const field of ['title','content','notes','versions','writingData'])assert.deepEqual(updated[field],old[field]);
  assert.deepEqual(reloaded.state.favorites,fixture.workspace.favorites);
  assert.deepEqual(reloaded.state.resources,fixture.workspace.resources);
  const restored=await reloaded.restore(old.id,old.versions[0].id,updated.revision);
  assert.equal(restored.notes,old.versions[0].notes);
  assert.equal(restored.lite,undefined);
  assert.deepEqual(restored.versions[0].lite.readings,[reading]);
  const destination=await new LiteStore({read:async()=>null,write:async()=>{}}).init();
  const [imported]=await destination.import(fixture.backup);
  assert.notEqual(imported.id,old.id);
  assert.deepEqual(imported.writingData,old.writingData);
  assert.equal(destination.state.resources.snippets[0].songId,imported.id);
});

test('long selections and a long unbroken Chinese line can be analyzed without crossing an unknown tail',async()=>{
  const lexicon=build();
  const prefix='月光。\n'.repeat(40);
  const split=rhymeSegments(prefix+'远方');
  assert.equal(split.at(-1).start,prefix.length);
  const long='月光'.repeat(55)+'方';
  assert.equal((await lexicon.analyze('zh',long)).units.length,111);
  const unknown=await lexicon.search({query:'月𠮷',count:2});
  assert.equal(unknown.total,0);
  assert.equal(unknown.target.units.at(-1).label,'?');
});

test('十三辙 wins over the old prefilter and scoring in comparisons, search and line analysis',async()=>{
  const lexicon=build();
  const exact=await lexicon.compare({query:'方',candidate:'光',count:1,looseness:'strict'});
  assert.equal(exact.accepted,true);
  assert.equal(exact.pairs[0].candidateGroup,'江阳');
  const cross=await lexicon.compare({query:'芬',candidate:'风',count:1,looseness:'wide'});
  assert.equal(cross.accepted,false);
  assert.equal(cross.pairs[0].relation,'不同辙');
  const query='金秋雨露旱逢甘',candidate='轻舟已过万重山';
  const options={query,count:7,rhymePattern:{mode:'focus',anchors:[3,7],weak:[1,4],maxDifferences:2}};
  const comparison=await lexicon.compare({...options,candidate});
  assert.equal(comparison.accepted,true);
  assert.deepEqual(comparison.pattern.differences,[1,4]);
  assert.equal(comparison.pattern.matched,5);
  assert.equal((await lexicon.compare({...options,candidate,rhymePattern:{mode:'focus',anchors:[1,7],weak:[4],maxDifferences:1}})).accepted,false);
  assert.ok((await lexicon.search(options)).results.some(item=>item.text===candidate));
  const analysis=await analyzeLyrics(lexicon,{content:query+'\n'+candidate,...options});
  assert.equal(analysis.schemes[0].scheme,'AA');
});

test('per-occurrence readings and paging preserve answers across the 100th result',async()=>{
  const lexicon=build({bulk:true});
  const readingChoices=[{at:0,char:'重',reading:'zhong4'}];
  const poly=await lexicon.analyze('zh','重重','',readingChoices);
  assert.deepEqual(poly.units.map(unit=>unit.label),['zhong4','chong2']);
  const from={readings:[...readingChoices,{at:1,char:'重',reading:'chong2'}]};
  const edited=remapLiteSong(from,'重重','山重',{start:0,end:1});
  assert.deepEqual(edited.readings,[{at:1,char:'重',reading:'chong2'}]);
  const request={query:'远方',count:2,length:2};
  const first=await lexicon.search({...request,limit:100});
  const last=await lexicon.search({...request,offset:first.nextOffset,limit:100});
  assert.equal(first.results.length,100);
  assert.equal(last.nextOffset,null);
  assert.equal(new Set([...first.results,...last.results].map(item=>item.text)).size,first.total);
  const ending=await lexicon.search({...request,ending:{char:'光',reading:'guang1'},limit:100});
  assert.ok(ending.total>first.total);
  assert.ok(ending.results.every(item=>item.text.endsWith('光')));
  const shorter=await build().search({...request,ending:{char:'光',reading:'guang1'}});
  assert.ok(shorter.results.some(item=>item.text==='月光'&&item.pairs.at(-1).accepted));
  assert.ok(shorter.results.some(item=>item.text==='春光'&&item.category==='unmatched'));
  const withMarks=await build().search({...request,ending:{char:'光',reading:'guāng'}});
  assert.deepEqual(withMarks.results,shorter.results);
});

function example(form,content=form.lines.map(line=>line.example).join('\n')) {
  return {content,meter:{id:'test-form',form:form.id,version:form.version,system:'cilin',ranges:fixedRanges(content,form.lines.length)}};
}
test('each indexed form has the correct line lengths and its own historical rhyme requirements',async()=>{
  assert.equal(historical.size,6781);
  assert.deepEqual(ciForms.filter(form=>form.name==='贺新郎').map(form=>form.length),[116,115]);
  for(const form of ciForms) {
    const {meter,content}=example(form);
    const check=await checkCi(form,meter,content,[],historical);
    const unexpected=check.rows.flatMap(row=>row.issues.filter(issue=>issue.severity==='error'));
    assert.deepEqual(unexpected,[],form.id);
  }
  const form=ciForms.find(item=>item.name==='如梦令');
  const {meter,content}=example(form,form.lines.map((line,i)=>i===5?'春梦':line.example).join('\n'));
  const result=await checkCi(form,meter,content,[],historical);
  assert.ok(result.rows[5].issues.some(issue=>issue.kind==='repeat'&&issue.severity==='error'));
  const partial=await checkCi(form,{...meter,ranges:[meter.ranges[5]]},content,[],historical);
  assert.ok(partial.rows[0].issues.some(issue=>issue.kind==='repeat'&&issue.severity==='pending'));
});

test('expanded tune catalog searches alternate names and preserves the original saved form versions',()=>{
  assert.ok(ciTuneCount>=600);
  assert.equal(new Set(ciForms.map(form=>form.id)).size,ciForms.length);
  assert.equal(findForm('he-xinlang-su','qinding-1').length,115);
  for(const name of ['清平乐','青玉案','水调歌头','一剪梅','临江仙','念奴娇','蝶恋花','鹧鸪天'])
    assert.equal(searchCiTunes(name)[0]?.name,name);
  assert.equal(searchCiTunes('十六字令')[0].name,'归字谣');
  assert.equal(searchCiTunes('钗头凤')[0].name,'撷芳词');
  const form=searchCiTunes('广寒秋')[0].forms.find(form=>form.author==='欧阳修');
  assert.deepEqual(form.lines.map(line=>line.slots.length),[4,4,6,7,7,4,4,6,7,7]);
  assert.equal(form.lines.filter(line=>line.group&&line.tone==='z').length,4);
  const long=searchCiTunes('莺啼序')[0].forms.find(form=>form.length===240);
  assert.equal(new Set(long.lines.map(line=>line.section)).size,4);
  const rain=searchCiTunes('雨霖铃')[0].forms.find(form=>form.author==='柳永');
  assert.equal(rain.lines.length,19);
  assert.equal(rain.lines.filter(line=>line.tone==='z').length,10);
});

test('scope remapping preserves the third line when the second grows, and flags merged lines',async()=>{
  const form=ciForms[0],{meter,content}=example(form);
  const [second,third]=meter.ranges.slice(1);
  const at=second.start+1;
  const longer=content.slice(0,at)+'风'+content.slice(at);
  const updated=remapLiteSong({meters:[meter]},content,longer,{start:at,end:at}).meters[0];
  assert.equal(updated.ranges[2].start,third.start+1);
  assert.equal(longer.slice(updated.ranges[2].start,updated.ranges[2].end),form.lines[2].example);
  const check=await checkCi(form,updated,longer,[],historical);
  assert.ok(check.rows[1].issues.some(issue=>issue.kind==='length'&&issue.severity==='error'));
  assert.ok(!check.rows[2].issues.some(issue=>issue.kind==='length'));
  const merged=content.slice(0,second.end)+content.slice(second.end+1);
  const review=remapLiteSong({meters:[meter]},content,merged,{start:second.end,end:second.end+1}).meters[0];
  assert.equal(review.ranges[1].review,true);
  assert.equal(review.ranges[2].review,true);
  assert.equal(review.ranges[3].review,undefined);
  const plain='江南好，风景旧曾谙';
  assert.deepEqual(suggestedRanges({start:0,text:plain},[0,1]),[{line:0,start:0,end:3},{line:1,start:4,end:9}]);
});

test('a historical rhyme lookup filters by the selected verse slot and leaves ancient readings distinct',async()=>{
  const lexicon=build();
  const result=await ciRhymes(lexicon,historical,{query:'送',constraint:{tone:'z',group:'1',system:'cilin',single:true}});
  assert.ok(result.results.some(item=>item.text==='送'));
  assert.ok(!result.results.some(item=>item.text==='花'||item.text==='月'));
  const contextual=await ciRhymes(lexicon,historical,{query:'月',count:1,constraint:{tone:'*',system:'cilin',contextual:true}});
  assert.equal(contextual.target.units[0].tone,'z');
  assert.ok(!contextual.results.some(item=>item.text==='舞'));
});

test('a new Lite backup transfers both actual images and verse metadata to an independent workspace',async()=>{
  function memory(initial) {
    let saved=structuredClone(initial);
    const pictures=new Map();
    return {pictures,read:async()=>structuredClone(saved),write:async data=>{saved=structuredClone(data);},
      readPicture:async id=>pictures.get(id),writePicture:async(id,value)=>{pictures.set(id,value);}};
  }
  const picture=(await readFile(new URL('fixtures/lite-cover.jpg',import.meta.url))).toString('base64');
  const before=await new LiteStore(memory(fixture.workspace)).init();
  const id=await before.addPicture(picture);
  const alternate=await readFile(new URL('fixtures/lite-cover.jpg',import.meta.url));
  const marker=Buffer.from([255,254,0,6,84,101,115,116]);
  const bannerBytes=Buffer.concat([alternate.subarray(0,2),marker,alternate.subarray(2)]);
  const banner=await before.addPicture(bannerBytes.toString('base64'));
  const {content,meter}=example(ciForms[0]);
  const song=await before.create({title:'有图与格律',content,lite:{cover:id,banner,meters:[meter],
    readings:[{at:1,char:'南',historical:'14:p'}],paper:{...defaultPaper,texture:'water',font:'kai'}}});
  await before.snapshot(song.id,'有配图');
  const payload=await before.exportBundle();
  assert.equal(payload.litePictures[id],picture);
  assert.equal(Object.keys(payload.litePictures).length,2);
  const driver=memory(),destination=await new LiteStore(driver).init();
  const damaged={...payload,litePictures:{...payload.litePictures,[id]:payload.litePictures[banner]}};
  await assert.rejects(destination.import(damaged),/配图校验失败/);
  assert.equal(destination.state.songs.length,0);
  assert.equal(driver.pictures.size,0);
  const [added]=await destination.import(payload);
  assert.notEqual(added.id,song.id);
  assert.deepEqual(added.lite,song.lite);
  assert.equal(added.versions[0].lite.cover,id);
  const reopened=await new LiteStore(driver).init();
  assert.equal(await reopened.picture(banner),payload.litePictures[banner]);
  assert.deepEqual((await reopened.exportBundle()).litePictures,payload.litePictures);
});

test('poster wrapping preserves everything, including empty lines and an unsplit grapheme',()=>{
  const before='江南好\r\n\r\n潮e\u0301声月光';
  const rows=wrapPosterLines(before,3,value=>Array.from(value).length);
  assert.deepEqual(rows,['江南好','','潮e\u0301','声月光']);
  const whiteText=paperColors({...defaultPaper,ink:'#ffffff',tint:'#000000',depth:100});
  assert.notEqual(whiteText.ink,'#ffffff');
  const pale=paperColors({...defaultPaper,tint:'#716190',depth:0});
  const strong=paperColors({...defaultPaper,tint:'#716190',depth:100});
  assert.notEqual(pale.ground,strong.ground);
});

import {countLineUnits} from '../lite/web/lyric-surface.mjs';
import {audioDigest} from '../lite/web/audio-files.mjs';
import {filterCiTunes,findFormAsync} from '../lite/web/ci-store.mjs';

test('line unit counter handles Chinese, English syllables, Japanese morae and blanks',()=>{
  assert.equal(countLineUnits('   ','zh'),0);
  assert.equal(countLineUnits('远山渐入暮色','zh'),6);
  assert.equal(countLineUnits('远山，渐入暮色！','zh'),6);
  assert.equal(countLineUnits('beautiful night','en'),4);
  assert.equal(countLineUnits('きょうの未来','ja'),5);
});

test('trash purge, favorite tunes, rhyme/count flags and voice memos persist across backup',async()=>{
  function memory(){
    let saved;
    const audio=new Map();
    return {
      audio,
      read:async()=>structuredClone(saved),
      write:async value=>{saved=structuredClone(value);},
      readAudio:async(id,ext)=>audio.get(id+'.'+ext),
      writeAudio:async(id,ext,encoded)=>{audio.set(id+'.'+ext,encoded);}
    };
  }
  const sourceDriver=memory();
  const store=await new LiteStore(sourceDriver).init();
  const sampleBytes=new Uint8Array(64).fill(7);
  const encoded=Buffer.from(sampleBytes).toString('base64');
  const expectedId=await audioDigest(sampleBytes);
  const savedAudio=await store.addAudio(encoded,'m4a');
  assert.deepEqual(savedAudio,{id:expectedId,ext:'m4a'});

  const favs=await store.toggleFavoriteTune('鹊桥仙');
  assert.deepEqual(favs,['鹊桥仙']);

  const song=await store.create({
    title:'夜曲',content:'灯火照归舟\n江月照高楼',
    lite:{
      showRhymeColors:true,showLineCounts:false,
      memos:[{id:expectedId,ext:'m4a',title:'副歌哼唱',durationMs:12400,createdAt:'2026-11-24T12:00:00.000Z'}]
    }
  });
  assert.equal(song.lite.showRhymeColors,true);
  assert.equal(song.lite.showLineCounts,false);
  assert.equal(song.lite.memos.length,1);

  const backup=await store.exportBundle();
  assert.equal(backup.liteAudio[expectedId].ext,'m4a');
  assert.deepEqual(backup.liteFavoriteTunes,['鹊桥仙']);

  const targetDriver=memory();
  const target=await new LiteStore(targetDriver).init();
  const [restored]=await target.import(backup);
  assert.deepEqual(restored.lite,song.lite);
  assert.deepEqual(target.favoriteTunes(),['鹊桥仙']);
  assert.equal(await target.audio(expectedId,'m4a'),encoded);

  const drop=await store.create({title:'待删草稿',content:'空'});
  await store.trash(drop.id);
  assert.equal(store.state.liteTrash.length,1);
  await store.deleteTrash(drop.id);
  assert.equal(store.state.liteTrash.length,0);
  await store.trash(song.id);
  await store.clearTrash();
  assert.equal(store.state.liteTrash.length,0);
});

test('ci-store filters categories/favorites and loads expanded forms on demand',async()=>{
  const expanded=JSON.parse(await readFile(new URL('../lite/data/ci-forms-expanded.json',import.meta.url),'utf8'));
  const form=await findFormAsync(expanded[0].id,expanded[0].version,async()=>({ok:true,json:async()=>expanded}));
  assert.equal(form?.id,expanded[0].id);
  const shortTunes=filterCiTunes('',{category:'short'});
  assert.ok(shortTunes.every(t=>t.minLen<=58));
  const favOnly=filterCiTunes('',{category:'favorite',favorites:new Set(['忆江南'])});
  assert.deepEqual(favOnly.map(t=>t.name),['忆江南']);
});

test('Chinese frequency enrichment ranks vernacular words above noise and persists lineLanguages',async()=>{
  const base=[
    {text:'光',aliases:[],reading:'guang1',definition:'light',rank:100},
    {text:'夏',aliases:[],reading:'xia4',definition:'summer',rank:100},
    {text:'阿方',aliases:[],reading:'a1 fang1',definition:'transliteration',rank:10},
    {text:'远方',aliases:[],reading:'yuan3 fang1',definition:'distant place',rank:10}
  ];
  const enriched=enrichChineseEntries(base,{
    ranks:{'阿方':[-55,'nr',1],'远方':[120,'n',0]},
    added:[{text:'放不下',reading:'fang4 bu4 xia4',definition:'难以释怀',rank:115,pos:'l'}]
  });
  const lexicon=new LexiconCore(async()=>enriched,{lite:true});
  const allRes=await lexicon.search({query:'光',language:'zh',count:1,vocabulary:'all'});
  assert.equal(allRes.results[0].text,'远方');
  assert.equal(allRes.results.at(-1).text,'阿方');
  const generalRes=await lexicon.search({query:'光',language:'zh',count:1,vocabulary:'general'});
  assert.ok(generalRes.results.some(r=>r.text==='远方'));
  assert.ok(!generalRes.results.some(r=>r.text==='阿方'));

  const phraseRes=await lexicon.search({query:'夏',language:'zh',count:1,vocabulary:'general'});
  assert.ok(phraseRes.results.some(r=>r.text==='放不下'));

  const store=await new LiteStore({read:async()=>null,write:async()=>{}}).init();
  const created=await store.create({title:'混写',content:'糯\nno',lite:{lineLanguages:{'no#0':'ja'}}});
  assert.deepEqual(created.lite.lineLanguages,{'no#0':'ja'});
  const bundle=await store.exportBundle();
  const restoredStore=await new LiteStore({read:async()=>null,write:async()=>{}}).init();
  const [imported]=await restoredStore.import(bundle);
  assert.deepEqual(imported.lite.lineLanguages,{'no#0':'ja'});
});

test('POS filtering, deduplication, multi-rhyme composer and mp3/markers backup work end-to-end',async()=>{
  const entries=[
    {text:'远方',aliases:[],reading:'yuan3 fang1',definition:'distant',rank:120,pos:'n'},
    {text:'安宁',aliases:[],reading:'an1 ning2',definition:'peaceful',rank:100,pos:'a'},
    {text:'安宁',aliases:[],reading:'An1 ning2',definition:'Anning district',rank:-55,pos:'ns',noise:true},
    {text:'安静',aliases:[],reading:'an1 jing4',definition:'quiet',rank:110,pos:'a'},
    {text:'吹',aliases:[],reading:'chui1',definition:'blow',rank:100,pos:'v'},
    {text:'风',aliases:[],reading:'feng1',definition:'wind',rank:110,pos:'n'},
    {text:'清',aliases:[],reading:'qing1',definition:'clear',rank:95,pos:'a'},
    {text:'星',aliases:[],reading:'xing1',definition:'star',rank:105,pos:'n'},
    {text:'晚风',aliases:[],reading:'wan3 feng1',definition:'evening breeze',rank:115,pos:'n'},
    {text:'星空',aliases:[],reading:'xing1 kong1',definition:'starry sky',rank:115,pos:'n'},
    {text:'看',aliases:[],reading:'kan4',definition:'look',rank:100,pos:'v'},
    {text:'伴',aliases:[],reading:'ban4',definition:'accompany',rank:100,pos:'v'},
    {text:'听',aliases:[],reading:'ting1',definition:'listen',rank:100,pos:'v'}
  ];
  const lex=new LexiconCore(async()=>entries,{lite:true});
  const deduped=await lex.search({query:'安静',language:'zh',count:2});
  assert.equal(deduped.results.filter(r=>r.text==='安宁').length,1);

  const verbsOnly=await lex.search({query:'清',language:'zh',count:1,pos:'v'});
  assert.ok(verbsOnly.results.some(r=>r.text==='听'));
  assert.ok(verbsOnly.results.every(r=>r.text!=='星'));

  const composed2=await composeMultiRhymes(lex,{query:'清风',count:2});
  assert.ok(composed2.results.some(r=>r.text==='听风'||r.text==='听星'));
  const locked=await composeMultiRhymes(lex,{query:'清风',count:2,lockLeft:'看'});
  assert.equal(locked.results.length,0); // 看 is an4, not ing/eng
  const lockedRight=await composeMultiRhymes(lex,{query:'清风',count:2,lockRight:'风'});
  assert.ok(lockedRight.results.every(r=>r.right==='风'));

  const composed3=await composeMultiRhymes(lex,{query:'看晚风',count:3});
  assert.ok(composed3.results.some(r=>r.text==='伴晚风'));

  const mp3Bytes=new Uint8Array(64).fill(9);
  const mp3B64=Buffer.from(mp3Bytes).toString('base64');
  function mem(){let saved;const audio=new Map();return {read:async()=>structuredClone(saved),write:async v=>{saved=structuredClone(v);},readAudio:async(id,ext)=>audio.get(id+'.'+ext),writeAudio:async(id,ext,enc)=>{audio.set(id+'.'+ext,enc);}};}
  const store=await new LiteStore(mem()).init();
  const savedAudio=await store.addAudio(mp3B64,'mp3');
  assert.equal(savedAudio.ext,'mp3');
  const created=await store.create({
    title:'伴奏作品',content:'远方\n月光',
    lite:{
      rhymeColor:{count:2,internal:true},
      memos:[{id:savedAudio.id,ext:'mp3',kind:'track',title:'Demo伴奏',durationMs:180000,createdAt:'2026-11-27T10:00:00.000Z',markers:[{timeSec:12.5,label:'主歌'},{timeSec:54,label:'副歌'}]}]
    }
  });
  assert.deepEqual(created.lite.rhymeColor,{count:2,internal:true});
  assert.equal(created.lite.memos[0].kind,'track');
  assert.equal(created.lite.memos[0].markers.length,2);
  const bundle=await store.exportBundle();
  const dest=await new LiteStore(mem()).init();
  const [imported]=await dest.import(bundle);
  assert.deepEqual(imported.lite,created.lite);
  assert.equal(await dest.audio(savedAudio.id,'mp3'),mp3B64);
});
