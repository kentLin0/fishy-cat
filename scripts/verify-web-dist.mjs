import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const distDir = path.join(repoRoot, 'dist');

const FORBIDDEN_PATTERNS = [
  'craft.qq.com',
  'qq-ai-game-sdk',
  'qqAiGameSdk',
  'runtime/lightgame',
];

const TEXT_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt']);

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('[verify-web-dist] 失败：缺少 dist/index.html');
  process.exit(1);
}

let totalBytes = 0;
let fileCount = 0;
const issues = [];

function scan(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = path.relative(distDir, abs).replace(/\\/g, '/');
    const lst = fs.lstatSync(abs);
    if (lst.isSymbolicLink()) {
      issues.push(`禁止符号链接: ${rel}`);
      continue;
    }
    if (rel.includes('..')) {
      issues.push(`非法相对路径: ${rel}`);
      continue;
    }
    if (entry.isDirectory()) {
      scan(abs);
      continue;
    }
    fileCount++;
    totalBytes += lst.size;
    const ext = path.extname(entry.name).toLowerCase();
    if (TEXT_EXTS.has(ext)) {
      const content = fs.readFileSync(abs, 'utf8');
      for (const token of FORBIDDEN_PATTERNS) {
        if (content.includes(token)) {
          issues.push(`产物 ${rel} 包含受限平台标识 "${token}"`);
        }
      }
    }
  }
}

scan(distDir);

const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
if (issues.length > 0) {
  console.error('[verify-web-dist] OpenGame / 独立 Web 产物体检未通过：');
  for (const item of issues) console.error('  -', item);
  process.exit(1);
}

console.log(`[verify-web-dist] 通过：${fileCount} 个文件，总计 ${totalMb} MB，零 QQ/Craft 平台残留，无符号链接。`);
if (totalBytes > 50 * 1024 * 1024) {
  console.warn('[verify-web-dist] 提示：dist 总大小超过 50 MB，建议留意 OpenGame 首帧下载建议上限。');
}
