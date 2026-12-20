import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from './errors.mjs';
import { createFsDriver, sendRangedFile } from './fs-driver.mjs';
import { Lexicon } from './lexicon.mjs';
import { composeMultiRhymes } from './lexicon-core.mjs';
import { downloadDictionaries } from '../scripts/download-dictionaries.mjs';
import { analyzeLyrics } from './writing-analysis.mjs';
import { saveWritingData, saveResource } from './writing-data.mjs';
import { applyPersonalFeedback } from './feedback.mjs';
import { analyzeMixed, crossRhymes } from './cross-language.mjs';
import { ExpressionCore } from './expression-core.mjs';
import { LiteStore } from '../lite/web/workspace.mjs';
import { cilinIndex, checkCi, ciRhymes } from '../lite/web/ci-rules.mjs';
import { findFormAsync } from '../lite/web/ci-store.mjs';
import { audioMime, validAudioExt, validAudioId } from '../lite/web/audio-files.mjs';
import { validPictureId } from '../lite/web/pictures.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const PUBLIC_ALIASES = new Set(['style.css', 'tools.css', 'desktop.css', 'favicon.svg', 'cover.png', 'app.js', 'edition.js', 'runtime.js', 'studio-tools.js', 'cross-tools.js', 'pattern-tools.js', 'expression-tools.js']);
const SRC_ALLOW = new Set(['errors.mjs', 'music-utils.mjs', 'workspace-core.mjs', 'writing-data.mjs', 'identifiers.mjs', 'query-segments.mjs', 'mandarin-rhyme.mjs', 'lexicon-core.mjs', 'line-analysis.mjs', 'phonetics.mjs', 'rhyme-pattern.mjs', 'cross-phonetics.mjs']);
const MAX_BODY = 80 * 1024 * 1024;
const readJson = async filePath => JSON.parse(await readFile(filePath, 'utf8'));

