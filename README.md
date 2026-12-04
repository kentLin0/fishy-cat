# 哈基米偷鱼吃（Fishy Hajimi）

3D 街巷偷鱼跑酷游戏（Three.js + TypeScript + Vite）。

本仓库采用**「单源主仓 + 平台解耦适配层 + Craft 薄发布壳」**架构：所有玩法、关卡、3D 模型、音频、UI 与国际化迭代只在本仓库内进行，即可一键输出 **OpenGame / 独立 Web 版** 与 **Craft 轻游版** 两套产物。

## 目录结构

```text
fishy-cat/
├── index.html                  # 共享入口 HTML（含内联小橘猫追鱼 Loading）
├── configs/game.json           # 共享游戏基础数值配置
├── src/                        # 唯一游戏业务源码与全部资产（双端共用）
│   ├── platform-bridge/        # 平台抽象边界（默认导出 OpenGame / Web 适配器）
│   │   ├── contracts.ts        # 平台无关契约（预览生命周期 / 云存档 / 排行榜）
│   │   ├── opengame.ts         # OpenGame / 独立 Web 实现（零外链、派发 og:ready）
│   │   ├── skin.css            # 独立 Web 皮肤（纯 CSS 兜底，零外部图片 URL）
│   │   └── index.ts            # 默认桥接入口
│   ├── assets/                 # 3D 模型、音频、黏土 UI 分片、结局视频
│   └── ...                     # 游戏主循环、3D 渲染、UI、10 关配置
├── targets/craft/              # Craft 轻游专属薄适配层（不含私有 SDK 源码）
│   ├── craft.ts                # 桥接 Craft 壳内的 runtime/lightgame 与平台服务
│   ├── index.ts                # 同步到 Craft 壳后替换 src/platform-bridge/index.ts
│   └── touch-skin.css          # Craft 版虚拟摇杆皮肤变量
└── scripts/
    ├── verify-web-dist.mjs     # OpenGame 产物体检（断言零 QQ/Craft 平台残留）
    ├── pack-opengame-zip.mjs   # 产出根目录直含 index.html 的 OpenGame 标准 zip 包
    └── sync-craft.mjs          # 增量镜像同步共享代码到 Craft 壳（严格保护托管文件）
```

## 日常迭代与双端发布命令

```bash
# 1. 本地开发（OpenGame / 独立 Web 模式）
npm run dev

# 2. 打包 OpenGame / 独立 Web 静态包（含零残留安检）
npm run build

# 3. 通过官方 OpenGame CLI 本地安检与上传私有预览
opengame check . --build
opengame deploy . --wait

# 4. 离线生成根目录直含 index.html 的标准 zip 压缩包（输出至 release/fishy-cat-opengame.zip）
npm run pack:opengame

# 3. 仅同步最新改动到本机 Craft 轻游壳工程
npm run sync:craft

# 4. 同步到 Craft 壳并执行 Craft 完整构建与 runtime:verify
npm run build:craft

# 5. 一键产出并校验双端（OpenGame + Craft）成品
npm run build:all
```

> 默认自动定位本机 `~/CraftGames/cat-going-out` 作为 Craft 发布壳；如需自定义目录，可设置环境变量 `CRAFT_PROJECT_DIR` 或在根目录创建 `.craft-target.local.json`（已被 `.gitignore` 忽略）：
> ```json
> { "craftProjectDir": "/path/to/CraftGames/cat-going-out" }
> ```
