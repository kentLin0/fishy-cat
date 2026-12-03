import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const runBuild = args.includes('--build');
const targetArgIdx = args.indexOf('--target');
const targetFromArg = targetArgIdx >= 0 ? args[targetArgIdx + 1] : undefined;

function resolveCraftTargetDir() {
  if (targetFromArg) return path.resolve(targetFromArg);
  if (process.env.CRAFT_PROJECT_DIR) return path.resolve(process.env.CRAFT_PROJECT_DIR);

  const localCfgPath = path.join(repoRoot, '.craft-target.local.json');
  if (fs.existsSync(localCfgPath)) {
    const raw = JSON.parse(fs.readFileSync(localCfgPath, 'utf8'));
    if (typeof raw?.craftProjectDir === 'string' && raw.craftProjectDir.trim()) {
      return path.resolve(raw.craftProjectDir.trim());
    }
  }
  return path.join(os.homedir(), 'CraftGames', 'cat-going-out');
}

const craftDir = resolveCraftTargetDir();

// 安全护栏：确认目标确实是合法的 Craft 轻游壳工程，防止误写其他目录
if (
  !fs.existsSync(craftDir) ||
  !fs.existsSync(path.join(craftDir, 'game-runtime.json')) ||
  !fs.existsSync(path.join(craftDir, 'src', 'platform.ts'))
) {
  console.error(`[sync-craft] 目标目录不是有效的 Craft 轻游壳工程：${craftDir}`);
  console.error('可通过环境变量 CRAFT_PROJECT_DIR、--target <dir> 或 .craft-target.local.json 指定目录。');
  process.exit(1);
}

// 严格保护 Craft 壳自有目录/文件：永不覆盖、永不删除
const PROTECTED_SRC_PREFIXES = ['platform.ts', 'skill-modules/'];

function isProtectedSrcRel(relPosix) {
  return PROTECTED_SRC_PREFIXES.some(
    (prefix) => relPosix === prefix || (prefix.endsWith('/') && relPosix.startsWith(prefix)),
  );
}

// 收集预期写入 Craft 壳的全部文件映射（targetRelPosix -> sourceAbsPath）
const desiredFiles = new Map();

// 1. 根目录与基础数值配置（绝不触碰 Craft 壳的 package.json / vite.config.ts / game.controls.json 等）
desiredFiles.set('index.html', path.join(repoRoot, 'index.html'));
desiredFiles.set('configs/game.json', path.join(repoRoot, 'configs', 'game.json'));

// 2. 主仓 src/ 下全部共享代码与资源（排除 OpenGame 专用入口，交由 targets/craft 接管）
const SKIP_MAIN_SRC_REL = new Set([
  'platform-bridge/index.ts',
  'platform-bridge/opengame.ts',
  'platform-bridge/skin.css',
]);

function collectSharedSrc(absDir, relBase = '') {
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const abs = path.join(absDir, entry.name);
    const relPosix = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      collectSharedSrc(abs, relPosix);
    } else if (entry.isFile()) {
      if (SKIP_MAIN_SRC_REL.has(relPosix) || isProtectedSrcRel(relPosix)) continue;
      desiredFiles.set(`src/${relPosix}`, abs);
    }
  }
}

collectSharedSrc(path.join(repoRoot, 'src'));

// 3. 注入 targets/craft 专属薄适配层
desiredFiles.set('src/platform-bridge/craft.ts', path.join(repoRoot, 'targets', 'craft', 'craft.ts'));
desiredFiles.set('src/platform-bridge/index.ts', path.join(repoRoot, 'targets', 'craft', 'index.ts'));
desiredFiles.set('src/platform-bridge/skin.css', path.join(repoRoot, 'targets', 'craft', 'touch-skin.css'));

function filesEqual(pathA, pathB) {
  if (!fs.existsSync(pathB)) return false;
  const stA = fs.statSync(pathA);
  const stB = fs.statSync(pathB);
  if (stA.size !== stB.size) return false;
  return fs.readFileSync(pathA).equals(fs.readFileSync(pathB));
}

const written = [];
const removed = [];
let unchangedCount = 0;

// 对比并同步所有目标文件
for (const [relPosix, srcAbs] of desiredFiles) {
  const dstAbs = path.join(craftDir, ...relPosix.split('/'));
  if (filesEqual(srcAbs, dstAbs)) {
    unchangedCount++;
    continue;
  }
  written.push(relPosix);
  if (!checkOnly) {
    fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
    fs.copyFileSync(srcAbs, dstAbs);
  }
}

// 清理 Craft 壳 src/ 中已从主仓删除的旧业务文件（严格跳过受保护文件）
function pruneStaleSrc(absDir, relBase = '') {
  if (!fs.existsSync(absDir)) return;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const abs = path.join(absDir, entry.name);
    const relPosix = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (isProtectedSrcRel(relPosix) || isProtectedSrcRel(`${relPosix}/`)) {
      continue;
    }
    if (entry.isDirectory()) {
      pruneStaleSrc(abs, relPosix);
      if (!checkOnly && fs.existsSync(abs) && fs.readdirSync(abs).length === 0) {
        fs.rmdirSync(abs);
      }
    } else if (entry.isFile()) {
      const targetKey = `src/${relPosix}`;
      if (!desiredFiles.has(targetKey)) {
        removed.push(targetKey);
        if (!checkOnly) {
          fs.unlinkSync(abs);
        }
      }
    }
  }
}

pruneStaleSrc(path.join(craftDir, 'src'));

if (checkOnly) {
  if (written.length === 0 && removed.length === 0) {
    console.log(`[sync-craft] 校验通过：Craft 壳工程与主仓完全同步（共 ${unchangedCount} 个共享文件）。`);
    process.exit(0);
  }
  console.error(`[sync-craft] 检测到 Craft 壳工程与主仓存在差异：待更新 ${written.length} 个，待清理 ${removed.length} 个。`);
  for (const f of written) console.error('  [UPDATE]', f);
  for (const f of removed) console.error('  [DELETE]', f);
  process.exit(1);
}

console.log(
  `[sync-craft] 同步完成 -> ${craftDir}\n  更新 ${written.length} 个 | 删除旧文件 ${removed.length} 个 | 未变跳过 ${unchangedCount} 个（已完整保护 Craft 托管文件与平台 SDK）`,
);

if (runBuild) {
  console.log('[sync-craft] 正在 Craft 壳工程内执行构建与轻游运行时校验...');
  execSync('npm run build && npm run runtime:verify', {
    cwd: craftDir,
    stdio: 'inherit',
  });
  console.log('[sync-craft] Craft 壳构建与 runtime:verify 全部通过！');
}
