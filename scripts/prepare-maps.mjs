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

/**
 * The finished world map has its star painted in, but the site needs to make it disappear.
 * Covers it with the land and sea beside it, then redraws the coastline it sat on.
 */
async function worldWithoutStar() {
  const area = { left: 3220, top: 1700, width: 400, height: 300 };
  const base = await open("WorldMap_v03")
    .flatten({ background: "#989d90" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const map = () => sharp(base.data, { raw: base.info, limitInputPixels: false });

  // Drawn at four times the size of the area.
  const svg = (body) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 1600 1200">${body}</svg>`,
    );
  const coast =
    "M800 358 C770 385 735 396 700 403 S640 428 600 452 S520 500 480 530 S420 583 395 608 S335 680 308 712";
  const star = `
    <g fill="#fff" stroke="#fff" stroke-linejoin="round" stroke-linecap="round">
      <path stroke-width="30" d="M615 372 Q630 560 858 606 Q650 640 615 842 Q590 640 372 606 Q590 560 615 372Z"/>
      <path stroke-width="200" d="M615 606h.1"/>
      <path stroke-width="50" d="M445 440 L775 762 M785 445 L455 765"/>
    </g>`;
  const soften = `<filter id="s"><feGaussianBlur stdDeviation="5"/></filter>`;
  const sea = `<clipPath id="sea"><path d="${coast} L0 712 L0 0 L800 0Z"/></clipPath>`;

  const clone = async (dx, dy, mask) =>
    sharp(
      await map()
        .extract({ ...area, left: area.left + dx, top: area.top + dy })
        .ensureAlpha()
        .png()
        .toBuffer(),
    )
      .composite([{ input: svg(mask), blend: "dest-in" }])
      .png()
      .toBuffer();

  const layers = [
    await clone(140, -15, `${soften}<g filter="url(#s)">${star}</g>`),
    await clone(-17, 0, `${soften}${sea}<g clip-path="url(#sea)"><g filter="url(#s)">${star}</g></g>`),
    svg(`
      <g fill="none" stroke="#464541" stroke-linecap="round">
        <path stroke-width="19" d="M700 403 C670 412 640 428 600 452 S520 500 480 530 S420 583 395 608 L372 636"/>
        <path stroke-width="8" d="M680 456 L650 474 M622 490 C590 508 530 548 498 576 M470 600 C440 625 415 655 400 680"/>
        <path stroke-width="8" d="M716 483 C690 498 665 512 640 528 M612 547 C580 566 548 592 520 618 M496 640 C470 664 446 686 430 705"/>
      </g>`),
  ];
  const data = await map()
    .composite(layers.map((input) => ({ input, left: area.left, top: area.top })))
    .removeAlpha()
    .raw()
    .toBuffer();
  return () => sharp(data, { raw: base.info, limitInputPixels: false });
}

/**
 * The cloudless world map has fog painted over Norway. That fog is a layer of its own here,
 * so the clear coastline is put back underneath it.
 */
async function worldBase() {
  const area = { left: 2960, top: 1490, width: 880, height: 660 };
  const clean = await worldWithoutStar();
  const patch = await sharp(await clean().extract(area).ensureAlpha().png().toBuffer())
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="660"><filter id="s"><feGaussianBlur stdDeviation="14"/></filter><rect x="45" y="45" width="790" height="570" rx="60" fill="#fff" filter="url(#s)"/></svg>`,
        ),
        blend: "dest-in",
      },
    ])
    .png()
    .toBuffer();
  const { data, info } = await sharp(path.join(source, "World Map without Cloud.png"), {
    limitInputPixels: false,
  })
    .flatten({ background: "#929689" })
    .composite([{ input: patch, left: area.left, top: area.top }])
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return () => sharp(data, { raw: info, limitInputPixels: false });
}
const world = await worldBase();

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

// Norway's sea, for carrying on past the painting. The upper left is open water; further down
// there are islands, so water from above is laid over them. The drawn lines repeat at these
// offsets, so they still meet the painting's own. Width is mirrored in lib/map/config.ts.
{
  const [width, height] = [1250, 4300];
  const painting = await open("NorwayEP01_V02")
    .flatten({ background: "#989d90" })
    .extract({ left: 0, top: 0, width, height })
    .png()
    .toBuffer();
  const patch = async (top, bottom, offset) => {
    const size = { width, height: bottom - top };
    const fade = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${size.height}"><linearGradient id="f" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="50"><stop stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient><rect width="100%" height="100%" fill="url(#f)"/></svg>`,
    );
    const input = await sharp(painting)
      .extract({ left: 0, top: top - offset, ...size })
      .ensureAlpha()
      .composite([{ input: fade, blend: "dest-in" }])
      .png()
      .toBuffer();
    return { input, left: 0, top };
  };
  const sea = await sharp(painting)
    .composite([await patch(2250, 2580, 714), await patch(2520, height, 2499)])
    .removeAlpha()
    .png()
    .toBuffer();
  for (const [size, suffix] of [[4096, ""], [2048, "-m"]]) {
    await save(
      sharp(sea).resize(Math.round((size * width) / height), size),
      "norway-sea" + suffix,
      { quality: 84 },
    );
  }
}

// World map layers that move on their own.
for (const [layer, name] of [
  ["WorldMap Cloud 1", "world-cloud-1"],
  ["WorldMap Cloud 2", "world-cloud-2"],
  ["WorldMap Cloud 3", "world-cloud-3"],
  ["WorldMap Sea", "world-sea"],
]) {
  for (const [size, suffix] of [[2048, ""], [1024, "-m"]]) {
    await save(open(layer).resize(size, size), name + suffix, { quality: 82 });
  }
}

// World land silhouette. Land is painted warmer than sea, so red minus blue tells them apart.
{
  const size = 512;
  const { data } = await world()
    .resize(size, size)
    .blur(1.5)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const mask = Buffer.alloc(size * size);
  for (let i = 0; i < mask.length; i++) {
    const warmth = data[i * 3] - data[i * 3 + 2];
    mask[i] = Math.max(0, Math.min(1, (warmth - 10) / 5)) * 255;
  }
  // How far every point in and around the map is from land cut off by the canvas.
  // Covers -0.6 to 1.6 of the map; white is half a map away. Fog banks grow from it.
  const cuts = [];
  for (let i = 0; i < size; i += 4) {
    const t = i / size;
    for (const [x, y, u, v] of [[i, 4, t, 0], [i, size - 5, t, 1], [4, i, 0, t], [size - 5, i, 1, t]]) {
      if (mask[y * size + x] > 100) cuts.push([u, v]);
    }
  }
  const field = 256;
  const distance = Buffer.alloc(field * field);
  for (let i = 0; i < distance.length; i++) {
    const u = (((i % field) + 0.5) / field) * 2.2 - 0.6;
    const v = ((Math.floor(i / field) + 0.5) / field) * 2.2 - 0.6;
    const nearest = Math.min(...cuts.map(([x, y]) => Math.hypot(u - x, v - y)));
    distance[i] = Math.min(1, nearest / 0.5) * 255;
  }
  await save(
    sharp(distance, { raw: { width: field, height: field, channels: 1 } }),
    "world-cut-distance",
    { lossless: true },
  );
}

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
