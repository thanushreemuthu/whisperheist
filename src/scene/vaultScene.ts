import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  EnvSnapshot,
  LaserRuntimeState,
  Pos,
  StepEvent,
  VaultMap,
} from '../engine/types';
import {
  BrambleRig,
  buildBrambleRig,
  buildClankRig,
  buildPipRig,
  ClankRig,
  PipRig,
} from './characters';
import {
  ClayMaterialLibrary,
  createClayMaterialLibrary,
  createSculptedClayGeometry,
} from './clayMaterials';

interface LaserVisual {
  id: number;
  x: number;
  y: number;
  beamGroup: THREE.Group;
  beadMat: THREE.MeshStandardMaterial;
  active: boolean;
  ticksToToggle: number;
}

interface DustPuff {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface FlyingTokenAnim {
  active: boolean;
  progress: number;
  token: number;
  startPos: THREE.Vector3;
  runnerTarget: THREE.Vector3;
  guardTarget: THREE.Vector3;
  hasGuard: boolean;
}

/** Detect software WebGL (SwiftShader/llvmpipe/WARP) strictly from renderer string */
function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

// Pre-allocated scratch math helpers for zero-GC animation loop
const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _tmpV3 = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _slateColor = new THREE.Color(0x5c6e7e);
const _amberColor = new THREE.Color(0xeaa038);
const _beliefLow = new THREE.Color(0xf4ead6);
const _beliefHigh = new THREE.Color(0xc86446);

export class VaultDiorama {
  private container: HTMLElement;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private envMapTex: THREE.Texture;
  private mats: ClayMaterialLibrary;

  private resizeObserver: ResizeObserver;
  private frameId = 0;
  private disposed = false;
  private lastTimeMs = 0;
  private elapsed = 0;

  // Groups rebuilt per map
  private boardGroup = new THREE.Group();
  private wallsGroup = new THREE.Group();
  private beliefOverlayGroup = new THREE.Group();
  private fogOverlayGroup = new THREE.Group();
  private propsGroup = new THREE.Group();
  private dynamicGeos: THREE.BufferGeometry[] = [];
  private dynamicMats: THREE.Material[] = [];

  // Actors & Interactive Props
  private pip: PipRig;
  private bramble: BrambleRig;
  private clank: ClankRig;
  private lootGroup = new THREE.Group();
  private lootRelicMesh!: THREE.Group;
  private exitGroup = new THREE.Group();
  private exitWheelGroup!: THREE.Group;
  private exitGlowMat!: THREE.MeshStandardMaterial;
  private laserVisuals: LaserVisual[] = [];

  // Belief & Blind Fog tile planes indexed by y * size + x
  private beliefTiles: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private fogTiles: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; x: number; y: number }[] = [];
  private showBeliefOverlay = false;
  private blindFogEnabled = false;
  private isTitleCamera = true;

  // Radio Token Arc & Flying Wax-Seal Discs
  private tokenDiscRunner: THREE.Mesh;
  private tokenDiscGuard: THREE.Mesh;
  private tokenFaceMat: THREE.MeshStandardMaterial;
  private arcLineRunner: THREE.Line;
  private arcLineGuard: THREE.Line;
  private arcGeoRunner: THREE.BufferGeometry;
  private arcGeoGuard: THREE.BufferGeometry;
  private tokenAnim: FlyingTokenAnim = {
    active: false,
    progress: 1,
    token: 0,
    startPos: new THREE.Vector3(),
    runnerTarget: new THREE.Vector3(),
    guardTarget: new THREE.Vector3(),
    hasGuard: false,
  };

  // Pooled clay dust puffs for wall bumps (zero-GC)
  private dustPool: DustPuff[] = [];

  // Kinematic interpolation & stop-motion animation state
  private gridSize = 7;
  private currentMapSeed = -1;
  private runnerFrom = new THREE.Vector3();
  private runnerTo = new THREE.Vector3();
  private runnerFacing = 0;
  private guardFrom = new THREE.Vector3();
  private guardTo = new THREE.Vector3();
  private guardFacing = 0;
  private moveProgress = 1;
  private bumpTimer = 0;
  private bumpDir = new THREE.Vector3();
  private pipTapTimer = 0;
  private hornListenTimer = 0;
  private hasLoot = false;
  private guardActive = true;
  private guardConfidence = 0.2;
  private runnerGridPos: Pos = { x: 0, y: 0 };

  // Camera transition targets
  private desiredCamPos = new THREE.Vector3(7.6, 10.6, 8.8);
  private desiredTarget = new THREE.Vector3(0, 0.2, 0.1);
  private cameraTransitioning = false;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor(container: HTMLElement) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareGl();

    // 1. Renderer configured per Three.js studio PBR + Software-WebGL guard
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // 2. Scene & warm studio espresso void + matching depth fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1e1916);
    this.scene.fog = new THREE.FogExp2(0x1e1916, 0.018);

    // Studio IBL via RoomEnvironment with controlled intensity so matte clay stays rich & tactile
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMapTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMapTex;
    this.scene.environmentIntensity = 0.36;
    pmrem.dispose();

