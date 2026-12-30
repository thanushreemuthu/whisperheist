import * as THREE from 'three';
import { drawClaySymbolOnCanvas } from '../engine/symbols';

/**
 * Deterministic 3D pseudo-simplex sinusoidal displacement for handcrafted polymer clay wobble.
 * Sampling strictly as a function of original (x, y, z) keeps welded seams watertight.
 */
export function createSculptedClayGeometry<T extends THREE.BufferGeometry>(
  geometry: T,
  amplitude = 0.018,
  frequency = 4.2,
  seed = 1.0,
): T {
  const pos = geometry.attributes.position;
  if (!pos) return geometry;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const w1 = Math.sin(x * frequency + seed * 3.1) * Math.cos(y * frequency * 0.9 + z * frequency * 1.1);
    const w2 = Math.sin(z * frequency * 1.3 - seed * 1.7) * Math.cos(x * frequency * 0.8 + y * frequency * 1.2);
    const w3 = Math.sin((x + y + z) * frequency * 0.7 + seed * 2.3);

    const dx = (w1 * 0.65 + w3 * 0.35) * amplitude;
    const dy = (w2 * 0.6 + w1 * 0.4) * amplitude;
    const dz = (w3 * 0.65 - w2 * 0.35) * amplitude;

    pos.setXYZ(i, x + dx, y + dy, z + dz);
  }

  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Generates a tileable procedural clay fingerprint whorl + fine grain normal map & roughness map.
 * Normal & roughness maps remain in Linear (NoColorSpace) per Three.js PBR specification.
 */
function generateClayMaps(size = 256): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const height = new Float32Array(size * size);

  // Subtle tileable pseudo-random helper
  const hash = (x: number, y: number) => {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };

  // Three overlapping thumbprint whorl centers (wrapped toroidally for clean tiling)
  const whorls = [
    { cx: 0.28, cy: 0.32, rx: 0.24, ry: 0.19, angle: 0.4, freq: 62 },
    { cx: 0.74, cy: 0.66, rx: 0.22, ry: 0.17, angle: -0.6, freq: 58 },
    { cx: 0.52, cy: 0.14, rx: 0.18, ry: 0.15, angle: 1.1, freq: 52 },
  ];

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Base organic clay undulation (tileable 2*PI harmonics)
      let h =
        0.5 +
        0.09 * Math.sin(u * Math.PI * 2 * 2 + Math.cos(v * Math.PI * 2 * 2)) +
        0.06 * Math.cos(v * Math.PI * 2 * 3 - u * Math.PI * 2 * 2);

      // Fingerprint concentric ridges
      for (const w of whorls) {
        let du = u - w.cx;
        let dv = v - w.cy;
        if (du > 0.5) du -= 1;
        if (du < -0.5) du += 1;
        if (dv > 0.5) dv -= 1;
        if (dv < -0.5) dv += 1;

        const ca = Math.cos(w.angle);
        const sa = Math.sin(w.angle);
        const rx = (du * ca - dv * sa) / w.rx;
        const ry = (du * sa + dv * ca) / w.ry;
        const dist = Math.sqrt(rx * rx + ry * ry);
        if (dist < 1.0) {
          const env = (1 - dist) * (1 - dist);
          const ridge = Math.sin(dist * w.freq + Math.atan2(ry, rx) * 0.45);
          h += ridge * env * 0.11;
        }
      }

      // Fine clay grain + tiny pinprick dimples
      const grain = (hash(x, y) - 0.5) * 0.085;
      const pit = hash(x + 17, y + 31) > 0.992 ? -0.22 : 0;
      height[y * size + x] = Math.max(0, Math.min(1, h + grain + pit));
    }
  }

  // Convert height field -> Sobel tangent-space Normal Map
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const nCtx = normalCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const strength = 2.4;
  const sampleH = (ix: number, iy: number) =>
    height[((iy + size) % size) * size + ((ix + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sampleH(x + 1, y) - sampleH(x - 1, y)) * strength;
      const dy = (sampleH(x, y + 1) - sampleH(x, y - 1)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;

      // Matte clay roughness variation (0.78..0.94 -> 199..240)
      const rv = Math.round((0.82 + (0.5 - height[y * size + x]) * 0.24) * 255);
      const clampedR = Math.max(195, Math.min(246, rv));
      rImg.data[idx] = clampedR;
      rImg.data[idx + 1] = clampedR;
      rImg.data[idx + 2] = clampedR;
      rImg.data[idx + 3] = 255;
    }
  }

  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(1.5, 1.5);
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1.5, 1.5);
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

