/** All fragment output is premultiplied and in display colour values. */

export const vertex = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vWorld;
  void main() {
    vUv = vec2(uv.x, 1.0 - uv.y);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xy;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const common = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vWorld;
  uniform sampler2D uNoise;
  uniform float uTime;

  // Sampled from the painted clouds.
  const vec3 MIST = vec3(0.843, 0.839, 0.753);
  const vec3 MIST_SHADE = vec3(0.706, 0.722, 0.655);
  const vec3 PAPER = vec3(1.0, 0.995, 0.93);
  const vec3 INK = vec3(0.133, 0.176, 0.176);

  float fog(vec2 p) {
    vec2 drift = vec2(uTime * 0.006, uTime * -0.004);
    vec2 warp = texture2D(uNoise, p * 0.5 + drift).rg - 0.5;
    float body = texture2D(uNoise, p + warp * 0.3 + drift * 1.4).r;
    float wisps = texture2D(uNoise, p * 2.7 - warp * 0.35 - drift * 2.2).g;
    return body * 0.68 + wisps * 0.32;
  }

  // The sprayed-ink speckle of the original fog brush.
  float grain() {
    return fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  }

  vec3 mistColour(float n) {
    return mix(MIST_SHADE, MIST, smoothstep(0.22, 0.68, n)) + grain() * 0.018;
  }
`;

/** The world map, with its sea carried on past the edges of the painting. */
export const worldFragment = /* glsl */ `
  ${common}
  uniform sampler2D uMap;
  uniform sampler2D uSea;
  uniform float uSize;

  void main() {
    vec2 uv = vec2(vWorld.x / uSize + 0.5, 0.5 - vWorld.y / uSize);
    vec2 inset = min(uv, 1.0 - uv);

    vec3 map = texture2D(uMap, clamp(uv, 0.003, 0.997)).rgb;
    // Matches the tone of the sea within the finished painting.
    vec3 sea = texture2D(uSea, uv).rgb * 0.934;
    float inside = smoothstep(0.003, 0.02, min(inset.x, inset.y));
    gl_FragColor = vec4(mix(sea, map, inside), 1.0);
  }
`;

/** A layer of painted clouds. */
export const worldCloudFragment = /* glsl */ `
  ${common}
  uniform sampler2D uMap;
  uniform float uOpacity;

  void main() {
    vec4 cloud = texture2D(uMap, vUv);
    // Shadows were painted to darken what is under them, rather than to cover it.
    float light = dot(cloud.rgb, vec3(0.333)) / max(cloud.a, 0.001);
    cloud.rgb *= mix(0.72, 1.0, smoothstep(0.54, 0.68, light));

    // Clouds cut off by the canvas melt away before the cut.
    vec2 inset = min(vUv, 1.0 - vUv);
    float edge = min(inset.x, inset.y);
    float kept = smoothstep(0.0, 0.05, edge + (fog(vWorld * 0.3) - 0.5) * 0.06);
    gl_FragColor = cloud * kept * smoothstep(0.0, 0.015, edge) * uOpacity;
  }
`;

/** Fog banks over land that runs off the painting, the far distance, and the opening. */
export const worldMistFragment = /* glsl */ `
  ${common}
  uniform sampler2D uCuts;
  uniform float uSize;
  uniform float uHaze;

  void main() {
    vec2 uv = vec2(vWorld.x / uSize + 0.5, 0.5 - vWorld.y / uSize);
    float n = fog(vWorld * 0.11);
    float m = fog(vWorld * 0.21 + 0.4);

    // Distance from the painting's edge: negative inside it, positive beyond.
    vec2 nearest = clamp(uv, 0.0, 1.0);
    vec2 inset = min(nearest, 1.0 - nearest);
    float beyond = distance(uv, nearest);
    float edge = beyond > 0.0 ? beyond : -min(inset.x, inset.y);

    // Banks billow outward from the cut, and only lap over the painting itself.
    float cut = texture2D(uCuts, clamp((uv + 0.6) / 2.2, 0.0, 1.0)).r * 0.5;
    float outside = smoothstep(-0.04, 0.05, edge);
    float reach = mix(0.03, 0.11, outside);
    float billow = cut + ((n - 0.5) * 0.2 + (m - 0.5) * 0.16) * mix(0.7, 1.0, outside) + grain() * 0.008;
    float bank = 1.0 - smoothstep(reach * 0.35, reach * 1.35, billow);
    bank = max(bank, 1.0 - smoothstep(0.008, 0.045, cut));

    float distant = smoothstep(0.16, 0.62, edge + (n - 0.5) * 0.4);
    float haze = 1.0 - smoothstep(uHaze * 1.5 - 0.5, uHaze * 1.5, n);
    float a = max(max(bank, distant), haze);
    gl_FragColor = vec4(mistColour(0.42 + n * 0.3) * a, a);
  }
`;

/**
 * Norway's land runs off the right and bottom of its painting, but its left and top are open
 * water, so the sea carries on that way. Gives the distance from the painting's centre, where
 * 0.5 is its right or bottom edge, or the far end of the sea.
 */
const regionSpace = /* glsl */ `
  uniform vec2 uCentre;
  uniform float uSide;
  uniform vec2 uReach;

  vec2 onPainting() {
    return vec2(vWorld.x - uCentre.x, uCentre.y - vWorld.y) / uSide + 0.5;
  }
  vec2 outward(vec2 q) {
    vec2 d = q - 0.5;
    return max(d, -d * 0.5 / uReach);
  }
`;

export const regionFragment = /* glsl */ `
  ${common}
  ${regionSpace}
  uniform sampler2D uSea;
  uniform float uSeaWidth;
  uniform float uWaves;
  uniform sampler2D uMap;
  uniform sampler2D uLand;
  uniform vec2 uStar;
  uniform sampler2D uTrees;
  uniform vec2 uShip;
  uniform sampler2D uShipArt;
  uniform vec4 uShipRect;
  uniform float uReveal;
  uniform float uClear;

  void main() {
    vec2 q = onPainting();
    float n = fog(q * 1.3);
    float r = distance(q, uStar);

    // Opens from the star, then on across the whole sea.
    float front = uReveal * 1.35 - 0.15 + smoothstep(0.46, 1.0, uReveal) * 1.5 * max(uReach.x, uReach.y);
    float shown = 1.0 - smoothstep(front - 0.25, front, r + (n - 0.5) * 0.25);
    vec2 away = outward(q);
    shown *= 1.0 - smoothstep(0.62, 0.74, max(away.x, away.y) + (n - 0.5) * 0.08);

    // The painted lines are the waves: the water is bent so they rise and fall as swells roll
    // toward the coast. It settles before reaching land and the moored boats, and calms around the ship.
    float land = texture2D(uLand, q).r;
    float near = 0.0;
    for (int i = 0; i < 8; i++) {
      float angle = float(i) * 0.785;
      near += texture2D(uLand, q + vec2(cos(angle), sin(angle)) * (i % 2 == 0 ? 0.011 : 0.022), 4.0).r / 8.0;
    }
    float shore = max(land, smoothstep(0.0, 0.18, near));
    // Past the left and top there is only sea; the mask there is a mirror image.
    shore *= smoothstep(-0.03, 0.0, min(q.x, q.y));
    float water = (1.0 - shore) * mix(0.2, 1.0, smoothstep(0.03, 0.09, distance(q, uShip)));
    // Uneven ground for the swells, so no two lines move quite alike.
    vec2 uneven = texture2D(uNoise, q * 0.3).rg;
    float roll = dot(q, vec2(40.0, 15.0)) / uWaves + uneven.r * 9.0 - uTime * 1.5;
    float chop = dot(q, vec2(71.0, -24.0)) / uWaves + uneven.g * 7.0 - uTime * 2.1;
    float height = mix(0.0045, 0.009, uneven.g) * uWaves;
    // Sideways movement gathers the lines into peaks, as in the waves drawn on the map.
    vec2 at = q + water * height * (vec2(cos(roll), sin(roll)) + 0.35 * vec2(cos(chop), sin(chop)));
    // Trees sway from a planted trunk, each small group in its own time, so neighbours lean
    // different ways. Gusts wander across the land, stirring them up and letting them settle.
    float treetop = texture2D(uTrees, q).r;
    vec2 own = texture2D(uNoise, q * 1.1 + 0.2, 4.0).rg * 22.0;
    float gust = smoothstep(-0.5, 0.9, sin(dot(q, vec2(8.0, 5.0)) - uTime * 0.6 + uneven.r * 5.0));
    float sway = sin(uTime * 1.5 + own.x) * 0.7 + sin(uTime * 2.3 + own.y) * 0.3;
    at.x -= treetop * sway * mix(0.45, 1.0, gust) * 0.0052 * uWaves;

    vec3 sea = texture2D(uSea, vec2(at.x / uSeaWidth, at.y)).rgb;
    vec3 map = mix(sea, texture2D(uMap, at).rgb, smoothstep(0.0, 0.05, min(q.x, q.y)));

    // The ship rides the swell: it bobs, rocks from bow to stern, and its sail sways.
    vec2 s = q - uShip;
    s -= vec2(sin(uTime * 0.4) * 0.0022, sin(uTime * 1.5) * 0.0018) * uWaves;
    float rock = (sin(uTime * 1.5 + 1.2) * 0.055 + sin(uTime * 0.93) * 0.025) * uWaves;
    s = mat2(cos(rock), -sin(rock), sin(rock), cos(rock)) * s;
    s.x += min(s.y + 0.008, 0.0) * sin(uTime * 1.1 + 0.6) * 0.07;
    vec2 onShip = (s + uShip - uShipRect.xy) / uShipRect.zw;
    vec4 ship = texture2D(uShipArt, clamp(onShip, 0.0, 1.0));
    map = ship.rgb + map * (1.0 - ship.a);

    // Uncharted ground keeps the world map's faded inks until its fog lifts.
    float charted = 1.0 - smoothstep(uClear - 0.1, uClear + 0.22, min(r, 0.85) + (n - 0.5) * 0.2);
    float ink = dot(map, vec3(0.299, 0.587, 0.114));
    vec3 faded = mix(vec3(0.2, 0.23, 0.22), vec3(0.8, 0.795, 0.7), smoothstep(0.02, 0.72, ink));
    map = mix(mix(map, faded, 0.72), map, charted);

    gl_FragColor = vec4(map * shown, shown);
  }
`;

export const veilFragment = /* glsl */ `
  ${common}
  uniform sampler2D uFogArt;
  ${regionSpace}
  uniform vec2 uStar;
  uniform float uDensity;
  uniform float uHorizon;
  uniform float uEdge;
  uniform float uClear;

  void main() {
    vec2 q = onPainting();
    float n = fog(q * 0.85);
    float r = distance(q, uStar);

    float lifted = smoothstep(uClear - 0.14, uClear + 0.16, r + (n - 0.5) * 0.3 + grain() * 0.015);
    float a = clamp(uDensity * (0.42 + 0.95 * n), 0.0, 1.0) * lifted;

    // Fog closes in from the horizon, coming to rest just outside the painting and its sea.
    vec2 away = outward(q);
    float rounded = pow(pow(max(away.x, 0.0), 8.0) + pow(max(away.y, 0.0), 8.0), 0.125);
    float spread = (uHorizon - 0.6) * 1.5;
    float beyond = smoothstep(uHorizon, uHorizon + 0.07 + spread, rounded + (n - 0.5) * (0.08 + spread));
    beyond = max(beyond, smoothstep(uHorizon + 0.02, uHorizon + 0.05 + spread, rounded));
    a = max(a, beyond * uEdge);

    vec4 art = texture2D(uFogArt, clamp(q, 0.0, 1.0)) * min(1.0, uDensity * 2.0) * (1.0 - smoothstep(0.4, 0.5, max(abs(q.x - 0.5), abs(q.y - 0.5))));
    gl_FragColor = vec4(mistColour(n) * a, a) + art * (1.0 - a);
  }
`;

export const cloudFragment = /* glsl */ `
  ${common}
  uniform vec2 uSeed;
  uniform float uOpacity;

  void main() {
    float n = fog(vUv * 0.55 + uSeed);
    float body = 1.0 - smoothstep(0.12, 0.5, distance(vUv, vec2(0.5)) + (0.5 - n) * 0.3);
    // Reach zero before the edge of the plane, whatever the noise does.
    body *= 1.0 - smoothstep(0.42, 0.5, distance(vUv, vec2(0.5)));
    float a = body * smoothstep(0.25, 0.75, n + body * 0.2) * uOpacity;
    gl_FragColor = vec4(mistColour(n + 0.08) * a, a);
  }
`;

export const episodeFogFragment = /* glsl */ `
  ${common}
  uniform sampler2D uMap;
  uniform vec2 uSeed;
  uniform float uOpacity;
  uniform float uDissolve;

  void main() {
    float n = fog(vUv * 0.56 + uSeed);
    // The plane is twice the painting's size, leaving the fog room to spread as it lifts.
    // Until then it is shown exactly as painted.
    vec2 uv = 0.5 + (vUv - 0.5) * 2.0 / (1.0 + uDissolve * 0.7);
    uv += (vec2(n, fog(vUv * 0.56 + uSeed + 0.37)) - 0.5) * uDissolve * 0.3;
    float kept = smoothstep(uDissolve * 1.35 - 0.35, uDissolve * 1.35, n + grain() * 0.06);
    gl_FragColor = texture2D(uMap, clamp(uv, 0.0, 1.0)) * kept * uOpacity;
  }
`;

/** The star, exactly as painted. */
export const starFragment = /* glsl */ `
  ${common}
  uniform sampler2D uMap;
  uniform float uOpacity;
  void main() {
    gl_FragColor = texture2D(uMap, vUv) * uOpacity;
  }
`;

/** A faint warm light behind the world map's star. */
export const glowFragment = /* glsl */ `
  ${common}
  uniform float uOpacity;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float light = pow(max(0.0, 1.0 - r), 2.2) * uOpacity;
    // Low alpha against its colour, so it lightens the map more than it covers it.
    gl_FragColor = vec4(vec3(1.0, 0.96, 0.74) * light, light * 0.6);
  }
`;

/** Hairline circles spreading a short way from the star. */
export const wavesFragment = /* glsl */ `
  ${common}
  uniform float uOpacity;

  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float px = fwidth(r);
    vec4 colour = vec4(0.0);
    for (int i = 0; i < 2; i++) {
      float age = fract(uTime / 4.2 + float(i) / 2.0);
      // Fast at first, slowing as it spreads.
      float radius = mix(0.5, 0.94, 1.0 - (1.0 - age) * (1.0 - age));
      float strength = smoothstep(0.0, 0.12, age) * pow(1.0 - age, 1.2) * uOpacity;
      float line = 1.0 - smoothstep(0.25, 1.1, abs(r - radius) / px);
      vec4 ring = vec4(PAPER * line, line);
      colour += ring * strength * (1.0 - colour.a);
    }
    gl_FragColor = colour;
  }
`;
