// Turns the 4300px source paintings into web-sized textures in public/maps.
// Usage: node scripts/prepare-maps.mjs "<folder containing the Lxm-maps-*.png files>"
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const source = process.argv[2] ?? "..";
const out = path.join(import.meta.dirname, "..", "public", "maps");
const open = (name) =>
  sharp(path.join(source, `Lxm-maps-${name}.png`), { limitInputPixels: false });

await mkdir(out, { recursive: true });

async function save(image, name, options) {
  const file = path.join(out, `${name}.webp`);
  await image.webp({ effort: 5, ...options }).toFile(file);
  console.log(name, Math.round((await stat(file)).size / 1024), "KB");
}

// The world map without its star, paths or clouds: those are layers of their own.
const world = () => open("WorldMap Final").flatten({ background: "#929689" }).removeAlpha();

/**
 * Lifts the ship off the Norway painting so it can rock. The Water layer has the same sea
 * without it: whatever differs is ship, and that sea fills the space it leaves.
 */
async function liftShip() {
  const area = { left: 1660, top: 1500, width: 320, height: 300 };
  const { width, height } = area;
  const raw = (image) => image.extract(area).removeAlpha().raw().toBuffer();
  const painting = await raw(open("NorwayEP01_V02"));
  const water = await raw(open("Norway Water"));
  const shape = (path) =>
    sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%"/><path fill="#fff" d="${path}"/></svg>`,
      ),
    )
      .extractChannel(0)
      .raw()
      .toBuffer();
  const hull = await shape(
    "M25 199C26 190 35 180 40 180L46 188L45 198C52 191 60 187 68 184L132 166L163 160L176 154L174 147C195 138 235 131 254 136L258 130L271 129L269 160L272 167L269 178L252 180C245 192 238 198 230 200L100 239C85 245 65 245 47 238L46 241L41 240C32 228 28 215 30 210L34 202Z",
  );
  const rigging = await shape(
    "M112 45L122 24L154 26L174 86L180 134L168 160L168 205L88 180L110 140L104 100Z",
  );

  const alpha = Buffer.alloc(width * height);
  const ship = Buffer.alloc(width * height * 4);
  for (let i = 0; i < alpha.length; i++) {
    let difference = 0;
    for (let c = 0; c < 3; c++) {
      // The finished painting is slightly darker than its layers.
      water[i * 3 + c] *= 0.94;
      difference = Math.max(difference, Math.abs(painting[i * 3 + c] - water[i * 3 + c]));
      ship[i * 4 + c] = painting[i * 3 + c];
    }
    const keyed = Math.max(0, Math.min(1, (difference - 10) / 14)) * rigging[i];
    ship[i * 4 + 3] = alpha[i] = Math.max(hull[i], keyed);
  }
  await save(sharp(ship, { raw: { width, height, channels: 4 } }), "norway-ship", { lossless: true });

  const hole = await sharp(alpha, { raw: { width, height, channels: 1 } })
    .blur(2)
    .linear(5, 0)
    .extractChannel(0)
    .raw()
    .toBuffer();
  const input = await sharp(water, { raw: { width, height, channels: 3 } })
    .joinChannel(hole, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
  const { data, info } = await open("NorwayEP01_V02")
    .flatten({ background: "#989d90" })
    .composite([{ input, left: area.left, top: area.top }])
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return () => sharp(data, { raw: info, limitInputPixels: false });
}
const region = await liftShip();

// Full paintings: a desktop and a phone size.
for (const [painting, name] of [
  [world, "world"],
  [region, "norway"],
]) {
  for (const [size, suffix] of [[4096, ""], [2048, "-m"]]) {
    await save(painting().resize(size, size), name + suffix, { quality: 84 });
  }
}

/**
 * Cuts every cloud out of its layer so each can drift on its own. Pixels belong to the nearest
 * cloud; specks of paint far from any cloud are dropped.
 * Rects are mirrored in lib/map/config.ts.
 */
