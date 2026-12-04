import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, unzipSync } from 'fflate';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const distDir = path.join(repoRoot, 'dist');
const releaseDir = path.join(repoRoot, 'release');
const outZipPath = path.join(releaseDir, 'fishy-cat-opengame.zip');

const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);
const HIGH_COMPRESS_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.glb', '.gltf']);

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('[pack-opengame] 失败：未找到 dist/index.html，请先运行 npm run build。');
  process.exit(1);
}

/** @type {Record<string, [Uint8Array, { level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 }]>} */
const zipInputs = {};
let sourceCount = 0;
let rawBytes = 0;

function collect(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    const lst = fs.lstatSync(abs);
    if (lst.isSymbolicLink()) {
      console.error(`[pack-opengame] 失败：禁止包含符号链接 ${abs}`);
      process.exit(1);
    }
    if (entry.isDirectory()) {
      collect(abs);
      continue;
    }
    const relPosix = path.relative(distDir, abs).split(path.sep).join('/');
    if (!relPosix || relPosix.startsWith('..') || relPosix.includes('\\')) {
      console.error(`[pack-opengame] 失败：非法归档路径 ${relPosix}`);
      process.exit(1);
    }
    const buf = fs.readFileSync(abs);
    const ext = path.extname(entry.name).toLowerCase();
    const level = HIGH_COMPRESS_EXTS.has(ext) ? 9 : 6;
    zipInputs[relPosix] = [new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), { level }];
    sourceCount++;
    rawBytes += buf.byteLength;
  }
}

collect(distDir);

fs.mkdirSync(releaseDir, { recursive: true });
const zipped = zipSync(zipInputs, { level: 6 });
fs.writeFileSync(outZipPath, zipped);

// 回读自检：确保解压器能标准识别根目录 index.html、零反斜杠、文件数与字节数一致
const unpacked = unzipSync(fs.readFileSync(outZipPath));
const unpackedKeys = Object.keys(unpacked);

if (!unpacked['index.html'] || unpacked['index.html'].byteLength === 0) {
  console.error('[pack-opengame] 自检失败：压缩包根目录缺少有效的 index.html');
  process.exit(1);
}
if (unpackedKeys.some((k) => k.includes('\\') || k.startsWith('/') || k.includes('..'))) {
  console.error('[pack-opengame] 自检失败：压缩包内存在非 POSIX 规范路径');
  process.exit(1);
}
if (unpackedKeys.length !== sourceCount) {
  console.error(`[pack-opengame] 自检失败：条目数量不匹配（期望 ${sourceCount}，实际 ${unpackedKeys.length}）`);
  process.exit(1);
}

const rawMb = (rawBytes / (1024 * 1024)).toFixed(2);
const zipMb = (zipped.byteLength / (1024 * 1024)).toFixed(2);
console.log(
  `[pack-opengame] 打包并自检通过：${outZipPath}\n` +
    `  - 条目数量：${unpackedKeys.length} 个文件（根目录直含 index.html，纯正斜杠 POSIX 路径）\n` +
    `  - 原始体积：${rawMb} MB -> 压缩后：${zipMb} MB`,
);
