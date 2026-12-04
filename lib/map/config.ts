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

/** Part of the world map to keep in view when the screen can't show all of it. */
export const worldFocus: Point = { u: 0.66, v: 0.45 };

/**
 * How each set of clouds answers the mouse: `pull` in map units at the edge of the screen
 * (positive goes with the mouse, negative against it) and `lag` in seconds.
 */
export const cloudSets = [
  { pull: 0.26, lag: 0.7 },
  { pull: -0.2, lag: 0.9 },
  { pull: -0.3, lag: 1.2 },
] as const;

/** Pixel rect on the 4400px world map. */
const worldRect = (x: number, y: number, w: number, h: number): Rect => ({
  u: x / 4400,
  v: y / 4400,
  w: w / 4400,
  h: h / 4400,
});

/**
 * Every painted cloud drifts on its own: `z` is its height above the map, `reach` how far it
 * strays in map units, `seconds` its pace, `offset` where in its drift it starts and `lean`
 * how much it climbs or sinks as it goes. `set` is the painted file it came from.
 * Rects mirror scripts/prepare-maps.mjs.
 */
export const worldClouds = [
  { art: "cloudSouthwest", set: 0, rect: worldRect(392, 3268, 1524, 1104), z: 0.4, reach: 0.26, seconds: 52, offset: 2.1, lean: -0.22 },
  { art: "cloudGreenland", set: 0, rect: worldRect(1464, 1424, 708, 516), z: 0.3, reach: 0.3, seconds: 37, offset: 0.4, lean: -0.1 },
  { art: "cloudSoutheast", set: 1, rect: worldRect(3248, 3472, 1152, 928), z: 0.6, reach: 0.15, seconds: 58, offset: 3.6, lean: -0.2 },
  { art: "cloudSouth", set: 1, rect: worldRect(1244, 2572, 1160, 900), z: 0.65, reach: 0.34, seconds: 47, offset: 5.2, lean: -0.16 },
  { art: "cloudNorth", set: 1, rect: worldRect(1640, 0, 1124, 520), z: 0.7, reach: 0.22, seconds: 55, offset: 1.2, lean: 0 },
  { art: "cloudNorthSmall", set: 1, rect: worldRect(1640, 300, 564, 300), z: 0.45, reach: 0.28, seconds: 34, offset: 4.4, lean: -0.08 },
  { art: "cloudNorthwest", set: 2, rect: worldRect(0, 116, 1256, 1104), z: 0.8, reach: 0.15, seconds: 49, offset: 5.8, lean: -0.24 },
  { art: "cloudWest", set: 2, rect: worldRect(0, 1628, 1172, 1164), z: 0.9, reach: 0.16, seconds: 61, offset: 2.8, lean: -0.14 },
  { art: "cloudNortheast", set: 2, rect: worldRect(2312, 544, 1352, 960), z: 0.85, reach: 0.36, seconds: 56, offset: 0, lean: -0.18 },
  { art: "cloudWestSmall", set: 2, rect: worldRect(0, 1496, 428, 240), z: 0.5, reach: 0.15, seconds: 33, offset: 1.7, lean: -0.1 },
] as const;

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
  /** Part of the painting to keep in view when the screen can't show all of it. */
  focus: { u: 0.5, v: 0.45 },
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
