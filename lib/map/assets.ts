import * as THREE from "three";

const FILES = {
  world: "world",
  worldFog: "world-fog",
  cloudSouthwest: "cloud-southwest",
  cloudGreenland: "cloud-greenland",
  cloudSoutheast: "cloud-southeast",
  cloudSouth: "cloud-south",
  cloudNorth: "cloud-north",
  cloudNorthSmall: "cloud-north-small",
  cloudNorthwest: "cloud-northwest",
  cloudWest: "cloud-west",
  cloudNortheast: "cloud-northeast",
  cloudWestSmall: "cloud-west-small",
  region: "norway",
  landMask: "norway-land-mask",
  ship: "norway-ship",
  trees: "norway-trees",
  fogArt: "norway-fog",
  ep1Fog: "norway-ep01-fog",
  ep2Fog: "norway-ep02-fog",
  star: "star",
} as const;

/** Paintings that also come in a phone size. */
const isSized = (key: string) => key === "world" || key === "region" || key.startsWith("cloud");

export type MapTextures = Record<keyof typeof FILES, THREE.Texture>;

/** Loads every painting. Alpha is premultiplied so soft fog edges don't fringe. */
export async function loadTextures(
  small: boolean,
  anisotropy: number,
  signal: AbortSignal,
  onProgress: (share: number) => void,
): Promise<MapTextures> {
  // Bytes received and expected for each file, to report how much of the whole has arrived.
  const files = Object.keys(FILES).map(() => ({ loaded: 0, total: 200_000 }));
  const report = () => {
    const loaded = files.reduce((sum, file) => sum + file.loaded, 0);
    onProgress(loaded / files.reduce((sum, file) => sum + file.total, 0));
  };

  const entries = await Promise.all(
    Object.entries(FILES).map(async ([key, file], index) => {
      const suffix = small && isSized(key) ? "-m" : "";
      const response = await fetch(`/maps/${file}${suffix}.webp`, { signal });
      if (!response.ok || !response.body) throw new Error(`Could not load ${file}`);
      const progress = files[index];
      progress.total = Number(response.headers.get("content-length")) || progress.total;
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      const reader = response.body.getReader();
      for (let read = await reader.read(); !read.done; read = await reader.read()) {
        chunks.push(read.value);
        progress.loaded = Math.min(progress.loaded + read.value.length, progress.total);
        report();
      }
      progress.loaded = progress.total;
      report();
      const bitmap = await createImageBitmap(new Blob(chunks, { type: "image/webp" }), {
        premultiplyAlpha: "premultiply",
        colorSpaceConversion: "none",
      });
      const texture = new THREE.Texture(bitmap);
      // Shaders work directly in the paintings' own colour values, top-left origin.
      texture.colorSpace = THREE.NoColorSpace;
      texture.flipY = false;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
      return [key, texture] as const;
    }),
  );
  return Object.fromEntries(entries) as MapTextures;
}

/** Seamless cloud noise: two independent fields in R and G. */
export function createNoise(size = 256): THREE.DataTexture {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

  const field = () => {
    const out = new Float32Array(size * size);
    for (let octave = 0, period = 4, gain = 1; octave < 5; octave++, period *= 2, gain *= 0.5) {
      const grid = Float32Array.from({ length: period * period }, random);
      for (let y = 0; y < size; y++) {
        const gy = (y / size) * period;
        const y0 = Math.floor(gy);
        const ty = smooth(gy - y0);
        const row0 = y0 * period;
        const row1 = ((y0 + 1) % period) * period;
        for (let x = 0; x < size; x++) {
          const gx = (x / size) * period;
          const x0 = Math.floor(gx);
          const x1 = (x0 + 1) % period;
          const tx = smooth(gx - x0);
          const top = grid[row0 + x0] * (1 - tx) + grid[row0 + x1] * tx;
          const bottom = grid[row1 + x0] * (1 - tx) + grid[row1 + x1] * tx;
          out[y * size + x] += gain * (top * (1 - ty) + bottom * ty);
        }
      }
    }
    let min = Infinity;
    let max = -Infinity;
    for (const value of out) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    return out.map((value) => (value - min) / (max - min));
  };

  const r = field();
  const g = field();
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data.set([r[i] * 255, g[i] * 255, 0, 255], i * 4);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
