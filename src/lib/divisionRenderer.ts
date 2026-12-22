/**
 * Draws the cell division scene from `divisionModel.ts` with plain WebGL2.
 *
 * One program draws the points and one erases what the reading mask covers. The vertex shader is
 * `pointState` from the model plus three things that vanish while a stage is held: a patchy start to
 * each change, a swirl on the way, and the opening gather. A slow drift is always on.
 */
import type { BackgroundMotion, Point } from './backgroundModel';
import type { SceneRenderer, SceneStage } from './sceneRenderer';
import {
  COLUMNS,
  DAUGHTER_RADIUS,
  EYE,
  DIVISION_STAGES,
  FORMS,
  LOOP_SECONDS,
  ROLES,
  STAGGER,
  buildDivision,
  daughterCentre,
  departure,
  divisionAt,
  divisionSteps,
  divisionView,
  roleOpacity,
  type DivisionModel,
} from './divisionModel';

const VERTEX = `#version 300 es
precision highp float;
precision highp sampler2DArray;
layout(location=0) in vec4 aPoint;  // phase, trips per loop, size, delay
layout(location=1) in vec4 aOffset; // offset inside the curve's thickness, role
layout(location=2) in vec2 aRow;    // row, 1 if it leaves with the other daughter
uniform sampler2DArray uForms;
uniform vec4 uNow;    // from, to, progress, place in the loop
uniform vec4 uLook;   // yaw, pitch, roll, gather
uniform vec4 uPlace;  // centre x, centre y, scale, pixel ratio
uniform vec2 uSize;
uniform vec2 uLeave;  // opacity of the leaving half, 1 once it is back
uniform float uStir;
uniform vec4 uColour[${ROLES.length}];
out vec4 vColour;

vec3 place(float form) {
  float u = aPoint.x + aPoint.y * uNow.w + ${(0.5 / COLUMNS).toFixed(8)};
  vec4 p = texture(uForms, vec3(u, aRow.x, form));
  return p.xyz + aOffset.xyz * p.w;
}
float patchy(vec3 p) {
  return 0.5 + 0.5 * sin(2.3 * p.x + 1.7 * sin(2.9 * p.y + 0.6)) * cos(2.6 * p.z + 1.9 * p.y);
}
vec3 swirl(vec3 p, float t) {
  return vec3(
    sin(3.1 * p.y + 2.3 * p.z + 6.2831853 * 6.0 * t),
    sin(2.7 * p.z + 3.3 * p.x + 6.2831853 * 5.0 * t),
    sin(2.9 * p.x + 2.1 * p.y - 6.2831853 * 7.0 * t));
}
void main() {
  int role = int(aOffset.w + 0.5);
  bool body = role >= ${ROLES.indexOf('chromatinA')};
  vec3 from = place(uNow.x);
  vec3 to = place(uNow.y);
  float shown = 1.0;
  float e;
  if (uNow.x > 4.5) {
    e = smoothstep(0.0, 1.0, uNow.z);
    if (aRow.y > 0.5 && uNow.z > 0.0) {
      shown = uLeave.x;
      if (uLeave.y > 0.5) from = to * ${DAUGHTER_RADIUS.toFixed(8)} - vec3(${daughterCentre.toFixed(2)}, 0, 0);
      else to = (from + vec3(${daughterCentre.toFixed(2)}, 0, 0)) / ${DAUGHTER_RADIUS.toFixed(8)};
    }
  } else {
    float late = body ? aPoint.w : patchy(from);
    e = clamp((uNow.z - late * ${STAGGER}) / ${(1 - STAGGER).toFixed(4)}, 0.0, 1.0);
    e = e * e * (3.0 - 2.0 * e);
  }
  vec3 p = mix(from, to, e);
  float transit = uNow.x > 4.5 ? 0.0 : sin(3.14159265 * e);
  p += swirl(p, uNow.w) * (0.011 + transit * (body ? 0.018 : 0.06) + uStir * 0.12);
  // The first seconds: points drift in from a loose cloud.
  p += (1.0 - uLook.w) * (normalize(p + aOffset.xyz) * 0.55 + swirl(p * 1.7, uNow.w) * 0.35);

  float c = cos(uLook.x), s = sin(uLook.x);
  p = vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
  c = cos(uLook.y); s = sin(uLook.y);
  p = vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
  c = cos(uLook.z); s = sin(uLook.z);
  p = vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);

  float near = ${EYE.toFixed(1)} / (${EYE.toFixed(1)} - p.z);
  vec2 at = uPlace.xy + vec2(p.x, -p.y) * uPlace.z * near;
  gl_Position = vec4(at.x / uSize.x * 2.0 - 1.0, 1.0 - at.y / uSize.y * 2.0, 0, 1);
  float depth = clamp(0.5 + 0.42 * p.z, 0.0, 1.0);
  float bold = body ? 1.12 : 1.0;
  gl_PointSize = max(1.0, aPoint.z * bold * near * mix(0.82, 1.2, depth) * uPlace.w);
  vec4 colour = uColour[role];
  vColour = vec4(colour.rgb, colour.a * shown * mix(0.5, 1.0, depth) * uLook.w);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform float uGlow;
in vec4 vColour;
out vec4 colour;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  // A soft halo round a small core for light on dark, a firm dot for ink on paper.
  float light = 0.75 * exp(-9.0 * d * d) + 0.25 * (1.0 - d) * (1.0 - d);
  float a = vColour.a * mix(1.0 - smoothstep(0.55, 1.0, d), light, uGlow);
  colour = vec4(vColour.rgb * a, a);
}`;