    // 3. Narrow-FOV tilt-shift miniature PerspectiveCamera (32 deg)
    this.camera = new THREE.PerspectiveCamera(32, w / h, 0.5, 90);
    this.camera.position.set(8.6, 11.8, 10.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 5.5;
    this.controls.maxDistance = 28;
    this.controls.maxPolarAngle = Math.PI * 0.43;
    this.controls.minPolarAngle = 0.25;
    this.controls.target.set(-0.2, 0.25, -0.35);
    this.controls.addEventListener('start', () => {
      this.cameraTransitioning = false;
    });

    // 4. Three-Point Miniature Macro Studio Lighting
    this.setupLighting();

    // 5. Procedural Clay Materials & Characters
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.mats = createClayMaterialLibrary(maxAniso);

    this.scene.add(this.boardGroup);
    this.scene.add(this.wallsGroup);
    this.scene.add(this.propsGroup);
    this.scene.add(this.beliefOverlayGroup);
    this.scene.add(this.fogOverlayGroup);

    this.pip = buildPipRig(this.mats);
    this.bramble = buildBrambleRig(this.mats);
    this.clank = buildClankRig(this.mats);
    this.scene.add(this.pip.root);
    this.scene.add(this.bramble.root);
    this.scene.add(this.clank.root);

    // 6. Flying Wax-Seal Radio Tokens & Dotted Brass Radio Arcs
    const tokenGeo = createSculptedClayGeometry(new THREE.CylinderGeometry(0.24, 0.25, 0.065, 18), 0.008, 9, 3.1);
    this.tokenFaceMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.mats.tokenTextures[1],
      roughness: 0.72,
      metalness: 0.05,
    });
    const waxEdgeMat = this.mats.terracotta;
    this.tokenDiscRunner = new THREE.Mesh(tokenGeo, [waxEdgeMat, this.tokenFaceMat, this.tokenFaceMat]);
    this.tokenDiscRunner.visible = false;
    this.tokenDiscRunner.castShadow = true;
    this.scene.add(this.tokenDiscRunner);

    this.tokenDiscGuard = new THREE.Mesh(tokenGeo, [waxEdgeMat, this.tokenFaceMat, this.tokenFaceMat]);
    this.tokenDiscGuard.visible = false;
    this.tokenDiscGuard.scale.setScalar(0.76);
    this.scene.add(this.tokenDiscGuard);

    const arcMatRunner = new THREE.LineDashedMaterial({
      color: 0xd9a85b,
      dashSize: 0.22,
      gapSize: 0.16,
      transparent: true,
      opacity: 0.78,
    });
    const arcMatGuard = new THREE.LineDashedMaterial({
      color: 0x89a8c4,
      dashSize: 0.16,
      gapSize: 0.2,
      transparent: true,
      opacity: 0.45,
    });

    this.arcGeoRunner = new THREE.BufferGeometry();
    this.arcGeoGuard = new THREE.BufferGeometry();
    this.arcLineRunner = new THREE.Line(this.arcGeoRunner, arcMatRunner);
    this.arcLineGuard = new THREE.Line(this.arcGeoGuard, arcMatGuard);
    this.arcLineRunner.visible = false;
    this.arcLineGuard.visible = false;
    this.scene.add(this.arcLineRunner);
    this.scene.add(this.arcLineGuard);

    // 7. Pooled Clay-Dust Puffs for Wall Bumps
    const puffGeo = createSculptedClayGeometry(new THREE.SphereGeometry(0.07, 8, 6), 0.012, 8, 2.2);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xe3d6c3,
        roughness: 0.94,
        transparent: true,
        opacity: 0,
      });
      const mesh = new THREE.Mesh(puffGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.dustPool.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 0.4 });
    }

    // 8. Responsive ResizeObserver & WebGL Context Recovery
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.stopLoop();
    };
    this.onContextRestoredBound = () => {
      if (!this.disposed) this.startLoop();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    // Pre-warm shaders on GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTimeMs = performance.now();
    this.startLoop();
  }

  private setupLighting(): void {
    // 1. Warm Tungsten Key DirectionalLight with tight shadow frustum
    const keyLight = new THREE.DirectionalLight(0xfff0d6, 2.2);
    keyLight.position.set(7.5, 13.5, 6.5);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 32;
    const d = 9.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    // 2. Cool Overcast Fill HemisphereLight (warm tabletop bounce below)
    const fillLight = new THREE.HemisphereLight(0xbfd4e8, 0x5a4638, 0.78);
    this.scene.add(fillLight);

    // 3. Subtle Warm Rim DirectionalLight grazing backs of characters
    const rimLight = new THREE.DirectionalLight(0xffd7a8, 0.62);
    rimLight.position.set(-8.5, 6.5, -8.0);
    this.scene.add(rimLight);
  }

  private tileToWorld(gx: number, gy: number, out = new THREE.Vector3()): THREE.Vector3 {
    const half = (this.gridSize - 1) * 0.5;
    return out.set(gx - half, 0, gy - half);
  }

  private clearDynamicBoard(): void {
    this.boardGroup.clear();
    this.wallsGroup.clear();
    this.propsGroup.clear();
    this.beliefOverlayGroup.clear();
    this.fogOverlayGroup.clear();

    this.dynamicGeos.forEach((g) => g.dispose());
    this.dynamicMats.forEach((m) => m.dispose());
    this.dynamicGeos = [];
    this.dynamicMats = [];
    this.laserVisuals = [];
    this.beliefTiles = [];
    this.fogTiles = [];
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.dynamicGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.dynamicMats.push(m);
    return m;
  }

  /** Rebuild the entire handcrafted clay vault diorama when map or grid size changes */
  public loadSnapshot(snap: EnvSnapshot, snapActorsImmediately = true): void {
    const needsRebuild =
      snap.map.seed !== this.currentMapSeed || snap.map.size !== this.gridSize;

    this.gridSize = snap.map.size;
    this.hasLoot = snap.hasLoot;
    this.guardActive = snap.config.stage >= 2;
    this.runnerGridPos = { ...snap.runnerPos };

    if (needsRebuild) {
      this.currentMapSeed = snap.map.seed;
      this.rebuildBoard(snap.map);
      this.reframeCameraForGrid(false);
    }

    // Update interactive props state
    this.updateLootAndExitVisuals(snap.hasLoot);
    this.updateLaserVisuals(snap.lasers);

    // Place actors
    this.tileToWorld(snap.runnerPos.x, snap.runnerPos.y, this.runnerTo);
    this.tileToWorld(snap.guardPos.x, snap.guardPos.y, this.guardTo);
    if (snapActorsImmediately) {
      this.runnerFrom.copy(this.runnerTo);
      this.guardFrom.copy(this.guardTo);
      this.bramble.root.position.copy(this.runnerTo);
      this.clank.root.position.copy(this.guardTo);
      this.moveProgress = 1;
    }

    this.clank.root.visible = this.guardActive;
    this.updateFogVisibility();
  }

  private rebuildBoard(map: VaultMap): void {
    this.clearDynamicBoard();
    const N = map.size;
    const half = (N - 1) * 0.5;

    // 1. Expansive dark-walnut tabletop workbench surface & carved diorama plinth
    const tableGeo = this.trackGeo(new THREE.CylinderGeometry(N * 1.9, N * 1.95, 0.4, 36));
    const tableMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x241c17, roughness: 0.92, metalness: 0.02 }),
    );
    const tabletop = new THREE.Mesh(tableGeo, tableMat);
    tabletop.position.set(0, -0.78, 0);
    tabletop.receiveShadow = true;
    this.boardGroup.add(tabletop);

    // Carved beveled dark walnut plinth framing the vault
    const plinthW = N + 1.05;
    const plinthGeo = this.trackGeo(
      createSculptedClayGeometry(new THREE.BoxGeometry(plinthW, 0.52, plinthW, 10, 3, 10), 0.014, 1.8, 1.5),
    );
    const plinth = new THREE.Mesh(plinthGeo, this.mats.walnutPlinth);
    plinth.position.set(0, -0.34, 0);
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    this.boardGroup.add(plinth);

    // Recessed dark grout bed directly beneath clay floor tiles
    const groutGeo = this.trackGeo(new THREE.BoxGeometry(N + 0.08, 0.14, N + 0.08));
    const groutBed = new THREE.Mesh(groutGeo, this.mats.groutDark);
    groutBed.position.set(0, -0.09, 0);
    groutBed.receiveShadow = true;
    this.boardGroup.add(groutBed);

    // Brass corner rivets on walnut plinth
    const rivetGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.09, 0.06, 12));
    const cOff = plinthW * 0.5 - 0.24;
    for (const [rx, rz] of [
      [-cOff, -cOff],
      [cOff, -cOff],
      [-cOff, cOff],
      [cOff, cOff],
    ]) {
      const rivet = new THREE.Mesh(rivetGeo, this.mats.brass);
      rivet.position.set(rx, -0.06, rz);
      this.boardGroup.add(rivet);
    }

    // 2. Hand-sculpted alternating Limestone & Sandstone clay floor tiles
    const tileGeo = this.trackGeo(
      createSculptedClayGeometry(new THREE.BoxGeometry(0.92, 0.12, 0.92, 4, 2, 4), 0.011, 5.2, 2.2),
    );
    const brickGeo = this.trackGeo(
      createSculptedClayGeometry(new THREE.BoxGeometry(0.94, 0.88, 0.94, 4, 4, 4), 0.022, 3.6, 4.1),
    );
    const mortarCapGeo = this.trackGeo(
      createSculptedClayGeometry(new THREE.BoxGeometry(0.98, 0.11, 0.98, 4, 2, 4), 0.012, 4.5, 4.8),
    );

    const beliefPlaneGeo = this.trackGeo(new THREE.PlaneGeometry(0.86, 0.86));
    const fogSlabGeo = this.trackGeo(new THREE.PlaneGeometry(0.98, 0.98));
    const fogSharedMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xdccbb3,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const wx = x - half;
        const wz = y - half;
        const hash = Math.sin(x * 13.7 + y * 29.3 + map.seed * 0.1);

        // Floor slab
        const isEven = (x + y) % 2 === 0;
        const tile = new THREE.Mesh(
          tileGeo,
          isEven ? this.mats.floorLimestone : this.mats.floorSandstone,
        );
        tile.position.set(wx, -0.06 + hash * 0.005, wz);
        tile.rotation.set(hash * 0.009, 0, -hash * 0.009);
        tile.receiveShadow = true;
        this.boardGroup.add(tile);

        // Interior Vault Wall Brick + Mortar Trim Cap (in wallsGroup so Blind Runner fog cleanly hides map layout)
        if (map.grid[y][x] === 1) {
          const brick = new THREE.Mesh(brickGeo, this.mats.wallSlate);
          brick.position.set(wx, 0.44, wz);
          brick.rotation.y = Math.round(hash * 2) * (Math.PI / 2);
          brick.castShadow = true;
          brick.receiveShadow = true;
          this.wallsGroup.add(brick);

          const cap = new THREE.Mesh(mortarCapGeo, this.mats.wallMortarTrim);
          cap.position.set(wx, 0.91, wz);
          cap.castShadow = true;
          cap.receiveShadow = true;
          this.wallsGroup.add(cap);
        }

        // Guard Belief Painted-Chalk Overlay Plane (y = 0.022 to avoid Z-fighting)
        const bMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xc86446,
            transparent: true,
            opacity: 0.0,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          }),
        );
        const bMesh = new THREE.Mesh(beliefPlaneGeo, bMat);
        bMesh.rotation.x = -Math.PI / 2;
        bMesh.position.set(wx, 0.022, wz);
        this.beliefOverlayGroup.add(bMesh);
        this.beliefTiles.push({ mesh: bMesh, mat: bMat });

        // Flat Warm Parchment-Mist Shroud for Blind Runner POV (never occludes Bramble!)
        const fMesh = new THREE.Mesh(fogSlabGeo, fogSharedMat);
        fMesh.rotation.x = -Math.PI / 2;
        fMesh.position.set(wx, 0.045, wz);
        fMesh.visible = false;
        this.fogOverlayGroup.add(fMesh);
        this.fogTiles.push({
          mesh: fMesh,
          mat: fogSharedMat as unknown as THREE.MeshStandardMaterial,
          x,
          y,
        });
      }
    }

    // 3. Perimeter Diorama Retaining Walls (tall back North & West walls, low front South & East curbs for full visibility)
    const wallThick = 0.34;
    const backWallH = 1.05;
    const frontCurbH = 0.24;

    const northGeo = this.trackGeo(
      createSculptedClayGeometry(new THREE.BoxGeometry(N + wallThick * 2, backWallH, wallThick, 14, 4, 3), 0.016, 2.8, 1.2),
    );
    const northWall = new THREE.Mesh(northGeo, this.mats.wallSlate);
    northWall.position.set(0, backWallH * 0.5 - 0.05, -(N * 0.5 + wallThick * 0.5));
    northWall.castShadow = true;
    northWall.receiveShadow = true;
    this.boardGroup.add(northWall);

    const northCap = new THREE.Mesh(
      this.trackGeo(createSculptedClayGeometry(new THREE.BoxGeometry(N + wallThick * 2 + 0.08, 0.11, wallThick + 0.08, 14, 2, 3), 0.01, 3.2, 1.4)),
      this.mats.wallMortarTrim,
    );
    northCap.position.set(0, backWallH, -(N * 0.5 + wallThick * 0.5));
    this.boardGroup.add(northCap);

    const westGeo = this.trackGeo(
      createSculptedClayGeometry(new THREE.BoxGeometry(wallThick, backWallH, N, 3, 4, 14), 0.016, 2.8, 2.1),
    );
    const westWall = new THREE.Mesh(westGeo, this.mats.wallSlate);
    westWall.position.set(-(N * 0.5 + wallThick * 0.5), backWallH * 0.5 - 0.05, 0);
    westWall.castShadow = true;
    westWall.receiveShadow = true;
    this.boardGroup.add(westWall);

    const westCap = new THREE.Mesh(
      this.trackGeo(createSculptedClayGeometry(new THREE.BoxGeometry(wallThick + 0.08, 0.11, N + 0.08, 3, 2, 14), 0.01, 3.2, 2.3)),
      this.mats.wallMortarTrim,
    );
    westCap.position.set(-(N * 0.5 + wallThick * 0.5), backWallH, 0);
    this.boardGroup.add(westCap);

    // Low front retaining curbs (South & East) so front tiles are never blocked
    const southCurb = new THREE.Mesh(
      this.trackGeo(createSculptedClayGeometry(new THREE.BoxGeometry(N + wallThick * 2, frontCurbH, wallThick * 0.72, 12, 2, 2), 0.01, 3.2, 3.1)),
      this.mats.wallMortarTrim,
    );
    southCurb.position.set(0, frontCurbH * 0.5 - 0.05, N * 0.5 + wallThick * 0.36);
    southCurb.receiveShadow = true;
    this.boardGroup.add(southCurb);

    const eastCurb = new THREE.Mesh(
      this.trackGeo(createSculptedClayGeometry(new THREE.BoxGeometry(wallThick * 0.72, frontCurbH, N, 2, 2, 12), 0.01, 3.2, 3.5)),
      this.mats.wallMortarTrim,
    );
    eastCurb.position.set(N * 0.5 + wallThick * 0.36, frontCurbH * 0.5 - 0.05, 0);
    eastCurb.receiveShadow = true;
    this.boardGroup.add(eastCurb);

    // 4. Position Pip's Crow's-Nest Balcony overlooking top-left corner of the vault
    this.pip.root.position.set(-(N * 0.5 + 0.92), 1.12, -(N * 0.5 + 0.65));

    // 5. Build Interactive Board Props: Loot Pedestal, Exit Submarine Hatch, Periodic Lasers
    this.buildLootProp(map.lootPos);
    this.buildExitProp(map.exitPos);
    this.buildLasers(map);
  }

  private buildLootProp(pos: Pos): void {
    this.lootGroup = new THREE.Group();
    this.tileToWorld(pos.x, pos.y, this.lootGroup.position);
    this.propsGroup.add(this.lootGroup);

    // Sculpted limestone pedestal base
    const pedGeo = this.trackGeo(
      createSculptedClayGeometry(new THREE.CylinderGeometry(0.32, 0.37, 0.18, 16, 3), 0.01, 6, 1.8),
    );
    const ped = new THREE.Mesh(pedGeo, this.mats.floorLimestone);
    ped.position.y = 0.09;
    ped.castShadow = true;
    ped.receiveShadow = true;
    this.lootGroup.add(ped);

    // Tufted burgundy clay cushion
    const cushGeo = this.trackGeo(
      createSculptedClayGeometry(new THREE.BoxGeometry(0.46, 0.12, 0.46, 5, 3, 5), 0.018, 6.2, 2.9),
    );
    const cushion = new THREE.Mesh(cushGeo, this.mats.burgundyCushion);
    cushion.position.y = 0.23;
    cushion.rotation.y = Math.PI / 4;
    cushion.castShadow = true;
    this.lootGroup.add(cushion);

    // Ceramic-and-Gold Puzzle Cube Relic (bobs gently until stolen)
    this.lootRelicMesh = new THREE.Group();
    this.lootRelicMesh.position.y = 0.54;
    this.lootGroup.add(this.lootRelicMesh);

    const cubeGeo = this.trackGeo(
      createSculptedClayGeometry(new THREE.BoxGeometry(0.26, 0.26, 0.26, 4, 4, 4), 0.01, 8, 5.4),
    );
    const cube = new THREE.Mesh(cubeGeo, this.mats.relicCeramic);
    cube.castShadow = true;
    this.lootRelicMesh.add(cube);

    // Gold inlay bands & brass wax seal clasps
    const bandGeo = this.trackGeo(new THREE.BoxGeometry(0.285, 0.055, 0.285));
    const band1 = new THREE.Mesh(bandGeo, this.mats.relicGold);
    const band2 = new THREE.Mesh(bandGeo, this.mats.relicGold);
    band2.rotation.z = Math.PI / 2;
    const band3 = new THREE.Mesh(bandGeo, this.mats.relicGold);
    band3.rotation.x = Math.PI / 2;
    this.lootRelicMesh.add(band1, band2, band3);
  }

  private buildExitProp(pos: Pos): void {
    this.exitGroup = new THREE.Group();
    this.tileToWorld(pos.x, pos.y, this.exitGroup.position);
    this.propsGroup.add(this.exitGroup);

    // Recessed oxidised-brass circular submarine floor hatch ring
    const ringGeo = this.trackGeo(new THREE.TorusGeometry(0.38, 0.06, 10, 24));
    ringGeo.rotateX(Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, this.mats.brassDark);
    ring.position.y = 0.04;
    ring.receiveShadow = true;
    this.exitGroup.add(ring);

    // Recessed under-glow pit (dark until hasLoot === true, then warm gold!)
    this.exitGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x26211d,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.7,
      }),
    );
    const pit = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(0.35, 22)), this.exitGlowMat);
    pit.rotation.x = -Math.PI / 2;
    pit.position.y = 0.025;
    this.exitGroup.add(pit);

    // Spoked submarine hatch wheel lid
    this.exitWheelGroup = new THREE.Group();
    this.exitWheelGroup.position.set(0, 0.09, 0);
    this.exitGroup.add(this.exitWheelGroup);

    const lid = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.32, 0.34, 0.045, 20)),
      this.mats.brassDark,
    );
    lid.receiveShadow = true;
    lid.castShadow = true;
    this.exitWheelGroup.add(lid);

    const wheelRim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.18, 0.024, 8, 18)), this.mats.brass);
    wheelRim.rotation.x = Math.PI / 2;
    wheelRim.position.y = 0.055;
    this.exitWheelGroup.add(wheelRim);

    const spokeGeo = this.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 6));
    spokeGeo.rotateZ(Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(spokeGeo, this.mats.brass);
      spoke.position.y = 0.055;
      spoke.rotation.y = (i * Math.PI) / 3;
      this.exitWheelGroup.add(spoke);
    }
  }

  private buildLasers(map: VaultMap): void {
    const stanchionGeo = this.trackGeo(
      createSculptedClayGeometry(new THREE.CylinderGeometry(0.06, 0.085, 0.56, 10, 3), 0.006, 7, 3.1),
    );
    const lensCapGeo = this.trackGeo(new THREE.SphereGeometry(0.052, 10, 8));
    const beadGeo = this.trackGeo(new THREE.SphereGeometry(0.055, 10, 8));
    const beamCoreGeo = this.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.86, 8));
    beamCoreGeo.rotateZ(Math.PI / 2);
    const beamHaloGeo = this.trackGeo(new THREE.CylinderGeometry(0.062, 0.062, 0.86, 10));
    beamHaloGeo.rotateZ(Math.PI / 2);

    for (const l of map.lasers) {
      const g = new THREE.Group();
      this.tileToWorld(l.x, l.y, g.position);
      if (l.orientation === 'v') {
        g.rotation.y = Math.PI / 2;
      }
      this.propsGroup.add(g);

      // Indicator bead material (green = safe/OFF, amber = toggling next tick, ruby = lethal/ON)
      const beadMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x5d7a62,
          emissive: 0x2d4a32,
          emissiveIntensity: 0.6,
          roughness: 0.4,
        }),
      );

      // Twin miniature brass stanchions on opposite edges of the tile
      for (const sx of [-0.43, 0.43]) {
        const post = new THREE.Mesh(stanchionGeo, this.mats.brass);
        post.position.set(sx, 0.28, 0);
        post.castShadow = true;
        g.add(post);

        const cap = new THREE.Mesh(lensCapGeo, this.mats.brassDark);
        cap.position.set(sx * 0.9, 0.38, 0);
        g.add(cap);

        const bead = new THREE.Mesh(beadGeo, beadMat);
        bead.position.set(sx, 0.58, 0);
        g.add(bead);
      }

      // Incandescent ruby-coral glass filament beam + subtle inner halo (no screen-blinding bloom)
      const beamGroup = new THREE.Group();
      beamGroup.position.set(0, 0.38, 0);
      const core = new THREE.Mesh(beamCoreGeo, this.mats.laserCore);
      const halo = new THREE.Mesh(beamHaloGeo, this.mats.laserHalo);
      beamGroup.add(core, halo);
      g.add(beamGroup);

      this.laserVisuals.push({
        id: l.id,
        x: l.x,
        y: l.y,
        beamGroup,
        beadMat,
        active: false,
        ticksToToggle: 2,
      });
    }
  }

  private updateLootAndExitVisuals(hasLoot: boolean): void {
    this.hasLoot = hasLoot;
    if (this.lootRelicMesh) {
      this.lootRelicMesh.visible = !hasLoot;
    }
    this.bramble.lootPeek.visible = hasLoot;
    this.bramble.satchelGroup.scale.setScalar(hasLoot ? 1.35 : 1.0);

    if (this.exitGlowMat) {
      if (hasLoot) {
        this.exitGlowMat.color.setHex(0xf2bc57);
        this.exitGlowMat.emissive.setHex(0xe59c2e);
        this.exitGlowMat.emissiveIntensity = 1.25;
      } else {
        this.exitGlowMat.color.setHex(0x26211d);
        this.exitGlowMat.emissive.setHex(0x000000);
        this.exitGlowMat.emissiveIntensity = 0;
      }
    }
  }

  private updateLaserVisuals(lasers: LaserRuntimeState[]): void {
    for (const l of lasers) {
      const vis = this.laserVisuals.find((v) => v.id === l.id);
      if (!vis) continue;
      vis.active = l.active;
      vis.ticksToToggle = l.ticksToToggle;
      vis.beamGroup.visible = l.active;
    }
  }

  /** Trigger smooth stop-motion movement, bump squash, radio wax-seal flight, and state transitions */
  public playStepEvent(event: StepEvent, snap: EnvSnapshot): void {
    this.runnerFrom.copy(this.bramble.root.position);
    this.tileToWorld(event.runnerNext.x, event.runnerNext.y, this.runnerTo);
    this.runnerGridPos = { ...event.runnerNext };

    const rdx = event.runnerNext.x - event.runnerPrev.x;
    const rdy = event.runnerNext.y - event.runnerPrev.y;
    if (rdx !== 0 || rdy !== 0) {
      this.runnerFacing = Math.atan2(rdx, rdy);
    }

    this.guardFrom.copy(this.clank.root.position);
    this.tileToWorld(event.guardNext.x, event.guardNext.y, this.guardTo);
    const gdx = event.guardNext.x - event.guardPrev.x;
    const gdy = event.guardNext.y - event.guardPrev.y;
    if (gdx !== 0 || gdy !== 0) {
      this.guardFacing = Math.atan2(gdx, gdy);
    }

    this.moveProgress = 0;

    // Wall bump squash + clay dust puffs
    if (event.runnerBump && event.bumpDir) {
      this.bumpTimer = 0.22;
      this.bumpDir.set(event.bumpDir.dx, 0, event.bumpDir.dy);
      this.spawnDustPuffs(this.runnerTo, this.bumpDir);
    }

    // Trigger Pip telegraph tap + flying stamped clay wax-seal token along dotted brass arc
    this.launchRadioToken(event.emittedMsg);

    this.updateLootAndExitVisuals(snap.hasLoot);
    this.updateLaserVisuals(snap.lasers);
    this.updateFogVisibility();
  }

  private launchRadioToken(token: number): void {
    const texIdx = Math.max(0, Math.min(this.mats.tokenTextures.length - 1, token));
    this.tokenFaceMat.map = this.mats.tokenTextures[texIdx];
    this.tokenFaceMat.needsUpdate = true;

    // World tip of Pip's copper antenna
    this.pip.root.updateMatrixWorld(true);
    this.pip.sparkMesh.getWorldPosition(this.pip.antennaTipWorld);

    this.tokenAnim.active = true;
    this.tokenAnim.progress = 0;
    this.tokenAnim.token = token;
    this.tokenAnim.startPos.copy(this.pip.antennaTipWorld);
    this.tokenAnim.runnerTarget.copy(this.runnerTo).add(new THREE.Vector3(0, 0.92, 0));
    this.tokenAnim.guardTarget.copy(this.guardTo).add(new THREE.Vector3(0, 1.05, 0));
    this.tokenAnim.hasGuard = this.guardActive;

    // Rebuild dotted brass arcs
    this.updateArcLine(this.arcGeoRunner, this.arcLineRunner, this.tokenAnim.startPos, this.tokenAnim.runnerTarget);
    if (this.guardActive && token > 0) {
      this.updateArcLine(this.arcGeoGuard, this.arcLineGuard, this.tokenAnim.startPos, this.tokenAnim.guardTarget);
      this.arcLineGuard.visible = true;
    } else {
      this.arcLineGuard.visible = false;
    }
    this.arcLineRunner.visible = true;

    this.tokenDiscRunner.visible = true;
    this.tokenDiscGuard.visible = this.guardActive && token > 0;

    if (token > 0) {
      this.pipTapTimer = 0.28;
      this.hornListenTimer = 0.45;
    } else {
      this.pipTapTimer = 0.1;
    }
  }

  private updateArcLine(
    geo: THREE.BufferGeometry,
    line: THREE.Line,
    start: THREE.Vector3,
    end: THREE.Vector3,
  ): void {
    const pts: THREE.Vector3[] = [];
    const segs = 22;
    const peakY = Math.max(start.y, end.y) + 1.15;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = THREE.MathUtils.lerp(start.x, end.x, t);
      const z = THREE.MathUtils.lerp(start.z, end.z, t);
      const y = THREE.MathUtils.lerp(start.y, end.y, t) + Math.sin(t * Math.PI) * (peakY - (start.y + end.y) * 0.5);
      pts.push(new THREE.Vector3(x, y, z));
    }
    geo.setFromPoints(pts);
    line.computeLineDistances();
  }

  private spawnDustPuffs(origin: THREE.Vector3, dir: THREE.Vector3): void {
    let spawned = 0;
    for (const p of this.dustPool) {
      if (p.life <= 0 && spawned < 6) {
        p.life = 0.38;
        p.maxLife = 0.38;
        p.mesh.visible = true;
        p.mesh.position.set(
          origin.x + dir.x * 0.34 + (Math.random() - 0.5) * 0.16,
          0.32 + Math.random() * 0.2,
          origin.z + dir.z * 0.34 + (Math.random() - 0.5) * 0.16,
        );
        p.vel.set(
          -dir.x * 0.7 + (Math.random() - 0.5) * 0.9,
          0.7 + Math.random() * 0.8,
          -dir.z * 0.7 + (Math.random() - 0.5) * 0.9,
        );
        spawned++;
      }
    }
  }

  public setGuardBeliefGrid(belief: Float64Array, show: boolean, confidence: number): void {
    this.showBeliefOverlay = show;
    this.guardConfidence = Math.max(0, Math.min(1, confidence));
    this.beliefOverlayGroup.visible = show && this.guardActive;

    if (!show || !this.guardActive) return;

    let maxP = 0.001;
    for (let i = 0; i < belief.length; i++) {
      if (belief[i] > maxP) maxP = belief[i];
    }

    for (let i = 0; i < this.beliefTiles.length && i < belief.length; i++) {
      const norm = Math.pow(belief[i] / maxP, 0.75);
      const tile = this.beliefTiles[i];
      if (norm < 0.06) {
        tile.mat.opacity = 0;
      } else {
        _tmpColor.copy(_beliefLow).lerp(_beliefHigh, norm);
        tile.mat.color.copy(_tmpColor);
        tile.mat.opacity = 0.12 + norm * 0.62;
      }
    }
  }

  public setBlindFogMode(enabled: boolean): void {
    const changed = this.blindFogEnabled !== enabled;
    this.blindFogEnabled = enabled;
    this.updateFogVisibility();
    if (changed) {
      // Snap cleanly on software WebGL so mode switches frame immediately
      this.reframeCameraForGrid(!this.isSoftwareGl);
    }
  }

  public setTitleCameraMode(isTitle: boolean): void {
    this.isTitleCamera = isTitle;
    if (!isTitle) {
      this.reframeCameraForGrid(!this.isSoftwareGl);
    }
  }

  private updateFogVisibility(): void {
    this.fogOverlayGroup.visible = this.blindFogEnabled;
    this.wallsGroup.visible = !this.blindFogEnabled;
    this.propsGroup.visible = !this.blindFogEnabled;

    if (!this.blindFogEnabled) {
      this.clank.root.visible = this.guardActive;
      this.beliefOverlayGroup.visible = this.showBeliefOverlay && this.guardActive;
      return;
    }

    for (const ft of this.fogTiles) {
      const isRunnerTile = ft.x === this.runnerGridPos.x && ft.y === this.runnerGridPos.y;
      ft.mesh.visible = !isRunnerTile;
    }
    this.clank.root.visible = false;
    this.beliefOverlayGroup.visible = false;
  }

  public reframeCameraForGrid(animate = true): void {
    const N = this.gridSize;
    if (this.blindFogEnabled) {
      this.tileToWorld(this.runnerGridPos.x, this.runnerGridPos.y, this.desiredTarget);
      this.desiredTarget.y = 0.25;
      this.desiredCamPos.set(
        this.desiredTarget.x + 3.6,
        5.8,
        this.desiredTarget.z + 4.4,
      );
    } else {
      const scale = N === 7 ? 1.0 : N === 9 ? 1.24 : 1.48;
      // Target slightly north (-z) so Pip's crow's nest sits comfortably below Top Strip
      // and the walnut plinth clears the Bottom Comms Tape cleanly
      this.desiredTarget.set(-0.22, 0.2, -0.45);
      this.desiredCamPos.set(8.6 * scale, 12.0 * scale, 9.8 * scale);
    }

    if (animate) {
      this.cameraTransitioning = true;
    } else {
      this.camera.position.copy(this.desiredCamPos);
      this.controls.target.copy(this.desiredTarget);
      this.controls.update();
      this.cameraTransitioning = false;
    }
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  /** Stepped Stop-Motion ("On Twos") curve ~14fps */
  private stepped(t: number): number {
    return Math.floor(t * 14) / 14;
  }

  private updateAnimation(dt: number): void {
    this.elapsed += dt;
    const qTime = this.stepped(this.elapsed);

    // 1. Camera choreography: gentle diorama turntable orbit on Title screen, smooth damp transitions in play
    if (this.isTitleCamera) {
      const N = this.gridSize;
      const scale = N === 7 ? 1.0 : N === 9 ? 1.24 : 1.48;
      const angle = 0.68 + Math.sin(this.elapsed * 0.18) * 0.22;
      const radius = 13.0 * scale;
      this.camera.position.set(
        Math.sin(angle) * radius,
        11.4 * scale,
        Math.cos(angle) * radius,
      );
      this.controls.target.set(-0.35, 0.15, -0.35);
      this.controls.update();
    } else if (this.cameraTransitioning) {
      const alpha = 1 - Math.exp(-5.5 * dt);
      this.camera.position.lerp(this.desiredCamPos, alpha);
      this.controls.target.lerp(this.desiredTarget, alpha);
      if (
        this.camera.position.distanceToSquared(this.desiredCamPos) < 0.002 &&
        this.controls.target.distanceToSquared(this.desiredTarget) < 0.002
      ) {
        this.cameraTransitioning = false;
      }
      this.controls.update();
    } else {
      if (this.blindFogEnabled) {
        this.tileToWorld(this.runnerGridPos.x, this.runnerGridPos.y, _tmpV1);
        _tmpV1.y = 0.35;
        this.controls.target.lerp(_tmpV1, 1 - Math.exp(-4.5 * dt));
      }
      this.controls.update();
    }

    // 2. Stepped Stop-Motion Movement Hop + Clay Squash-and-Stretch
    if (this.moveProgress < 1) {
      this.moveProgress = Math.min(1, this.moveProgress + dt * 4.4);
    }
    // Quantize movement curve gently to ~14fps stop-motion steps
    const qMove = this.moveProgress >= 1 ? 1 : Math.floor(this.moveProgress * 7) / 7;
    const hopArc = Math.sin(qMove * Math.PI);

    // Bramble position & squash-and-stretch
    this.bramble.root.position.lerpVectors(this.runnerFrom, this.runnerTo, qMove);
    const runnerMoved = this.runnerFrom.distanceToSquared(this.runnerTo) > 0.01;
    const brambleHopY = runnerMoved ? hopArc * 0.24 : 0;
    const idleBreathB = 1 + Math.sin(qTime * 3.4) * 0.025;

    let scaleX = 1 / Math.sqrt(idleBreathB);
    let scaleY = idleBreathB;
    let scaleZ = scaleX;

    if (runnerMoved && qMove < 0.99) {
      // Stretch mid-hop, squash on landing
      if (qMove < 0.65) {
        scaleY = 1.14;
        scaleX = 0.92;
        scaleZ = 0.92;
      } else {
        scaleY = 0.84;
        scaleX = 1.14;
        scaleZ = 1.14;
      }
    }

    // Wall bump squash against brick face for 180-220ms
    if (this.bumpTimer > 0) {
      this.bumpTimer = Math.max(0, this.bumpTimer - dt);
      const bAmt = Math.sin((this.bumpTimer / 0.22) * Math.PI);
      this.bramble.root.position.x += this.bumpDir.x * bAmt * 0.22;
      this.bramble.root.position.z += this.bumpDir.z * bAmt * 0.22;
      scaleY = 1 + bAmt * 0.16;
      scaleX = 1 - Math.abs(this.bumpDir.x) * bAmt * 0.26 + Math.abs(this.bumpDir.z) * bAmt * 0.16;
      scaleZ = 1 - Math.abs(this.bumpDir.z) * bAmt * 0.26 + Math.abs(this.bumpDir.x) * bAmt * 0.16;
    }

    this.bramble.squashGroup.position.y = brambleHopY;
    this.bramble.squashGroup.scale.set(scaleX, scaleY, scaleZ);
    this.bramble.squashGroup.rotation.y = THREE.MathUtils.lerp(
      this.bramble.squashGroup.rotation.y,
      this.runnerFacing,
      1 - Math.exp(-10 * dt),
    );
    // Ear-horn listening tilt when radio token arrives
    this.bramble.headGroup.rotation.z =
      this.tokenAnim.active ? Math.sin(qTime * 14) * 0.14 : Math.sin(qTime * 2.1) * 0.04;

    // Clank (Guard) marching hop, horn swivel toward Pip, and analog pressure gauge needle
    if (this.guardActive) {
      this.clank.root.position.lerpVectors(this.guardFrom, this.guardTo, qMove);
      const guardMoved = this.guardFrom.distanceToSquared(this.guardTo) > 0.01;
      const clankHopY = guardMoved ? hopArc * 0.16 : 0;
      const idleBreathC = 1 + Math.sin(qTime * 2.6 + 1.2) * 0.02;
      this.clank.squashGroup.position.y = clankHopY;
      this.clank.squashGroup.scale.set(1 / Math.sqrt(idleBreathC), idleBreathC, 1 / Math.sqrt(idleBreathC));
      this.clank.squashGroup.rotation.y = THREE.MathUtils.lerp(
        this.clank.squashGroup.rotation.y,
        this.guardFacing,
        1 - Math.exp(-8 * dt),
      );

      // Gramophone horn swivels toward Pip and vibrates on transmission
      if (this.hornListenTimer > 0) {
        this.hornListenTimer = Math.max(0, this.hornListenTimer - dt);
        this.clank.hornPivot.rotation.y = -0.65 + Math.sin(this.elapsed * 38) * 0.1;
        this.clank.hornPivot.rotation.z = 0.22 + Math.cos(this.elapsed * 32) * 0.06;
      } else {
        this.clank.hornPivot.rotation.y = THREE.MathUtils.lerp(this.clank.hornPivot.rotation.y, 0, 1 - Math.exp(-5 * dt));
        this.clank.hornPivot.rotation.z = THREE.MathUtils.lerp(this.clank.hornPivot.rotation.z, 0, 1 - Math.exp(-5 * dt));
      }

      // Analog confidence pressure gauge needle (-1.8 rad low -> +1.8 rad high)
      const targetAngle = THREE.MathUtils.lerp(1.7, -1.7, this.guardConfidence);
      this.clank.gaugeNeedle.rotation.z = THREE.MathUtils.lerp(
        this.clank.gaugeNeedle.rotation.z,
        targetAngle,
        1 - Math.exp(-6 * dt),
      );
      _tmpColor.copy(_slateColor).lerp(_amberColor, this.guardConfidence);
      this.clank.gaugeDialMat.color.copy(_tmpColor);
      this.clank.gaugeDialMat.emissive.copy(_tmpColor);
      this.clank.gaugeDialMat.emissiveIntensity = 0.2 + this.guardConfidence * 0.85;
    }

    // 3. Pip Telegraph Tap, Antenna Bend & Warm Spark
    this.pip.bodyGroup.scale.y = 1 + Math.sin(qTime * 3.1) * 0.028;
    if (this.pipTapTimer > 0) {
      this.pipTapTimer = Math.max(0, this.pipTapTimer - dt);
      const tap = Math.sin((this.pipTapTimer / 0.28) * Math.PI);
      this.pip.rightWing.rotation.x = tap * 0.45;
      this.pip.telegraphLever.rotation.z = tap * 0.26;
      this.pip.antennaPivot.rotation.z = -tap * 0.28;
      (this.pip.sparkMesh.material as THREE.MeshBasicMaterial).opacity = tap * 0.95;
      this.pip.sparkMesh.scale.setScalar(0.6 + tap * 0.8);
      this.pip.sparkMesh.rotation.y += dt * 8;
    } else {
      this.pip.rightWing.rotation.x = 0;
      this.pip.telegraphLever.rotation.z = 0;
      this.pip.antennaPivot.rotation.z = Math.sin(qTime * 2.2) * 0.04;
      (this.pip.sparkMesh.material as THREE.MeshBasicMaterial).opacity = 0;
    }

    // 4. Flying Wax-Seal Radio Token along Curved Brass Arc
    if (this.tokenAnim.active) {
      this.tokenAnim.progress = Math.min(1, this.tokenAnim.progress + dt * 2.15);
      const p = this.tokenAnim.progress;
      const peakR = Math.max(this.tokenAnim.startPos.y, this.tokenAnim.runnerTarget.y) + 1.15;

      _tmpV2.lerpVectors(this.tokenAnim.startPos, this.tokenAnim.runnerTarget, p);
      _tmpV2.y += Math.sin(p * Math.PI) * (peakR - (this.tokenAnim.startPos.y + this.tokenAnim.runnerTarget.y) * 0.5);
      this.tokenDiscRunner.position.copy(_tmpV2);
      this.tokenDiscRunner.rotation.set(Math.PI * 0.32, p * Math.PI * 2, 0);

      if (this.tokenAnim.hasGuard && this.tokenAnim.token > 0) {
        const peakG = Math.max(this.tokenAnim.startPos.y, this.tokenAnim.guardTarget.y) + 1.15;
        _tmpV3.lerpVectors(this.tokenAnim.startPos, this.tokenAnim.guardTarget, p);
        _tmpV3.y += Math.sin(p * Math.PI) * (peakG - (this.tokenAnim.startPos.y + this.tokenAnim.guardTarget.y) * 0.5);
        this.tokenDiscGuard.position.copy(_tmpV3);
        this.tokenDiscGuard.rotation.set(Math.PI * 0.32, -p * Math.PI * 2, 0);
      }

      if (p >= 1) {
        this.tokenAnim.active = false;
        this.tokenDiscRunner.visible = false;
        this.tokenDiscGuard.visible = false;
        this.arcLineRunner.visible = false;
        this.arcLineGuard.visible = false;
      }
    }

    // 5. Loot Relic gentle stop-motion bob & Exit wheel spin when unlocked
    if (this.lootRelicMesh && this.lootRelicMesh.visible) {
      this.lootRelicMesh.position.y = 0.54 + Math.sin(qTime * 3.2) * 0.055;
      this.lootRelicMesh.rotation.y = qTime * 0.9;
    }
    if (this.exitWheelGroup) {
      if (this.hasLoot) {
        this.exitWheelGroup.rotation.y += dt * 1.4;
        this.exitWheelGroup.position.y = THREE.MathUtils.lerp(this.exitWheelGroup.position.y, 0.14, 1 - Math.exp(-5 * dt));
      } else {
        this.exitWheelGroup.position.y = THREE.MathUtils.lerp(this.exitWheelGroup.position.y, 0.085, 1 - Math.exp(-5 * dt));
      }
    }

    // 6. Periodic Laser indicator beads (green = safe/OFF, pulsing amber = toggling next tick, ruby = lethal/ON)
    for (const lv of this.laserVisuals) {
      if (lv.active) {
        if (lv.ticksToToggle === 1) {
          const pulse = 0.55 + 0.45 * Math.sin(this.elapsed * 9);
          lv.beadMat.color.setHex(0xe8943a);
          lv.beadMat.emissive.setHex(0xe8943a);
          lv.beadMat.emissiveIntensity = 0.7 + pulse * 0.9;
        } else {
          lv.beadMat.color.setHex(0xe84a3c);
          lv.beadMat.emissive.setHex(0xe84a3c);
          lv.beadMat.emissiveIntensity = 1.4;
        }
      } else {
        if (lv.ticksToToggle === 1) {
          const pulse = 0.55 + 0.45 * Math.sin(this.elapsed * 9);
          lv.beadMat.color.setHex(0xe89c3a);
          lv.beadMat.emissive.setHex(0xd98324);
          lv.beadMat.emissiveIntensity = 0.5 + pulse * 0.85;
        } else {
          lv.beadMat.color.setHex(0x5d7a62);
          lv.beadMat.emissive.setHex(0x3f6646);
          lv.beadMat.emissiveIntensity = 0.55;
        }
      }
    }

    // 7. Pooled Clay-Dust Puffs
    for (const p of this.dustPool) {
      if (p.life > 0) {
        p.life -= dt;
        const norm = Math.max(0, p.life / p.maxLife);
        p.mesh.position.addScaledVector(p.vel, dt);
        p.vel.y -= dt * 1.4;
        const sc = 0.6 + (1 - norm) * 1.1;
        p.mesh.scale.setScalar(sc);
        (p.mesh.material as THREE.MeshStandardMaterial).opacity = norm * 0.75;
        if (p.life <= 0) {
          p.mesh.visible = false;
        }
      }
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
      this.lastTimeMs = now;

      this.updateAnimation(dt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private stopLoop(): void {
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
  }

  public dispose(): void {
    this.disposed = true;
    this.stopLoop();
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.clearDynamicBoard();
    this.controls.dispose();
    this.envMapTex.dispose();
    this.mats.dispose();
    this.tokenFaceMat.dispose();
    this.arcGeoRunner.dispose();
    this.arcGeoGuard.dispose();

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
      }
    });

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
