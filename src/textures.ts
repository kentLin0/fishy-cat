import * as THREE from 'three';

export interface ProceduralTextureSet {
  road: THREE.CanvasTexture;
  sidewalk: THREE.CanvasTexture;
  curbStone: THREE.CanvasTexture;
  yardGrass: THREE.CanvasTexture;
  whiteWall: THREE.CanvasTexture;
  houseStuccoWhite: THREE.CanvasTexture;
  houseStuccoCream: THREE.CanvasTexture;
  roofTile: THREE.CanvasTexture;
  roofTileTeal: THREE.CanvasTexture;
  awningRed: THREE.CanvasTexture;
  awningBlue: THREE.CanvasTexture;
  awningOrange: THREE.CanvasTexture;
  awningGreen: THREE.CanvasTexture;
  awningBrown: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  wallTile: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  boostTrail: THREE.CanvasTexture;
  foliagePainterly: THREE.CanvasTexture;
  groundRoughness: THREE.CanvasTexture;
  warmGlowHalo: THREE.CanvasTexture;
  dispose(): void;
}

/**
 * 创建绘制画布：绘制代码统一按 size 的逻辑坐标书写，scale 倍放大实际像素（高清贴图），
 * 避免高分辨率渲染下贴图被放大后发糊。
 */
function makeCanvas(size = 256, scale = 1): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size * scale;
  canvas.height = size * scale;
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
  const aniso = Math.min(16, Math.max(1, options.anisotropy ?? 1));
  // 1. 暖沙土乡街小路（512px 多尺度柔沙石粒与温和车辙，破除机械重复感）
  const [roadC, roadCtx] = makeCanvas(512, 2);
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
  const road = finalizeTexture(roadC, 1, 2, false, aniso);

  // 2. 商贩侧暖米石砖人行道（直接烘焙立体斜角高光与砖缝阴影，免实时 bumpMap 开销）
  const [walkC, walkCtx] = makeCanvas(256, 4);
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
  const sidewalk = finalizeTexture(walkC, 1, 5, false, aniso);

  // 3. 日光草地与柔和有机笔触花丛（512px 多层水彩草影 + 加密横向重复消除宽幅拉伸与点阵感）
  const [grassC, grassCtx] = makeCanvas(512, 2);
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
  for (let i = 0; i < 140; i++) {
    const x = hash01(i * 9 + 21) * 512;
    const y = hash01(i * 9 + 22) * 512;
    const r = 22 + hash01(i * 9 + 23) * 48;
    const col = i % 2 === 0 ? 'rgba(166, 202, 92, 0.22)' : 'rgba(92, 138, 46, 0.16)';
    drawTiledDisc(x, y, r, col);
  }
  for (let i = 0; i < 360; i++) {
    const x = hash01(i * 5 + 101) * 512;
    const y = hash01(i * 5 + 102) * 512;
    grassCtx.strokeStyle = i % 2 === 0 ? 'rgba(182, 214, 102, 0.30)' : 'rgba(78, 124, 38, 0.22)';
    grassCtx.lineWidth = 2.0;
    grassCtx.lineCap = 'round';
    grassCtx.beginPath();
    grassCtx.moveTo(x, y + 6);
    grassCtx.lineTo(x + (hash01(i * 5 + 103) - 0.5) * 6, y - 5);
    grassCtx.stroke();
  }
  const flowerColors = ['rgba(255, 249, 232, 0.72)', 'rgba(255, 228, 122, 0.70)', 'rgba(245, 179, 184, 0.65)'];
  for (let i = 0; i < 36; i++) {
    const fx = 12 + hash01(i * 7 + 301) * 488;
    const fy = 12 + hash01(i * 7 + 302) * 488;
    const color = flowerColors[i % flowerColors.length];
    grassCtx.fillStyle = color;
    const fScale = 0.62 + hash01(i * 7 + 303) * 0.42;
    for (let p = 0; p < 5; p++) {
      const ang = (p / 5) * Math.PI * 2 + hash01(i * 7 + 304) * 2;
      grassCtx.beginPath();
      grassCtx.arc(fx + Math.cos(ang) * 2.8 * fScale, fy + Math.sin(ang) * 2.8 * fScale, 2.0 * fScale, 0, Math.PI * 2);
      grassCtx.fill();
    }
    grassCtx.fillStyle = 'rgba(242, 183, 73, 0.72)';
    grassCtx.beginPath();
    grassCtx.arc(fx, fy, 1.5 * fScale, 0, Math.PI * 2);
    grassCtx.fill();
  }
  const yardGrass = finalizeTexture(grassC, 5.5, 2.2, false, aniso);

  // 4. 暖奶油白灰泥围墙（细腻抹刀灰泥肌理 + 底部暖褐墙脚 AO 梯度，彻底消除大号涂抹圆斑）
  const [wallC, wallCtx] = makeCanvas(512, 1);
  const wallGrad = wallCtx.createLinearGradient(0, 0, 0, 512);
  wallGrad.addColorStop(0, '#fcf9f0');
  wallGrad.addColorStop(0.84, '#f5efe0');
  wallGrad.addColorStop(0.95, '#e5dac0');
  wallGrad.addColorStop(1, '#cfc2a4');
  wallCtx.fillStyle = wallGrad;
  wallCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 420; i++) {
    const x = hash01(i * 6 + 501) * 512;
    const y = hash01(i * 6 + 502) * 480;
    const w = 8 + hash01(i * 6 + 503) * 26;
    const h = 2 + hash01(i * 6 + 504) * 5;
    wallCtx.fillStyle = i % 2 === 0 ? 'rgba(218, 206, 182, 0.14)' : 'rgba(255, 254, 249, 0.22)';
    wallCtx.beginPath();
    wallCtx.ellipse(x, y, w, h, (hash01(i * 6 + 505) - 0.5) * 0.4, 0, Math.PI * 2);
    wallCtx.fill();
  }
  wallCtx.fillStyle = 'rgba(138, 120, 92, 0.08)';
  for (let i = 0; i < 650; i++) {
    const sx = hash01(i * 4 + 701) * 512;
    const sy = hash01(i * 4 + 702) * 512;
    wallCtx.fillRect(sx, sy, 1.5, 1.5);
  }
  const whiteWall = finalizeTexture(wallC, 3, 1, false, aniso);

  // 5. 柔灰青压顶瓦片
  const [wallTileC, wallTileCtx] = makeCanvas(128, 4);
  wallTileCtx.fillStyle = '#607680';
  wallTileCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 32) {
    wallTileCtx.fillStyle = 'rgba(255, 252, 240, 0.12)';
    wallTileCtx.fillRect(0, y, 128, 8);
    wallTileCtx.fillStyle = 'rgba(34, 48, 56, 0.16)';
    wallTileCtx.fillRect(0, y + 25, 128, 7);
  }
  const wallTile = finalizeTexture(wallTileC, 1, 8, false, aniso);

  // 6. 暖陶红瓦片屋顶
  const [roofC, roofCtx] = makeCanvas(256, 4);
  roofCtx.fillStyle = '#cc6d56';
  roofCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    roofCtx.fillStyle = 'rgba(255, 236, 212, 0.15)';
    roofCtx.fillRect(0, y, 256, 7);
    roofCtx.fillStyle = 'rgba(116, 46, 34, 0.16)';
    roofCtx.fillRect(0, y + 25, 256, 7);
    for (let x = ((y / 32) % 2) * 16; x < 256; x += 32) {
      roofCtx.fillStyle = 'rgba(130, 52, 38, 0.08)';
      roofCtx.fillRect(x, y, 3, 32);
    }
  }
  const roofTile = finalizeTexture(roofC, 2, 2, false, aniso);

  // 7. 商贩布棚（暖陶珊瑚红白条纹）
  const [awnRedC, awnRedCtx] = makeCanvas(128, 4);
  for (let i = 0; i < 4; i++) {
    awnRedCtx.fillStyle = i % 2 === 0 ? '#dc6e56' : '#fbf6ea';
    awnRedCtx.fillRect(i * 32, 0, 32, 128);
  }
  awnRedCtx.fillStyle = 'rgba(84, 52, 38, 0.06)';
  for (let y = 0; y < 128; y += 16) awnRedCtx.fillRect(0, y, 128, 2);
  const awningRed = finalizeTexture(awnRedC, 2, 1, false, aniso);

  // 8. 商贩布棚（莫兰迪湖蓝米白条纹）
  const [awnBlueC, awnBlueCtx] = makeCanvas(128, 4);
  for (let i = 0; i < 4; i++) {
    awnBlueCtx.fillStyle = i % 2 === 0 ? '#5f94ad' : '#faf6eb';
    awnBlueCtx.fillRect(i * 32, 0, 32, 128);
  }
  awnBlueCtx.fillStyle = 'rgba(42, 62, 74, 0.06)';
  for (let y = 0; y < 128; y += 16) awnBlueCtx.fillRect(0, y, 128, 2);
  const awningBlue = finalizeTexture(awnBlueC, 2, 1, false, aniso);

  // 8b. 水果摊布棚（暖橙金米白条纹）
  const [awnOrangeC, awnOrangeCtx] = makeCanvas(128, 4);
  for (let i = 0; i < 4; i++) {
    awnOrangeCtx.fillStyle = i % 2 === 0 ? '#eb9442' : '#fcf7eb';
    awnOrangeCtx.fillRect(i * 32, 0, 32, 128);
  }
  awnOrangeCtx.fillStyle = 'rgba(110, 62, 24, 0.06)';
  for (let y = 0; y < 128; y += 16) awnOrangeCtx.fillRect(0, y, 128, 2);
  const awningOrange = finalizeTexture(awnOrangeC, 2, 1, false, aniso);

  // 8c. 蔬菜摊布棚（清新草绿米白条纹）
  const [awnGreenC, awnGreenCtx] = makeCanvas(128, 4);
  for (let i = 0; i < 4; i++) {
    awnGreenCtx.fillStyle = i % 2 === 0 ? '#6aa854' : '#faf7ec';
    awnGreenCtx.fillRect(i * 32, 0, 32, 128);
  }
  awnGreenCtx.fillStyle = 'rgba(40, 74, 34, 0.06)';
  for (let y = 0; y < 128; y += 16) awnGreenCtx.fillRect(0, y, 128, 2);
  const awningGreen = finalizeTexture(awnGreenC, 2, 1, false, aniso);

  // 8d. 面包摊布棚（暖焦糖可可奶油条纹）
  const [awnBrownC, awnBrownCtx] = makeCanvas(128, 4);
  for (let i = 0; i < 4; i++) {
    awnBrownCtx.fillStyle = i % 2 === 0 ? '#a97449' : '#fbf3e1';
    awnBrownCtx.fillRect(i * 32, 0, 32, 128);
  }
  awnBrownCtx.fillStyle = 'rgba(72, 46, 26, 0.06)';
  for (let y = 0; y < 128; y += 16) awnBrownCtx.fillRect(0, y, 128, 2);
  const awningBrown = finalizeTexture(awnBrownC, 2, 1, false, aniso);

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

  // 10. 柔焦粘土接地接触阴影圆盘
  const [shC, shCtx] = makeCanvas(128, 2);
  const shGrad = shCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
  shGrad.addColorStop(0, 'rgba(56, 62, 34, 0.34)');
  shGrad.addColorStop(0.55, 'rgba(66, 72, 40, 0.16)');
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

  // 12. 柔和暖象牙灰泥民房墙面（细密平铺抹刀灰泥笔触 + 细砂肌理，彻底告别大圆斑）
  const makeHouseStucco = (baseHex: string, speckLight: string, speckDark: string): THREE.CanvasTexture => {
    const [hc, hctx] = makeCanvas(256, 2);
    hctx.fillStyle = baseHex;
    hctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 240; i++) {
      const x = hash01(i * 6 + 31) * 256;
      const y = hash01(i * 6 + 32) * 256;
      const w = 4 + hash01(i * 6 + 33) * 14;
      const h = 1.2 + hash01(i * 6 + 34) * 2.4;
      const rot = (hash01(i * 6 + 35) - 0.5) * 0.38;
      hctx.fillStyle = i % 2 === 0 ? speckLight : speckDark;
      for (const ox of [-256, 0, 256]) {
        const px = x + ox;
        if (px + w < 0 || px - w > 256) continue;
        hctx.beginPath();
        hctx.ellipse(px, y, w, h, rot, 0, Math.PI * 2);
        hctx.fill();
      }
    }
    hctx.fillStyle = 'rgba(130, 108, 78, 0.065)';
    for (let i = 0; i < 320; i++) {
      const x = hash01(i * 4 + 411) * 255;
      const y = hash01(i * 4 + 412) * 255;
      hctx.fillRect(x, y, 1.5, 1.5);
    }
    return finalizeTexture(hc, 2, 2, false, aniso);
  };
  const houseStuccoWhite = makeHouseStucco(
    '#f6efdf',
    'rgba(255, 253, 245, 0.30)',
    'rgba(218, 205, 180, 0.22)',
  );
  const houseStuccoCream = makeHouseStucco(
    '#f2e2be',
    'rgba(255, 248, 228, 0.28)',
    'rgba(206, 182, 142, 0.22)',
  );

  // 13. 莫兰迪柔青瓦片屋顶（与陶红瓦同等精度瓦片叠加与横竖瓦缝）
  const [tealC, tealCtx] = makeCanvas(256, 2);
  tealCtx.fillStyle = '#689294';
  tealCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    tealCtx.fillStyle = 'rgba(232, 248, 244, 0.14)';
    tealCtx.fillRect(0, y, 256, 7);
    tealCtx.fillStyle = 'rgba(34, 62, 66, 0.18)';
    tealCtx.fillRect(0, y + 25, 256, 7);
    for (let x = ((y / 32) % 2) * 16; x < 256; x += 32) {
      tealCtx.fillStyle = 'rgba(38, 66, 70, 0.11)';
      tealCtx.fillRect(x, y, 3, 32);
    }
  }
  const roofTileTeal = finalizeTexture(tealC, 2, 2, false, aniso);

  // 14. 暖石砖路缘切缝贴图
  const [curbC, curbCtx] = makeCanvas(128, 2);
  curbCtx.fillStyle = '#dcd2b8';
  curbCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 32) {
    curbCtx.fillStyle = 'rgba(255, 250, 236, 0.26)';
    curbCtx.fillRect(0, y + 2, 128, 6);
    curbCtx.fillStyle = 'rgba(130, 114, 86, 0.22)';
    curbCtx.fillRect(0, y + 29, 128, 3);
  }
  const curbStone = finalizeTexture(curbC, 1, 10, false, aniso);

  // 15. 多层厚涂水彩叶片簇贴图（256px 深荫大叶/中调叠叶/顶光嫩叶+干刷肌理，配合顶点 AO 赋予饱满绘本树冠层次）
  const [folC, folCtx] = makeCanvas(256, 1);
  folCtx.fillStyle = '#bdcea8';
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
  // 深林荫底叶大团块（制造明显簇间阴影口袋）
  for (let i = 0; i < 95; i++) {
    drawTiledEllipse(
      folCtx,
      hash01(i * 5 + 801) * 256,
      hash01(i * 5 + 802) * 256,
      10 + hash01(i * 5 + 803) * 14,
      6.5 + hash01(i * 5 + 804) * 8.5,
      hash01(i * 5 + 805) * Math.PI,
      i % 2 === 0 ? 'rgba(84, 114, 72, 0.44)' : 'rgba(110, 144, 90, 0.38)',
    );
  }
  // 中调交错厚涂椭圆叶簇
  for (let i = 0; i < 160; i++) {
    drawTiledEllipse(
      folCtx,
      hash01(i * 5 + 1401) * 256,
      hash01(i * 5 + 1402) * 256,
      6.5 + hash01(i * 5 + 1403) * 10,
      4.0 + hash01(i * 5 + 1404) * 5.8,
      hash01(i * 5 + 1405) * Math.PI,
      i % 2 === 0 ? 'rgba(164, 196, 136, 0.48)' : 'rgba(202, 224, 174, 0.42)',
    );
  }
  // 顶层受光嫩叶亮斑与干刷边缘笔触
  for (let i = 0; i < 140; i++) {
    drawTiledEllipse(
      folCtx,
      hash01(i * 5 + 2101) * 256,
      hash01(i * 5 + 2102) * 256,
      4.0 + hash01(i * 5 + 2103) * 6.8,
      2.4 + hash01(i * 5 + 2104) * 4.0,
      hash01(i * 5 + 2105) * Math.PI,
      i % 3 === 0 ? 'rgba(252, 254, 232, 0.62)' : 'rgba(232, 244, 206, 0.46)',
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

  // 17. 路面与石砖共享粗糙度贴图（单通道线性灰度，零 bumpMap 导数开销，赋予微表面高光层次）
  const [grC, grCtx] = makeCanvas(256, 1);
  grCtx.fillStyle = '#f0f0f0';
  grCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 6; row++) {
    const bw = 256 / 2;
    const bh = 256 / 6;
    const xOff = (row % 2) * (bw * 0.5);
    for (let col = -1; col < 3; col++) {
      const bx = col * bw + xOff;
      const by = row * bh;
      const tone = 166 + Math.round(hash01(row * 13 + col * 7 + 501) * 32);
      grCtx.fillStyle = `rgb(${tone},${tone},${tone})`;
      grCtx.beginPath();
      grCtx.roundRect(bx + 4, by + 4, bw - 8, bh - 8, 8);
      grCtx.fill();
    }
  }
  for (let i = 0; i < 180; i++) {
    const px = hash01(i * 4 + 901) * 256;
    const py = hash01(i * 4 + 902) * 256;
    const pr = 2 + hash01(i * 4 + 903) * 5;
    grCtx.fillStyle = i % 2 === 0 ? 'rgba(246, 246, 246, 0.35)' : 'rgba(148, 148, 148, 0.24)';
    grCtx.beginPath();
    grCtx.arc(px, py, pr, 0, Math.PI * 2);
    grCtx.fill();
  }
  const groundRoughness = finalizeTexture(grC, 2, 4, false, aniso);
  groundRoughness.colorSpace = THREE.NoColorSpace;

  const all = [
    road,
    sidewalk,
    curbStone,
    yardGrass,
    whiteWall,
    houseStuccoWhite,
    houseStuccoCream,
    wallTile,
    roofTile,
    roofTileTeal,
    awningRed,
    awningBlue,
    awningOrange,
    awningGreen,
    awningBrown,
    wood,
    contactShadow,
    boostTrail,
    foliagePainterly,
    groundRoughness,
    warmGlowHalo,
  ];
  return {
    road,
    sidewalk,
    curbStone,
    yardGrass,
    whiteWall,
    houseStuccoWhite,
    houseStuccoCream,
    roofTile,
    roofTileTeal,
    awningRed,
    awningBlue,
    awningOrange,
    awningGreen,
    awningBrown,
    wood,
    wallTile,
    contactShadow,
    boostTrail,
    foliagePainterly,
    groundRoughness,
    warmGlowHalo,
    dispose() {
      for (const t of all) t.dispose();
    },
  };
}
