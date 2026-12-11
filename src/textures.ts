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
  // 1. 暖沙土乡街小路（柔和双车辙 + 暖石粒微斑）
  const [roadC, roadCtx] = makeCanvas(256, 4);
  const roadGrad = roadCtx.createLinearGradient(0, 0, 256, 0);
  roadGrad.addColorStop(0, '#d8c596');
  roadGrad.addColorStop(0.12, '#e6d3a6');
  roadGrad.addColorStop(0.5, '#ebd9ae');
  roadGrad.addColorStop(0.88, '#e6d3a6');
  roadGrad.addColorStop(1, '#d8c596');
  roadCtx.fillStyle = roadGrad;
  roadCtx.fillRect(0, 0, 256, 256);

  // 两条温和浅沙土车辙带
  roadCtx.fillStyle = 'rgba(205, 179, 130, 0.32)';
  roadCtx.fillRect(62, 0, 26, 256);
  roadCtx.fillRect(168, 0, 26, 256);
  roadCtx.fillStyle = 'rgba(255, 249, 232, 0.28)';
  roadCtx.fillRect(96, 0, 64, 256);

  // 柔和圆角暖石与沙土点斑
  for (let i = 0; i < 64; i++) {
    const x = (i * 59 + 17) % 256;
    const y = (i * 83 + 29) % 256;
    const rx = 5 + (i % 4) * 3;
    const ry = 4 + ((i + 1) % 3) * 2.5;
    roadCtx.fillStyle = i % 2 === 0 ? 'rgba(186, 158, 110, 0.16)' : 'rgba(255, 250, 236, 0.22)';
    roadCtx.beginPath();
    roadCtx.ellipse(x, y, rx, ry, (i % 5) * 0.4, 0, Math.PI * 2);
    roadCtx.fill();
  }
  // 柔和浅色中线石块点缀
  roadCtx.fillStyle = 'rgba(255, 251, 240, 0.36)';
  for (let y = 14; y < 256; y += 64) {
    roadCtx.beginPath();
    roadCtx.roundRect(123, y, 10, 34, 5);
    roadCtx.fill();
  }
  const road = finalizeTexture(roadC, 1, 4, false, aniso);

  // 2. 商贩侧暖米石砖人行道
  const [walkC, walkCtx] = makeCanvas(256, 4);
  walkCtx.fillStyle = '#efe5ca';
  walkCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 4; r++) {
    const shift = (r % 2) * 32;
    for (let c = -1; c <= 4; c++) {
      const shade = ((r * 11 + c * 7) % 3) * 4 - 4;
      walkCtx.fillStyle = `rgb(${241 + shade}, ${231 + shade}, ${205 + shade})`;
      walkCtx.beginPath();
      walkCtx.roundRect(c * 64 + shift + 3, r * 64 + 3, 58, 58, 8);
      walkCtx.fill();
    }
  }
  const sidewalk = finalizeTexture(walkC, 1, 5, false, aniso);

  // 3. 日光草地与点状小碎花（参考暖奶油牧场黄绿草坡与粉白黄小花）
  const [grassC, grassCtx] = makeCanvas(256, 4);
  const grassGrad = grassCtx.createLinearGradient(0, 0, 256, 256);
  grassGrad.addColorStop(0, '#96c04e');
  grassGrad.addColorStop(0.5, '#aacc5b');
  grassGrad.addColorStop(1, '#8bb649');
  grassCtx.fillStyle = grassGrad;
  grassCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 36; i++) {
    const x = (i * 67 + 19) % 256;
    const y = (i * 43 + 11) % 256;
    const r = 16 + (i % 4) * 8;
    grassCtx.fillStyle = i % 2 === 0 ? 'rgba(196, 219, 102, 0.25)' : 'rgba(98, 146, 52, 0.16)';
    grassCtx.beginPath();
    grassCtx.arc(x, y, r, 0, Math.PI * 2);
    grassCtx.fill();
  }
  const flowerColors = ['#fff9e8', '#ffe47a', '#f5b3b8', '#d4c3f0', '#ffd29d'];
  for (let i = 0; i < 42; i++) {
    const fx = ((i * 47 + 23) % 244) + 6;
    const fy = ((i * 71 + 13) % 244) + 6;
    const color = flowerColors[i % flowerColors.length];
    grassCtx.fillStyle = color;
    for (let p = 0; p < 4; p++) {
      const ang = (p / 4) * Math.PI * 2 + (i % 3) * 0.4;
      grassCtx.beginPath();
      grassCtx.arc(fx + Math.cos(ang) * 2.2, fy + Math.sin(ang) * 2.2, 1.8, 0, Math.PI * 2);
      grassCtx.fill();
    }
    grassCtx.fillStyle = '#f2b749';
    grassCtx.beginPath();
    grassCtx.arc(fx, fy, 1.3, 0, Math.PI * 2);
    grassCtx.fill();
  }
  const yardGrass = finalizeTexture(grassC, 4, 3, false, aniso);

  // 4. 暖奶油白灰泥围墙（底部柔和暖苔阴影过渡 + 手绘灰泥斑）
  const [wallC, wallCtx] = makeCanvas(256, 2);
  const wallGrad = wallCtx.createLinearGradient(0, 0, 0, 256);
  wallGrad.addColorStop(0, '#fcf9f0');
  wallGrad.addColorStop(0.78, '#f5efe0');
  wallGrad.addColorStop(1, '#e4dcc4');
  wallCtx.fillStyle = wallGrad;
  wallCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i++) {
    const x = (i * 41) % 256;
    const y = (i * 61) % 220;
    const r = 14 + (i % 4) * 7;
    wallCtx.fillStyle = i % 2 === 0 ? 'rgba(226, 217, 198, 0.22)' : 'rgba(255, 254, 249, 0.34)';
    wallCtx.beginPath();
    wallCtx.arc(x, y, r, 0, Math.PI * 2);
    wallCtx.fill();
  }
  const whiteWall = finalizeTexture(wallC, 4, 1, false, aniso);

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

  // 12. 柔和暖象牙灰泥民房墙面（手绘灰泥微斑 + 细砂肌理，平铺无缝贴合墙体与山墙）
  const makeHouseStucco = (baseHex: string, speckLight: string, speckDark: string): THREE.CanvasTexture => {
    const [hc, hctx] = makeCanvas(256, 2);
    hctx.fillStyle = baseHex;
    hctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 64; i++) {
      const x = (i * 53 + 17) % 256;
      const y = (i * 79 + 11) % 256;
      const r = 10 + (i % 5) * 6;
      hctx.fillStyle = i % 2 === 0 ? speckLight : speckDark;
      hctx.beginPath();
      hctx.arc(x, y, r, 0, Math.PI * 2);
      hctx.fill();
    }
    hctx.fillStyle = 'rgba(130, 108, 78, 0.05)';
    for (let i = 0; i < 110; i++) {
      const x = (i * 37 + 9) % 254;
      const y = (i * 67 + 23) % 254;
      hctx.fillRect(x, y, 2, 2);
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
    dispose() {
      for (const t of all) t.dispose();
    },
  };
}
