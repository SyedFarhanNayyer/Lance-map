/** Positions are fractions of a painting, measured from its top-left corner. */
export type Point = { u: number; v: number };
export type Rect = Point & { w: number; h: number };

/** Pixel rect on the 4300px Norway painting. Mirrors scripts/prepare-maps.mjs. */
const rect = (x: number, y: number, w: number, h: number): Rect => ({
  u: x / 4300,
  v: y / 4300,
  w: w / 4300,
  h: h / 4300,
});

/** Side length of the world map in scene units. */
export const WORLD_SIZE = 10;

export const norway = {
  name: "Norway",
  /** The star on the world map, from its own 4400px layer. */
  star: { u: 3374 / 4400, v: 1852 / 4400 },
  /** The fog that covers it. */
  worldFog: { u: 2956 / 4400, v: 1503 / 4400, w: 882 / 4400, h: 635 / 4400 },
  /** Width of the Norway painting as a share of the world map. */
  scale: 0.2,
  /** Width of the star's crop, as a share of each painting. */
  starSize: { world: 146 / 4400, region: 146 / 4300 },
  /** Width of the sea that carries on past the painting, as a share of the painting. */
  seaWidth: 1250 / 4300,
  /** The ship rocks about a point on its waterline. */
  ship: { u: 1810 / 4300, v: 1708 / 4300, art: rect(1660, 1500, 320, 300) },
  episodes: [
    {
      star: { u: 2145 / 4300, v: 2278 / 4300 },
      fog: rect(1708, 1886, 920, 720),
    },
    {
      star: { u: 0.505, v: 0.354 },
      fog: rect(1711, 1163, 920, 720),
    },
  ],
} as const;
