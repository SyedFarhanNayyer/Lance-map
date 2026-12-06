import gsap from "gsap";
import { CustomEase } from "gsap/CustomEase";
import * as THREE from "three";
import { createNoise, loadTextures, type MapTextures } from "./assets";
import { cloudSets, norway, WORLD_SIZE, worldClouds, worldFocus as worldView, type Point } from "./config";
import * as shaders from "./shaders";

gsap.registerPlugin(CustomEase);

export type Phase =
  | "loading"
  | "opening"
  | "world"
  | "outbound"
  | "region"
  | "returning"
  | "error";

type Options = {
  canvas: HTMLCanvasElement;
  /** Moved over the world map's star every frame. */
  starAnchor: HTMLElement;
  /** Shown over the clouds at the start, and cleared away with them. */
  logo: HTMLElement;
  reducedMotion: boolean;
  onPhase: (phase: Phase) => void;
  /** How much of the map has loaded, from 0 to 1. */
  onProgress: (share: number) => void;
  signal: AbortSignal;
};

const FOV = 32;
const HALF_FOV_TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const SIDE = WORLD_SIZE * norway.scale;
const CLOUDS = 7;
/** Seconds into the journey at which the camera comes to rest. */
const LANDING = 6.2;

const vec = ({ u, v }: Point) => new THREE.Vector2(u, v);
const onWorld = ({ u, v }: Point) =>
  new THREE.Vector2((u - 0.5) * WORLD_SIZE, (0.5 - v) * WORLD_SIZE);

// Norway is set into the world map so that Episode 1 sits exactly on the world's star.
const [ep1, ep2] = norway.episodes;
const worldStar = onWorld(norway.star);
const centre = new THREE.Vector2(
  worldStar.x - (ep1.star.u - 0.5) * SIDE,
  worldStar.y + (ep1.star.v - 0.5) * SIDE,
);
const onRegion = ({ u, v }: Point) =>
  new THREE.Vector2(centre.x + (u - 0.5) * SIDE, centre.y + (0.5 - v) * SIDE);

