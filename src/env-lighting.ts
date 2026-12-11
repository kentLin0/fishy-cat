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
 * 异步预编译天空 PMREM 卷积着色器并生成环境贴图，供冷启动与主线程 CPU 构段并行重叠。
 */
export async function createWarmSkyEnvironmentAsync(
  renderer: THREE.WebGLRenderer,
): Promise<THREE.Texture> {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const { envScene, disposeScene } = buildWarmSkyScene();

  type PmremInternal = THREE.PMREMGenerator & {
    _setSize?: (cubeSize: number) => void;
    _allocateTargets?: () => THREE.WebGLRenderTarget;
    _ggxMaterial?: THREE.Material | null;
    _lodMeshes?: THREE.Mesh[];
  };
  const internal = pmrem as PmremInternal;
  if (
    typeof renderer.compileAsync === 'function' &&
    typeof internal._setSize === 'function' &&
    typeof internal._allocateTargets === 'function'
  ) {
    let preTarget: THREE.WebGLRenderTarget | null = null;
    try {
      internal._setSize(256);
      preTarget = internal._allocateTargets();
      const warmScene = new THREE.Scene();
      envScene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          warmScene.add(new THREE.Mesh(obj.geometry, obj.material));
        }
      });
      if (internal._ggxMaterial && internal._lodMeshes?.[1]) {
        warmScene.add(new THREE.Mesh(internal._lodMeshes[1].geometry, internal._ggxMaterial));
      }
      const prevTone = renderer.toneMapping;
      const prevCs = renderer.outputColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      const compileTask = renderer.compileAsync(
        warmScene,
        new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      );
      renderer.toneMapping = prevTone;
      renderer.outputColorSpace = prevCs;
      await compileTask.catch(() => {});
    } catch {
      /* 若内部结构差异则安全回退同步编译 */
    } finally {
      preTarget?.dispose();
    }
  }

  const target = pmrem.fromScene(envScene);
  disposeScene();
  pmrem.dispose();
  return target.texture;
}

export interface HorizonBackdropHandle {
  group: THREE.Group;
  applyTint(skyColor: string | THREE.Color): void;
  dispose(): void;
}

/**
 * 街道远端柔和分层剪影（远山、屋脊与暖云光晕）：
 * 使用 fog: false 消融远裁切感，仅占 3 个 Draw Calls 且随相机锚点同步移动。
 */
export function createHorizonBackdrop(geo: GeometryTracker): HorizonBackdropHandle {
  const group = new THREE.Group();

  const farHillsShape = new THREE.Shape();
  farHillsShape.moveTo(-125, -4);
  farHillsShape.lineTo(-125, 11);
  farHillsShape.quadraticCurveTo(-86, 23, -44, 13);
  farHillsShape.quadraticCurveTo(-6, 4, 34, 18);
  farHillsShape.quadraticCurveTo(78, 25, 125, 12);
  farHillsShape.lineTo(125, -4);
  farHillsShape.closePath();

  const townSilhouetteShape = new THREE.Shape();
  townSilhouetteShape.moveTo(-110, -4);
  const profile: Array<[number, number]> = [
    [-110, 5.5], [-96, 5.5], [-89, 10.5], [-82, 5.5],
    [-68, 5.5], [-68, 8.2], [-61, 11.4], [-54, 8.2], [-54, 5.5],
    [-40, 5.5], [-33, 9.2], [-26, 5.5],
    [-12, 5.5], [-7, 7.6], [-2, 5.5],
    [12, 5.5], [19, 10.8], [26, 5.5],
    [41, 5.5], [47, 8.8], [53, 5.5],
    [69, 5.5], [76, 11.2], [83, 5.5],
    [98, 5.5], [110, 6.2], [110, -4],
  ];
  for (const [px, py] of profile) {
    townSilhouetteShape.lineTo(px, py);
  }
  townSilhouetteShape.closePath();

  const hillsGeo = geo.track(new THREE.ShapeGeometry(farHillsShape));
  const townGeo = geo.track(new THREE.ShapeGeometry(townSilhouetteShape));
  const hazeGeo = geo.track(new THREE.PlaneGeometry(260, 26));

  const hillsMat = new THREE.MeshBasicMaterial({
    color: '#d4ccb8',
    transparent: true,
    opacity: 0.42,
    fog: false,
    depthWrite: false,
  });
  const townMat = new THREE.MeshBasicMaterial({
    color: '#c9bba3',
    transparent: true,
    opacity: 0.48,
    fog: false,
    depthWrite: false,
  });
  const hazeMat = new THREE.MeshBasicMaterial({
    color: '#fff7e5',
    transparent: true,
    opacity: 0.36,
    fog: false,
    depthWrite: false,
  });

  const hillsMesh = new THREE.Mesh(hillsGeo, hillsMat);
  hillsMesh.position.set(0, -1, -8);

  const townMesh = new THREE.Mesh(townGeo, townMat);
  townMesh.position.set(0, -1, 0);

  const hazeMesh = new THREE.Mesh(hazeGeo, hazeMat);
  hazeMesh.position.set(0, 7.5, -14);

  group.add(hazeMesh, hillsMesh, townMesh);
  group.position.set(0, 0, -116);

  const baseSky = new THREE.Color('#f7eed8');
  const hillsTarget = new THREE.Color('#b6c2a8');
  const townTarget = new THREE.Color('#b4a088');
  const warmGlow = new THREE.Color('#fff9ea');

  return {
    group,
    applyTint(skyColor: string | THREE.Color) {
      if (typeof skyColor === 'string') baseSky.set(skyColor);
      else baseSky.copy(skyColor);
      hillsMat.color.copy(baseSky).lerp(hillsTarget, 0.38);
      townMat.color.copy(baseSky).lerp(townTarget, 0.44);
      hazeMat.color.copy(baseSky).lerp(warmGlow, 0.45);
    },
    dispose() {
      hillsMat.dispose();
      townMat.dispose();
      hazeMat.dispose();
    },
  };
}
