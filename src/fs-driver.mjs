import { mkdir, readFile, writeFile, rename, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AppError } from './errors.mjs';

const HASH_ID = /^[a-f0-9]{64}$/;
const AUDIO_EXT = /^(m4a|webm|ogg|mp3|wav)$/;
const FONT_EXT = /^(ttf|otf)$/;

function safeId(id, label = '文件引用无效。') {
  if (typeof id !== 'string' || !HASH_ID.test(id)) throw new AppError(label, 400);
  return id;
}

export function createFsDriver(dataDirectory, io = {}) {
  const ops = { writeFile, rename, ...io };
  const workspaceFile = join(dataDirectory, 'workspace.json');
  const backupFile = workspaceFile + '.bak';

  const driver = {
    recovered: false,
    async read() {
      await mkdir(dataDirectory, { recursive: true });
      driver.recovered = false;
      try {
        return JSON.parse(await readFile(workspaceFile, 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        try {
          const recovered = JSON.parse(await readFile(backupFile, 'utf8'));
          driver.recovered = true;
          return recovered;
        } catch {
          throw new Error('作品文件损坏且备份无法读取，请保留 data 目录进行恢复。');
        }
      }
    },
    async write(draft) {
      await mkdir(dataDirectory, { recursive: true });
      let previous = null;
      try { previous = await readFile(workspaceFile, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const tmp = workspaceFile + '.' + randomUUID() + '.tmp';
      await ops.writeFile(tmp, JSON.stringify(draft, null, 2), { encoding: 'utf8', flush: true });
      if (previous !== null) {
        await ops.writeFile(backupFile + '.tmp', previous, { encoding: 'utf8', flush: true });
        await ops.rename(backupFile + '.tmp', backupFile);
      }
      await ops.rename(tmp, workspaceFile);
    },
    async readPicture(id) {
      try { return (await readFile(join(dataDirectory, 'pictures', safeId(id, '配图引用无效。') + '.jpg'))).toString('base64'); }
      catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
    },
    async writePicture(id, encoded) {
      const dir = join(dataDirectory, 'pictures');
      await mkdir(dir, { recursive: true });
      const target = join(dir, safeId(id, '配图引用无效。') + '.jpg');
      const tmp = target + '.' + randomUUID() + '.tmp';
      await ops.writeFile(tmp, Buffer.from(encoded, 'base64'));
      await ops.rename(tmp, target);
    },
    async readFont(profile) {
      if (!FONT_EXT.test(profile?.extension || '')) throw new AppError('字体格式无效。', 400);
      try { return (await readFile(join(dataDirectory, 'fonts', safeId(profile.id, '字体引用无效。') + '.' + profile.extension))).toString('base64'); }
      catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
    },
    async writeFont(profile, encoded) {
      if (!FONT_EXT.test(profile?.extension || '')) throw new AppError('字体格式无效。', 400);
      const dir = join(dataDirectory, 'fonts');
      await mkdir(dir, { recursive: true });
      const target = join(dir, safeId(profile.id, '字体引用无效。') + '.' + profile.extension);
      const tmp = target + '.' + randomUUID() + '.tmp';
      await ops.writeFile(tmp, Buffer.from(encoded, 'base64'));
      await ops.rename(tmp, target);
    },
    async readAudio(id, ext) {
      if (!AUDIO_EXT.test(ext || '')) throw new AppError('音频格式无效。', 400);
      try { return (await readFile(join(dataDirectory, 'audio', safeId(id, '音频引用无效。') + '.' + ext))).toString('base64'); }
      catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
    },
    async writeAudio(id, ext, encoded) {
      if (!AUDIO_EXT.test(ext || '')) throw new AppError('音频格式无效。', 400);
      const dir = join(dataDirectory, 'audio');
      await mkdir(dir, { recursive: true });
      const target = join(dir, safeId(id, '音频引用无效。') + '.' + ext);
      const tmp = target + '.' + randomUUID() + '.tmp';
      await ops.writeFile(tmp, Buffer.from(encoded, 'base64'));
      await ops.rename(tmp, target);
    }
  };
  return driver;
}

export async function sendRangedFile(req, res, filePath, mime) {
  let info;
  try { info = await stat(filePath); } catch { res.writeHead(404).end('Not Found'); return; }
  const total = info.size;
  if (!info.isFile() || total <= 0) { res.writeHead(404).end('Not Found'); return; }
  const headers = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff'
  };
  const range = req.headers.range;
  if (!range || !range.trim().toLowerCase().startsWith('bytes=')) {
    res.writeHead(200, { ...headers, 'Content-Length': String(total) });
    createReadStream(filePath).pipe(res);
    return;
  }
  const spec = range.trim().slice(6).split(',')[0].trim();
  const dash = spec.indexOf('-');
  let start = -1, end = -1, valid = dash >= 0;
  if (valid) {
    const startPart = spec.slice(0, dash).trim(), endPart = spec.slice(dash + 1).trim();
    if (!startPart) {
      const suffix = Number(endPart);
      if (!endPart || !Number.isInteger(suffix) || suffix <= 0) valid = false;
      else { start = Math.max(0, total - suffix); end = total - 1; }
    } else {
      start = Number(startPart);
      end = endPart ? Number(endPart) : total - 1;
      if (!Number.isInteger(start) || !Number.isInteger(end)) valid = false;
    }
  }
  if (!valid || start < 0 || start >= total || end < start) {
    res.writeHead(416, { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes */${total}` });
    res.end();
    return;
  }
  if (end >= total) end = total - 1;
  res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': String(end - start + 1) });
  createReadStream(filePath, { start, end }).pipe(res);
}
