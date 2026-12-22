/**
 * Draws the Diffusion dust from `diffusionModel.ts` with plain WebGL2, or one still picture of it
 * with a 2D canvas where WebGL2 is missing. The vertex shader is `pointAt` written in GLSL.
 */
import {
  BREATHS,
  CELL,
  CHROMOSOME,
  CHANGE,
  COLUMNS,
  CYCLE,
  DEPTH,
  EYE,
  GRAIN,
  HOLD,
  KIND,
  HELIX,
  LOOP_SECONDS,
  NETWORK,
  POSES,
  ROWS,
  SHADES,
  SHAPES,
  STAGGER,
  STILL_SECONDS,
  WIDTH,
  buildDust,
  buildShapes,
  helixAxis,
  nowAt,
  pointAt,
  spin,
  unit,
  waveFront,
  waveWidth,
  pathOf,
  pivot,
  type Dust,
  type Space,
} from './diffusionModel';

/** Boxes the dust stays out of: left, top, right, bottom in canvas pixels. */
export type Box = [number, number, number, number];
export interface Layout {
  width: number;
  height: number;
  /** Centre of the photo on the canvas. */
  x: number;
  y: number;
  space: Space;
  clear: Box[];
  /** Closer to text than the first distance there is no dust, and past the second it is whole. */
  fade: [number, number];
}

export interface DiffusionRenderer {
  setLayout(layout: Layout): void;
  setRunning(running: boolean): void;
  setLean(x: number, y: number): void;
  /** Calm runs slower and paler. */
  setCalm(calm: boolean): void;
  /** Go to a shape at rest: 0 to 4, or a fraction for a moment on the way to the next. */
  show(shape: number): void;
  refreshPalette(): void;
  dispose(): void;
}

