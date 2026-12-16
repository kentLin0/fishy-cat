import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const srcDist = path.join(repoRoot, 'dist-taptap');
const tapTapRoot = path.resolve(repoRoot, '..', 'fishy-cat-taptap');
const destDist = path.join(tapTapRoot, 'dist');

if (!fs.existsSync(path.join(srcDist, 'index.html'))) {
  console.error(`[export-taptap-dist] 失败：缺少构建产物 ${path.join(srcDist, 'index.html')}`);
  process.exit(1);
}

if (!fs.existsSync(tapTapRoot)) {
  console.log(`[export-taptap-dist] 未发现独立 TapTap 发布目录 (${tapTapRoot})，跳过镜像同步。`);
  process.exit(0);
}

fs.rmSync(destDist, { recursive: true, force: true });
fs.cpSync(srcDist, destDist, { recursive: true });

console.log(`[export-taptap-dist] 已镜像导出 TapTap 构建产物 -> ${destDist}（保留 materials/release/scripts 等发布物料）`);
