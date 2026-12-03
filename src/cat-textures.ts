import * as THREE from 'three';
import { getCatDefinition, type CatId } from './cats';

export interface CatTextureBundle {
  /** 主体短/长绒毛质感贴图（四肢、尾巴、毛簇） */
  furPrimary: THREE.CanvasTexture;
  /** 次色 / 重点色 / 阴影绒毛质感贴图 */
  furSecondary: THREE.CanvasTexture;
  /** 头部无缝高清 UV 贴图（严格对齐 SculptedHead：u=0.75 为正脸 -Z，u=0.25 为后脑 +Z） */
  headMap: THREE.CanvasTexture;
  /** 一体化雕塑躯干无缝 UV 贴图（u=0.5 对应正背 +Y，u=0/1 对应正腹 -Y，v=0 对应胸前 -Z，v=1 对应臀后 +Z） */
  bodyMap: THREE.CanvasTexture;
  /** 橘猫环纹尾 / 暹罗渐变尾专属贴图（其他猫复用 furPrimary） */
  tailMap: THREE.CanvasTexture | null;
  /** 暹罗四肢上下重点色渐变贴图（仅栗子使用） */
  legPointMap: THREE.CanvasTexture | null;
  /** 水润大虹膜眼珠贴图（左右对称高光，克制窄眼白） */
  eyeLeft: THREE.CanvasTexture;
  eyeRight: THREE.CanvasTexture;
  dispose(): void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function wrapTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  clampS = true,
  clampT = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = clampS ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clampT ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (!clampS || !clampT) tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** 细腻短绒毛丝纹理（自动横向平铺无缝，避免接缝） */
function paintSeamlessFur(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  lightColor: string,
  darkColor: string,
  seed: number,
  alpha = 0.14,
  count = 560,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const hash = (i * 137 + seed * 61) % 65537;
    const x = hash % w;
    const y = (i * 73 + seed * 41) % h;
    const len = 5 + (i % 7);
    const drift = ((i % 5) - 2) * 0.55;
    ctx.globalAlpha = alpha * (0.42 + (i % 4) * 0.15);
    ctx.strokeStyle = i % 3 === 0 ? lightColor : darkColor;
    ctx.lineWidth = 1.0 + (i % 2) * 0.45;
    for (const shift of [0, -w, w]) {
      const sx = x + shift;
      if (sx + 10 < 0 || sx - 10 > w) continue;
      ctx.beginPath();
      ctx.moveTo(sx, y);
      ctx.lineTo(sx + drift, y + len);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function createFurTexture(
  baseHex: string,
  highlightHex: string,
  shadowHex: string,
  seed: number,
  strength = 0.16,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 32; i++) {
    const x = (i * 79 + seed * 23) % 256;
    const y = (i * 113 + seed * 31) % 256;
    const r = 18 + (i % 5) * 9;
    for (const sx of [x, x - 256, x + 256]) {
      if (sx + r < 0 || sx - r > 256) continue;
      const g = ctx.createRadialGradient(sx, y, 2, sx, y, r);
      g.addColorStop(0, i % 2 === 0 ? highlightHex : shadowHex);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = strength * 0.36;
      ctx.fillStyle = g;
      ctx.fillRect(sx - r, y - r, r * 2, r * 2);
    }
  }
  ctx.globalAlpha = 1;
  paintSeamlessFur(ctx, 256, 256, highlightHex, shadowHex, seed, strength, 460);
  return wrapTexture(c, 2, 2, false, false);
}

/**
 * 头部无缝 UV 贴图（对应球面参数映射，wrapS = RepeatWrapping 彻底消除接缝）：
 * - u = 0.75 (x = 384/512) → 局部 -Z 正脸中心
 * - u = 0.25 (x = 128/512) → 局部 +Z 后脑中心
 * - u = 0 / 1 (x = 0, 512) → 局部 -X 侧面；u = 0.5 (x = 256) → 局部 +X 侧面
 * - y = 0 → 头顶 +Y；y = 256 → 下巴 -Y
 */
function createHeadTexture(catId: CatId): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  const fx = 384; // -Z 正脸中心
  const bx = 128; // +Z 后脑中心

  if (catId === 'yuzi') {
    // 暖橘底色（头顶略浓，下颌过渡柔和暖奶油）
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#e37e26');
    g.addColorStop(0.54, '#ee9139');
    g.addColorStop(0.82, '#f5b164');
    g.addColorStop(1, '#fcf2df');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);

    // 柔和奶白下脸颊与下巴（沿正脸自然晕开）
    const cheekGrad = ctx.createRadialGradient(fx, 180, 12, fx, 174, 88);
    cheekGrad.addColorStop(0, 'rgba(254, 248, 234, 0.96)');
    cheekGrad.addColorStop(0.55, 'rgba(253, 242, 218, 0.72)');
    cheekGrad.addColorStop(1, 'rgba(238, 145, 57, 0)');
    ctx.fillStyle = cheekGrad;
    ctx.fillRect(fx - 105, 86, 210, 170);

    // 柔和淡淡暖腮红晕染（自然融进毛色，告别硬贴片）
    for (const s of [-1, 1] as const) {
      const blush = ctx.createRadialGradient(fx + s * 56, 152, 2, fx + s * 56, 152, 22);
      blush.addColorStop(0, 'rgba(243, 134, 126, 0.34)');
      blush.addColorStop(1, 'rgba(243, 134, 126, 0)');
      ctx.fillStyle = blush;
      ctx.fillRect(fx + s * 56 - 24, 128, 48, 48);
    }

    // 额头经典橘猫 M 形虎斑 + 头顶延展到后脑的焦糖虎斑纹
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#b95314';
    ctx.lineWidth = 10.5;
    ctx.beginPath();
    ctx.moveTo(fx, 34);
    ctx.lineTo(fx, 90);
    ctx.stroke();

    for (const s of [-1, 1] as const) {
      ctx.lineWidth = 9.5;
      ctx.beginPath();
      ctx.moveTo(fx + s * 16, 40);
      ctx.quadraticCurveTo(fx + s * 22, 66, fx + s * 14, 92);
      ctx.stroke();

      ctx.lineWidth = 8.5;
      ctx.beginPath();
      ctx.moveTo(fx + s * 32, 46);
      ctx.quadraticCurveTo(fx + s * 42, 68, fx + s * 34, 90);
      ctx.stroke();

      // 眼角外侧两条细巧虎斑颊纹
      ctx.lineWidth = 6.5;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(fx + s * 54, 126);
      ctx.quadraticCurveTo(fx + s * 78, 130, fx + s * 98, 122);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(fx + s * 58, 142);
      ctx.quadraticCurveTo(fx + s * 80, 146, fx + s * 102, 139);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 后脑勺三道经典焦糖虎斑纵纹（背面三视图一眼辨识）
    ctx.strokeStyle = '#bc5716';
    for (const offset of [-30, 0, 30]) {
      ctx.lineWidth = offset === 0 ? 12 : 9.5;
      ctx.beginPath();
      ctx.moveTo(bx + offset * 0.7, 36);
      ctx.quadraticCurveTo(bx + offset * 1.15, 118, bx + offset * 0.85, 206);
      ctx.stroke();
    }
    ctx.restore();

    paintSeamlessFur(ctx, 512, 256, '#ffd296', '#b85415', 3, 0.16, 860);
  } else if (catId === 'fantuan') {
    // 02 饭团：乌黑丝滑毛底 + 正脸倒 V 奶白面罩（精准对照三视图）
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#1f222a');
    g.addColorStop(0.65, '#272b35');
    g.addColorStop(1, '#1c1f27');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);

    // 柔和白脸罩（从鼻梁尖端呈柔和八字展开包住两腮与下巴）
    ctx.save();
    ctx.fillStyle = '#fbfaf5';
    ctx.beginPath();
    ctx.moveTo(fx, 108);
    ctx.quadraticCurveTo(fx - 26, 132, fx - 72, 152);
    ctx.quadraticCurveTo(fx - 86, 196, fx - 54, 240);
    ctx.lineTo(fx + 54, 240);
    ctx.quadraticCurveTo(fx + 86, 196, fx + 72, 152);
    ctx.quadraticCurveTo(fx + 26, 132, fx, 108);
    ctx.closePath();
    ctx.fill();

    // 黑白毛交界加极柔短毛羽化过渡
    ctx.strokeStyle = 'rgba(251, 250, 245, 0.45)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    paintSeamlessFur(ctx, 512, 256, '#464d60', '#0e1015', 13, 0.16, 820);
  } else if (catId === 'yuyuan') {
    // 03 芋圆：温柔奶雾蓝灰（三视图同款低饱和柔薰衣草蓝灰）
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#9995ad');
    g.addColorStop(0.55, '#a6a2b9');
    g.addColorStop(1, '#b4b0c5');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);