export async function createMapScene(options: Options) {
  const { canvas, starAnchor, logo, reducedMotion, onPhase, onProgress, signal } = options;

  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: "high-performance" });
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  const noise = createNoise();
  let textures: MapTextures;
  try {
    textures = await loadTextures(
      small || renderer.capabilities.maxTextureSize < 4096,
      Math.min(8, renderer.capabilities.getMaxAnisotropy()),
      signal,
      onProgress,
    );
    signal.throwIfAborted();
  } catch (error) {
    noise.dispose();
    renderer.dispose();
    throw error;
  }
  // Upload now, so the first dive doesn't stall on it.
  Object.values(textures).forEach((texture) => renderer.initTexture(texture));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 200);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const materials: THREE.ShaderMaterial[] = [];
  const time = { value: 0 };
  const clear = { value: -0.3 };

  /** Every layer is a flat sheet above the map, painted in the order it is created. */
  function plane(
    fragmentShader: string,
    uniforms: Record<string, THREE.IUniform>,
    position: THREE.Vector2,
    z: number,
    width: number,
    height = width,
  ) {
    const material = new THREE.ShaderMaterial({
      vertexShader: shaders.vertex,
      fragmentShader,
      uniforms: { uNoise: { value: noise }, uTime: time, ...uniforms },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(position.x, position.y, z);
    mesh.scale.set(width, height, 1);
    mesh.renderOrder = materials.length;
    mesh.frustumCulled = false;
    materials.push(material);
    scene.add(mesh);
    return { mesh, uniforms: material.uniforms };
  }

  plane(
    shaders.worldFragment,
    {
      uMap: { value: textures.world },
    },
    new THREE.Vector2(),
    0,
    WORLD_SIZE,
  );
  const drifting = worldClouds.map((cloud) => {
    const { u, v, w, h } = cloud.rect;
    const home = onWorld({ u: u + w / 2, v: v + h / 2 });
    const layer = plane(
      shaders.worldCloudFragment,
      {
        uMap: { value: textures[cloud.art] },
        uRect: { value: new THREE.Vector4(u, v, w, h) },
        uOpacity: { value: 1 },
      },
      home,
      cloud.z,
      w * WORLD_SIZE,
      h * WORLD_SIZE,
    );
    // A cloud the canvas cuts off only ever moves outwards, so the cut stays out of sight.
    const room = cloud.reach + Math.abs(cloudSets[cloud.set].pull);
    if (u === 0) home.x -= room;
    if (u + w === 1) home.x += room;
    if (v === 0) home.y += room * 0.6;
    if (v + h === 1) home.y -= room * 0.6 + cloud.reach * 0.2;
    return { ...cloud, ...layer, home };
  });
  const { worldFog: cover } = norway;
  const starFog = plane(
    shaders.episodeFogFragment,
    {
      uMap: { value: textures.worldFog },
      uSeed: { value: new THREE.Vector2(0.4, 0.15) },
      uOpacity: { value: 1 },
      uDissolve: { value: 0 },
    },
    onWorld({ u: cover.u + cover.w / 2, v: cover.v + cover.h / 2 }),
    0,
    cover.w * WORLD_SIZE * 2,
    cover.h * WORLD_SIZE * 2,
  );
  const mist = plane(
    shaders.worldMistFragment,
    { uSize: { value: WORLD_SIZE }, uHaze: { value: 1 }, uClosed: { value: 0 } },
    new THREE.Vector2(),
    0,
    120,
  );
  const ship = norway.ship.art;
  const region = plane(
    shaders.regionFragment,
    {
      uMap: { value: textures.region },
      uWaves: { value: 1 },
      uLand: { value: textures.landMask },
      uStar: { value: vec(ep1.star) },
      uTrees: { value: textures.trees },
      uShip: { value: vec(norway.ship) },
      uShipArt: { value: textures.ship },
      uShipRect: { value: new THREE.Vector4(ship.u, ship.v, ship.w, ship.h) },
      uReveal: { value: 0 },
      uClear: clear,
    },
    centre,
    0,
    SIDE,
  );
  const veil = plane(
    shaders.veilFragment,
    {
      uCentre: { value: centre },
      uSide: { value: SIDE },
      uFogArt: { value: textures.fogArt },
      uStar: { value: vec(ep1.star) },
      uDensity: { value: 0 },
      uHorizon: { value: 2.5 },
      uEdge: { value: 0 },
      uClear: clear,
    },
    centre,
    0.03,
    SIDE * 14,
  );

  // Beneath the episode fog, so the fog can cover the star and uncover it.
  const waves = plane(shaders.wavesFragment, { uOpacity: { value: 0 } }, worldStar, 0.01, 1);
  const glow = plane(shaders.glowFragment, { uOpacity: { value: 0 } }, worldStar, 0.01, 1);
  const star = plane(
    shaders.starFragment,
    { uMap: { value: textures.star }, uOpacity: { value: 0 } },
    worldStar,
    0.01,
    1,
  );

  const episodeFog = (
    episode: (typeof norway.episodes)[number],
    map: THREE.Texture,
    seed: number,
  ) => {
    const { u, v, w, h } = episode.fog;
    return plane(
      shaders.episodeFogFragment,
      {
        uMap: { value: map },
        uSeed: { value: new THREE.Vector2(seed, seed * 1.7) },
        uOpacity: { value: 0 },
        uDissolve: { value: 0 },
      },
      onRegion({ u: u + w / 2, v: v + h / 2 }),
      0.015,
      w * SIDE * 2,
      h * SIDE * 2,
    );
  };
  const fog2 = episodeFog(ep2, textures.ep2Fog, 0.6);
  const fog1 = episodeFog(ep1, textures.ep1Fog, 0.2);

  /** On a phone the painted stars would be too small to make out. */
  const MIN_STAR_PX = 24;

  // Cloud banks hang along the flight path; the camera passes through them.
  const clouds = Array.from({ length: CLOUDS }, (_, i) =>
    plane(
      shaders.cloudFragment,
      {
        uSeed: { value: new THREE.Vector2(i * 0.37, i * 0.61) },
        uOpacity: { value: 0 },
      },
      new THREE.Vector2(),
      0,
      1,
    ),
  );

  /* ---------- Camera ---------- */

  const view = { dive: 0, pitch: 0, bearing: 0 };
  /** The star is the same object in both places; it is hidden for the flight between. */
  const beacon = { intro: 0, hover: 0, star: 1, waves: 1, breath: 0 };
  /** On the way home the star keeps its size while the fog closes over it. */
  let covering = false;
  const worldFocus = new THREE.Vector2();
  const regionFocus = new THREE.Vector2();
  let far = 2;
  let near = 1;
  // Distance changes exponentially, so the zoom speed feels constant. The focus moves
  // in step with it, so the camera flies one straight line toward the star.
  const heightAt = (dive: number) => far * Math.pow(near / far, dive);
  const focusAt = (height: number) =>
    regionFocus.clone().lerp(worldFocus, (height - near) / (far - near));

  let width = 0;
  let height = 0;
  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 1.75));
    renderer.setSize(width, height, false);
    const aspect = width / height;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    // Each painting covers the screen. Its outermost rim stays out of sight, so the clouds
    // can drift without showing where the canvas cuts them off.
    const tall = 0.94 * Math.min(1, 1 / aspect);
    const wide = tall * aspect;
    const inView = ({ u, v }: Point) => ({
      u: THREE.MathUtils.clamp(u, 0.03 + wide / 2, 0.97 - wide / 2),
      v: THREE.MathUtils.clamp(v, 0.03 + tall / 2, 0.97 - tall / 2),
    });
    worldFocus.copy(onWorld(inView(worldView)));
    regionFocus.copy(onRegion(inView(norway.focus)));
    far = (WORLD_SIZE * tall) / (2 * HALF_FOV_TAN);
    near = (SIDE * tall) / (2 * HALF_FOV_TAN);
    // Larger waves where the painting is small, so they can still be seen on a phone.
    region.uniforms.uWaves.value = THREE.MathUtils.clamp((700 * tall) / height, 1, 1.7);

    clouds.forEach(({ mesh }, i) => {
      const z = heightAt(0.16 + (i / (CLOUDS - 1)) * 0.5);
      const angle = i * 2.4;
      const path = focusAt(z);
      mesh.position.set(
        path.x + Math.cos(angle) * z * 0.5,
        path.y + Math.sin(angle) * z * 0.3 - z * 0.25,
        z * 0.82,
      );
      mesh.scale.set(z * 1.05, z * 0.85, 1);
    });
    render();
  }

  // Where the mouse is, from -1 to 1 across the screen, and how far each cloud set has followed.
  const mouse = new THREE.Vector2();
  const followed = cloudSets.map(() => new THREE.Vector2());
  const onMouseMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    mouse.set((event.clientX / width) * 2 - 1, 1 - (event.clientY / height) * 2);
  };
  const onMouseLeave = () => mouse.set(0, 0);

  const projected = new THREE.Vector3();
  function render() {
    const distance = heightAt(view.dive);
    const focus = focusAt(distance);
    const back = Math.sin(view.pitch) * distance;
    const sin = Math.sin(view.bearing);
    const cos = Math.cos(view.bearing);
    camera.position.set(
      focus.x + sin * back,
      focus.y - cos * back,
      Math.cos(view.pitch) * distance,
    );
    camera.up.set(-sin, cos, 0);
    camera.lookAt(focus.x, focus.y, 0);
    camera.updateMatrixWorld();

    // As painted on each map. The star is hidden mid-flight, so the switch is never seen.
    const inRegion = view.dive > 0.5;
    const smallest = (MIN_STAR_PX * 2 * HALF_FOV_TAN * distance) / height;
    const painted = inRegion
      ? norway.starSize.region * SIDE
      : norway.starSize.world * WORLD_SIZE;
    const starSize = Math.max(painted, smallest);
    // The world map's star breathes and glows a little. Like the waves, this stops on click.
    const breath = beacon.breath * beacon.waves;
    star.mesh.scale.setScalar(
      starSize * (covering ? 1 : 0.4 + 0.6 * beacon.star) * (1 + 0.08 * breath),
    );
    glow.mesh.scale.setScalar(starSize * 2 * (1 + 0.08 * breath));
    glow.uniforms.uOpacity.value = beacon.intro * beacon.waves * (0.45 + 0.25 * breath);
    star.uniforms.uOpacity.value = beacon.intro * beacon.star;
    waves.mesh.scale.setScalar(starSize * 1.75);
    waves.uniforms.uOpacity.value = beacon.intro * beacon.waves * (0.75 + beacon.hover * 0.25);

    // Fog waits outside the painting until the camera tilts and could see past its edge.
    mist.uniforms.uClosed.value = THREE.MathUtils.smoothstep(view.dive, 0, 0.05);

    const overhead = 1 - THREE.MathUtils.smoothstep(view.dive, 0.2, 0.45);
    for (const { mesh, uniforms, home, rect, set, z, reach, seconds, offset, lean } of drifting) {
      const phase = (time.value / seconds) * Math.PI * 2 + offset;
      // A second, slower wave keeps the drift from ever feeling like a loop.
      const drift = reach * (Math.sin(phase) * 0.8 + Math.sin(phase * 0.37) * 0.2);
      const { pull } = cloudSets[set];
      // Scaled for height, so from the world view each cloud sits where it was painted.
      const scale = 1 - z / far;
      mesh.position.set(
        worldFocus.x * (z / far) + (home.x + drift + pull * followed[set].x) * scale,
        worldFocus.y * (z / far) + (home.y + drift * lean + pull * 0.6 * followed[set].y) * scale,
        z,
      );
      mesh.scale.set(rect.w * WORLD_SIZE * scale, rect.h * WORLD_SIZE * scale, 1);
      uniforms.uOpacity.value = overhead;
      mesh.visible = overhead > 0;
    }

    const travelling = THREE.MathUtils.clamp(view.dive / 0.08, 0, 1);
    for (const { mesh, uniforms } of clouds) {
      // Each bank thickens as it nears, then thins as the camera enters it.
      const gap = (camera.position.z - mesh.position.z) / mesh.position.z;
      const arriving = 1 - THREE.MathUtils.smoothstep(gap, 0.5, 1.7);
      const passing = THREE.MathUtils.smoothstep(gap, 0.02, 0.4);
      uniforms.uOpacity.value = arriving * passing * travelling * 0.5;
      mesh.visible = uniforms.uOpacity.value > 0.002;
    }
    region.mesh.visible = region.uniforms.uReveal.value > 0;
    veil.mesh.visible = veil.uniforms.uEdge.value > 0;
    for (const { mesh, uniforms } of [starFog, fog1, fog2, waves, glow, star]) {
      mesh.visible = uniforms.uOpacity.value > 0 && (uniforms.uDissolve?.value ?? 0) < 1;
    }

    renderer.render(scene, camera);

    projected.set(worldStar.x, worldStar.y, 0).project(camera);
    const x = (projected.x * 0.5 + 0.5) * width;
    const y = (0.5 - projected.y * 0.5) * height;
    starAnchor.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  }

  /* ---------- The journey ---------- */

  let phase: Phase = "loading";
  const setPhase = (next: Phase) => {
    if (next === phase) return;
    phase = next;
    onPhase(next);
  };

  const { degToRad } = THREE.MathUtils;
  const flight = CustomEase.create("flight", "M0,0 C0.46,0 0.36,1 1,1");
  const soft = "sine.inOut";
  const journey = gsap.timeline({
    paused: true,
    onComplete: () => setPhase("region"),
    onReverseComplete: () => setPhase("world"),
  });
  journey
    // The star and its waves go first, then the flight begins.
    .to(beacon, { waves: 0, duration: 0.25, ease: "power2.out" }, 0)
    .to(beacon, { star: 0, duration: 0.28, ease: "power2.out" }, 0)
    .to(view, { dive: 1, duration: LANDING - 0.3, ease: flight }, 0.3)
    .to(view, { pitch: degToRad(36), duration: 2.8, ease: soft }, 0.45)
    .to(view, { pitch: 0, duration: LANDING - 3.25, ease: soft }, 3.25)
    .to(view, { bearing: degToRad(-9), duration: 2.6, ease: soft }, 0.45)
    .to(view, { bearing: 0, duration: LANDING - 3.05, ease: soft }, 3.05)
    // Norway surfaces through the world map, with fog lying over both episodes.
    .to(region.uniforms.uReveal, { value: 0.46, duration: 1.7, ease: soft }, 1.8)
    .to(region.uniforms.uReveal, { value: 1, duration: 1.6, ease: soft }, 3.6)
    .to(veil.uniforms.uEdge, { value: 1, duration: 1.2, ease: soft }, 1.8)
    .to(veil.uniforms.uHorizon, { value: 0, duration: 2.4, ease: "sine.out" }, 2.4)
    .to(veil.uniforms.uHorizon, { value: 0.3, duration: 1.3, ease: soft }, LANDING - 1.3)
    .to([fog1.uniforms.uOpacity, fog2.uniforms.uOpacity], { value: 1, duration: 1 }, 2)
    // The wider fog belongs to the flight: it gathers, then parts outward from the star
    // and is gone by landing, leaving only the two episodes covered.
    .to(veil.uniforms.uDensity, { value: 0.85, duration: 1.4, ease: soft }, 1.8)
    .to(clear, { value: 0.3, duration: 2.2, ease: soft }, 2.4)
    .to(clear, { value: 1.1, duration: LANDING - 4.6, ease: soft }, 4.6)
    .to(veil.uniforms.uDensity, { value: 0, duration: 1.6, ease: soft }, LANDING - 1.6)
    // On landing, Episode one's fog lifts and its star appears.
    .to(fog1.uniforms.uDissolve, { value: 1, duration: 2, ease: soft }, LANDING)
    .to(beacon, { star: 1, duration: 0.9, ease: "power3.out" }, LANDING + 1.1);

  /** The way home: fog closes over the star, then the camera rises through it. */
  let homeward: gsap.core.Timeline | undefined;
  function flyHome() {
    covering = true;
    homeward = gsap
      .timeline({
        onComplete: () => {
          journey.pause(0);
          covering = false;
          setPhase("world");
        },
      })
      .to(fog1.uniforms.uDissolve, { value: 0, duration: 2, ease: soft }, 0)
      .to(beacon, { star: 0, duration: 1.1, ease: soft }, 0.5)
      .to(view, { dive: 0, duration: 5.2, ease: flight }, 0.6)
      .to(view, { pitch: degToRad(30), duration: 2.5, ease: soft }, 0.8)
      .to(view, { pitch: 0, duration: 2.5, ease: soft }, 3.3)
      .to(view, { bearing: degToRad(-7), duration: 2.5, ease: soft }, 0.8)
      .to(view, { bearing: 0, duration: 2.5, ease: soft }, 3.3)
      // Fog closes in from the edges before the painting's own edges come into view.
      .to(veil.uniforms.uDensity, { value: 0.74, duration: 1.3, ease: soft }, 0.4)
      .to(clear, { value: 0.3, duration: 1.5, ease: soft }, 0.4)
      .to(clear, { value: -0.3, duration: 1.8, ease: soft }, 2)
      .to(region.uniforms.uReveal, { value: 0.46, duration: 1.8, ease: soft }, 0.8)
      .to(region.uniforms.uReveal, { value: 0, duration: 1.7, ease: soft }, 2.4)
      .to([fog1.uniforms.uOpacity, fog2.uniforms.uOpacity], { value: 0, duration: 1, ease: soft }, 2.8)
      // Then it thins away over the world map, and the star returns.
      .to(veil.uniforms.uHorizon, { value: 0, duration: 0.9, ease: soft }, 0.2)
      .to(veil.uniforms.uHorizon, { value: 2.5, duration: 2.4, ease: "sine.inOut" }, 1.3)
      .to(veil.uniforms.uDensity, { value: 0, duration: 2.2, ease: soft }, 3)
      .to(veil.uniforms.uEdge, { value: 0, duration: 1.4, ease: soft }, 3.9)
      .to(beacon, { star: 1, duration: 0.9, ease: soft }, 5)
      .to(beacon, { waves: 1, duration: 0.9, ease: soft }, 5.2);
  }

  /** Reduced motion: no flight, just a short dissolve between the two views. */
  function cut(progress: number, next: Phase) {
    gsap.killTweensOf(canvas);
    gsap.to(canvas, {
      opacity: 0,
      duration: 0.25,
      ease: "none",
      onComplete: () => {
        journey.pause().progress(progress, true);
        render();
        setPhase(next);
        gsap.to(canvas, { opacity: 1, duration: 0.35, ease: "none" });
      },
    });
  }

  function enter() {
    if (phase !== "world") return;
    setPhase("outbound");
    if (reducedMotion) cut(1, "region");
    else journey.timeScale(1).play();
  }

  function leave() {
    if (phase !== "outbound" && phase !== "region") return;
    const landed = phase === "region";
    setPhase("returning");
    if (reducedMotion) cut(0, "world");
    else if (landed) flyHome();
    // Called back mid-flight: retrace the path.
    else journey.timeScale(1.5).reverse();
  }

  function setHover(on: boolean) {
    gsap.to(beacon, {
      hover: on ? 1 : 0,
      duration: reducedMotion ? 0 : 0.5,
      ease: "power2.out",
      overwrite: "auto",
      onUpdate: reducedMotion ? render : undefined,
    });
  }

  /* ---------- Running ---------- */

  const tick = (_: number, delta: number) => {
    const seconds = Math.min(delta, 50) / 1000;
    time.value += seconds;
    followed.forEach((at, i) => at.lerp(mouse, 1 - Math.exp(-seconds / cloudSets[i].lag)));
    render();
  };
  // Draw every layer once while loading, so the first flight doesn't stall on its shaders.
  renderer.render(scene, camera);
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  if (reducedMotion) {
    mist.uniforms.uHaze.value = 0;
    starFog.uniforms.uDissolve.value = 1;
    beacon.intro = 1;
    resize();
    setPhase("world");
    gsap.to(logo, { autoAlpha: 0, duration: 0.4, delay: 0.8, ease: "none" });
  } else {
    resize();
    setPhase("opening");
    gsap.ticker.add(tick);
    window.addEventListener("pointermove", onMouseMove);
    document.documentElement.addEventListener("pointerleave", onMouseLeave);
    gsap.to(beacon, { breath: 1, duration: 1.5, ease: soft, repeat: -1, yoyo: true });
    // The logo rests on the clouds for a moment (counted from when the page opened), then
    // thins away as they part. The map clears, then the fog over Norway lifts from the star.
    const hold = Math.max(0.9, 2.6 - performance.now() / 1000);
    gsap.to(logo, { autoAlpha: 0, scale: 1.04, duration: 1.6, delay: hold, ease: "sine.in" });
    gsap.to(mist.uniforms.uHaze, { value: 0, duration: 2.8, delay: hold + 0.2, ease: soft });
    gsap.to(starFog.uniforms.uDissolve, { value: 1, duration: 2, delay: hold + 1.7, ease: soft });
    gsap.to(beacon, {
      intro: 1,
      duration: 1.2,
      delay: hold + 2.5,
      ease: "sine.out",
      onStart: () => setPhase("world"),
    });
  }

  function dispose() {
    observer.disconnect();
    gsap.ticker.remove(tick);
    window.removeEventListener("pointermove", onMouseMove);
    document.documentElement.removeEventListener("pointerleave", onMouseLeave);
    journey.kill();
    homeward?.kill();
    gsap.killTweensOf([canvas, logo, beacon, mist.uniforms.uHaze, starFog.uniforms.uDissolve]);
    geometry.dispose();
    materials.forEach((material) => material.dispose());
    Object.values(textures).forEach((texture) => {
      texture.dispose();
      (texture.image as ImageBitmap).close();
    });
    noise.dispose();
    renderer.dispose();
  }

  return { enter, leave, setHover, dispose };
}

export type MapScene = Awaited<ReturnType<typeof createMapScene>>;