const ERASE_VERTEX = `#version 300 es
out vec2 at;
void main() {
  at = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(at * 2.0 - 1.0, 0, 1);
}`;
const ERASE_FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D uMask;
in vec2 at;
out vec4 colour;
void main() { colour = vec4(texture(uMask, vec2(at.x, 1.0 - at.y)).a); }`;

/** Light inks for dark themes and dark inks for light ones, in ROLES order. */
const GLOW = ['#8ed6ae', '#6f9c93', '#5fb4c4', '#94c4de', '#86b4dc', '#ecc573', '#ee9fb5'];
const INK = ['#237d47', '#5b8a78', '#2b7f86', '#487b9c', '#5a7fa6', '#a8741a', '#a8465f'];

export interface DivisionOptions {
  /** The explorer: fills its own canvas, no reading mask, no quiet mode. */
  demo?: boolean;
  /** Where in the 42 second loop to begin. */
  start?: number;
  /** Gather the points from a loose cloud first. */
  intro?: boolean;
  onStage?(label: string, index: number): void;
  /** WebGL went away and did not come back. */
  onLost?(): void;
}

const INTRO_SECONDS = 2.2;

// Built once per visit. Every page, the explorer and a restored context draw the same points.
let model: DivisionModel | null = null;
const isCoarse = () => matchMedia('(pointer: coarse)').matches || innerWidth < 700;
const layersFor = (coarse: boolean) => (coarse ? 44 : 130);

/** Build the points in slices, so the first page load never stops to wait for them. */
export async function prepareDivision(): Promise<void> {
  if (model) return;
  const steps = divisionSteps(layersFor(isCoarse()));
  for (let step = steps.next(); ; step = steps.next()) {
    if (step.done) {
      model ??= step.value;
      return;
    }
    await new Promise((resolve) => setTimeout(resolve));
  }
}

/** Returns null where WebGL2 is missing, so the caller can use another scene. */
export function createDivisionRenderer(
  canvas: HTMLCanvasElement,
  options: DivisionOptions = {}
): SceneRenderer | null {
  const context = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
  });
  if (!context || context.isContextLost()) return null;
  const gl: WebGL2RenderingContext = context;
  const coarse = isCoarse();
  const data = (model ??= buildDivision(layersFor(coarse)));
  const { rows, count } = data;
  const layers = count / rows.length;

  let points: WebGLProgram | null = null;
  let erase: WebGLProgram | null = null;
  let buffer: WebGLBuffer | null = null;
  let vertices: WebGLVertexArrayObject | null = null;
  let empty: WebGLVertexArrayObject | null = null;
  let forms: WebGLTexture | null = null;
  let maskTexture: WebGLTexture | null = null;
  const uniforms: Record<string, WebGLUniformLocation | null> = {};

  let width = 1;
  let height = 1;
  let dpr = 1;
  let seconds = options.start ?? 0;
  let gather = options.intro ? 0 : 1;
  let motion: BackgroundMotion = 'ambient';
  let running = false;
  let disposed = false;
  let frame = 0;
  let last = 0;
  let frames = 0;
  let quality = 1;
  let slow = 0;
  let stir = 0;
  let stage = -1;
  let glow = 1;
  let tint = new Float32Array(ROLES.length * 3);
  let space: SceneStage | null = null;
  let tween: { from: number; to: number; at: number } | null = null;
  let maskDirty = false;
  let mask: HTMLCanvasElement | null = null;
  let lostTimer = 0;
  const lean = { x: 0, y: 0, toX: 0, toY: 0 };

  function compile(vertex: string, fragment: string): WebGLProgram {
    const program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(gl.getProgramInfoLog(program) || 'shader link failed');
    return program;
  }

  function texture(target: number, wrap: number): WebGLTexture {
    const t = gl.createTexture()!;
    gl.bindTexture(target, t);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Everything that lives on the GPU. Runs again if the browser takes the context and returns it. */
  function upload() {
    points = compile(VERTEX, FRAGMENT);
    erase = compile(ERASE_VERTEX, ERASE_FRAGMENT);
    for (const name of [
      'uForms',
      'uNow',
      'uLook',
      'uPlace',
      'uSize',
      'uLeave',
      'uStir',
      'uColour',
      'uGlow',
    ])
      uniforms[name] = gl.getUniformLocation(points, name);

    forms = texture(gl.TEXTURE_2D_ARRAY, gl.REPEAT);
    const [w, h] = [COLUMNS, rows.length];
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA16F, w, h, FORMS);
    data.forms.forEach((form, layer) =>
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, w, h, 1, gl.RGBA, gl.FLOAT, form)
    );
    maskTexture = texture(gl.TEXTURE_2D, gl.CLAMP_TO_EDGE);

    const stride = 10;
    const packed = new Float32Array(count * stride);
    for (let i = 0; i < count; i++) {
      const r = i % rows.length;
      const row = rows[r];
      packed.set([data.phase[i], row.cycles, data.size[i], row.delay], i * stride);
      packed.set(data.offset.subarray(i * 3, i * 3 + 3), i * stride + 4);
      packed.set([row.role, (r + 0.5) / rows.length, row.member >= 2 ? 1 : 0], i * stride + 7);
    }
    empty = gl.createVertexArray();
    vertices = gl.createVertexArray();
    gl.bindVertexArray(vertices);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, packed, gl.STATIC_DRAW);
    [4, 4, 2].forEach((size, slot) => {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, stride * 4, slot * 16);
    });
    gl.bindVertexArray(null);
    maskDirty = !!mask;
  }

  function release() {
    gl.deleteProgram(points);
    gl.deleteProgram(erase);
    gl.deleteBuffer(buffer);
    gl.deleteVertexArray(vertices);
    gl.deleteVertexArray(empty);
    gl.deleteTexture(forms);
    gl.deleteTexture(maskTexture);
    points = erase = buffer = vertices = empty = forms = maskTexture = null;
  }

  function refreshPalette() {
    const root = document.documentElement;
    const crt = root.dataset.crtMode;
    const phosphor =
      crt && crt !== 'off'
        ? crt === 'amber'
          ? '#ffb000'
          : crt === 'green'
            ? '#33ff33'
            : '#38fdf8'
        : null;
    const light = !phosphor && ['light', 'parchment'].includes(root.dataset.theme ?? 'light');
    glow = light ? 0 : 1;
    const inks = light ? INK : GLOW;
    tint = new Float32Array(ROLES.length * 3);
    inks.forEach((ink, i) => {
      const value = parseInt((phosphor ?? ink).slice(1), 16);
      tint.set([(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255], i * 3);
    });
    draw();
  }

  function draw() {
    if (disposed || !points || gl.isContextLost()) return;
    const began = performance.now();
    const now = divisionAt(seconds);
    const loop = seconds / LOOP_SECONDS - Math.floor(seconds / LOOP_SECONDS);
    if (now.stage !== stage) {
      stage = now.stage;
      options.onStage?.(DIVISION_STAGES[stage].label, stage);
    }
    const area = space ?? { x: 0, y: 0, w: width, h: height, strength: 1 };
    const { yaw, pitch, roll, scale } = divisionView(area.w, area.h, seconds);
    const strength = area.strength * (motion === 'calm' ? 0.72 : 1);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (strength > 0.01) {
      gl.useProgram(points);
      gl.bindVertexArray(vertices);
      gl.enable(gl.BLEND);
      // Light adds up on a dark page. Ink covers the paper under it.
      gl.blendFunc(gl.ONE, glow ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, forms);
      gl.uniform1i(uniforms.uForms, 0);
      gl.uniform4f(uniforms.uNow, now.from, now.to, now.t, loop);
      gl.uniform4f(uniforms.uLook, yaw + lean.x * 0.3, pitch + lean.y * 0.2, roll, gather);
      gl.uniform4f(
        uniforms.uPlace,
        (area.x + area.w / 2) * dpr,
        (area.y + area.h / 2) * dpr,
        scale * dpr,
        dpr * (glow ? 3.7 : 2.3) * Math.min(1.25, Math.max(0.72, Math.sqrt(scale / 240)))
      );
      gl.uniform2f(uniforms.uSize, canvas.width, canvas.height);
      const leave = departure(now.t);
      gl.uniform2f(uniforms.uLeave, leave.alpha, leave.back ? 1 : 0);
      gl.uniform1f(uniforms.uStir, stir);
      gl.uniform1f(uniforms.uGlow, glow);
      // Fewer points have to work a little harder.
      const weight = strength * (coarse ? 1.15 : 1) * (glow ? 1 : 0.76) * quality ** -0.35;
      const colours = new Float32Array(ROLES.length * 4);
      roleOpacity(now).forEach((opacity, i) => {
        colours.set(tint.subarray(i * 3, i * 3 + 3), i * 4);
        colours[i * 4 + 3] = Math.min(1, opacity * weight);
      });
      gl.uniform4fv(uniforms.uColour, colours);
      gl.drawArrays(gl.POINTS, 0, Math.max(1, Math.round(layers * quality)) * rows.length);

      if (mask?.width && mask.height) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, maskTexture);
        if (maskDirty) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
          maskDirty = false;
        }
        gl.useProgram(erase);
        gl.bindVertexArray(empty);
        gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindVertexArray(null);
    }
    frames++;
    // A canvas has no elements to inspect, so say what was drawn for the audits.
    const told = canvas.dataset;
    told.bgFrames = String(frames);
    told.bgTime = seconds.toFixed(3);
    told.bgStageIndex = String(stage);
    told.bgPoints = String(Math.round(layers * quality) * rows.length);
    told.bgQuality = quality.toFixed(2);
    told.bgStrength = strength.toFixed(2);
    told.bgCost = (performance.now() - began).toFixed(2);
  }

  function tick(time: number) {
    frame = 0;
    if (disposed) return;
    const quiet = !!space && space.strength < 0.7;
    const elapsed = last ? time - last : 16;
    // Behind text the scene is faint and slow, so half the frames are enough.
    if (last && quiet && elapsed < 30) {
      frame = requestAnimationFrame(tick);
      return;
    }
    last = time;
    const dt = Math.min(0.1, elapsed / 1000);
    if (tween) {
      tween.at = Math.min(1, tween.at + dt / 1.1);
      const e = tween.at * tween.at * (3 - 2 * tween.at);
      seconds = tween.from + (tween.to - tween.from) * e;
      if (tween.at === 1) tween = null;
    } else if (running && gather >= 0.6) seconds += dt * (motion === 'calm' ? 0.5 : 1);
    if (running) {
      gather = Math.min(1, gather + dt / INTRO_SECONDS);
      const ease = 1 - Math.exp(-dt * 3);
      lean.x += (lean.toX - lean.x) * ease;
      lean.y += (lean.toY - lean.y) * ease;
      stir *= Math.exp(-dt * 1.8);
      if (stir < 0.004) stir = 0;
      // Drop points when frames stay slow, and settle there: stepping back up would flicker.
      slow = elapsed > (quiet ? 48 : 27) ? slow + 1 : Math.max(0, slow - 2);
      if (slow > 40 && quality > 0.36) {
        quality = Math.max(0.35, quality * 0.75);
        slow = 0;
      }
    }
    if (seconds >= LOOP_SECONDS) seconds -= LOOP_SECONDS;
    draw();
    if (running || tween) frame = requestAnimationFrame(tick);
    else last = 0;
  }
  function wake() {
    if (!frame && !disposed) {
      last = 0;
      frame = requestAnimationFrame(tick);
    }
  }

  function resize() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    dpr = Math.min(devicePixelRatio || 1, 1.5);
    const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    draw();
  }

  const lost = (event: Event) => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    frame = 0;
    lostTimer = window.setTimeout(() => {
      if (!disposed && gl.isContextLost()) options.onLost?.();
    }, 3000);
  };
  const restored = () => {
    clearTimeout(lostTimer);
    if (disposed) return;
    upload();
    draw();
    if (running) wake();
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);

  try {
    upload();
  } catch {
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
    release();
    return null;
  }
  refreshPalette();
  resize();

  return {
    resize,
    refreshPalette,
    setMotion(next) {
      motion = next;
      draw();
    },
    setRunning(next) {
      if (running === next) return;
      running = next;
      if (running) wake();
      else {
        // A pause during the opening shows the whole cell, not half a cloud.
        gather = 1;
        draw();
      }
    },
    setMask(next) {
      mask = next;
      maskDirty = true;
      if (!running) draw();
    },
    setStage(next) {
      space = next;
      if (!running) draw();
    },
    reset() {
      seconds = options.start ?? 0;
      tween = null;
      stir = 0;
      quality = 1;
      draw();
    },
    /** On to the next stage. */
    step() {
      const next = (Math.floor(seconds / 7) + 1) * 7 + 1.5;
      tween = { from: seconds, to: next, at: 0 };
      wake();
    },
    configure() {},
    interact(_x: number, _y: number, { animate = false } = {}) {
      if (!running && !animate) return;
      stir = 1;
      wake();
    },
    setPointer(point: Point | null) {
      lean.toX = point ? Math.max(-1, Math.min(1, (point.x / width) * 2 - 1)) : 0;
      lean.toY = point ? Math.max(-1, Math.min(1, (point.y / height) * 2 - 1)) : 0;
    },
    status: () => DIVISION_STAGES[divisionAt(seconds).stage].label,
    /** Progress is the place in the loop, from 0 to 1. */
    setProgress(progress, { transition = 'immediate' } = {}) {
      const to = Math.max(0, Math.min(0.9999, progress)) * LOOP_SECONDS;
      gather = 1;
      if (transition === 'smooth') {
        tween = { from: seconds, to, at: 0 };
        wake();
      } else {
        tween = null;
        seconds = to;
        draw();
      }
    },
    getProgress: () => (tween?.to ?? seconds) / LOOP_SECONDS,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      clearTimeout(lostTimer);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      // The canvas outlives the page and hands out this same context next time, so free what is on
      // it but never force it to be lost.
      if (!gl.isContextLost()) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        release();
      }
    },
  };
}
