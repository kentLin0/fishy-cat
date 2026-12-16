import * as THREE from 'three';

export interface ProceduralTextureSet {
  yardGrass: THREE.CanvasTexture;
  streetSurfaceAtlas: THREE.CanvasTexture;
  whiteWall: THREE.CanvasTexture;
  roofTileGray: THREE.CanvasTexture;
  awningAtlas: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  boostTrail: THREE.CanvasTexture;
  foliagePainterly: THREE.CanvasTexture;
  warmGlowHalo: THREE.CanvasTexture;
  dispose(): void;
}

/**
 * 创建绘制画布：绘制代码统一按 size×height 的逻辑坐标书写，scale 倍放大实际像素（高清贴图），
 * 避免高分辨率渲染下贴图被放大后发糊。
 */
function makeCanvas(size = 256, scale = 1, height = size): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  clamp = false,
  anisotropy = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (!clamp) {
    tex.repeat.set(repeatX, repeatY);
  }
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  // 各向异性过滤：俯视斜看的路面、草地、屋顶在远处保持清晰，不被 mipmap 糊掉
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 暖奶油粘土绘本微缩风程序贴图：
 * 暖沙土车辙小路、带点状彩花的日光绿草地、柔焦灰泥白墙与柔和接地阴影。
 */
export interface ProceduralTextureOptions {
  /** 渲染器支持的最大各向异性过滤级别 */
  anisotropy?: number;
}

