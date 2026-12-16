import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
function getArgValue(flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : '';
}

const target = (getArgValue('--target') || 'opengame').trim().toLowerCase();
const defaultDirByTarget = {
  opengame: 'dist',
  '233': 'dist-233',
  taptap: 'dist-taptap',
};

if (!(target in defaultDirByTarget)) {
  console.error(`[verify-web-dist] 不支持的 --target="${target}"（可选 opengame / 233 / taptap）`);
  process.exit(1);
}

const dirArg = getArgValue('--dir') || defaultDirByTarget[target];
const distDir = path.resolve(repoRoot, dirArg);

const FORBIDDEN_BY_TARGET = {
  opengame: [
    'craft.qq.com',
    'qq-ai-game-sdk',
    'qqAiGameSdk',
    'runtime/lightgame',
    '233xyx.com',
    '233leyuan.com',
    'metah5ad_v1',
    'MetaH5Ad',
    '233DS',
    '__233_READY__',
    'taptap',
    'TapTap',
    'dirichlet',
    'Dirichlet',
    '__TAPTAP',
    'tap.cn',
  ],
  '233': [
    'craft.qq.com',
    'qq-ai-game-sdk',
    'qqAiGameSdk',
    'runtime/lightgame',
    '@opengamehq',
    '__OPENGAME_READY__',
    'opengame.io/schema/opengame.json',
    'taptap',
    'TapTap',
    'dirichlet',
    'Dirichlet',
    '__TAPTAP',
    'tap.cn',
  ],
  taptap: [
    'craft.qq.com',
    'qq-ai-game-sdk',
    'qqAiGameSdk',
    'runtime/lightgame',
    '@opengamehq',
    '__OPENGAME_READY__',
    'opengame.io/schema/opengame.json',
    '233xyx.com',
    '233leyuan.com',
    'metah5ad_v1',
    'MetaH5Ad',
    '233DS',
    '__233_READY__',
  ],
};

const REQUIRED_233_HTML_URLS = [
  'https://wstatic-01-ali.233leyuan.com/common/skills/233-ds/sdk.js',
  'https://cdn.233xyx.com/h5ad/metah5ad_v1.min.js',
];

// 与 233 官方 CLI（233.ps1 Test-BundleZip $AllowedExt）保持严格一致的打包后缀白名单
const ALLOWED_233_EXTS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.svg',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.mp3',
  '.ogg',
  '.wav',
  '.m4a',
  '.mp4',
  '.webm',
  '.gif',
  '.bin',
  '.txt',
  '.md',
  '.xml',
  '.atlas',
  '.fnt',
]);

const TEXT_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt']);
const indexHtmlPath = path.join(distDir, 'index.html');

if (!fs.existsSync(indexHtmlPath)) {
  console.error(`[verify-web-dist] 失败：缺少 ${indexHtmlPath}`);
  process.exit(1);
}

let totalBytes = 0;
let fileCount = 0;
const issues = [];
const forbiddenPatterns = FORBIDDEN_BY_TARGET[target];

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
    if (target === '233' && /[\u4e00-\u9fa5]/.test(rel)) {
      issues.push(`233 包体禁止中文路径或文件名: ${rel}`);
    }
    if (entry.isDirectory()) {
      scan(abs);
      continue;
    }
    if (entry.name.endsWith('.map') || entry.name.startsWith('.env')) {
      issues.push(`禁止打包 sourcemap 或环境文件: ${rel}`);
    }
    fileCount++;
    totalBytes += lst.size;
    const ext = path.extname(entry.name).toLowerCase();
    if (target === '233' && !ALLOWED_233_EXTS.has(ext)) {
      issues.push(`233 包体包含官方白名单外的文件扩展名 "${ext || '(无扩展名)'}": ${rel}`);
    }
    if (TEXT_EXTS.has(ext)) {
      const content = fs.readFileSync(abs, 'utf8');
      for (const token of forbiddenPatterns) {
        if (content.includes(token)) {
          issues.push(`产物 ${rel} 包含跨平台禁用标识 "${token}"`);
        }
      }
    }
  }
}

scan(distDir);

if (target === '233') {
  const html = fs.readFileSync(indexHtmlPath, 'utf8');
  const firstModuleIdx = html.search(/<script\s[^>]*type=["']module["'][^>]*>/i);
  if (firstModuleIdx < 0) {
    issues.push('233 入口 index.html 缺少 type="module" 入口脚本标签');
  }
  for (const requiredUrl of REQUIRED_233_HTML_URLS) {
    const sdkIdx = html.indexOf(requiredUrl);
    if (sdkIdx < 0) {
      issues.push(`233 入口 index.html 缺少官方线上 SDK 脚本标签: ${requiredUrl}`);
    } else if (firstModuleIdx >= 0 && sdkIdx > firstModuleIdx) {
      issues.push(`233 入口 index.html 中的 SDK 脚本必须位于首个 module 脚本之前: ${requiredUrl}`);
    }
  }
}

const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
if (issues.length > 0) {
  console.error(`[verify-web-dist:${target}] 产物体检未通过：`);
  for (const item of issues) console.error('  -', item);
  process.exit(1);
}

console.log(
  `[verify-web-dist:${target}] 通过：${fileCount} 个文件，总计 ${totalMb} MB，零跨端残留、无禁止文件与符号链接。`,
);
if (target === 'opengame' && totalBytes > 50 * 1024 * 1024) {
  console.warn('[verify-web-dist] 提示：dist 总大小超过 50 MB，建议留意 OpenGame 首帧下载建议上限。');
}