async function cutClouds(layer, clouds) {
  const step = 4;
  const size = 4400 / step;
  const alpha = await open(layer).extractChannel("alpha").resize(size, size).raw().toBuffer();
  const owner = new Int16Array(size * size);
  const around = (i) => {
    const x = i % size;
    return [x > 0 && i - 1, x < size - 1 && i + 1, i >= size && i - size, i + size < owner.length && i + size]
      .filter((next) => next !== false);
  };

  const bodies = [];
  const seen = new Uint8Array(size * size);
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || alpha[start] < 128) continue;
    seen[start] = 1;
    const body = [start];
    for (let k = 0; k < body.length; k++) {
      for (const next of around(body[k])) {
        if (!seen[next] && alpha[next] >= 128) {
          seen[next] = 1;
          body.push(next);
        }
      }
    }
    if (body.length > 1500) bodies.push(body);
  }
  if (bodies.length !== clouds.length) throw new Error(`${layer}: found ${bodies.length} clouds`);

  // Match each body to the rect that fits it best.
  const bounds = bodies.map((body) => {
    let [x0, y0, x1, y1] = [size, size, 0, 0];
    for (const i of body) {
      x0 = Math.min(x0, i % size);
      x1 = Math.max(x1, i % size);
      y0 = Math.min(y0, Math.floor(i / size));
      y1 = Math.max(y1, Math.floor(i / size));
    }
    return [x0, y0, x1, y1].map((value) => value * step);
  });
  let edge = [];
  const ids = clouds.map(([, x, y, w, h]) => {
    const misfit = bounds.map((b) =>
      [x, y, x + w, y + h].reduce((sum, value, k) => sum + Math.abs(value - b[k]), 0),
    );
    const best = misfit.indexOf(Math.min(...misfit));
    for (const i of bodies[best]) owner[i] = best + 1;
    edge.push(...bodies[best]);
    return best + 1;
  });
  if (new Set(ids).size !== clouds.length) throw new Error(`${layer}: two rects fit one cloud`);
  for (let distance = 0; distance < 25; distance++) {
    const grown = [];
    for (const i of edge) {
      for (const next of around(i)) {
        if (!owner[next]) {
          owner[next] = owner[i];
          grown.push(next);
        }
      }
    }
    edge = grown;
  }

  for (const [k, [name, left, top, width, height]] of clouds.entries()) {
    const mine = Buffer.from(owner.map((id) => (id === ids[k] ? 255 : 0)));
    const keep = await sharp(mine, { raw: { width: size, height: size, channels: 1 } })
      .extract({ left: left / step, top: top / step, width: width / step, height: height / step })
      .blur(1.2)
      .resize(width, height)
      .extractChannel(0)
      .raw()
      .toBuffer();
    const { data, info } = await open(layer)
      .extract({ left, top, width, height })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (let i = 0; i < keep.length; i++) data[i * 4 + 3] *= keep[i] / 255;
    for (const [scale, suffix] of [[0.75, ""], [0.375, "-m"]]) {
      const image = sharp(data, { raw: info }).resize(Math.round(width * scale), Math.round(height * scale));
      await save(image, `cloud-${name}${suffix}`, { quality: 84 });
    }
  }
}
await cutClouds("WorldMap Cloud 1", [
  ["southwest", 392, 3268, 1524, 1104],
  ["greenland", 1464, 1424, 708, 516],
]);
await cutClouds("WorldMap Cloud 2", [
  ["southeast", 3248, 3472, 1152, 928],
  ["south", 1244, 2572, 1160, 900],
  ["north", 1640, 0, 1124, 520],
  ["north-small", 1640, 300, 564, 300],
]);
await cutClouds("WorldMap Cloud 3", [
  ["northwest", 0, 116, 1256, 1104],
  ["west", 0, 1628, 1172, 1164],
  ["northeast", 2312, 544, 1352, 960],
  ["west-small", 0, 1496, 428, 240],
]);