export async function createApp({ dataDirectory = join(root, 'data'), classicalDirectory = join(dataDirectory, 'classical'), store: providedStore } = {}) {
  const store = providedStore || await new LiteStore(createFsDriver(dataDirectory)).init();
  const expressions = new ExpressionCore(path => readJson(join(classicalDirectory, path)));
  const lexicon = new Lexicon(join(dataDirectory, 'dictionaries'), {
    lite: true,
    personalEntries: () => store.state.resources?.words || [],
    extraEntries: language => language === 'zh' ? expressions.rhymeEntries() : []
  });
  let cilinPromise, update = { running: false, messages: [], error: null };
  const getCilin = () => cilinPromise || (cilinPromise = readJson(join(root, 'lite/data/cilin.json')).then(cilinIndex));
  const localExpanded = async url => ({ ok: true, json: () => readJson(join(root, 'lite/data', url.endsWith('.json') ? url.split('/').pop() : 'ci-forms-expanded.json')) });

  const server = http.createServer(async (req, res) => {
    const json = (payload, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(payload));
    };
    const sendFile = async (filePath, mime = MIME[extname(filePath)] || 'application/octet-stream', extra = {}) => {
      const bytes = await readFile(filePath);
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...extra });
      res.end(bytes);
    };
    try {
      const host = req.headers.host || '';
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) throw new AppError('仅允许本机访问。', 403);
      if (req.headers.origin && req.headers.origin !== `http://${host}`) throw new AppError('请求来源不匹配。', 403);
      const p = decodeURIComponent(new URL(req.url, `http://${host}`).pathname);
      if (p.includes('..') || p.includes('\\') || p.includes('\0')) throw new AppError('路径无效。', 403);
      let body = {};
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        if (req.headers['x-yuyun-client'] !== '1') throw new AppError('请从诗鹤滩工作台提交操作。', 403);
        if (!req.headers['content-type']?.startsWith('application/json')) throw new AppError('请求需要 JSON 格式。', 415);
        const chunks = []; let size = 0;
        for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw new AppError('请求内容过大。', 413); chunks.push(chunk); }
        try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { throw new AppError('JSON 格式不正确。'); }
      }
      if (req.method === 'GET' && p === '/api/bootstrap') return json({
        songs: store.state.songs.map(({ versions, content, notes, writingData, lite, ...song }) => ({ ...song, preview: content.slice(0, 60), ...(lite?.cover ? { lite: { cover: lite.cover } } : {}) })),
        favorites: store.state.favorites, feedback: store.state.feedback, recovered: !!store.recovered,
        dictionaries: await lexicon.status(), dataDirectory, projectDirectory: root, hasDeleted: !!store.state.liteTrash?.length
      });
      if (p === '/api/expressions/status' && req.method === 'GET') return json(await expressions.status());
      if (p === '/api/expressions/search' && req.method === 'POST') return json(await expressions.search(body, lexicon));
      if (p === '/api/expressions/poems' && req.method === 'POST') return json(await expressions.searchPoems(body));
      const exprRoute = p.match(/^\/api\/expressions\/(entry|poem)\/(\d+)$/);
      if (exprRoute && req.method === 'GET') return json(await expressions[exprRoute[1] === 'entry' ? 'detail' : 'poem'](Number(exprRoute[2])));
      if (req.method === 'POST' && p === '/api/songs') return json(await store.create(body), 201);
      const songRoute = p.match(/^\/api\/songs\/([0-9a-f-]{36})$/);
      if (songRoute && req.method === 'GET') return json(store.song(songRoute[1]));
      if (songRoute && req.method === 'PUT') return json(await store.save(songRoute[1], body));
      if (songRoute && req.method === 'DELETE') return json(await store.trash(songRoute[1]));
      if (p === '/api/trash' && req.method === 'GET') return json((store.state.liteTrash || []).map(({ song, deletedAt }) => ({ id: song.id, title: song.title, deletedAt })));
      if (p === '/api/trash' && req.method === 'DELETE') return json(await store.clearTrash());
      const trashRoute = p.match(/^\/api\/trash\/([0-9a-f-]{36})$/);
      if (trashRoute && req.method === 'POST') return json(await store.restoreTrash(trashRoute[1]));
      if (trashRoute && req.method === 'DELETE') return json(await store.deleteTrash(trashRoute[1]));
      const versionRoute = p.match(/^\/api\/songs\/([0-9a-f-]{36})\/versions$/);
      if (versionRoute && req.method === 'POST') return json(await store.snapshot(versionRoute[1], body.label));
      const restoreRoute = p.match(/^\/api\/songs\/([0-9a-f-]{36})\/restore$/);
      if (restoreRoute && req.method === 'POST') return json(await store.restore(restoreRoute[1], body.versionId, body.revision));
      const writingRoute = p.match(/^\/api\/songs\/([0-9a-f-]{36})\/writing-data$/);
      if (writingRoute && req.method === 'GET') { const s = store.song(writingRoute[1]); return json({ data: s.writingData || { repeatExceptions: [], lineSettings: {} }, revision: s.writingRevision || 0 }); }
      if (writingRoute && req.method === 'POST') return json(await saveWritingData(store, writingRoute[1], body));
      if (p === '/api/ci-favorites' && req.method === 'GET') return json(store.favoriteTunes());
      if (p === '/api/ci-favorites' && req.method === 'POST') return json(await store.toggleFavoriteTune(body?.name));
      if (p === '/api/ci-rhymes' && req.method === 'POST') return json(await ciRhymes(lexicon, await getCilin(), body));
      if (p === '/api/check-meter' && req.method === 'POST') {
        const form = await findFormAsync(body.meter?.form, body.meter?.version, localExpanded);
        if (!form) throw new AppError('未找到该版本的词谱。', 404);
        return json(await checkCi(form, body.meter, body.content, body.readings || [], await getCilin(), lexicon));
      }
      if (p === '/api/export' && req.method === 'GET') return json(store.exportBundle ? await store.exportBundle() : store.export());
      if (p === '/api/import' && req.method === 'POST') return json(await store.import(body));
      if (p === '/api/favorites' && req.method === 'POST') return json(await store.favorite(body));
      if (p === '/api/feedback' && req.method === 'POST') return json(await store.feedback(body));
      if (p === '/api/rhymes' && req.method === 'POST') return json(applyPersonalFeedback(await lexicon.search(body), store.state.feedback, body.personalFeedback !== false));
      if (p === '/api/rhymes/compose' && req.method === 'POST') return json(await composeMultiRhymes(lexicon, body));
      if (p === '/api/compare-rhymes' && req.method === 'POST') return json(await lexicon.compare(body));
      if (p === '/api/reading-options' && req.method === 'POST') return json(await lexicon.analyze(body.language, body.query, body.reading, body.readingChoices));
      if (p === '/api/analyze-mixed' && req.method === 'POST') return json(await analyzeMixed(lexicon, body.query, { ...body }));
      if (p === '/api/rhymes/cross' && req.method === 'POST') return json(applyPersonalFeedback(await crossRhymes(lexicon, body), store.state.feedback, body.personalFeedback !== false));
      if (p === '/api/analyze-lyrics' && req.method === 'POST') return json(await analyzeLyrics(lexicon, body));
      if (p === '/api/snippets/match-rhyme' && req.method === 'POST') {
        const snippets = Array.isArray(body.snippets) ? body.snippets : [];
        const last = t => String(t || '').split('\n').map(s => s.trim()).filter(Boolean).at(-1) || '';
        const analyzed = await analyzeLyrics(lexicon, { content: [String(body.target || '').trim(), ...snippets.map(s => last(s.text) || '？')].join('\n'), language: body.language || 'zh', count: 1, singingCross: true, joinJapanese: true });
        const group = analyzed.lines[0]?.group, matches = [];
        if (group && group !== '?') snippets.forEach((s, i) => {
          const row = analyzed.lines[i + 1]; if (!row || row.group !== group) return;
          const peer = analyzed.lines[0]?.groupMembers?.find(m => m.lineIndex === i + 1);
          matches.push({ id: s.id, group: row.tailGroup || '', tailText: row.end ? row.text.slice(row.end.start, row.end.end) : '', tailReading: row.tailReading || '', rhymeKind: row.rhymeKind || 'exact', relation: peer?.relation || (row.tailGroup ? '同辙 · ' + row.tailGroup : '同韵') });
        });
        return json({ matches, targetGroup: analyzed.lines[0]?.tailGroup || '', targetReading: analyzed.lines[0]?.tailReading || '' });
      }
      if (p === '/api/library' && req.method === 'GET') return json(structuredClone(store.state.resources));
      const resRoute = p.match(/^\/api\/library\/(words|snippets)(?:\/([0-9a-f-]{36}))?$/);
      if (resRoute && req.method === 'POST' && !resRoute[2]) { const item = await saveResource(store, resRoute[1], body); if (resRoute[1] === 'words') lexicon.invalidate(); return json(item, 201); }
      if (resRoute && req.method === 'DELETE' && resRoute[2]) { await store.mutate(d => { d.resources[resRoute[1]] = d.resources[resRoute[1]].filter(x => x.id !== resRoute[2]); }); if (resRoute[1] === 'words') lexicon.invalidate(); return json({ ok: true }); }
      if (p === '/api/pictures' && req.method === 'POST') return json({ id: await store.addPicture(body.encoded) }, 201);
      if (p.startsWith('/api/pictures/') && req.method === 'GET') return json('/pictures/' + validPictureId(p.slice('/api/pictures/'.length)));
      if (p === '/api/fonts' && req.method === 'GET') return json(store.fonts());
      if (p === '/api/fonts' && req.method === 'POST') return json(await store.addFont(body), 201);
      const fontApi = p.match(/^\/api\/fonts\/([a-f0-9]{64})$/);
      if (fontApi && req.method === 'GET') { const profile = store.font(fontApi[1]); return json({ url: '/user-fonts/' + profile.id + '.' + profile.extension }); }
      if (p === '/api/audio' && req.method === 'POST') return json(await store.addAudio(body.encoded, body.ext), 201);
      const audioApi = p.match(/^\/api\/audio\/([a-f0-9]{64})\.(m4a|webm|ogg|mp3|wav)$/);
      if (audioApi && req.method === 'GET') return json('/audio/' + validAudioId(audioApi[1]) + '.' + validAudioExt(audioApi[2]));
      if (p === '/api/dictionaries' && req.method === 'GET') return json({ sources: await lexicon.status(), update });
      if (p === '/api/dictionaries/update' && req.method === 'POST') {
        if (!update.running) {
          update = { running: true, messages: [], error: null };
          downloadDictionaries(join(dataDirectory, 'dictionaries'), m => { update.messages.push(m); update.messages = update.messages.slice(-10); }, true)
            .then(() => { lexicon.invalidate(); update.running = false; })
            .catch(e => { lexicon.invalidate(); update.running = false; update.error = '更新未全部完成：' + e.message; });
        }
        return json(update, 202);
      }
      if (req.method === 'GET' && p.startsWith('/pictures/')) return sendFile(join(dataDirectory, 'pictures', validPictureId(p.slice(10)) + '.jpg'), 'image/jpeg', { 'Cache-Control': 'private, max-age=31536000, immutable' });
      if (req.method === 'GET' && p.startsWith('/user-fonts/')) {
        const m = p.match(/^\/user-fonts\/([a-f0-9]{64})\.(ttf|otf)$/); if (!m) throw new AppError('字体引用无效。', 403);
        return sendFile(join(dataDirectory, 'fonts', `${m[1]}.${m[2]}`), m[2] === 'ttf' ? 'font/ttf' : 'font/otf', { 'Cache-Control': 'private, max-age=31536000, immutable' });
      }
      if (req.method === 'GET' && p.startsWith('/audio/')) {
        const m = p.match(/^\/audio\/([a-f0-9]{64})\.(m4a|webm|ogg|mp3|wav)$/); if (!m) throw new AppError('音频引用无效。', 403);
        return sendRangedFile(req, res, join(dataDirectory, 'audio', `${m[1]}.${m[2]}`), audioMime(m[2]));
      }
      if (req.method === 'GET' && p.startsWith('/classical/')) {
        await expressions.load(); const file = p.slice(11);
        const allowed = file === 'manifest.json' || file === 'licenses/NOTICE.txt' || Boolean(expressions.manifest.files && Object.hasOwn(expressions.manifest.files, file));
        if (!allowed) throw new AppError('资料文件不存在。', 404);
        return sendFile(join(classicalDirectory, file));
      }
      if (req.method === 'GET' && (p === '/' || p === '/index.html')) return sendFile(join(root, 'public/index.html'), MIME['.html'], { 'Content-Security-Policy': CSP, 'Referrer-Policy': 'no-referrer' });
      if (req.method === 'GET' && p === '/music-utils.mjs') return sendFile(join(root, 'src/music-utils.mjs'));
      if (req.method === 'GET' && PUBLIC_ALIASES.has(p.slice(1))) return sendFile(join(root, 'public', p.slice(1)));
      if (req.method === 'GET' && /^\/public\/[a-z0-9-]+\.(js|css|svg|png)$/i.test(p) && p !== '/public/ai-studio.js') return sendFile(join(root, p.slice(1)));
      if (req.method === 'GET' && /^\/lite\/web\/[a-z0-9-]+\.(js|mjs|css)$/i.test(p)) return sendFile(join(root, p.slice(1)));
      if (req.method === 'GET' && (p === '/lite/data/ci-core.mjs' || p === '/lite/data/ci-forms.mjs')) return sendFile(join(root, p.slice(1)));
      if (req.method === 'GET' && p.startsWith('/src/') && SRC_ALLOW.has(p.slice(5))) return sendFile(join(root, p.slice(1)));
      if (req.method === 'GET' && /^\/fonts\/[a-z0-9-]+\.woff2$/i.test(p)) return sendFile(join(root, 'lite/data/fonts', p.slice(7)), 'font/woff2', { 'Cache-Control': 'public, max-age=31536000, immutable' });
      if (req.method === 'GET' && /^\/metrical\/(cilin|ci-forms-expanded)\.json$/.test(p)) return sendFile(join(root, 'lite/data', p.slice(10)));
      if (req.method === 'GET' && /^\/licenses\/[a-z0-9-]+\.txt$/i.test(p)) {
        const name = p.slice(10, -4);
        const target = name === 'metrical' ? join(root, 'lite/data/METRICAL-NOTICE.txt') : ['zh', 'en', 'ja'].includes(name) ? join(dataDirectory, 'dictionaries', `${name}-license.txt`) : join(root, 'lite/data/fonts', `${name}.txt`);
        return sendFile(target, MIME['.txt']);
      }
      throw new AppError('找不到这个页面。', 404);
    } catch (error) {
      if (!res.headersSent) json({ error: error.status ? error.message : '操作失败，已有作品仍保留。请重试并查看服务窗口。' }, error.status || 500);
      if (!error.status) console.error(error);
    }
  });
  return { server, store, lexicon, expressions };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4321);
  const { server } = await createApp({ dataDirectory: process.env.YUYUN_DATA_DIR ? resolve(process.env.YUYUN_DATA_DIR) : join(root, 'data') });
  server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? `端口 ${port} 已占用。如果诗鹤滩已启动，请打开 http://127.0.0.1:${port}` : error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`诗鹤滩已启动\nLocal: http://127.0.0.1:${port}\n作品保存在 ${process.env.YUYUN_DATA_DIR || join(root, 'data')}\n按 Ctrl+C 关闭服务。`));
}