    // 脸颊与嘴周极柔和浅雾高光
    const soft = ctx.createRadialGradient(fx, 166, 10, fx, 166, 94);
    soft.addColorStop(0, 'rgba(218, 214, 232, 0.48)');
    soft.addColorStop(1, 'rgba(166, 162, 185, 0)');
    ctx.fillStyle = soft;
    ctx.fillRect(fx - 100, 72, 200, 180);

    paintSeamlessFur(ctx, 512, 256, '#c8c4da', '#726e86', 19, 0.2, 940);
  } else if (catId === 'lizi') {
    // 04 栗子（重点色暹罗）：暖奶杏头底 + 正脸椭圆深焦糖巧克力渐变面具
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#e8d4b7');
    g.addColorStop(0.55, '#f2e4cc');
    g.addColorStop(1, '#f7eddc');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);

    // 头顶微暖焦糖阴影
    const crown = ctx.createRadialGradient(fx, 44, 8, fx, 54, 96);
    crown.addColorStop(0, 'rgba(116, 76, 52, 0.28)');
    crown.addColorStop(1, 'rgba(232, 212, 183, 0)');
    ctx.fillStyle = crown;
    ctx.fillRect(0, 0, 512, 140);

    // 核心焦糖巧克力暹罗面具（柔和自然羽化过渡到浅杏脸边）
    const maskOuter = ctx.createRadialGradient(fx, 140, 20, fx, 140, 92);
    maskOuter.addColorStop(0, '#361f16');
    maskOuter.addColorStop(0.52, '#4a2d21');
    maskOuter.addColorStop(0.76, 'rgba(112, 74, 54, 0.56)');
    maskOuter.addColorStop(1, 'rgba(242, 228, 204, 0)');
    ctx.fillStyle = maskOuter;
    ctx.fillRect(fx - 108, 44, 216, 198);

    const maskCore = ctx.createRadialGradient(fx, 148, 8, fx, 148, 56);
    maskCore.addColorStop(0, '#2a1710');
    maskCore.addColorStop(0.72, 'rgba(54, 31, 22, 0.9)');
    maskCore.addColorStop(1, 'rgba(54, 31, 22, 0)');
    ctx.fillStyle = maskCore;
    ctx.fillRect(fx - 70, 88, 140, 120);

    paintSeamlessFur(ctx, 512, 256, '#fff8ec', '#7a523c', 23, 0.14, 760);
  } else {
    // 05 云朵：纯净奶白长毛底色，极淡柔粉脸颊光晕
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#fdfbf7');
    g.addColorStop(0.65, '#ffffff');
    g.addColorStop(1, '#f7f2ea');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);

    for (const s of [-1, 1] as const) {
      const blush = ctx.createRadialGradient(fx + s * 54, 152, 2, fx + s * 54, 152, 20);
      blush.addColorStop(0, 'rgba(246, 184, 192, 0.28)');
      blush.addColorStop(1, 'rgba(246, 184, 192, 0)');
      ctx.fillStyle = blush;
      ctx.fillRect(fx + s * 54 - 22, 130, 44, 44);
    }

    paintSeamlessFur(ctx, 512, 256, '#ffffff', '#e6ded2', 29, 0.15, 760);
  }

  // wrapS=RepeatWrapping 确保绕头一周零接缝
  return wrapTexture(c, 1, 1, false, true);
}

