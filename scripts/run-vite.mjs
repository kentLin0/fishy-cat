import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const mode = process.argv[2] || 'build';
const target = (process.argv[3] || 'opengame').trim().toLowerCase();

if (!['dev', 'build', 'preview'].includes(mode)) {
  console.error(`[run-vite] 不支持的命令模式：${mode}（预期 dev / build / preview）`);
  process.exit(1);
}
if (!['opengame', '233', 'taptap'].includes(target)) {
  console.error(`[run-vite] 不支持的目标渠道：${target}（预期 opengame / 233 / taptap）`);
  process.exit(1);
}

const viteBin = path.join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js');
if (!fs.existsSync(viteBin)) {
  console.error(`[run-vite] 未找到 Vite 入口：${viteBin}`);
  process.exit(1);
}

const viteArgs = mode === 'dev' ? [viteBin] : [viteBin, mode];
const res = spawnSync(process.execPath, viteArgs, {
  cwd: repoRoot,
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_PLATFORM: target,
  },
});

process.exit(res.status ?? 1);