const MAX_CLEAR = 8;
const INTRO_SECONDS = 2.6;

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const VERTEX = `#version 300 es
precision highp float;
precision highp sampler2DArray;
layout(location=0) in vec4 aSeed;    // place on the curve, trips per cycle, size, shade
layout(location=1) in vec3 aScatter;
uniform sampler2DArray uShapes;
uniform vec4 uNow;       // from, to, progress, seconds
uniform vec4 uTurn[2];   // axis and angle for each of the two shapes
uniform vec4 uLook;      // lean x, lean y, unit, gather
uniform vec4 uPlace;     // centre x, centre y, pixel ratio, point scale
uniform vec2 uSize;
uniform vec2 uGrain;     // point size, fading depth, breathing and wave for each of the two shapes
uniform vec2 uDepth;
uniform vec2 uBreath;
uniform vec3 uWave;      // where the wave is in each shape, and its width
uniform vec3 uPivot[2];  // the point each shape turns about
uniform vec4 uZoom;      // middle of the nucleus, half the helix's length, and the shape that is leaving
uniform vec4 uPath;      // the wave's direction, then where the dust starts and stops thinning near text
uniform vec4 uClear[${MAX_CLEAR}];
uniform vec4 uColour[${SHADES.length}];
out vec4 vColour;

const float TAU = 6.28318530718;
vec3 turn(vec3 p, vec4 q) {
  float c = cos(q.w), s = sin(q.w);
  return p * c + cross(q.xyz, p) * s + q.xyz * dot(q.xyz, p) * (1.0 - c);
}
float smoothed(float v) { v = clamp(v, 0.0, 1.0); return v * v * (3.0 - 2.0 * v); }
float wave(float n) { return TAU * n * uNow.w / ${f(CYCLE)}; }
struct Grain { vec3 p; float seen; float ends; float active_; float size; float mark; };
Grain place(float shape, int row, vec4 q, vec3 about, float breaths, float front) {
  int layer = int(shape) * ${POSES};
  vec4 one = texelFetch(uShapes, ivec3(${COLUMNS}, row, layer), 0);     // kind, alpha, pace, closed
  vec4 two = texelFetch(uShapes, ivec3(${COLUMNS + 1}, row, layer), 0); // a, b, phase, grain
  int kind = int(one.x + 0.5);
  float start = kind == ${KIND.cargo} ? two.z - sign(one.z) * 0.075 * aSeed.x * aSeed.x * aSeed.x : aSeed.x;
  float u = fract(start + (one.z == 0.0 ? aSeed.y : one.z) * uNow.w / ${f(CYCLE)});
  float at = u * ${f(COLUMNS - 1)};
  int c = min(${COLUMNS - 2}, int(at));
  vec4 a = mix(texelFetch(uShapes, ivec3(c, row, layer), 0), texelFetch(uShapes, ivec3(c + 1, row, layer), 0), at - float(c));
  vec4 b = mix(texelFetch(uShapes, ivec3(c, row, layer + 1), 0), texelFetch(uShapes, ivec3(c + 1, row, layer + 1), 0), at - float(c));
  float breath = 0.5 + 0.5 * sin(wave(breaths) + two.z + 0.011 * a.x / uLook.z);
  vec3 p = mix(a.xyz, b.xyz, breath) + aScatter * a.w;
  float ends = one.w > 0.5 ? 1.0 : smoothed(u / 0.1) * smoothed((1.0 - u) / 0.1);
  float seen = one.y;
  float active_ = 0.0;
  if (kind == ${KIND.cargo}) { active_ = 1.0; seen *= 1.0 - 0.75 * aSeed.x; }
  if (kind == ${KIND.peak}) active_ = smoothed(((two.x - p.y) / two.y - 0.72) / 0.3);
  if (kind == ${KIND.tip}) active_ = 0.85 + 0.15 * breath;
  if (shape == ${f(NETWORK)}) { float away = (dot(p.xy, uPath.xy) - front) / uWave.z; active_ = exp(-away * away); }
  return Grain(turn(p - about, q) + about, seen, ends, active_, two.w, two.x);
}
void main() {
  float k = uLook.z;
  int row = gl_VertexID % ${ROWS};
  Grain from = place(uNow.x, row, uTurn[0], uPivot[0], uBreath.x, uWave.x);
  Grain to = place(uNow.y, row, uTurn[1], uPivot[1], uBreath.y, uWave.y);
  bool outside = uZoom.w == ${f(CHROMOSOME)} && to.mark < 1.0;
  float late = 0.5 + 0.5 * sin(0.013 * from.p.x / k + 1.6 * sin(0.011 * from.p.y / k + 0.6)) * cos(0.012 * from.p.y / k + 0.9);
  float calm = 1.0;
  if (uZoom.w == ${f(HELIX)}) { late = clamp(0.5 + 0.5 * dot(from.p.xy, uPath.xy) / uZoom.z, 0.0, 1.0); calm = 0.4; }
  if (uZoom.w == ${f(CHROMOSOME)}) { late = 0.42; calm = 0.3; }
  if (uZoom.w == ${f(CELL)}) { late = from.mark > 0.0 ? 1.0 : 0.75 * late; calm = from.mark > 0.0 ? 0.45 : 1.0; }
  float e = smoothed((uNow.z - mix(0.5, late, from.ends) * ${STAGGER.toFixed(3)}) / ${(1 - STAGGER).toFixed(3)});
  float leave = 0.0, enter = 0.0;
  if (outside) {
    float far = clamp(length(from.p.xy - uZoom.xy) / (1.6 * uZoom.z), 0.0, 1.0);
    leave = smoothed((uNow.z - 0.1 * (1.0 - far) * from.ends) / 0.46);
    enter = smoothed((uNow.z - 0.46) / 0.54);
    e = 0.5 * (leave + enter);
    from.p = mix(from.p, vec3(uZoom.xy, 0.0), 0.7 * leave);
    to.p.xy += (to.p.xy - uZoom.xy) * 0.6 * (1.0 - enter) * (1.0 - enter);
  }
  float part = outside ? float(e > 0.5) : e;
  float loose = sin(TAU * 0.5 * e);
  float stir = loose * calm;
  float restart = pow(max(from.ends, 1e-4), min(1.0, 12.0 * (1.0 - e))) * pow(max(to.ends, 1e-4), min(1.0, 12.0 * e));
  vec3 m = mix(from.p, to.p, part);
  vec3 swirl = vec3(
    sin(0.017 * m.y / k + 0.012 * m.z / k + wave(11.0)),
    sin(0.015 * m.x / k + 0.014 * m.z / k + wave(9.0)),
    sin(0.016 * m.x / k + 0.013 * m.y / k - wave(13.0)));
  float open = 1.0 - uLook.w;
  vec3 p = m + swirl * (1.6 + 30.0 * stir) * k + aScatter * 24.0 * k * stir + aScatter * 90.0 * k * open;
  p = turn(p, vec4(0, 1, 0, 0.14 * uLook.x));
  p = turn(p, vec4(1, 0, 0, -0.1 * uLook.y));
  float near = ${f(EYE)} / (${f(EYE)} - p.z);
  float depth = clamp(0.5 + p.z / (2.0 * mix(uDepth.x, uDepth.y, e) * k), 0.0, 1.0);
  float active_ = mix(from.active_, to.active_, e) * (1.0 - loose);
  vec2 at = uPlace.xy + p.xy * near;
  float seen = outside ? mix(from.seen * (1.0 - leave), to.seen * enter, part) : max(mix(from.seen, to.seen, e), 0.62 * loose) * (1.0 - 0.3 * loose);
  seen *= restart * mix(0.34, 1.0, depth) * (1.0 + 0.7 * active_) * uLook.w;
  for (int i = 0; i < ${MAX_CLEAR}; i++) {
    vec4 box = uClear[i];
    if (box.z <= box.x) break;
    vec2 away = max(max(box.xy - at, at - box.zw), 0.0);
    seen *= smoothstep(uPath.z, uPath.w, length(away));
  }
  float size = aSeed.z * near * mix(0.78, 1.25, depth) * mix(uGrain.x * from.size, uGrain.y * to.size, e) * (1.0 + 0.3 * active_) * uPlace.z * uPlace.w;
  // A point can't be smaller than a pixel, so below that it gets fainter.
  seen *= min(1.0, size * size);
  gl_Position = seen < 0.004 ? vec4(2, 2, 0, 1) : vec4(at / uSize * vec2(2, -2) + vec2(-1, 1), 0, 1);
  gl_PointSize = max(1.0, size);
  int shade = int(aSeed.w + 0.5);
  // Copper specks belong to the helix. Elsewhere those grains are green like the rest.
  if (shade == 3 && mix(float(uNow.x == 0.0), float(uNow.y == 0.0), e) < 0.5) shade = 1;
  vec4 colour = mix(uColour[shade], uColour[3], active_);
  vColour = vec4(colour.rgb, min(1.0, colour.a * seen));
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 vColour;
out vec4 colour;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = vColour.a * (1.0 - smoothstep(0.35, 1.0, d));
  colour = vec4(vColour.rgb * a, a);
}`;

