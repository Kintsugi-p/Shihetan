import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {changeTextFormat} from '../lite/web/text-format.mjs';
import {normalizeLiteSong,remapLiteSong} from '../lite/web/song-data.mjs';
import {readEditable} from '../lite/web/lyric-surface.mjs';
import {fontDigest} from '../lite/web/font-files.mjs';
import {LiteStore} from '../lite/web/workspace.mjs';

function memoryWorkspace() {
  let saved;
  const fonts=new Map();
  return {
    read:async()=>structuredClone(saved),
    write:async value=>{saved=structuredClone(value);},
    readFont:async profile=>fonts.get(profile.id),
    writeFont:async(profile,encoded)=>{fonts.set(profile.id,encoded);}
  };
}

test('formatting changes selected characters and paragraph styles at their original offsets',()=>{
  const source='潮到𰻝岸\n落在月光';
  const first=normalizeLiteSong(changeTextFormat({},source,2,5,{size:34,ink:'#BB4033',align:'center'}),source);
  assert.deepEqual(first,{formats:[{start:2,end:5,size:34,ink:'#bb4033'}],paragraphs:[{at:0,align:'center'}]});
  const patch=normalizeLiteSong(changeTextFormat(first,source,4,5,{font:'wenkai'}),source);
  assert.deepEqual(patch.formats,[
    {start:2,end:4,size:34,ink:'#bb4033'},
    {start:4,end:5,size:34,ink:'#bb4033',font:'wenkai'}
  ]);
  const edited='潮已到𰻝岸\n落在月光';
  assert.deepEqual(remapLiteSong(patch,source,edited,{start:1,end:1}).formats,[
    {start:3,end:5,size:34,ink:'#bb4033'},
    {start:5,end:6,size:34,ink:'#bb4033',font:'wenkai'}
  ]);
  const clear=normalizeLiteSong(changeTextFormat(patch,source,4,5,{size:undefined,ink:undefined,font:undefined}),source);
  assert.equal(clear.formats.length,1);
  assert.equal(clear.formats[0].end,4);
});

test('editable DOM round trips blank lines, UTF-16 selections and annotations without copying circle labels',()=>{
  const {document}=parseHTML('<div id="edit"><div>山<span data-mark="●">𠮷</span></div><div><br></div><div>海<span>光</span></div></div>');
  const root=document.getElementById('edit');
  const documentText=readEditable(root);
  assert.equal(documentText.text,'山𠮷\n\n海光');
  for(const offset of [0,1,3,4,5,6,7]){
    const [node,within]=documentText.point(offset);
    assert.equal(documentText.offset(node,within),offset);
  }
});

test('new font files, title size, selection styles and snapshots survive an independent backup restore',async()=>{
  const bytes=await readFile(new URL('../lite/data/fonts/SourceHanSansCN-Regular.otf',import.meta.url));
  const font={id:await fontDigest(bytes),extension:'otf',name:'自用字体',encoded:bytes.toString('base64')};
  const source=await new LiteStore(memoryWorkspace()).init();
  const {encoded,...profile}=font;
  assert.deepEqual(await source.addFont(font),profile);
  const song=await source.create({title:'排版',notes:'留下便签',content:'第一首\n第二首',
    lite:{paper:{titleSize:44},showTones:true,formats:[{start:0,end:3,font:'font-'+font.id,size:32}],paragraphs:[{at:4,align:'right',spacing:2.2}]}});
  await source.snapshot(song.id,'排版样本');
  const payload=await source.exportBundle();
  const driver=memoryWorkspace(),destination=await new LiteStore(driver).init();
  const damaged={...payload,liteFonts:[{...font,id:'0'.repeat(64)}]};
  await assert.rejects(destination.import(damaged),/字体文件校验/);
  assert.deepEqual(destination.fonts(),[]);
  assert.equal(destination.state.songs.length,0);
  const [restored]=await destination.import(payload);
  assert.deepEqual(restored.lite,song.lite);
  assert.deepEqual(restored.versions[0].lite,song.lite);
  assert.deepEqual(destination.fonts(),[profile]);
  assert.equal(await driver.readFont(profile),encoded);
});

test('deleting the last work keeps its identity, verse styles and history recoverable after restart',async()=>{
  const driver=memoryWorkspace(),library=await new LiteStore(driver).init();
  const song=await library.create({content:'灯火照着归舟',lite:{formats:[{start:0,end:2,font:'fangsong'}]}});
  await library.snapshot(song.id,'初稿');
  const saved=library.song(song.id);
  await library.trash(song.id);
  assert.equal(library.state.songs.length,0);
  const restarted=await new LiteStore(driver).init();
  assert.equal(restarted.state.liteTrash[0].song.id,song.id);
  assert.deepEqual(await restarted.restoreTrash(song.id),saved);
  await assert.rejects(restarted.restoreTrash(song.id),/已恢复/);
});