// Land silhouette, used to keep the water movement off the land.
await save(
  open("Norway Land").extractChannel("alpha").resize(1024, 1024),
  "norway-land-mask",
  { quality: 80 },
);

// How far up its tree each point is: black at the foot, white at the top. Trees are the only
// dark green on the land. Used to sway them in the wind from a planted trunk.
{
  const size = 2048;
  const treeHeight = 52;
  const { data } = await region().resize(size, size).raw().toBuffer({ resolveWithObject: true });
  const land = await open("Norway Land").extractChannel("alpha").resize(size, size).raw().toBuffer();
  const single = { raw: { width: size, height: size, channels: 1 } };
  const green = Buffer.alloc(size * size);
  for (let i = 0; i < green.length; i++) {
    const [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
    green[i] = land[i] > 250 && r < 88 && g > r + 5 && g > b + 8 ? 255 : 0;
  }
  // Blurring closes the ink lines within a tree and drops stray specks elsewhere.
  const solid = await sharp(green, single).blur(2.2).extractChannel(0).raw().toBuffer();
  // Ridge lines are dark green too, but thin: keep only shapes with room for a disc inside.
  const isGreen = (i) => solid[i] > 80;
  const tree = new Uint8Array(size * size);
  const queue = [];
  for (let y = 6; y < size - 6; y++) {
    for (let x = 6; x < size - 6; x++) {
      const i = y * size + x;
      let thick = isGreen(i);
      for (let a = 0; thick && a < 12; a++) {
        const [dx, dy] = [Math.cos(a * 0.5236) * 6, Math.sin(a * 0.5236) * 6].map(Math.round);
        thick = isGreen(i + dy * size + dx);
      }
      if (thick) {
        tree[i] = 1;
        queue.push(i);
      }
    }
  }
  while (queue.length) {
    const i = queue.pop();
    for (const next of [i - 1, i + 1, i - size, i + size]) {
      if (next >= 0 && next < tree.length && !tree[next] && isGreen(next)) {
        tree[next] = 1;
        queue.push(next);
      }
    }
  }
  const height = Buffer.alloc(size * size);
  for (let x = 0; x < size; x++) {
    // Trees at the bottom edge carry on below it.
    let run = treeHeight;
    for (let y = size - 1; y >= 0; y--) {
      const i = y * size + x;
      run = tree[i] ? Math.min(run + 1, treeHeight) : 0;
      height[i] = (run / treeHeight) * 255;
    }
  }
  // Spread a little past each tree, so the ground beside it gives way smoothly.
  const widen = (from, step, reach) =>
    from.map((value, i) => {
      for (let d = -reach; d <= reach; d++) value = Math.max(value, from[i + d * step] ?? 0);
      return value;
    });
  const spread = await sharp(widen(widen(height, 1, 12), size, 6), single)
    .blur(5)
    .extractChannel(0)
    .raw()
    .toBuffer();
  await save(sharp(spread, single).resize(1024, 1024), "norway-trees", { quality: 85 });
}

await save(open("Norway Fog").resize(1024, 1024), "norway-fog", { quality: 85 });

// Sprites: cropped to their painted area. Rects are mirrored in lib/map/config.ts.
const crop = (left, top, width, height) => ({ left, top, width, height });
await save(open("NorwayEP01").extract(crop(1708, 1886, 920, 720)), "norway-ep01-fog", { quality: 88 });
await save(open("NorwayEP02").extract(crop(1711, 1163, 920, 720)), "norway-ep02-fog", { quality: 88 });
await save(open("WorldMap Fog").extract(crop(2956, 1503, 882, 635)), "world-fog", { quality: 88 });
await save(open("NorwayEP01 Star").extract(crop(2072, 2205, 146, 146)), "star", { lossless: true });
