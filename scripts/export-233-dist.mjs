import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const srcDist = path.join(repoRoot, 'dist-233');
const publishRoot = path.resolve(repoRoot, '..', '233game');
const destDist = path.join(publishRoot, 'dist');

if (!fs.existsSync(path.join(srcDist, 'index.html'))) {
  console.error(`[export-233-dist] 失败：缺少构建产物 ${path.join(srcDist, 'index.html')}`);
  process.exit(1);
}

if (!fs.existsSync(path.join(publishRoot, '.233-agent'))) {
  console.error(`[export-233-dist] 失败：目标目录不是有效的 233 发布目录（缺少 .233-agent）：${publishRoot}`);
  process.exit(1);
}

fs.rmSync(destDist, { recursive: true, force: true });
fs.cpSync(srcDist, destDist, { recursive: true });

console.log(`[export-233-dist] 已镜像导出 233 构建产物 -> ${destDist}（完整保留 .233-agent 与 publish.json）`);
