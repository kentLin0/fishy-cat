import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadGltfWithRetry } from './glb-loader-retry';
import fish from './assets/models/market-fish.glb?url';
import gold from './assets/models/market-gold.glb?url';
import bread from './assets/models/market-bread.glb?url';
import orange from './assets/models/market-orange.glb?url';
import leaf from './assets/models/market-leaf.glb?url';
import celery from './assets/models/market-celery.glb?url';

const urls = { fish, bread, orange, leaf, celery, gold };
export type MarketProp = keyof typeof urls;

/** 每个世界只解码一套道具；摊位、猫嘴和投掷物各自保留原有的动画挂点。 */
export class MarketProps {
  private readonly models = new Map<MarketProp, THREE.Group>();
  private readonly placeholders = new Map<MarketProp, THREE.Group>();
  private readonly waiting = new Map(
    (Object.keys(urls) as MarketProp[]).map(kind => [kind, new Set<THREE.Group>()]),
  );
  private goldAura?: THREE.SpriteMaterial;
  private loading?: Promise<void>;
  private readonly inflight = new Map<MarketProp, Promise<void>>();
  private readonly loader = new GLTFLoader();
  private disposed = false;

  constructor(private readonly fallback: (kind: MarketProp) => THREE.Object3D) {}

  create(kind: MarketProp, length: number): THREE.Group {
    const root = new THREE.Group();
    root.name = `market-${kind}`;
    const mount = new THREE.Group();
    mount.scale.setScalar(length);
    mount.updateMatrix();
    mount.matrixAutoUpdate = false;
    root.add(mount);
    const loaded = this.models.get(kind);
    if (loaded) {
      mount.add(loaded.clone());
    } else {
      let placeholder = this.placeholders.get(kind);
      if (!placeholder) {
        placeholder = this.fit(this.fallback(kind));
        this.placeholders.set(kind, placeholder);
      }
      mount.add(placeholder.clone());
      this.waiting.get(kind)?.add(mount);
    }
    return root;
  }

  /** 一张共享贴图把暖光和四芒高光画在鱼周围；不加灯、粒子或逐帧朝向计算。 */
  createGoldAura(width: number): THREE.Sprite {
    if (!this.goldAura) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext('2d')!;
      const glow = ctx.createRadialGradient(128, 128, 0, 128, 128, 126);
      glow.addColorStop(0, '#ffde7252');
      glow.addColorStop(0.32, '#fff29c62');
      glow.addColorStop(0.49, '#ffca4368');
      glow.addColorStop(0.70, '#ffa5163a');
      glow.addColorStop(1, '#ffae2000');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, 256, 256);
      for (const [x, y, r] of [[61, 93, 21], [185, 66, 15], [202, 152, 12]]) {
        ctx.beginPath(); ctx.moveTo(x, y - r);
        for (let i = 1; i < 8; i++) {
          const angle = i * Math.PI / 4 - Math.PI / 2, radius = i % 2 ? r * 0.23 : r;
          ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
        }
        ctx.closePath(); ctx.fillStyle = '#fffbc6'; ctx.fill();
      }
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      this.goldAura = new THREE.SpriteMaterial({
        map,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        toneMapped: false,
      });
    }
    const aura = new THREE.Sprite(this.goldAura);
    aura.name = 'gold-fish-aura'; aura.scale.set(width * 0.68, width * 0.54, 1);
    aura.updateMatrix(); aura.matrixAutoUpdate = false;
    return aura;
  }

  /** 仅等待指定核心道具 GLB（如首屏鱼摊大青鱼），消除揭幕瞬间几何鱼替身 */
  preloadEssential(kinds: readonly MarketProp[], anisotropy: number): Promise<void> {
    return Promise.all(kinds.map((k) => this.loadKind(k, anisotropy))).then(() => undefined);
  }

  preload(anisotropy: number): Promise<void> {
    return (this.loading ??= this.loadAll(anisotropy));
  }

  private loadKind(kind: MarketProp, anisotropy: number): Promise<void> {
    if (this.models.has(kind) || this.disposed) return Promise.resolve();
    const existing = this.inflight.get(kind);
    if (existing) return existing;
    const loader = this.loader;
    const task = (async () => {
      try {
        const { scene } = await loadGltfWithRetry(loader, urls[kind]);
        if (this.disposed) {
          this.releaseModel(scene);
          return;
        }
        // 游戏内的叼鱼、叼面包动画沿 Z 轴摆动，作者模型的长轴为 X。
        if (kind === 'fish' || kind === 'gold' || kind === 'bread') scene.rotation.y = -Math.PI / 2;
        scene.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          node.castShadow = false;
          node.receiveShadow = true;
          node.userData.noCastShadow = true;
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          for (const mat of materials) {
            if (mat.map) mat.map.anisotropy = anisotropy;
            if (kind === 'gold' && mat instanceof THREE.MeshStandardMaterial) {
              // 棚下没有环境反射，不能让金属鱼身在最亮的光晕中央变成褐色剪影。
              mat.metalness = Math.min(mat.metalness, 0.32);
              mat.emissiveMap = mat.map;
              mat.emissive.set('#ffe19a');
              mat.emissiveIntensity = 0.48;
            }
          }
        });
        const model = this.fit(scene);
        model.name = `glb-${kind}`;
        this.models.set(kind, model);
        for (const mount of this.waiting.get(kind) ?? []) mount.clear().add(model.clone());
      } catch (error) {
        console.warn(`[MarketProps] ${kind} 加载失败，使用备用外观`, error);
      } finally {
        this.waiting.delete(kind);
        this.inflight.delete(kind);
      }
    })();
    this.inflight.set(kind, task);
    return task;
  }

  private async loadAll(anisotropy: number): Promise<void> {
    for (const kind of Object.keys(urls) as MarketProp[]) {
      if (this.disposed) return;
      await this.loadKind(kind, anisotropy);
    }
  }

  private fit(source: THREE.Object3D): THREE.Group {
    const box = new THREE.Box3().setFromObject(source);
    const size = box.getSize(new THREE.Vector3());
    const scale = 1 / Math.max(size.x, size.y, size.z, 0.0001);
    const unit = new THREE.Group();
    unit.add(source);
    unit.scale.setScalar(scale);
    unit.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-scale);
    unit.traverse(node => {
      node.updateMatrix();
      node.matrixAutoUpdate = false;
    });
    return unit;
  }

  private releaseModel(model: THREE.Object3D): void {
    const textures = new Set<THREE.Texture>();
    const materials = new Set<THREE.Material>();
    model.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      node.geometry.dispose();
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
    });
    for (const material of materials) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
      material.dispose();
    }
    for (const texture of textures) {
      texture.dispose();
      if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close();
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const model of this.models.values()) this.releaseModel(model);
    for (const placeholder of this.placeholders.values()) {
      placeholder.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        node.geometry.dispose();
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
          material.dispose();
        }
      });
    }
    this.goldAura?.map?.dispose(); this.goldAura?.dispose();
    this.models.clear();
    this.waiting.clear();
    this.placeholders.clear();
  }
}
