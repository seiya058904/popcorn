import * as THREE from 'three';
import { setKitDetail } from '../geometry/kit.ts';
import { createPileMaterials, createPileUniforms, pieceMaterials } from '../materials/popcorn.ts';
import { glassUniforms, rigToyMaterials, toyMaterials, type ToyMaterials } from '../materials/toy.ts';
import { GLASS_LAYER, globals } from './globals.ts';
import { prepareProbe } from './probe.ts';
import { PostPipeline } from './pipeline.ts';
import { QUALITY, type QualitySettings, type QualityTier } from './quality.ts';
import { ShadowPass } from './shadow.ts';

export interface StageOptions {
  canvas: HTMLCanvasElement;
  /** Keeps the drawing buffer readable so captures can screenshot between frames. */
  capture: boolean;
  quality?: QualityTier;
}

/** One piece of glass, in its simple form and in the two parts of the refracting form. */
export interface GlassPiece {
  simple: THREE.Mesh;
  body: THREE.Mesh;
  surface: THREE.Mesh;
  /** Part of a scene seen from far away, where refraction would cost draws and show nothing. */
  distant?: boolean;
}

export interface FrameStats {
  drawCalls: number;
  triangles: number;
}

/** Owns the WebGL renderer, the main camera, the shadow pass and the post pipeline. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(26, 16 / 9, 0.5, 120);
  readonly shadow = new ShadowPass();
  readonly post: PostPipeline;
  readonly stats: FrameStats = { drawCalls: 0, triangles: 0 };
  quality: QualitySettings;
  /** Horizontal principal-point shift as a fraction of width: keeps the action clear of the shop. */
  viewShiftX = 0;
  viewShiftY = 0;
  /**
   * The canvas's size in CSS pixels, kept up to date by a ResizeObserver. Reading clientWidth on
   * every frame, right after the interface changed its text, forced a layout each time: about 8% of
   * the main thread with a slowed-down CPU.
   */
  private cssWidth: number;
  private cssHeight: number;
  private width = 0;
  private height = 0;
  private ratio = 0;
  private appliedShift = Number.NaN;
  private appliedLift = Number.NaN;
  /** Same pixel format as the scene target, so warmed-up shaders are the ones really used. */
  private readonly preloadTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  private readonly glass: GlassPiece[] = [];
  private readonly glassNodes = new Set<THREE.Object3D>();
  /** Lightweight depth-only proxies drawn before heavy opaque passes on high/ultra tiers. */
  private readonly zProxies: Array<{ mesh: THREE.Mesh; paired?: THREE.Material }> = [];
  /** Back-face ink shells; drawn after opaque bodies when Z-prepass is active so Early-Z culls them. */
  private readonly outlines: THREE.Mesh[] = [];
  /** Retained dummy materials & textures that pin shared compiled WebGLPrograms across transitions. */
  private readonly prewarmOwned: Array<{ dispose(): void }> = [];
  private prewarmRig: ToyMaterials | null = null;
  private prewarmPile: ReturnType<typeof createPileMaterials> | null = null;
  private readonly rendererName: string;
  /** A scene generator has no CPU work to do before its bake shaders link. */
  waitingForBake = false;

  constructor(options: StageOptions) {
    this.cssWidth = Math.max(1, options.canvas.clientWidth);
    this.cssHeight = Math.max(1, options.canvas.clientHeight);
    new ResizeObserver(() => {
      // clientWidth is read here, after layout has run anyway, so it costs nothing extra.
      this.cssWidth = Math.max(1, options.canvas.clientWidth);
      this.cssHeight = Math.max(1, options.canvas.clientHeight);
    }).observe(options.canvas);
    this.quality = QUALITY[options.quality ?? 'ultra'];
    setKitDetail(this.quality.detail);
    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: options.capture,
    });
    this.renderer.info.autoReset = false;
    this.renderer.autoClear = true;
    this.renderer.setClearColor('#120a12', 1);
    this.camera.layers.enable(GLASS_LAYER);
    this.post = new PostPipeline(this.renderer, this.quality);
    this.shadow.setSize(this.quality.shadowSize, this.quality.softShadows);
    this.resize();
    // Read renderer identity before queueing shader compiles so gpuName() never stalls on GPU IPC.
    const gl = this.renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    this.rendererName = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    // Submit quality-independent shared shaders right after context creation so parallel
    // shader compilation overlaps with IndexedDB, fonts, menus and CPU scene construction.
    this.precompileCore();
  }

  /** Creates a zero-vertex BufferGeometry with the attribute names participating in program keys. */
  private dummyGeometry(attrs: ReadonlyArray<readonly [string, number]>, instanced = false): THREE.BufferGeometry {
    const geometry = instanced ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
    for (const [name, size] of attrs) {
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(0), size));
    }
    return geometry;
  }

  private precompileCore(): void {
    const { renderer, camera, scene, shadow, preloadTarget } = this;
    const toy = toyMaterials();
    const dummyTex = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
    const rig = rigToyMaterials(dummyTex);
    const pieces = pieceMaterials();
    const pile = createPileMaterials(createPileUniforms());
    this.prewarmRig = rig;
    this.prewarmPile = pile;
    this.prewarmOwned.push(dummyTex, ...Object.values(rig), ...Object.values(pile));

    const kitGeo = this.dummyGeometry([['position', 3], ['normal', 3], ['color', 3]]);
    const plain = new THREE.Mesh(kitGeo, toy.body);
    const rigInst = new THREE.InstancedMesh(kitGeo, rig.body, 1);
    const pieceGeo = this.dummyGeometry([['position', 3]]);
    const pieceInst = new THREE.InstancedMesh(pieceGeo, pieces.piece, 1);
    const surfaceGeo = this.dummyGeometry([['position', 3]], true);
    const surfaceMesh = new THREE.Mesh(surfaceGeo, pile.surface);
    const heapGeo = this.dummyGeometry([['position', 3]]);
    const heapMesh = new THREE.Mesh(heapGeo, pile.heap);

    const compileOn = (mesh: THREE.Mesh, mat: THREE.Material): void => {
      mesh.material = mat;
      renderer.compile(mesh, camera, scene);
    };

    try {
      renderer.setRenderTarget(preloadTarget);
      // Pre-submit only the universal heavy shaders used by every scene so ANGLE's
      // synchronous GLSL->HLSL front-end stays short while DXBC links overlap with boot.
      compileOn(plain, toy.body);
      compileOn(plain, toy.outline);
      compileOn(rigInst, rig.body);
      compileOn(rigInst, rig.outline);
      compileOn(pieceInst, pieces.piece);
      compileOn(surfaceMesh, pile.surface);
      compileOn(heapMesh, pile.heap);
      shadow.compileDepth(renderer, plain, toy.depth, scene);
      shadow.compileDepth(renderer, rigInst, rig.depth, scene);
      shadow.compileDepth(renderer, pieceInst, pieces.pieceDepth, scene);
      shadow.compileDepth(renderer, heapMesh, pile.heapDepth, scene);
    } finally {
      renderer.setRenderTarget(null);
      for (const obj of [rigInst, pieceInst]) obj.dispose();
      for (const geo of [kitGeo, pieceGeo, surfaceGeo, heapGeo]) geo.dispose();
    }
  }

  /** Submits quality-dependent shader variants (Z-prepass, refracting glass) after setQuality(). */
  private precompileTierVariants(): void {
    const { renderer, camera, scene, preloadTarget, prewarmRig: rig, prewarmPile: pile } = this;
    if (!rig || !pile) return;
    const toy = toyMaterials();
    const kitGeo = this.dummyGeometry([['position', 3], ['normal', 3], ['color', 3]]);
    const plain = new THREE.Mesh(kitGeo, toy.zPre);
    const rigInst = new THREE.InstancedMesh(kitGeo, rig.zPre, 1);
    const surfaceGeo = this.dummyGeometry([['position', 3]], true);
    const surfaceMesh = new THREE.Mesh(surfaceGeo, pile.surfaceZ);
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(preloadTarget);
      if (this.useZPrepass) {
        renderer.compile(plain, camera, scene);
        renderer.compile(rigInst, camera, scene);
        renderer.compile(surfaceMesh, camera, scene);
      }
      if (this.quality.refraction) {
        plain.material = toy.glassBody;
        renderer.compile(plain, camera, scene);
        plain.material = toy.glassSurface;
        renderer.compile(plain, camera, scene);
      }
    } finally {
      renderer.setRenderTarget(previous);
      rigInst.dispose();
      kitGeo.dispose();
      surfaceGeo.dispose();
    }
  }

  setQuality(tier: QualityTier): void {
    if (tier === this.quality.tier && this.post.dynamicScale === 1) return;
    this.quality = QUALITY[tier];
    setKitDetail(this.quality.detail);
    this.post.dynamicScale = 1;
    this.post.setQuality(this.quality);
    this.shadow.setSize(this.quality.shadowSize, this.quality.softShadows);
    this.post.resize(this.outputWidth, this.outputHeight);
    this.syncZPrepass();
  }

  /** Depth pre-pass pays off on high/ultra fragment workloads without adding draws on low/medium. */
  get useZPrepass(): boolean {
    return this.quality.tier === 'high' || this.quality.tier === 'ultra';
  }

  addZProxy(mesh: THREE.Mesh, paired?: THREE.Material): void {
    mesh.renderOrder = -2;
    const active = this.useZPrepass;
    mesh.visible = active;
    mesh.userData.zPre = true;
    if (paired) paired.depthWrite = !active;
    this.zProxies.push({ mesh, paired });
  }

  addOutline(mesh: THREE.Mesh): void {
    mesh.renderOrder = this.useZPrepass ? 0.5 : 0;
    this.outlines.push(mesh);
  }

  disableZPrepass(root: THREE.Object3D): void {
    for (let i = this.zProxies.length - 1; i >= 0; i--) {
      const entry = this.zProxies[i]!;
      let node: THREE.Object3D | null = entry.mesh;
      while (node && node !== root) node = node.parent;
      if (node === root) {
        entry.mesh.visible = false;
        if (entry.paired) entry.paired.depthWrite = true;
        this.zProxies.splice(i, 1);
      }
    }
  }

  private syncZPrepass(): void {
    const active = this.useZPrepass;
    for (const entry of this.zProxies) {
      entry.mesh.visible = active;
      if (entry.paired) entry.paired.depthWrite = !active;
    }
    for (const outline of this.outlines) outline.renderOrder = active ? 0.5 : 0;
  }

  /** Renders the scene at a fraction of the tier's resolution; the output size stays the same. */
  setDynamicScale(scale: number): void {
    if (this.post.dynamicScale === scale) return;
    this.post.dynamicScale = scale;
    this.post.resize(this.outputWidth, this.outputHeight);
  }

  get dynamicScale(): number {
    return this.post.dynamicScale;
  }

  /** True when the window changed size since the last frame, which also clears the canvas. */
  needsResize(): boolean {
    return this.cssWidth !== this.width || this.cssHeight !== this.height || Math.min(window.devicePixelRatio || 1, 2) !== this.ratio;
  }

  /** The canvas size in CSS pixels, without asking the page for a layout. */
  get viewWidth(): number {
    return this.cssWidth;
  }

  get viewHeight(): number {
    return this.cssHeight;
  }

  /** Pixel size of the final output. */
  get outputWidth(): number {
    return this.renderer.domElement.width;
  }

  get outputHeight(): number {
    return this.renderer.domElement.height;
  }

  /**
   * Follows the window size and the view shift. Only a real size change touches the canvas:
   * setting its size, even to the same numbers, resets the drawing buffer, and the shift glides
   * on every frame for seconds while the framing settles.
   */
  resize(): void {
    const width = this.cssWidth;
    const height = this.cssHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const sized = width === this.width && height === this.height && ratio === this.ratio;
    if (sized && this.appliedShift === this.viewShiftX && this.appliedLift === this.viewShiftY) return;
    if (!sized) {
      this.width = width;
      this.height = height;
      this.ratio = ratio;
      // setPixelRatio itself resizes to the previous dimensions. Commit the
      // new size and DPR together so the canvas is only reallocated once.
      this.renderer.setDrawingBufferSize(width, height, ratio);
      this.post.resize(this.outputWidth, this.outputHeight);
      globals.uResolution.value.set(this.outputWidth, this.outputHeight);
      globals.uOutlinePx.value = Math.max(0.9, this.outputHeight / 640);
    }
    this.appliedShift = this.viewShiftX;
    this.appliedLift = this.viewShiftY;
    this.camera.aspect = width / height;
    this.camera.setViewOffset(width, height, width * this.viewShiftX, height * this.viewShiftY, width, height);
  }

  setTime(time: number): void {
    globals.uTime.value = time;
  }

  render(time: number): void {
    this.resize();
    this.setTime(time);
    this.renderer.info.reset();
    this.camera.updateMatrixWorld();
    this.shadow.render(this.renderer, this.scene);
    // The shadow pass just updated the whole tree. Nothing moves between
    // light, opaque and glass passes. Leave independent probe draws alone.
    this.scene.matrixWorldAutoUpdate = false;
    try {
      this.renderScene();
    } finally {
      this.scene.matrixWorldAutoUpdate = true;
    }
    this.post.finish(this.camera, time, this.outputWidth, this.outputHeight);
    this.stats.drawCalls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
  }

  addGlass(piece: GlassPiece): void {
    piece.body.layers.set(GLASS_LAYER);
    piece.surface.layers.set(GLASS_LAYER);
    this.glass.push(piece);
    this.glassNodes.add(piece.simple);
    this.glassNodes.add(piece.body);
    this.glassNodes.add(piece.surface);
  }

  /** Everything under `root` has become scenery in the distance. */
  setGlassDistant(root: THREE.Object3D): void {
    for (const piece of this.glass) {
      let node: THREE.Object3D | null = piece.simple;
      while (node && node !== root) node = node.parent;
      if (node === root) piece.distant = true;
    }
  }

  /** No other scene will draw this tree again. Release each local buffer once,
   * including the instance matrices Three keeps outside BufferGeometry. */
  discardTree(root: THREE.Object3D): void {
    root.removeFromParent();
    this.shadow.removeTree(root);
    const geometry = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const nodes = new Set<THREE.Object3D>();
    root.traverse((node) => {
      nodes.add(node);
      const mesh = node as THREE.Mesh;
      if (!mesh.geometry) return;
      geometry.add(mesh.geometry);
      if (Array.isArray(mesh.material)) mesh.material.forEach((material) => materials.add(material));
      else materials.add(mesh.material);
      if (node instanceof THREE.InstancedMesh) node.dispose();
    });
    for (let i = this.glass.length - 1; i >= 0; i--) {
      const piece = this.glass[i]!;
      if (nodes.has(piece.simple)) {
        this.glassNodes.delete(piece.simple);
        this.glassNodes.delete(piece.body);
        this.glassNodes.delete(piece.surface);
        this.glass.splice(i, 1);
      }
    }
    for (let i = this.zProxies.length - 1; i >= 0; i--) {
      if (nodes.has(this.zProxies[i]!.mesh)) this.zProxies.splice(i, 1);
    }
    for (let i = this.outlines.length - 1; i >= 0; i--) {
      if (nodes.has(this.outlines[i]!)) this.outlines.splice(i, 1);
    }
    for (const buffer of geometry) buffer.dispose();
    for (const material of materials) if (!material.userData.shared) material.dispose();
  }

  private glassInView(): boolean {
    for (const { simple, distant } of this.glass) {
      if (distant) continue;
      if ((simple as THREE.InstancedMesh).isInstancedMesh && (simple as THREE.InstancedMesh).count === 0) continue;
      let node: THREE.Object3D | null = simple.parent;
      while (node && node.visible && node !== this.scene) node = node.parent;
      if (node === this.scene) return true;
    }
    return false;
  }

  private showGlass(simple: boolean, refracting: boolean): void {
    for (const piece of this.glass) {
      piece.simple.visible = simple || piece.distant === true;
      piece.body.visible = refracting && piece.distant !== true;
      piece.surface.visible = refracting && piece.distant !== true;
    }
  }

  /**
   * With refraction on, the picture is drawn in two steps. Everything but glass goes first and
   * is resolved into the scene texture; glass then reads that texture while drawing into the
   * multisampled buffer, which is a separate surface and keeps its depth from the first step.
   * Glass depth stays out of the resolved depth, so the later effects still see the real scene.
   */
  private renderScene(): void {
    const { renderer, camera, scene } = this;
    const target = this.post.sceneTarget;
    renderer.setRenderTarget(target);
    const refract = this.quality.refraction && target.samples > 0 && this.glassInView();
    this.showGlass(!refract, refract);
    if (!refract) {
      renderer.render(scene, camera);
      return;
    }
    camera.layers.set(0);
    renderer.render(scene, camera);
    glassUniforms.tSceneColor.value = target.texture;
    glassUniforms.tSceneDepth.value = target.depthTexture;
    glassUniforms.uSceneSize.value.set(target.width, target.height);
    glassUniforms.uNearFar.value.set(camera.near, camera.far);
    glassUniforms.uViewProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    glassUniforms.uDispersion.value = this.quality.dispersion ? 1 : 0;
    const post = this.post.params;
    glassUniforms.uFocus.value.set(post.focusDistance, post.focusRange);
    glassUniforms.uBlurPx.value = this.quality.depthOfField ? post.maxBlurPx * (target.height / 1080) : 0;
    camera.layers.set(GLASS_LAYER);
    renderer.autoClear = false;
    target.resolveDepthBuffer = false;
    renderer.render(scene, camera);
    target.resolveDepthBuffer = true;
    renderer.autoClear = true;
    camera.layers.enable(0);
  }

  requestEffects(): void {
    this.post.requestCompile(this.preloadTarget);
    this.precompileTierVariants();
  }

  requestProbe(): void {
    if (!this.quality.probes) return;
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.preloadTarget);
    prepareProbe(this.renderer);
    this.renderer.setRenderTarget(previous);
  }

  private withRevealable<T>(root: THREE.Object3D, fn: () => T): T {
    const culled: THREE.Object3D[] = [];
    const hidden: THREE.Object3D[] = [];
    const zeroInstanced: THREE.InstancedMesh[] = [];
    const glassNodes = this.glassNodes;
    root.traverse((node) => {
      if (node.frustumCulled) {
        node.frustumCulled = false;
        culled.push(node);
      }
      if (!node.visible && !glassNodes.has(node) && !node.userData.zPre && node.userData.budget !== 'sprites') {
        node.visible = true;
        hidden.push(node);
      }
      if (node instanceof THREE.InstancedMesh && node.count === 0 && node.instanceMatrix.count > 0 && !node.userData.zPre) {
        node.count = 1;
        zeroInstanced.push(node);
      }
    });
    try {
      return fn();
    } finally {
      for (const mesh of zeroInstanced) mesh.count = 0;
      for (const node of hidden) node.visible = false;
      for (const node of culled) node.frustumCulled = true;
    }
  }

  /**
   * Asks the driver to compile every program `root` will need, exactly as it will be drawn, and
   * returns at once: with parallel compilation the work happens off the main thread. Wait for
   * programsReady() before drawing, or the first draw blocks until the compile is done.
   */
  requestCompile(root: THREE.Object3D): void {
    const previous = this.renderer.getRenderTarget();
    // Every form of the glass, whichever one this machine ends up using.
    this.showGlass(true, true);
    this.withRevealable(root, () => {
      this.renderer.setRenderTarget(this.preloadTarget);
      this.renderer.compile(root, this.camera, this.scene);
      this.shadow.compile(this.renderer, root, this.scene);
    });
    this.renderer.setRenderTarget(previous);
  }

  /** True once the driver has finished every program asked for so far. */
  programsReady(names?: readonly string[]): boolean {
    const programs = (this.renderer.info.programs ?? []) as unknown as Array<{ name: string; isReady(): boolean }>;
    return programs.every((program) => (names && !names.includes(program.name)) || program.isReady());
  }

  /**
   * Draws a tree once off-screen, so its shaders and buffers are on the GPU before they are
   * needed. Temporarily reveals hidden show pieces and zero-count instanced meshes so finale
   * beams, the oven glove, and unbought machines upload up front rather than mid-show.
   */
  preload(root: THREE.Object3D): void {
    this.camera.updateMatrixWorld();
    // Every form of the glass gets compiled, whichever one this machine ends up using.
    this.showGlass(true, true);
    // Sentinel time ensures ToyRig.onBeforeRender uploads tParts now and re-syncs cleanly next frame.
    const savedTime = globals.uTime.value;
    globals.uTime.value = -999;
    try {
      this.withRevealable(root, () => {
        this.shadow.withWarmup(this.renderer, root, () => {
          this.renderer.setRenderTarget(this.preloadTarget);
          this.renderer.render(root, this.camera);
          this.renderer.setRenderTarget(null);
        });
        this.post.warmTargets();
      });
      root.userData.__preloaded = true;
    } finally {
      globals.uTime.value = savedTime;
    }
  }

  gpuName(): string {
    return this.rendererName;
  }

  dispose(): void {
    for (const item of this.prewarmOwned) item.dispose();
    this.prewarmOwned.length = 0;
    this.renderer.dispose();
  }
}
