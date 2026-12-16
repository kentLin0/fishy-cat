import * as THREE from 'three';
import type { GeometryTracker } from './geometry';

function buildWarmSkyScene(): { envScene: THREE.Scene; disposeScene: () => void } {
  const envScene = new THREE.Scene();
  const skyGeo = new THREE.SphereGeometry(20, 24, 16);
  const pos = skyGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const topCol = new THREE.Color('#dceeff');
  const horizonCol = new THREE.Color('#fff5dd');
  const groundCol = new THREE.Color('#c5bc9e');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i) / 20;
    if (ny >= 0) {
      tmp.lerpColors(horizonCol, topCol, Math.pow(ny, 0.65));
    } else {
      tmp.lerpColors(horizonCol, groundCol, Math.min(1, Math.pow(-ny, 0.7)));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const skyMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  envScene.add(skyDome);

  const sunOrbGeo = new THREE.SphereGeometry(1.6, 12, 10);
  const sunOrbMat = new THREE.MeshBasicMaterial({ color: '#fff4d2' });
  const sunOrb = new THREE.Mesh(sunOrbGeo, sunOrbMat);
  sunOrb.position.set(-10, 12, 9);
  envScene.add(sunOrb);

  const disposeScene = () => {
    skyGeo.dispose();
    skyMat.dispose();
    sunOrbGeo.dispose();
    sunOrbMat.dispose();
  };
  return { envScene, disposeScene };
}

/**
 * 基于 PMREM 生成离线零网络暖阳天空环境贴图：
 * 为冰床、蓝鱼、金鱼与金属防盗网头提供柔和高光环境反射，同时绝不冲淡软黏土哑光温润质感。
 */
export function createWarmSkyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const { envScene, disposeScene } = buildWarmSkyScene();
  const target = pmrem.fromScene(envScene);
  disposeScene();
  pmrem.dispose();
  return target.texture;
}

/**
 * 异步创建暖阳天空 PMREM 环境贴图：
 * 先让出一次事件循环避免阻塞 loading 幕布首绘，再安全通过标准公开接口 pmrem.fromScene 生成，
 * 避免提前销毁异步 compileAsync 仍在轮询中的私有材质引发未捕获异常。
 */
export async function createWarmSkyEnvironmentAsync(
  renderer: THREE.WebGLRenderer,
): Promise<THREE.Texture> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  return createWarmSkyEnvironment(renderer);
}

export interface HorizonBackdropHandle {
  group: THREE.Group;
  applyTint(skyColor: string | THREE.Color): void;
  setFacingReversed(reversed: boolean): void;
  dispose(): void;
}

function createHorizonFadeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.34)');
  grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.68)');
  grad.addColorStop(0.84, 'rgba(255, 255, 255, 0.42)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** 生成纵向上实下虚的透明渐变 Alpha 贴图，令远山与港口剪影底座自然溶入地面雾层、彻底杜绝水平硬切线 */
function createSilhouetteBaseFadeAlphaMap(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // Plane/Shape UV 在底部为低 V（CanvasTexture 默认 flipY = true），y <= 1.2 即 v <= 0.40（Canvas stop >= 0.60）彻底归零柔和渐隐
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.36, '#ffffff');
  grad.addColorStop(0.50, '#777777');
  grad.addColorStop(0.60, '#000000');
  grad.addColorStop(1, '#000000');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 街道远端柔和分层海港鱼市剪影（双湾远山、鱼市双柱木牌楼拱门、海港灯塔与垂直羽化雾纱）：
 * 消除紫夜水平硬切线与梯形锯齿块，并在街巷尽头提供优雅柔和的海港地标剪影。
 */
export function createHorizonBackdrop(geo: GeometryTracker): HorizonBackdropHandle {
  const group = new THREE.Group();

  const farHillsShape = new THREE.Shape();
  farHillsShape.moveTo(-165, -10);
  farHillsShape.lineTo(-165, 11);
  farHillsShape.quadraticCurveTo(-112, 23, -58, 12.5);
  farHillsShape.quadraticCurveTo(-10, 5.5, 42, 18.5);
  farHillsShape.quadraticCurveTo(98, 25, 165, 11.5);
  farHillsShape.lineTo(165, -10);
  farHillsShape.closePath();

  // 使用缓坡连绵的海港城镇曲线搭配中央木牌楼与右侧灯塔，避免尖锐三角折线多边形块感
  const townSilhouetteShape = new THREE.Shape();
  townSilhouetteShape.moveTo(-156, -10);
  townSilhouetteShape.lineTo(-156, 5.8);
  townSilhouetteShape.quadraticCurveTo(-132, 8.6, -110, 6.2);
  townSilhouetteShape.quadraticCurveTo(-84, 9.8, -62, 6.4);
  townSilhouetteShape.quadraticCurveTo(-38, 9.2, -12.5, 6.0);

  // 柔和圆润的绘本港湾拱门飞檐与圆顶灯塔轮廓，杜绝竖屏窄视场出现折线梯形硬块
  townSilhouetteShape.quadraticCurveTo(-11.2, 6.2, -10.0, 8.6);
  townSilhouetteShape.quadraticCurveTo(-9.4, 11.2, -6.2, 11.4);
  townSilhouetteShape.quadraticCurveTo(-4.8, 11.2, -4.5, 9.2);
  townSilhouetteShape.quadraticCurveTo(0, 10.6, 4.5, 9.2);
  townSilhouetteShape.quadraticCurveTo(4.8, 11.2, 6.2, 11.4);
  townSilhouetteShape.quadraticCurveTo(9.4, 11.2, 10.0, 8.6);
  townSilhouetteShape.quadraticCurveTo(11.6, 6.0, 21.8, 6.4);
  townSilhouetteShape.quadraticCurveTo(22.9, 10.8, 23.2, 14.8);
  townSilhouetteShape.quadraticCurveTo(25.0, 17.8, 26.8, 14.8);
  townSilhouetteShape.quadraticCurveTo(27.2, 10.6, 28.2, 6.5);
  townSilhouetteShape.quadraticCurveTo(56, 9.4, 82, 6.4);
  townSilhouetteShape.quadraticCurveTo(118, 10.2, 156, 6.2);
  townSilhouetteShape.lineTo(156, -10);
  townSilhouetteShape.closePath();

  const normalizeShapeUv = (geom: THREE.ShapeGeometry, minY: number, maxY: number): void => {
    const pos = geom.attributes.position;
    const uv = geom.attributes.uv;
    if (!pos || !uv) return;
    const spanY = Math.max(0.01, maxY - minY);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const u = (pos.getX(i) + 165) / 330;
      const v = THREE.MathUtils.clamp((y - minY) / spanY, 0, 1);
      uv.setXY(i, u, v);
    }
    uv.needsUpdate = true;
  };

  const hillsGeo = geo.track(new THREE.ShapeGeometry(farHillsShape, 18));
  normalizeShapeUv(hillsGeo, -10, 24);
  const townGeo = geo.track(new THREE.ShapeGeometry(townSilhouetteShape, 18));
  normalizeShapeUv(townGeo, -10, 18);
  const hazeGeo = geo.track(new THREE.PlaneGeometry(340, 38));
  const lampGeo = geo.track(new THREE.SphereGeometry(0.95, 12, 10));
  const hazeAlphaTex = createHorizonFadeTexture();
  const baseFadeAlpha = createSilhouetteBaseFadeAlphaMap();

  const hillsMat = new THREE.MeshBasicMaterial({
    color: '#9db4ac',
    alphaMap: baseFadeAlpha ?? undefined,
    transparent: true,
    opacity: 0.68,
    fog: false,
    depthWrite: false,
  });
  const townMat = new THREE.MeshBasicMaterial({
    color: '#9e8b76',
    alphaMap: baseFadeAlpha ?? undefined,
    transparent: true,
    opacity: 0.78,
    fog: false,
    depthWrite: false,
  });
  const hazeMat = new THREE.MeshBasicMaterial({
    color: '#fff7e5',
    map: hazeAlphaTex ?? undefined,
    transparent: true,
    opacity: 0.15,
    fog: false,
    depthWrite: false,
  });
  const lampMat = new THREE.MeshBasicMaterial({
    color: '#ffe48a',
    transparent: true,
    opacity: 0.92,
    fog: false,
    depthWrite: false,
  });

  // 超低面数远景无缝地面延续裙边（仅 3 个水平面，开启 fog 自然消融到雾远端，彻底杜绝游玩俯视角与横/竖屏远景断头崖）
  const skirtGrassGeo = geo.track(new THREE.PlaneGeometry(340, 160));
  skirtGrassGeo.rotateX(-Math.PI / 2);
  const skirtWalkGeo = geo.track(new THREE.PlaneGeometry(14.2, 160));
  skirtWalkGeo.rotateX(-Math.PI / 2);
  const skirtRoadGeo = geo.track(new THREE.PlaneGeometry(6.4, 160));
  skirtRoadGeo.rotateX(-Math.PI / 2);

  const skirtGrassBase = new THREE.Color('#9ec468');
  const skirtWalkBase = new THREE.Color('#e6dcc8');
  const skirtRoadBase = new THREE.Color('#edd7a8');
  const skirtGrassMat = new THREE.MeshBasicMaterial({ color: skirtGrassBase, fog: true });
  const skirtWalkMat = new THREE.MeshBasicMaterial({ color: skirtWalkBase, fog: true });
  const skirtRoadMat = new THREE.MeshBasicMaterial({ color: skirtRoadBase, fog: true });

  // 紫夜/黄昏专属暖金满月晕光 + 稀疏柔亮星点（纯天空远景装饰，零主光污染，日间自动隐藏）
  let moonHaloTex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const mc = document.createElement('canvas');
    mc.width = 128;
    mc.height = 128;
    const mctx = mc.getContext('2d');
    if (mctx) {
      const grad = mctx.createRadialGradient(64, 64, 14, 64, 64, 62);
      grad.addColorStop(0, 'rgba(255, 245, 198, 0.96)');
      grad.addColorStop(0.28, 'rgba(255, 224, 142, 0.62)');
      grad.addColorStop(0.62, 'rgba(255, 194, 108, 0.18)');
      grad.addColorStop(1, 'rgba(255, 180, 96, 0)');
      mctx.fillStyle = grad;
      mctx.fillRect(0, 0, 128, 128);
    }
    moonHaloTex = new THREE.CanvasTexture(mc);
    moonHaloTex.colorSpace = THREE.SRGBColorSpace;
  }
  const moonGlowGeo = geo.track(new THREE.PlaneGeometry(18, 18));
  const moonDiscGeo = geo.track(new THREE.CircleGeometry(3.1, 24));
  const moonGlowMat = new THREE.MeshBasicMaterial({
    color: '#ffe8a8',
    map: moonHaloTex ?? undefined,
    transparent: true,
    opacity: 0,
    fog: false,
    depthWrite: false,
  });
  const moonDiscMat = new THREE.MeshBasicMaterial({
    color: '#fff6d2',
    transparent: true,
    opacity: 0,
    fog: false,
    depthWrite: false,
  });
  const moonGlow = new THREE.Mesh(moonGlowGeo, moonGlowMat);
  moonGlow.position.set(-31, 31.5, -17.2);
  moonGlow.visible = false;
  const moonDisc = new THREE.Mesh(moonDiscGeo, moonDiscMat);
  moonDisc.position.set(-31, 31.5, -17.0);
  moonDisc.visible = false;

  const starCoords: Array<[number, number, number]> = [
    [-58, 31, -18], [-44, 34, -19], [-18, 33, -18.5], [-4, 29, -17.8], [14, 34, -19],
    [32, 30, -18.2], [48, 32, -18.6], [64, 27, -18.2], [-70, 25, -18.5], [-36, 22, -17.5],
    [22, 23, -17.6], [56, 22, -18.0], [-11, 26, -18.4], [8, 27, -18.3], [-52, 24, -18.0],
    [38, 26, -18.1], [74, 30, -18.8], [-78, 29, -18.9],
  ];
  const starGeo = geo.track(new THREE.BufferGeometry());
  const starPos = new Float32Array(starCoords.length * 3);
  starCoords.forEach(([sx, sy, sz], i) => {
    starPos[i * 3] = sx;
    starPos[i * 3 + 1] = sy;
    starPos[i * 3 + 2] = sz;
  });
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: '#fff4ce',
    size: 2.2,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0,
    fog: false,
    depthWrite: false,
  });
  const nightStars = new THREE.Points(starGeo, starMat);
  nightStars.visible = false;

  const skirtGrass = new THREE.Mesh(skirtGrassGeo, skirtGrassMat);
  skirtGrass.position.set(0, -0.09, 76);
  const skirtWalk = new THREE.Mesh(skirtWalkGeo, skirtWalkMat);
  skirtWalk.position.set(0, -0.06, 76);
  const skirtRoad = new THREE.Mesh(skirtRoadGeo, skirtRoadMat);
  skirtRoad.position.set(0, -0.04, 76);

  const hillsMesh = new THREE.Mesh(hillsGeo, hillsMat);
  hillsMesh.position.set(0, -1.2, -8);

  const townMesh = new THREE.Mesh(townGeo, townMat);
  townMesh.position.set(0, -1.2, 0);

  const hazeMesh = new THREE.Mesh(hazeGeo, hazeMat);
  hazeMesh.position.set(0, 12.5, -14);

  const lighthouseLamp = new THREE.Mesh(lampGeo, lampMat);
  lighthouseLamp.position.set(25.0, 14.2, 0.3);

  group.add(skirtGrass, skirtWalk, skirtRoad, hazeMesh, nightStars, moonGlow, moonDisc, hillsMesh, townMesh, lighthouseLamp);
  group.position.set(0, 0, -138);

  const baseSky = new THREE.Color('#f7eed8');
  const hillsTarget = new THREE.Color('#86a49d');
  const townTarget = new THREE.Color('#877461');
  const nightDeep = new THREE.Color('#191632');
  const dayGlow = new THREE.Color('#fff9ea');
  const duskGroundTint = new THREE.Color('#2b274c');

  return {
    group,
    applyTint(skyColor: string | THREE.Color) {
      if (typeof skyColor === 'string') baseSky.set(skyColor);
      else baseSky.copy(skyColor);
      const luma = baseSky.r * 0.299 + baseSky.g * 0.587 + baseSky.b * 0.114;
      const nightW = THREE.MathUtils.clamp((0.55 - luma) / 0.38, 0, 1);
      skirtGrassMat.color.copy(skirtGrassBase).lerp(duskGroundTint, nightW * 0.72);
      skirtWalkMat.color.copy(skirtWalkBase).lerp(duskGroundTint, nightW * 0.68);
      skirtRoadMat.color.copy(skirtRoadBase).lerp(duskGroundTint, nightW * 0.64);
      if (luma < 0.35) {
        // 暮夜场景提亮远山与街市轮廓剪影层次，搭配远方灯塔暖灯避免街尾空黑
        hillsMat.color.set('#34325e');
        hillsMat.opacity = 0.62;
        townMat.color.set('#443e6b');
        townMat.opacity = 0.74;
        hazeMat.color.copy(baseSky);
        hazeMat.opacity = 0.52;
        lampMat.color.set('#ffe27a');
        lampMat.opacity = 0.88;
      } else {
        // 白昼保留清淡柔和的远山青黛与海港牌楼剪影，压降灰白雾幕避免远端一片发白
        hillsMat.color.copy(baseSky).lerp(hillsTarget, 0.56);
        hillsMat.opacity = 0.82;
        townMat.color.copy(baseSky).lerp(townTarget, 0.60);
        townMat.opacity = 0.90;
        hazeMat.color.copy(baseSky).lerp(dayGlow, 0.12);
        hazeMat.opacity = 0.08;
        lampMat.color.set(luma < 0.62 ? '#ffd166' : '#fff5cf');
        lampMat.opacity = luma < 0.62 ? 0.88 : 0.42;
      }
      const showNightSky = nightW > 0.04;
      moonGlow.visible = showNightSky;
      moonDisc.visible = showNightSky;
      nightStars.visible = showNightSky;
      // 深夜关隐藏孤立悬空黄点灯塔，保证紫夜天空仅留干净满月与繁星
      lighthouseLamp.visible = luma >= 0.35;
      if (showNightSky) {
        moonGlowMat.opacity = 0.88 * nightW;
        moonDiscMat.opacity = 0.94 * nightW;
        starMat.opacity = 0.78 * nightW;
      }
    },
    setFacingReversed(reversed: boolean) {
      const mx = reversed ? 31 : -31;
      moonGlow.position.x = mx;
      moonDisc.position.x = mx;
    },
    dispose() {
      hillsMat.dispose();
      townMat.dispose();
      hazeMat.dispose();
      lampMat.dispose();
      moonGlowMat.dispose();
      moonDiscMat.dispose();
      starMat.dispose();
      moonHaloTex?.dispose();
      skirtGrassMat.dispose();
      skirtWalkMat.dispose();
      skirtRoadMat.dispose();
      hazeAlphaTex?.dispose();
      baseFadeAlpha?.dispose();
    },
  };
}