export function createProceduralTextures(options: ProceduralTextureOptions = {}): ProceduralTextureSet {
  const aniso = Math.min(4, Math.max(1, options.anisotropy ?? 1));
  // 1. 暖沙土乡街小路（512px 多尺度柔沙石粒与温和车辙，直接与 608×512 地表槽位 1:1 匹配以消减首屏 75% 光栅开销）
  const [roadC, roadCtx] = makeCanvas(512, 1);
  const roadGrad = roadCtx.createLinearGradient(0, 0, 512, 0);
  roadGrad.addColorStop(0, '#d7c292');
  roadGrad.addColorStop(0.11, '#e5d1a3');
  roadGrad.addColorStop(0.5, '#ebd9ae');
  roadGrad.addColorStop(0.89, '#e5d1a3');
  roadGrad.addColorStop(1, '#d7c292');
  roadCtx.fillStyle = roadGrad;
  roadCtx.fillRect(0, 0, 512, 512);

  // 两条温和渐隐浅沙土车辙带
  const rutGradL = roadCtx.createLinearGradient(110, 0, 186, 0);
  rutGradL.addColorStop(0, 'rgba(202, 174, 124, 0)');
  rutGradL.addColorStop(0.5, 'rgba(202, 174, 124, 0.28)');
  rutGradL.addColorStop(1, 'rgba(202, 174, 124, 0)');
  roadCtx.fillStyle = rutGradL;
  roadCtx.fillRect(110, 0, 76, 512);
  const rutGradR = roadCtx.createLinearGradient(326, 0, 402, 0);
  rutGradR.addColorStop(0, 'rgba(202, 174, 124, 0)');
  rutGradR.addColorStop(0.5, 'rgba(202, 174, 124, 0.28)');
  rutGradR.addColorStop(1, 'rgba(202, 174, 124, 0)');
  roadCtx.fillStyle = rutGradR;
  roadCtx.fillRect(326, 0, 76, 512);

  // 非线性随机散布暖石微斑，避免等距格子视觉
  const hash01 = (n: number): number => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  };
  for (let i = 0; i < 190; i++) {
    const x = hash01(i * 3 + 1) * 512;
    const y = hash01(i * 3 + 2) * 512;
    const rx = 4 + hash01(i * 5 + 3) * 14;
    const ry = 3 + hash01(i * 5 + 4) * 9;
    const ang = hash01(i * 7 + 5) * Math.PI;
    roadCtx.fillStyle = i % 3 === 0 ? 'rgba(182, 152, 104, 0.14)' : 'rgba(255, 250, 236, 0.19)';
    roadCtx.beginPath();
    roadCtx.ellipse(x, y, rx, ry, ang, 0, Math.PI * 2);
    roadCtx.fill();
  }
  // 温和湿润青石微暗晕斑（打破纯沙地长条感，强化地面质感层次）
  for (let i = 0; i < 14; i++) {
    const px = 44 + hash01(i * 9 + 41) * 424;
    const py = hash01(i * 9 + 42) * 512;
    const rx = 24 + hash01(i * 9 + 43) * 32;
    const ry = 16 + hash01(i * 9 + 44) * 26;
    const grad = roadCtx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
    grad.addColorStop(0, 'rgba(176, 154, 118, 0.14)');
    grad.addColorStop(0.6, 'rgba(192, 170, 134, 0.08)');
    grad.addColorStop(1, 'rgba(192, 170, 134, 0)');
    roadCtx.fillStyle = grad;
    roadCtx.beginPath();
    roadCtx.ellipse(px, py, rx, ry, hash01(i * 9 + 45) * Math.PI, 0, Math.PI * 2);
    roadCtx.fill();
  }
  // 中心温和踏步石纹（大小与明度微变化）
  for (let i = 0; i < 6; i++) {
    const y = 26 + i * 84 + (hash01(i * 11) - 0.5) * 12;
    const h = 28 + hash01(i * 13) * 14;
    const w = 14 + hash01(i * 17) * 5;
    roadCtx.fillStyle = `rgba(255, 251, 240, ${(0.28 + hash01(i * 19) * 0.14).toFixed(2)})`;
    roadCtx.beginPath();
    roadCtx.roundRect(256 - w * 0.5, y, w, h, 7);
    roadCtx.fill();
  }
  // 1b. 中心沙路仅作离屏画布，最终横向合入 streetSurfaceAtlas

  // 2. 商贩侧暖米石砖人行道（直接烘焙立体斜角高光与砖缝阴影，2× 分辨率对齐 512px 地表图集）
  const [walkC, walkCtx] = makeCanvas(256, 2);
  walkCtx.fillStyle = '#d9ccb0';
  walkCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 4; r++) {
    const shift = (r % 2) * 32;
    for (let c = -1; c <= 4; c++) {
      const bx = c * 64 + shift + 3;
      const by = r * 64 + 3;
      const shade = ((r * 11 + c * 7) % 3) * 4 - 4;
      // 右下砖缝暗影与外边缘槽深
      walkCtx.fillStyle = 'rgba(116, 98, 72, 0.24)';
      walkCtx.beginPath();
      walkCtx.roundRect(bx + 1.5, by + 1.5, 58, 58, 8);
      walkCtx.fill();
      // 左上斜面暖白高光
      walkCtx.fillStyle = 'rgba(255, 252, 245, 0.45)';
      walkCtx.beginPath();
      walkCtx.roundRect(bx - 1, by - 1, 58, 58, 8);
      walkCtx.fill();
      // 主砖面
      walkCtx.fillStyle = `rgb(${241 + shade}, ${231 + shade}, ${205 + shade})`;
      walkCtx.beginPath();
      walkCtx.roundRect(bx, by, 57, 57, 8);
      walkCtx.fill();
      // 砖面内部柔和顶部高光带
      walkCtx.fillStyle = 'rgba(255, 253, 248, 0.22)';
      walkCtx.beginPath();
      walkCtx.roundRect(bx + 4, by + 3, 48, 12, 4);
      walkCtx.fill();
    }
  }
  // 叠加跨砖大尺度冷暖柔光漫射云斑，打破平视透视下的周期网格重复感
  for (let m = 0; m < 7; m++) {
    const mx = hash01(m * 47 + 13) * 256;
    const my = hash01(m * 73 + 29) * 256;
    const mr = 58 + hash01(m * 91 + 7) * 54;
    const warmTint = m % 2 === 0 ? 'rgba(255, 246, 224, 0.038)' : 'rgba(182, 162, 134, 0.036)';
    for (const ox of [-256, 0, 256]) {
      for (const oy of [-256, 0, 256]) {
        const px = mx + ox;
        const py = my + oy;
        if (px + mr < 0 || px - mr > 256 || py + mr < 0 || py - mr > 256) continue;
        const mg = walkCtx.createRadialGradient(px, py, mr * 0.1, px, py, mr);
        mg.addColorStop(0, warmTint);
        mg.addColorStop(1, 'rgba(0,0,0,0)');
        walkCtx.fillStyle = mg;
        walkCtx.beginPath();
        walkCtx.arc(px, py, mr, 0, Math.PI * 2);
        walkCtx.fill();
      }
    }
  }
  // 2b. 米砖人行道仅作离屏画布，最终横向合入 streetSurfaceAtlas

  // 3. 日光草地与柔和有机笔触花丛（512px 无倍增冗余绘制，加快首屏光栅就绪）
  const [grassC, grassCtx] = makeCanvas(512, 1);
  grassCtx.fillStyle = '#8cb44a';
  grassCtx.fillRect(0, 0, 512, 512);
  const drawTiledDisc = (x: number, y: number, r: number, col: string): void => {
    grassCtx.fillStyle = col;
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        const px = x + ox;
        const py = y + oy;
        if (px + r < 0 || px - r > 512 || py + r < 0 || py - r > 512) continue;
        grassCtx.beginPath();
        grassCtx.arc(px, py, r, 0, Math.PI * 2);
        grassCtx.fill();
      }
    }
  };
  for (let i = 0; i < 190; i++) {
    const x = hash01(i * 9 + 21) * 512;
    const y = hash01(i * 9 + 22) * 512;
    const r = 18 + hash01(i * 9 + 23) * 46;
    const col =
      i % 3 === 0
        ? 'rgba(176, 212, 98, 0.24)'
        : i % 3 === 1
          ? 'rgba(84, 134, 42, 0.18)'
          : 'rgba(148, 192, 84, 0.16)';
    drawTiledDisc(x, y, r, col);
  }
  for (let i = 0; i < 420; i++) {
    const x = hash01(i * 5 + 101) * 512;
    const y = hash01(i * 5 + 102) * 512;
    grassCtx.strokeStyle = i % 2 === 0 ? 'rgba(186, 220, 108, 0.34)' : 'rgba(72, 118, 34, 0.25)';
    grassCtx.lineWidth = 2.0;
    grassCtx.lineCap = 'round';
    grassCtx.beginPath();
    grassCtx.moveTo(x, y + 6);
    grassCtx.lineTo(x + (hash01(i * 5 + 103) - 0.5) * 6, y - 5);
    grassCtx.stroke();
  }
  // 绘本三叶草小丛（无缝微暖绿点缀）
  for (let i = 0; i < 48; i++) {
    const cx = 14 + hash01(i * 6 + 211) * 484;
    const cy = 14 + hash01(i * 6 + 212) * 484;
    grassCtx.fillStyle = i % 2 === 0 ? 'rgba(104, 158, 56, 0.42)' : 'rgba(150, 198, 78, 0.40)';
    for (let l = 0; l < 3; l++) {
      const a = (l / 3) * Math.PI * 2 + hash01(i * 6 + 213) * 1.6;
      grassCtx.beginPath();
      grassCtx.arc(cx + Math.cos(a) * 3.1, cy + Math.sin(a) * 3.1, 2.5, 0, Math.PI * 2);
      grassCtx.fill();
    }
  }
  const flowerColors = ['rgba(255, 249, 232, 0.78)', 'rgba(255, 228, 122, 0.76)', 'rgba(245, 179, 184, 0.72)'];
  for (let i = 0; i < 46; i++) {
    const fx = 12 + hash01(i * 7 + 301) * 488;
    const fy = 12 + hash01(i * 7 + 302) * 488;
    const color = flowerColors[i % flowerColors.length];
    grassCtx.fillStyle = color;
    const fScale = 0.65 + hash01(i * 7 + 303) * 0.46;
    for (let p = 0; p < 5; p++) {
      const ang = (p / 5) * Math.PI * 2 + hash01(i * 7 + 304) * 2;
      grassCtx.beginPath();
      grassCtx.arc(fx + Math.cos(ang) * 2.9 * fScale, fy + Math.sin(ang) * 2.9 * fScale, 2.05 * fScale, 0, Math.PI * 2);
      grassCtx.fill();
    }
    grassCtx.fillStyle = 'rgba(242, 183, 73, 0.78)';
    grassCtx.beginPath();
    grassCtx.arc(fx, fy, 1.55 * fScale, 0, Math.PI * 2);
    grassCtx.fill();
  }
  const yardGrass = finalizeTexture(grassC, 5.5, 2.2, false, aniso);

  // 4. 暖奶油白灰泥围墙（上中部柔暖灰泥衬托粉笔画 + 底部暖褐石脚踢脚带与微错缝砖痕）
  const [wallC, wallCtx] = makeCanvas(512, 1);
  const wallGrad = wallCtx.createLinearGradient(0, 0, 0, 512);
  wallGrad.addColorStop(0, '#fcf9f0');
  wallGrad.addColorStop(0.76, '#f6f0e1');
  wallGrad.addColorStop(0.87, '#ece1ca');
  wallGrad.addColorStop(0.89, '#dfd1b3');
  wallGrad.addColorStop(0.96, '#d4c4a2');
  wallGrad.addColorStop(1, '#baa782');
  wallCtx.fillStyle = wallGrad;
  wallCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 420; i++) {
    const x = hash01(i * 6 + 501) * 512;
    const y = hash01(i * 6 + 502) * 440;
    const w = 8 + hash01(i * 6 + 503) * 26;
    const h = 2 + hash01(i * 6 + 504) * 5;
    wallCtx.fillStyle = i % 2 === 0 ? 'rgba(218, 206, 182, 0.14)' : 'rgba(255, 254, 249, 0.22)';
    wallCtx.beginPath();
    wallCtx.ellipse(x, y, w, h, (hash01(i * 6 + 505) - 0.5) * 0.4, 0, Math.PI * 2);
    wallCtx.fill();
  }
  // 墙腰中下部隐约错缝石砖暗纹（淡雅不喧宾夺主，留出中上部干净粉笔画墙面）
  for (let row = 0; row < 4; row++) {
    const by = 296 + row * 38;
    const alpha = 0.055 + row * 0.022;
    wallCtx.strokeStyle = `rgba(162, 140, 108, ${alpha.toFixed(3)})`;
    wallCtx.lineWidth = 2;
    wallCtx.beginPath();
    wallCtx.moveTo(0, by);
    wallCtx.lineTo(512, by);
    wallCtx.stroke();
    const xOff = (row % 2) * 48;
    for (let bx = xOff; bx < 512; bx += 96) {
      wallCtx.beginPath();
      wallCtx.moveTo(bx, by);
      wallCtx.lineTo(bx, by + 38);
      wallCtx.stroke();
    }
  }
  // 底部暖石踢脚带与柔白上沿高光，扎实地锚定路面边线
  wallCtx.fillStyle = 'rgba(255, 252, 242, 0.45)';
  wallCtx.fillRect(0, 446, 512, 3);
  wallCtx.fillStyle = 'rgba(128, 106, 76, 0.16)';
  wallCtx.fillRect(0, 449, 512, 63);
  for (let bx = 0; bx < 512; bx += 64) {
    wallCtx.fillStyle = 'rgba(98, 78, 52, 0.16)';
    wallCtx.fillRect(bx, 449, 2.5, 63);
  }
  wallCtx.fillStyle = 'rgba(138, 120, 92, 0.08)';
  for (let i = 0; i < 650; i++) {
    const sx = hash01(i * 4 + 701) * 512;
    const sy = hash01(i * 4 + 702) * 512;
    wallCtx.fillRect(sx, sy, 1.5, 1.5);
  }
  const whiteWall = finalizeTexture(wallC, 3, 1, false, aniso);

  // 5. 柔灰青压顶瓦片
  const [wallTileC, wallTileCtx] = makeCanvas(128, 2);
  wallTileCtx.fillStyle = '#607680';
  wallTileCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 32) {
    wallTileCtx.fillStyle = 'rgba(255, 252, 240, 0.12)';
    wallTileCtx.fillRect(0, y, 128, 8);
    wallTileCtx.fillStyle = 'rgba(34, 48, 56, 0.16)';
    wallTileCtx.fillRect(0, y + 25, 128, 7);
  }
  // 5b. 3 合 1 水平街道地表 POT 图集（2048×512：3 槽 × 640px，含左右各 16px 边缘复制 Gutter 防 Mipmap 跨槽渗色）
  const [streetAtlasC, streetAtlasCtx] = makeCanvas(2048, 1, 512);
  const blitStreetSlotWithGutter = (src: HTMLCanvasElement, slotIdx: number): void => {
    const x0 = slotIdx * 640;
    streetAtlasCtx.drawImage(src, x0 + 16, 0, 608, 512);
    streetAtlasCtx.drawImage(src, 0, 0, 1, src.height, x0, 0, 16, 512);
    streetAtlasCtx.drawImage(src, src.width - 1, 0, 1, src.height, x0 + 624, 0, 16, 512);
  };
  blitStreetSlotWithGutter(roadC, 0);
  blitStreetSlotWithGutter(walkC, 1);
  blitStreetSlotWithGutter(wallTileC, 2);
  // 填充尾部 1920..2048 冗余带宽为压顶瓦基色，防止线性采样边缘黑纹
  streetAtlasCtx.drawImage(wallTileC, wallTileC.width - 1, 0, 1, wallTileC.height, 1920, 0, 128, 512);
  const streetSurfaceAtlas = finalizeTexture(streetAtlasC, 1, 1, true, aniso);
  streetSurfaceAtlas.wrapS = THREE.ClampToEdgeWrapping;
  streetSurfaceAtlas.wrapT = THREE.RepeatWrapping;

  // 6. 中性明度灰白瓦片屋顶（由材质 tint 与顶点色派生暖陶红、莫兰迪青、深脊瓦，全部合批入单 DrawCall）
  const [roofC, roofCtx] = makeCanvas(256, 4);
  roofCtx.fillStyle = '#e8e8e8';
  roofCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    roofCtx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    roofCtx.fillRect(0, y, 256, 7);
    roofCtx.fillStyle = 'rgba(34, 36, 40, 0.22)';
    roofCtx.fillRect(0, y + 25, 256, 7);
    for (let x = ((y / 32) % 2) * 16; x < 256; x += 32) {
      roofCtx.fillStyle = 'rgba(34, 36, 40, 0.12)';
      roofCtx.fillRect(x, y, 3, 32);
    }
  }
  const roofTileGray = finalizeTexture(roofC, 2, 2, false, aniso);

  // 7. 商贩与民房 5 色布棚 POT 图集（128×1024：纵向 5 条 192px 色带，上下各 16px 延拓 Gutter + 160px 有效带）
  const [awnAtlasC, awnAtlasCtx] = makeCanvas(128, 1, 1024);
  const awningBands: ReadonlyArray<{ main: string; light: string; seam: string }> = [
    { main: '#dc6e56', light: '#fbf6ea', seam: 'rgba(84, 52, 38, 0.06)' },   // 0: 暖珊瑚红
    { main: '#5f94ad', light: '#faf6eb', seam: 'rgba(42, 62, 74, 0.06)' },   // 1: 莫兰迪湖蓝
    { main: '#eb9442', light: '#fcf7eb', seam: 'rgba(110, 62, 24, 0.06)' },  // 2: 暖橙金
    { main: '#6aa854', light: '#faf7ec', seam: 'rgba(40, 74, 34, 0.06)' },   // 3: 清新草绿
    { main: '#a97449', light: '#fbf3e1', seam: 'rgba(72, 46, 26, 0.06)' },   // 4: 暖焦糖可可
  ];
  for (let b = 0; b < awningBands.length; b++) {
    const band = awningBands[b];
    const y0 = b * 192;
    const bandHeight = b === awningBands.length - 1 ? 1024 - y0 : 192;
    for (let i = 0; i < 4; i++) {
      awnAtlasCtx.fillStyle = i % 2 === 0 ? band.main : band.light;
      awnAtlasCtx.fillRect(i * 32, y0, 32, bandHeight);
    }
    awnAtlasCtx.fillStyle = band.seam;
    for (let y = 24; y < 176; y += 18) {
      awnAtlasCtx.fillRect(0, y0 + y, 128, 2);
    }
  }
  const awningAtlas = finalizeTexture(awnAtlasC, 1, 1, true, aniso);
  awningAtlas.wrapS = THREE.RepeatWrapping;
  awningAtlas.wrapT = THREE.ClampToEdgeWrapping;

  // 9. 暖焦糖木纹
  const [woodC, woodCtx] = makeCanvas(128, 2);
  woodCtx.fillStyle = '#b98653';
  woodCtx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 8) {
    const wave = Math.sin(x * 0.25) * 0.5 + 0.5;
    woodCtx.fillStyle = wave > 0.5 ? 'rgba(130, 82, 42, 0.14)' : 'rgba(242, 206, 152, 0.16)';
    woodCtx.fillRect(x, 0, 4, 128);
  }
  const wood = finalizeTexture(woodC, 1, 1, false, aniso);

  // 10. 柔焦粘土接地接触阴影圆盘（加固中心锚地浓度，杜绝 Boss 与猫悬空错觉）
  const [shC, shCtx] = makeCanvas(128, 2);
  const shGrad = shCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
  shGrad.addColorStop(0, 'rgba(34, 38, 22, 0.72)');
  shGrad.addColorStop(0.55, 'rgba(42, 46, 26, 0.36)');
  shGrad.addColorStop(1, 'rgba(66, 72, 40, 0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadow = finalizeTexture(shC, 1, 1, true);

  // 11. 闪电/冲刺羽化流光尾迹（横向柔边、纵向头亮尾散，消除矩形硬边）
  const [trC, trCtx] = makeCanvas(128, 2);
  const trLong = trCtx.createLinearGradient(0, 0, 0, 128);
  trLong.addColorStop(0, 'rgba(255, 255, 255, 0)');
  trLong.addColorStop(0.16, 'rgba(255, 255, 255, 0.95)');
  trLong.addColorStop(0.5, 'rgba(235, 250, 255, 0.55)');
  trLong.addColorStop(1, 'rgba(220, 246, 255, 0)');
  trCtx.fillStyle = trLong;
  trCtx.fillRect(0, 0, 128, 128);
  trCtx.globalCompositeOperation = 'destination-in';
  const trAcross = trCtx.createLinearGradient(0, 0, 128, 0);
  trAcross.addColorStop(0, 'rgba(255, 255, 255, 0)');
  trAcross.addColorStop(0.28, 'rgba(255, 255, 255, 0.72)');
  trAcross.addColorStop(0.5, 'rgba(255, 255, 255, 1)');
  trAcross.addColorStop(0.72, 'rgba(255, 255, 255, 0.72)');
  trAcross.addColorStop(1, 'rgba(255, 255, 255, 0)');
  trCtx.fillStyle = trAcross;
  trCtx.fillRect(0, 0, 128, 128);
  trCtx.globalCompositeOperation = 'source-over';
  const boostTrail = finalizeTexture(trC, 1, 1, true);

  // 12. 多层厚涂水彩叶片簇贴图（256px 深荫大叶/中调叠叶/顶光嫩叶+干刷肌理，配合顶点 AO 赋予饱满绘本树冠层次）
  const [folC, folCtx] = makeCanvas(256, 1);
  folCtx.fillStyle = '#9db87e';
  folCtx.fillRect(0, 0, 256, 256);
  const drawTiledEllipse = (
    ctx: CanvasRenderingContext2D,
    fx: number,
    fy: number,
    rx: number,
    ry: number,
    ang: number,
    fill: string,
  ): void => {
    ctx.fillStyle = fill;
    for (const ox of [-256, 0, 256]) {
      for (const oy of [-256, 0, 256]) {
        const px = fx + ox;
        const py = fy + oy;
        if (px + rx < 0 || px - rx > 256 || py + ry < 0 || py - ry > 256) continue;
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };
  // 深林荫底叶大团块（强化簇间对比阴影口袋，去除低模球体顺滑感）
  for (let i = 0; i < 110; i++) {
    drawTiledEllipse(
      folCtx,
      hash01(i * 5 + 801) * 256,
      hash01(i * 5 + 802) * 256,
      10 + hash01(i * 5 + 803) * 14,
      6.5 + hash01(i * 5 + 804) * 8.5,
      hash01(i * 5 + 805) * Math.PI,
      i % 2 === 0 ? 'rgba(54, 88, 42, 0.56)' : 'rgba(82, 120, 62, 0.48)',
    );
  }
  // 中调交错厚涂椭圆叶簇
  for (let i = 0; i < 170; i++) {
    drawTiledEllipse(
      folCtx,
      hash01(i * 5 + 1401) * 256,
      hash01(i * 5 + 1402) * 256,
      6.5 + hash01(i * 5 + 1403) * 10,
      4.0 + hash01(i * 5 + 1404) * 5.8,
      hash01(i * 5 + 1405) * Math.PI,
      i % 2 === 0 ? 'rgba(154, 194, 120, 0.54)' : 'rgba(196, 224, 158, 0.48)',
    );
  }
  // 顶层受光嫩叶亮斑与干刷边缘笔触
  for (let i = 0; i < 150; i++) {
    drawTiledEllipse(
      folCtx,
      hash01(i * 5 + 2101) * 256,
      hash01(i * 5 + 2102) * 256,
      4.2 + hash01(i * 5 + 2103) * 6.8,
      2.4 + hash01(i * 5 + 2104) * 4.0,
      hash01(i * 5 + 2105) * Math.PI,
      i % 3 === 0 ? 'rgba(248, 255, 218, 0.68)' : 'rgba(226, 244, 186, 0.52)',
    );
  }
  const foliagePainterly = finalizeTexture(folC, 2, 2, false, aniso);

  // 16. 暖金灯池与灯笼光晕贴图（黄昏/紫夜路灯照射地面与悬浮灯笼晕光用）
  const [haloC, haloCtx] = makeCanvas(128, 1);
  const haloGrad = haloCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  haloGrad.addColorStop(0, 'rgba(255, 240, 186, 0.96)');
  haloGrad.addColorStop(0.28, 'rgba(255, 206, 108, 0.62)');
  haloGrad.addColorStop(0.64, 'rgba(255, 162, 62, 0.22)');
  haloGrad.addColorStop(1, 'rgba(255, 142, 42, 0)');
  haloCtx.fillStyle = haloGrad;
  haloCtx.fillRect(0, 0, 128, 128);
  const warmGlowHalo = finalizeTexture(haloC, 1, 1, true);

  const all = [
    yardGrass,
    streetSurfaceAtlas,
    whiteWall,
    roofTileGray,
    awningAtlas,
    wood,
    contactShadow,
    boostTrail,
    foliagePainterly,
    warmGlowHalo,
  ];
  return {
    yardGrass,
    streetSurfaceAtlas,
    whiteWall,
    roofTileGray,
    awningAtlas,
    wood,
    contactShadow,
    boostTrail,
    foliagePainterly,
    warmGlowHalo,
    dispose() {
      for (const t of all) t.dispose();
    },
  };
}