/** Three greens and the copper, in SHADES order: ink for light pages, light for dark ones. */
const INK = ['#1f7a45', '#4a9470', '#79ad97', '#b67a49'];
const GLOW = ['#8fd8b3', '#62b897', '#4b938a', '#e3a977'];
const PHOSPHOR: Record<string, string> = { amber: '#ffb000', green: '#33ff33' };

function palette(): { colours: Float32Array; scale: number } {
  const { theme = 'light', crtMode = 'off' } = document.documentElement.dataset;
  const phosphor = crtMode === 'off' ? null : (PHOSPHOR[crtMode] ?? '#38fdf8');
  const light = !phosphor && ['light', 'parchment'].includes(theme);
  const colours = new Float32Array(SHADES.length * 4);
  (light ? INK : GLOW).forEach((ink, i) => {
    const v = parseInt((phosphor ?? ink).slice(1), 16);
    colours.set([(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, 0.72], i * 4);
  });
  return { colours, scale: light ? 1.45 : 1.5 };
}

const isCoarse = () => matchMedia('(pointer: coarse)').matches || innerWidth < 700;

export function createDiffusionRenderer(
  canvas: HTMLCanvasElement,
  { onLost }: { onLost?(): void } = {}
): DiffusionRenderer | null {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!context || context.isContextLost()) return null;
  const gl: WebGL2RenderingContext = context;
  const dust: Dust = buildDust(isCoarse() ? 22 : 60);

  let program: WebGLProgram | null = null;
  let vertices: WebGLVertexArrayObject | null = null;
  let buffer: WebGLBuffer | null = null;
  let texture: WebGLTexture | null = null;
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  let shapes: Float32Array[] = [];
  let shapedFor = '';
  let shaper: Worker | null = null;
  /** The space being worked out, and the newest one asked for. A resize asks many times a second. */
  let shaping: Space | null = null;
  let wanted: Space | null = null;
  let calm = false;
  let layout: Layout | null = null;
  let { colours, scale } = palette();
  let running: boolean | null = null;
  let disposed = false;
  let frame = 0;
  let last = 0;
  let frames = 0;
  let slow = 0;
  let quality = 1;
  let seconds = 0;
  let clock = STILL_SECONDS;
  let gather = 0;
  let lostTimer = 0;
  const lean = { x: 0, y: 0, toX: 0, toY: 0 };

  function upload() {
    program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(gl.getProgramInfoLog(program) || 'shader link failed');
    for (const name of ['uShapes', 'uNow', 'uTurn', 'uPivot', 'uLook', 'uPlace', 'uSize', 'uGrain', 'uDepth', 'uBreath', 'uWave', 'uZoom', 'uPath', 'uClear', 'uColour'])
      uniforms[name] = gl.getUniformLocation(program, name);
    vertices = gl.createVertexArray();
    gl.bindVertexArray(vertices);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const packed = new Float32Array(dust.count * 7);
    for (let i = 0; i < dust.count; i++) {
      packed.set(dust.seed.subarray(i * 4, i * 4 + 4), i * 7);
      packed.set(dust.scatter.subarray(i * 3, i * 3 + 3), i * 7 + 4);
    }
    gl.bufferData(gl.ARRAY_BUFFER, packed, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16);
    gl.bindVertexArray(null);
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32F, WIDTH, ROWS, SHAPES.length * POSES);
    uploadShapes();
  }
  function uploadShapes() {
    if (!texture || !shapes.length) return;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    shapes.forEach((shape, layer) =>
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, WIDTH, ROWS, 1, gl.RGBA, gl.FLOAT, shape)
    );
  }

  /**
   * The shapes take a tenth of a second on a laptop and most of one on a slow phone, so a worker
   * does it and the page stays free. The last shapes stay up until the new ones are ready.
   */
  function shape(space: Space) {
    wanted = space;
    if (shaping) return;
    if (!shaper) return shaped(buildShapes(space));
    shaping = space;
    shaper.postMessage(space);
  }
  function shaped(next: Float32Array[]) {
    if (disposed) return;
    shapes = next;
    uploadShapes();
    draw();
  }
  function startShaper() {
    const fail = () => {
      shaper?.terminate();
      shaper = null;
      if (!shaping) return;
      shaping = null;
      shape(wanted!);
    };
    try {
      shaper = new Worker(new URL('../workers/dustShapes.worker.ts', import.meta.url), { type: 'module' });
      shaper.onerror = fail;
      shaper.onmessage = ({ data }: MessageEvent<Float32Array[]>) => {
        const done = shaping;
        shaping = null;
        shaped(data);
        if (wanted !== done) shape(wanted!);
      };
    } catch {
      fail();
    }
  }

  function draw() {
    if (disposed || !program || !layout || !shapes.length || gl.isContextLost()) return;
    const dpr = canvas.width / layout.width;
    const now = nowAt(seconds);
    const { space } = layout;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindVertexArray(vertices);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.uniform1i(uniforms.uShapes, 0);
    gl.uniform4f(uniforms.uNow, now.from, now.to, now.t, clock % CYCLE);
    gl.uniform4fv(uniforms.uTurn, [...spin(now.from, clock, space), ...spin(now.to, clock, space)]);
    gl.uniform4f(uniforms.uLook, lean.x, lean.y, unit(space), gather * gather * (3 - 2 * gather));
    gl.uniform4f(uniforms.uPlace, layout.x, layout.y, dpr, scale * Math.max(0.86, Math.min(1.1, unit(space) ** 0.4)));
    gl.uniform2f(uniforms.uSize, layout.width, layout.height);
    gl.uniform2f(uniforms.uGrain, GRAIN[now.from], GRAIN[now.to]);
    gl.uniform2f(uniforms.uDepth, DEPTH[now.from], DEPTH[now.to]);
    gl.uniform2f(uniforms.uBreath, BREATHS[now.from], BREATHS[now.to]);
    gl.uniform3f(uniforms.uWave, waveFront(now.age, space), waveFront(0, space), waveWidth(space));
    gl.uniform4f(uniforms.uZoom, ...pathOf(now, space));
    gl.uniform3fv(uniforms.uPivot, [...pivot(now.from, space), ...pivot(now.to, space)]);
    const [ax, ay] = helixAxis(space);
    gl.uniform4f(uniforms.uPath, ax, ay, ...layout.fade);
    const boxes = new Float32Array(MAX_CLEAR * 4);
    layout.clear.slice(0, MAX_CLEAR).forEach((box, i) => boxes.set(box, i * 4));
    gl.uniform4fv(uniforms.uClear, boxes);
    // Fewer points have to work a little harder.
    const strong = colours.map((v, i) => (i % 4 === 3 ? Math.min(1, v * quality ** -0.4) * (calm ? 0.75 : 1) : v));
    gl.uniform4fv(uniforms.uColour, strong);
    gl.drawArrays(gl.POINTS, 0, Math.max(1, Math.round(dust.layers * quality)) * ROWS);
    gl.bindVertexArray(null);
    // A canvas has no elements to inspect, so say what was drawn for the audits.
    const told = canvas.dataset;
    told.frames = String(++frames);
    told.shape = String(now.t < 0.5 ? now.from : now.to);
    told.change = now.t.toFixed(3);
    told.seconds = seconds.toFixed(2);
    told.quality = quality.toFixed(2);
  }

  function tick(time: number) {
    frame = 0;
    if (disposed || !running) return;
    // Nothing to show yet: the opening waits for the first shapes instead of running unseen.
    if (!shapes.length) return void (frame = requestAnimationFrame(tick));
    const elapsed = last ? time - last : 16;
    last = time;
    const dt = Math.min(0.1, elapsed / 1000) * (calm ? 0.6 : 1);
    gather = Math.min(1, gather + dt / INTRO_SECONDS);
    clock = (clock + dt) % CYCLE;
    seconds = (seconds + dt) % LOOP_SECONDS;
    const ease = 1 - Math.exp(-dt * 2.6);
    lean.x += (lean.toX - lean.x) * ease;
    lean.y += (lean.toY - lean.y) * ease;
    // Drop points when frames stay slow, and settle there: stepping back up would flicker.
    slow = elapsed > 27 ? slow + 1 : Math.max(0, slow - 2);
    if (slow > 40 && quality > 0.5) {
      quality = Math.max(0.5, quality * 0.8);
      slow = 0;
    }
    draw();
    frame = requestAnimationFrame(tick);
  }

  const lost = (event: Event) => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    frame = 0;
    lostTimer = window.setTimeout(() => !disposed && gl.isContextLost() && onLost?.(), 3000);
  };
  const restored = () => {
    clearTimeout(lostTimer);
    if (disposed) return;
    upload();
    draw();
    if (running && !frame) frame = requestAnimationFrame(tick);
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  try {
    upload();
  } catch {
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
    return null;
  }
  startShaper();

  return {
    setLayout(next) {
      layout = next;
      const key = JSON.stringify(next.space);
      if (key !== shapedFor) {
        shapedFor = key;
        shape(next.space);
      }
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const [w, h] = [Math.round(next.width * dpr), Math.round(next.height * dpr)];
      if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
      draw();
    },
    setRunning(next) {
      if (running === next) return;
      running = next;
      cancelAnimationFrame(frame);
      frame = last = 0;
      if (running) frame = requestAnimationFrame(tick);
      else {
        // A pause during the opening shows the whole shape, not half a cloud.
        gather = 1;
        draw();
      }
    },
    setLean(x, y) {
      [lean.toX, lean.toY] = [x, y];
    },
    setCalm(next) {
      calm = next;
      draw();
    },
    show(shape) {
      gather = 1;
      seconds = (shape * (HOLD + CHANGE)) % LOOP_SECONDS;
      draw();
    },
    refreshPalette() {
      ({ colours, scale } = palette());
      draw();
    },
    dispose() {
      disposed = true;
      shaper?.terminate();
      cancelAnimationFrame(frame);
      clearTimeout(lostTimer);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

/** The helix at rest, drawn once in 2D for browsers without WebGL2. */
export function drawStill(canvas: HTMLCanvasElement, layout: Layout): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const { colours, scale } = palette();
  const dust = buildDust(isCoarse() ? 14 : 44);
  const shapes = buildShapes(layout.space);
  const dpr = Math.min(devicePixelRatio || 1, 2);
  [canvas.width, canvas.height] = [Math.round(layout.width * dpr), Math.round(layout.height * dpr)];
  context.scale(dpr, dpr);
  const view = { now: nowAt(STILL_SECONDS), seconds: STILL_SECONDS, space: layout.space };
  for (let i = 0; i < dust.count; i++) {
    const p = pointAt(dust, shapes, i, view);
    const [x, y] = [layout.x + p.x, layout.y + p.y];
    let seen = p.alpha;
    for (const [l, t, r, b] of layout.clear) {
      const away = Math.hypot(Math.max(l - x, x - r, 0), Math.max(t - y, y - b, 0));
      seen *= Math.min(1, Math.max(0, (away - layout.fade[0]) / (layout.fade[1] - layout.fade[0])));
    }
    if (seen < 0.01) continue;
    const [r, g, b, a] = colours.subarray(p.shade * 4, p.shade * 4 + 4);
    context.fillStyle = `rgba(${r * 255}, ${g * 255}, ${b * 255}, ${a * seen})`;
    context.beginPath();
    context.arc(x, y, (p.size * scale) / 2.3, 0, 7);
    context.fill();
  }
}