/** Procedural carved walnut wood grain texture for tabletop plinth & Pip's balcony */
function generateWalnutTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const warp = Math.sin(v * Math.PI * 4) * 0.08 + Math.sin(u * Math.PI * 6 + v * 5) * 0.03;
      const ring = Math.sin((u * 14 + warp * 12) * Math.PI);
      const t = 0.5 + 0.5 * ring;
      const grain = (Math.sin(x * 0.7 + y * 4.1) * 0.5 + 0.5) * 0.08;

      const r = Math.round(52 + t * 28 + grain * 14);
      const g = Math.round(35 + t * 20 + grain * 10);
      const b = Math.round(25 + t * 14 + grain * 8);

      const idx = (y * size + x) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

/** Soft radial contact shadow decal texture */
export function generateContactShadowTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48);
  g.addColorStop(0, 'rgba(20, 14, 10, 0.58)');
  g.addColorStop(0.55, 'rgba(20, 14, 10, 0.26)');
  g.addColorStop(1, 'rgba(20, 14, 10, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Generate stamped clay wax-seal disc face texture for flying 3D symbol tokens */
export function generateWaxSealTokenTexture(token: number, size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Warm parchment-ochre clay wax disc
  const bg = ctx.createRadialGradient(size * 0.42, size * 0.38, size * 0.08, size * 0.5, size * 0.5, size * 0.5);
  if (token === 0) {
    bg.addColorStop(0, '#EFE7D8');
    bg.addColorStop(1, '#CFC3AF');
  } else {
    bg.addColorStop(0, '#F5E7CE');
    bg.addColorStop(0.75, '#E2C391');
    bg.addColorStop(1, '#C59A63');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Stamped rim groove
  ctx.strokeStyle = 'rgba(72, 46, 28, 0.42)';
  ctx.lineWidth = size * 0.04;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size * 0.42, 0, Math.PI * 2);
  ctx.stroke();

  // Carved clay symbol glyph
  drawClaySymbolOnCanvas(ctx, token, size, token === 0 ? '#6E6459' : '#3E261A');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface ClayMaterialLibrary {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  walnutTex: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
  tokenTextures: THREE.CanvasTexture[];

  floorLimestone: THREE.MeshPhysicalMaterial;
  floorSandstone: THREE.MeshPhysicalMaterial;
  groutDark: THREE.MeshStandardMaterial;
  wallSlate: THREE.MeshPhysicalMaterial;
  wallMortarTrim: THREE.MeshPhysicalMaterial;
  walnutPlinth: THREE.MeshStandardMaterial;
  balsaWood: THREE.MeshPhysicalMaterial;
  brass: THREE.MeshStandardMaterial;
  brassDark: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshPhysicalMaterial;
  creamWool: THREE.MeshPhysicalMaterial;
  mossSage: THREE.MeshPhysicalMaterial;
  leatherBrown: THREE.MeshPhysicalMaterial;
  mustardOchre: THREE.MeshPhysicalMaterial;
  oliveDrab: THREE.MeshPhysicalMaterial;
  prussianBlue: THREE.MeshPhysicalMaterial;
  pewterGrey: THREE.MeshPhysicalMaterial;
  burgundyCushion: THREE.MeshPhysicalMaterial;
  relicCeramic: THREE.MeshPhysicalMaterial;
  relicGold: THREE.MeshStandardMaterial;
  parchmentPaper: THREE.MeshPhysicalMaterial;
  darkCharcoal: THREE.MeshPhysicalMaterial;
  bakelite: THREE.MeshPhysicalMaterial;
  laserCore: THREE.MeshStandardMaterial;
  laserHalo: THREE.MeshBasicMaterial;
  lanternAmber: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createClayMaterialLibrary(maxAnisotropy = 4): ClayMaterialLibrary {
  const { normalMap, roughnessMap } = generateClayMaps(256);
  const walnutTex = generateWalnutTexture(256);
  const contactShadowTex = generateContactShadowTexture(128);

  normalMap.anisotropy = maxAnisotropy;
  roughnessMap.anisotropy = maxAnisotropy;
  walnutTex.anisotropy = maxAnisotropy;

  const tokenTextures: THREE.CanvasTexture[] = [];
  for (let i = 0; i < 12; i++) {
    const t = generateWaxSealTokenTexture(i, 128);
    t.anisotropy = maxAnisotropy;
    tokenTextures.push(t);
  }

  const makeClay = (
    color: number,
    roughness = 0.84,
    normalScale = 0.55,
    sheenColor = 0xf5e8d8,
  ) =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness,
      metalness: 0.0,
      sheen: 0.35,
      sheenRoughness: 0.85,
      sheenColor: new THREE.Color(sheenColor),
      normalMap,
      normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap,
    });

  const lib: ClayMaterialLibrary = {
    normalMap,
    roughnessMap,
    walnutTex,
    contactShadowTex,
    tokenTextures,

    floorLimestone: makeClay(0xcabca8, 0.86, 0.52),
    floorSandstone: makeClay(0xb9a890, 0.88, 0.56),
    groutDark: new THREE.MeshStandardMaterial({ color: 0x332c26, roughness: 0.96, metalness: 0.0 }),
    wallSlate: makeClay(0x3a4047, 0.86, 0.72, 0x9aa4b0),
    wallMortarTrim: makeClay(0x5d6268, 0.88, 0.54, 0xc9c2b8),
    walnutPlinth: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: walnutTex,
      roughness: 0.62,
      metalness: 0.04,
      normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
    }),
    balsaWood: makeClay(0x96704a, 0.82, 0.45, 0xe8d5b8),
    brass: new THREE.MeshStandardMaterial({
      color: 0xb88b4a,
      roughness: 0.38,
      metalness: 0.8,
      normalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
    }),
    brassDark: new THREE.MeshStandardMaterial({
      color: 0x72542b,
      roughness: 0.46,
      metalness: 0.75,
    }),
    terracotta: makeClay(0xc2583a, 0.82, 0.62, 0xf2c2a8),
    creamWool: makeClay(0xefe6d6, 0.9, 0.7, 0xffffff),
    mossSage: makeClay(0x4f6d54, 0.85, 0.58, 0xc8dacb),
    leatherBrown: makeClay(0x5e3a22, 0.78, 0.52, 0xcfa98b),
    mustardOchre: makeClay(0xd2952e, 0.82, 0.58, 0xf7e1ad),
    oliveDrab: makeClay(0x58603c, 0.84, 0.54, 0xd4d9c0),
    prussianBlue: makeClay(0x2f4662, 0.82, 0.62, 0xa8c0da),
    pewterGrey: makeClay(0x707780, 0.74, 0.46, 0xdce2e8),
    burgundyCushion: makeClay(0x7d2f36, 0.9, 0.62, 0xe8b2b6),
    relicCeramic: makeClay(0xf0e4cf, 0.62, 0.3, 0xfff8eb),
    relicGold: new THREE.MeshStandardMaterial({
      color: 0xdca73e,
      roughness: 0.3,
      metalness: 0.86,
      emissive: 0x5c3b09,
      emissiveIntensity: 0.25,
    }),
    parchmentPaper: makeClay(0xf4ead6, 0.92, 0.25, 0xffffff),
    darkCharcoal: makeClay(0x282523, 0.85, 0.35, 0x77706a),
    bakelite: new THREE.MeshPhysicalMaterial({
      color: 0x2c221e,
      roughness: 0.38,
      metalness: 0.05,
      clearcoat: 0.22,
      clearcoatRoughness: 0.45,
    }),
    laserCore: new THREE.MeshStandardMaterial({
      color: 0xff8b7d,
      emissive: 0xe84a3c,
      emissiveIntensity: 2.2,
      roughness: 0.25,
      metalness: 0.0,
    }),
    laserHalo: new THREE.MeshBasicMaterial({
      color: 0xe84a3c,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    }),
    lanternAmber: new THREE.MeshStandardMaterial({
      color: 0xffd185,
      emissive: 0xea9a36,
      emissiveIntensity: 1.45,
      roughness: 0.25,
      metalness: 0.0,
    }),

    dispose() {
      normalMap.dispose();
      roughnessMap.dispose();
      walnutTex.dispose();
      contactShadowTex.dispose();
      tokenTextures.forEach((t) => t.dispose());

      const mats: THREE.Material[] = [
        lib.floorLimestone,
        lib.floorSandstone,
        lib.groutDark,
        lib.wallSlate,
        lib.wallMortarTrim,
        lib.walnutPlinth,
        lib.balsaWood,
        lib.brass,
        lib.brassDark,
        lib.terracotta,
        lib.creamWool,
        lib.mossSage,
        lib.leatherBrown,
        lib.mustardOchre,
        lib.oliveDrab,
        lib.prussianBlue,
        lib.pewterGrey,
        lib.burgundyCushion,
        lib.relicCeramic,
        lib.relicGold,
        lib.parchmentPaper,
        lib.darkCharcoal,
        lib.bakelite,
        lib.laserCore,
        lib.laserHalo,
        lib.lanternAmber,
      ];
      mats.forEach((m) => m.dispose());
    },
  };

  return lib;
}