/**
 * 一体化雕塑躯干无缝 UV 贴图（对应 createSculptedTorsoGeometry）：
 * - u = 0.5 (x = 256) 为正背中心 +Y；u = 0 / 1 (x = 0, 512) 为正腹底中心 -Y
 * - u = 0.25 / 0.75 为左右体侧
 * - v = 0 (y = 256，canvas 下缘) 为胸前 -Z；v = 1 (y = 0，canvas 上缘) 为臀后 +Z
 * 注：CanvasTexture 默认 flipY = true，所以 canvas y=0 对应 v=1（臀后 +Z），y=256 对应 v=0（胸前 -Z）。
 */
function createBodyTexture(catId: CatId): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);

  if (catId === 'yuzi') {
    ctx.fillStyle = '#eb8c36';
    ctx.fillRect(0, 0, 512, 256);

    // 奶白胸兜 + 柔滑白腹（位于 u 接近 0 与 1 的两侧，以及胸前 y 靠近 256）
    const paintBellyBand = (centerX: number) => {
      const grad = ctx.createLinearGradient(centerX - 115, 0, centerX + 115, 0);
      grad.addColorStop(0, 'rgba(253, 245, 228, 0)');
      grad.addColorStop(0.26, 'rgba(253, 245, 228, 0.94)');
      grad.addColorStop(0.5, '#fdf7ea');
      grad.addColorStop(0.74, 'rgba(253, 245, 228, 0.94)');
      grad.addColorStop(1, 'rgba(253, 245, 228, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(centerX - 115, 34, 230, 222);
    };
    paintBellyBand(0);
    paintBellyBand(512);

    // 胸口奶白大围兜向上延伸（y 靠近 256 胸前端）
    const chestGrad = ctx.createLinearGradient(0, 170, 0, 256);
    chestGrad.addColorStop(0, 'rgba(253, 246, 231, 0)');
    chestGrad.addColorStop(0.55, 'rgba(253, 246, 231, 0.78)');
    chestGrad.addColorStop(1, '#fdf6e7');
    ctx.fillStyle = chestGrad;
    ctx.fillRect(0, 170, 150, 86);
    ctx.fillRect(362, 170, 150, 86);

    // 背部与体侧温暖焦糖虎斑斜纹（自然跨越脊背 u=0.5 向两侧延展）
    ctx.save();
    ctx.strokeStyle = '#bc5716';
    ctx.lineCap = 'round';
    const stripeYs = [46, 86, 126, 166, 202];
    for (let idx = 0; idx < stripeYs.length; idx++) {
      const sy = stripeYs[idx];
      const halfSpan = idx === 0 || idx === 4 ? 115 : 158;
      ctx.lineWidth = idx === 2 ? 17 : 14;
      ctx.globalAlpha = 0.88;
      ctx.beginPath();
      ctx.moveTo(256 - halfSpan, sy + 16);
      ctx.quadraticCurveTo(256, sy - 8, 256 + halfSpan, sy + 16);
      ctx.stroke();
    }
    // 脊背中心微深脊线
    const spineGrad = ctx.createLinearGradient(226, 0, 286, 0);
    spineGrad.addColorStop(0, 'rgba(185, 83, 20, 0)');
    spineGrad.addColorStop(0.5, 'rgba(185, 83, 20, 0.44)');
    spineGrad.addColorStop(1, 'rgba(185, 83, 20, 0)');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(226, 12, 60, 224);
    ctx.restore();

    paintSeamlessFur(ctx, 512, 256, '#ffd296', '#b85314', 5, 0.17, 880);
  } else if (catId === 'fantuan') {
    // 02 饭团：乌黑修长脊背 + 精致柔边白 V 领胸兜与白腹底（告别硬锥块！）
    ctx.fillStyle = '#232730';
    ctx.fillRect(0, 0, 512, 256);

    // 腹底自然雪白带（从胸前 V 领顺滑延伸到腹下）
    const paintTuxedoBelly = (cx: number) => {
      ctx.save();
      ctx.fillStyle = '#fbfaf5';
      ctx.beginPath();
      // 胸前宽大洁白围兜（y=256 处宽）向腹后顺滑收窄为纤细白肚
      ctx.moveTo(cx - 118, 256);
      ctx.quadraticCurveTo(cx - 86, 194, cx - 58, 124);
      ctx.quadraticCurveTo(cx - 38, 62, cx, 36);
      ctx.quadraticCurveTo(cx + 38, 62, cx + 58, 124);
      ctx.quadraticCurveTo(cx + 86, 194, cx + 118, 256);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    paintTuxedoBelly(0);
    paintTuxedoBelly(512);

    paintSeamlessFur(ctx, 512, 256, '#484f62', '#0f1116', 15, 0.16, 820);
  } else if (catId === 'yuyuan') {
    // 03 芋圆：均匀柔雾蓝灰绒毛（腹底略浅半度）
    ctx.fillStyle = '#a09cb3';
    ctx.fillRect(0, 0, 512, 256);
    const backShade = ctx.createLinearGradient(128, 0, 384, 0);
    backShade.addColorStop(0, 'rgba(136, 132, 155, 0)');
    backShade.addColorStop(0.5, 'rgba(128, 124, 148, 0.34)');
    backShade.addColorStop(1, 'rgba(136, 132, 155, 0)');
    ctx.fillStyle = backShade;
    ctx.fillRect(128, 0, 256, 256);
    paintSeamlessFur(ctx, 512, 256, '#c7c3d8', '#757189', 21, 0.2, 920);
  } else if (catId === 'lizi') {
    // 04 栗子：柔润奶油浅杏身，脊背微暖烤奶色
    ctx.fillStyle = '#f2e3cb';
    ctx.fillRect(0, 0, 512, 256);
    const backWarm = ctx.createLinearGradient(140, 0, 372, 0);
    backWarm.addColorStop(0, 'rgba(182, 144, 108, 0)');
    backWarm.addColorStop(0.5, 'rgba(176, 138, 102, 0.34)');
    backWarm.addColorStop(1, 'rgba(182, 144, 108, 0)');
    ctx.fillStyle = backWarm;
    ctx.fillRect(140, 20, 232, 210);
    paintSeamlessFur(ctx, 512, 256, '#fff8ed', '#c6a784', 25, 0.14, 740);
  } else {
    // 05 云朵：纯净蓬松雪白长毛躯干
    ctx.fillStyle = '#fcfaf5';
    ctx.fillRect(0, 0, 512, 256);
    paintSeamlessFur(ctx, 512, 256, '#ffffff', '#e6ddd0', 31, 0.15, 780);
  }

  return wrapTexture(c, 1, 1, false, true);
}

/** 橘猫环纹粗尾 / 暹罗焦糖渐变尾贴图（v=0 为尾根，v=1 为尾尖） */
function createTailTexture(catId: CatId): THREE.CanvasTexture | null {
  if (catId !== 'yuzi' && catId !== 'lizi') return null;
  const [c, ctx] = makeCanvas(256, 256);

  if (catId === 'yuzi') {
    ctx.fillStyle = '#eb8d37';
    ctx.fillRect(0, 0, 256, 256);
    // 经典橘猫 4 道清晰柔和焦糖虎斑环纹 + 奶油浅暖尾尖（canvas y=0 对应 v=1 尾尖）
    ctx.fillStyle = '#bc5515';
    for (const y of [46, 98, 150, 202]) {
      const grad = ctx.createLinearGradient(0, y - 16, 0, y + 16);
      grad.addColorStop(0, 'rgba(188, 85, 21, 0)');
      grad.addColorStop(0.32, 'rgba(188, 85, 21, 0.94)');
      grad.addColorStop(0.68, 'rgba(188, 85, 21, 0.94)');
      grad.addColorStop(1, 'rgba(188, 85, 21, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y - 16, 256, 32);
    }
    const tip = ctx.createLinearGradient(0, 0, 0, 38);
    tip.addColorStop(0, '#fdf4e2');
    tip.addColorStop(0.7, 'rgba(253, 244, 226, 0.65)');
    tip.addColorStop(1, 'rgba(235, 141, 55, 0)');
    ctx.fillStyle = tip;
    ctx.fillRect(0, 0, 256, 38);
    paintSeamlessFur(ctx, 256, 256, '#ffd296', '#b65213', 53, 0.16, 420);
  } else {
    // 04 栗子：尾根暖杏渐变到整段深巧克力焦糖
    const g = ctx.createLinearGradient(0, 256, 0, 0);
    g.addColorStop(0, '#d8be9e');
    g.addColorStop(0.22, '#694331');
    g.addColorStop(0.55, '#3b241a');
    g.addColorStop(1, '#2a1811');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    paintSeamlessFur(ctx, 256, 256, '#7a523e', '#1e100b', 59, 0.16, 380);
  }

  return wrapTexture(c, 1, 1, false, true);
}

/** 04 栗子（重点色暹罗）四肢垂直渐变贴图：上腿暖奶油杏 → 小腿与脚爪深焦糖黑棕 */
function createSiameseLegTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#f0e0c7');
  g.addColorStop(0.32, '#e2caab');
  g.addColorStop(0.58, '#774c37');
  g.addColorStop(0.8, '#3d241a');
  g.addColorStop(1, '#2b1811');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  paintSeamlessFur(ctx, 128, 256, '#f7ecda', '#22130d', 47, 0.14, 240);
  return wrapTexture(c, 1, 1, false, true);
}

/**
 * 水润高占比立体虹膜眼珠贴图（克制细窄眼白边，放大晶莹虹膜，彻底消除惊恐瞪眼感）：
 * - 01 柚子：暖金琥珀大圆眼
 * - 02 饭团：清亮翡翠绿杏仁眼
 * - 03 芋圆：温润金棕琥珀眼（配合上垂薄弧眼睑呈现淡定半眯）
 * - 04 栗子：剔透亮天蓝宝石油画眼
 * - 05 云朵：柔翠碧玉绿眼
 */
function createEyeTexture(
  catId: CatId,
  outerHex: string,
  innerHex: string,
  mirror: boolean,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  // 柔和微暖白眼底（仅在极外边缘隐约透出一圈细柔眼白，绝不抢戏）
  const scleraGrad = ctx.createRadialGradient(cx, cy, 88, cx, cy, 128);
  scleraGrad.addColorStop(0, '#fffef9');
  scleraGrad.addColorStop(0.86, '#f4efe6');
  scleraGrad.addColorStop(1, '#d8d0c4');
  ctx.fillStyle = scleraGrad;
  ctx.fillRect(0, 0, 256, 256);

  // 高占比大虹膜（半径 110 / 128 ≈ 86%，像皮克斯猫咪水汪汪大眼睛）
  const irisR = catId === 'lizi' ? 112 : catId === 'yuyuan' ? 108 : 110;
  const irisGrad = ctx.createRadialGradient(cx, cy + 12, 16, cx, cy, irisR);
  irisGrad.addColorStop(0, innerHex);
  irisGrad.addColorStop(0.62, innerHex);
  irisGrad.addColorStop(0.9, outerHex);
  irisGrad.addColorStop(1, '#1d1512');

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.fillStyle = irisGrad;
  ctx.fill();
  ctx.clip();

  // 细腻放射状虹膜光丝
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(20,12,8,0.14)';
    ctx.lineWidth = i % 3 === 0 ? 3.2 : 1.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 32, cy + Math.sin(a) * 32);
    ctx.lineTo(cx + Math.cos(a) * irisR, cy + Math.sin(a) * irisR);
    ctx.stroke();
  }

  // 虹膜下半部晶莹月牙透光
  const glow = ctx.createRadialGradient(cx, cy + irisR * 0.44, 6, cx, cy + irisR * 0.36, irisR * 0.62);
  glow.addColorStop(0, 'rgba(255,255,255,0.72)');
  glow.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);

  // 顶部柔和自然睫毛投影
  const topShadow = ctx.createLinearGradient(0, cy - irisR, 0, cy - irisR * 0.05);
  topShadow.addColorStop(0, 'rgba(18,12,10,0.58)');
  topShadow.addColorStop(0.55, 'rgba(18,12,10,0.16)');
  topShadow.addColorStop(1, 'rgba(18,12,10,0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(0, cy - irisR, 256, irisR);

  // 灵动黑瞳孔
  const pupilRx = catId === 'fantuan' || catId === 'yunduo' ? 44 : catId === 'yuyuan' ? 48 : 54;
  const pupilRy = catId === 'fantuan' || catId === 'yunduo' ? 60 : 56;
  ctx.fillStyle = '#141116';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2, pupilRx, pupilRy, 0, 0, Math.PI * 2);
  ctx.fill();

  // 双重聚光星芒高光
  const dir = mirror ? -1 : 1;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(cx + dir * 32, cy - 34, 22, 17, -0.35 * dir, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 0.88;
  ctx.beginPath();
  ctx.arc(cx - dir * 30, cy + 32, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();

  // 柔和深棕/墨黑虹膜外缘收边
  ctx.strokeStyle = 'rgba(28, 20, 18, 0.78)';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.stroke();

  return wrapTexture(c, 1, 1, true, true);
}

export function createCatTextureBundle(catId: CatId): CatTextureBundle {
  const def = getCatDefinition(catId);
  const p = def.palette;

  const furPrimary =
    catId === 'fantuan'
      ? createFurTexture('#242730', '#414756', '#12141a', 11, 0.18)
      : catId === 'yunduo'
        ? createFurTexture('#fcfaf5', '#ffffff', '#e8dfd2', 29, 0.14)
        : catId === 'yuyuan'
          ? createFurTexture('#a29eb5', '#c1bdd2', '#7c7890', 17, 0.2)
          : catId === 'lizi'
            ? createFurTexture('#f1e2ca', '#fcf3e4', '#d8bf9e', 23, 0.14)
            : createFurTexture('#ec8d36', '#f9af60', '#c7641a', 7, 0.18);

  const furSecondary =
    catId === 'lizi'
      ? createFurTexture('#3a231a', '#5b392a', '#24140e', 37, 0.18)
      : catId === 'fantuan'
        ? createFurTexture('#1c1e26', '#353a48', '#0f1116', 41, 0.18)
        : catId === 'yunduo'
          ? createFurTexture('#f3ede4', '#ffffff', '#e2d9cb', 43, 0.14)
          : createFurTexture(p.secondary, p.primary, '#4e2d18', 31, 0.16);

  const headMap = createHeadTexture(catId);
  const bodyMap = createBodyTexture(catId);
  const tailMap = createTailTexture(catId);
  const legPointMap = catId === 'lizi' ? createSiameseLegTexture() : null;
  const eyeLeft = createEyeTexture(catId, p.eyeOuter, p.eyeInner, false);
  const eyeRight = createEyeTexture(catId, p.eyeOuter, p.eyeInner, true);

  const all: THREE.CanvasTexture[] = [furPrimary, furSecondary, headMap, bodyMap, eyeLeft, eyeRight];
  if (tailMap) all.push(tailMap);
  if (legPointMap) all.push(legPointMap);

  return {
    furPrimary,
    furSecondary,
    headMap,
    bodyMap,
    tailMap,
    legPointMap,
    eyeLeft,
    eyeRight,
    dispose(): void {
      for (const tex of all) tex.dispose();
    },
  };
}
