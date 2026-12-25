/** The 3D picture. It reads the game's state and draws it: no hits, no progress, no chance of its own. */
import {
  BackSide, BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide,
  DynamicDrawUsage, EdgesGeometry, Float32BufferAttribute, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh,
  LineBasicMaterial, LineDashedMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, NoToneMapping, Object3D,
  PCFShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, RingGeometry, Scene, Sprite, SpriteMaterial, SRGBColorSpace, Vector3,
  WebGLRenderer, type Material,
} from 'three';
import {
  blastRing, enemyCenter, guardianMove, hazardPhase, holding, moverPlace, objectiveTarget, shortcutOpen, sweepBeam, TUNING, WAVE, waveRadius, WEAPONS, WEAPON_IDS,
  type Enemy, type GameState, type WeaponId,
} from '../lib/proofreader';
import { compileWorld, rayDistance, solidGeometry, v3, visible, type Vec3 } from '../lib/proofreaderWorld';
import type { ArcadePresentation, ArcadeSettings } from './arcadeBrowser';
import { css, lerp, mix, readTheme, smooth, speck, type RGB } from './paperArt';
import { lookOf, type Look } from './proofreaderLook';
import { ball, box, enemyRig, gunModel, hoop, landmark, merge, rod, tint, type GunModel, type LimbKind, type MovingPart, type Rig } from './proofreaderModels';

export interface ProofGraphicsStats {
  frames: number;
  calls: number;
  triangles: number;
  width: number;
  height: number;
  quality: number;
  lost: boolean;
  geometries: number;
  textures: number;
}
export interface ProofPresentation extends ArcadePresentation {
  stats(): ProofGraphicsStats;
  /** Where a place in the building falls on the picture, from 0 to 1, and whether it is ahead. */
  project(p: Vec3): { x: number; y: number; ahead: boolean };
  look(): Look;
}
interface Actor {
  kind: Enemy['kind'];
  group: Group;
  skin: MeshLambertMaterial;
  eye: MeshBasicMaterial;
  limbs: { kind: LimbKind; index: number; angle: number; mesh: Mesh }[];
}
type MarkShape = 'ring' | 'disc' | 'strip' | 'tube' | 'bar' | 'orb';

const TAU = Math.PI * 2;
const PALETTES: (RGB | null)[] = [null, [38, 132, 206], [214, 140, 34], [138, 92, 208]];
const FLECKS = 420;
/** How large the weapon is held. */
const HELD = 0.86;
const paintOf = (c: RGB) => new Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, SRGBColorSpace);

export function createProofreaderPresentation(canvas: HTMLCanvasElement, getState: () => GameState): ProofPresentation {
  const gl = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  gl.toneMapping = NoToneMapping;
  gl.shadowMap.type = PCFShadowMap;
  gl.shadowMap.autoUpdate = false;
  gl.autoClear = false;
  gl.info.autoReset = false;
  const probe = document.createElement('canvas').getContext('2d')!;
  const scene = new Scene(),
    world = new Group(),
    backdrop = new Group(),
    view = new Scene(),
    camera = new PerspectiveCamera(75, 16 / 9, 0.05, 160),
    viewCamera = new PerspectiveCamera(50, 16 / 9, 0.01, 10);
  camera.rotation.order = 'YXZ';
  scene.add(world, backdrop);
  // Light from one side only, so each face of a block has its own flat tone.
  const sky = new HemisphereLight(0xffffff, 0xffffff, Math.PI),
    sun = new DirectionalLight(0xffffff, Math.PI * 0.5);
  sun.position.set(-16, 34, 13);
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 90 });
  sun.shadow.bias = -0.0012;
  sun.shadow.normalBias = 0.03;
  scene.add(sky, sun);
  const viewSky = new HemisphereLight(0xffffff, 0xffffff, Math.PI),
    viewSun = new DirectionalLight(0xffffff, Math.PI * 0.5);
  viewSun.position.set(-3, 5, 2);
  view.add(viewSky, viewSun);
  const hands = new Group();
  view.add(hands);

  const owned = new Set<{ dispose(): void }>();
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.add(x);
    return x;
  };
  let look: Look = lookOf(0x2f9e8f, readTheme(probe));
  let level: GameState['level'] | null = null,
    stale = true,
    disposed = false,
    lost = false,
    frames = 0,
    quality = 1,
    lastTime = 0,
    average = 16.7,
    samples = 0,
    graphics = '',
    palette = -1,
    shadowsDue = 2;
  const actors = new Map<number, Actor>(),
    resting = new Map<string, Actor[]>(),
    rigs = new Map<Enemy['kind'], Rig>(),
    guns = new Map<WeaponId, { group: Group; gauge: Mesh; model: GunModel }>(),
    signs = new Map<string, CanvasTexture>();
  let still: MeshLambertMaterial,
    moving: { mesh: Mesh; part: MovingPart }[] = [],
    consoles: { gem: Mesh; sign: Sprite; drawn: string }[] = [],
    movers: InstancedMesh | null = null,
    moverEdges: LineSegments | null = null,
    ghosts: LineSegments[] = [],
    crates: InstancedMesh | null = null,
    flags: InstancedMesh | null = null,
    pickups: Record<'ammo' | 'health', InstancedMesh>,
    bolts: InstancedMesh,
    rims: InstancedMesh,
    flecks: InstancedMesh,
    exitSign: Sprite,
    beam: { mesh: Mesh; angle: { value: number } } | null = null,
    flash: Mesh,
    marks: { shape: MarkShape; mesh: Mesh }[] = [],
    marked = 0,
    moverPlaces: number[] = [];
  let shapes: Record<MarkShape, BufferGeometry>;
  const spot = new Object3D(),
    hidden = new Matrix4().makeScale(0, 0, 0),
    tone = new Color();

  function lambert(extra: object = {}) {
    return own(new MeshLambertMaterial({ vertexColors: true, ...extra }));
  }
  /** Blocks, floors and landmarks share one material: a dot every two metres on what you stand on, so speed can be read. */
  function stillMaterial() {
    const m = lambert({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const dot = paintOf(look.line),
      haze = paintOf(look.low);
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uDot = { value: dot };
      shader.uniforms.uHaze = { value: haze };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying float vUp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = (modelMatrix * vec4(position, 1.)).xyz; vUp = normal.y;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying float vUp; uniform vec3 uDot; uniform vec3 uHaze;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          if (vUp > .6) {
            vec2 cell = abs(fract(vPlace.xz * .5) - .5);
            float gap = (1. - max(cell.x, cell.y) * 2.) ;
            float at = length(vec2(.5) - cell) * 2.;
            float soft = fwidth(at) + .001;
            diffuseColor.rgb = mix(diffuseColor.rgb, uDot, .5 * (1. - smoothstep(.045 - soft, .045 + soft, at)) * (1. - smoothstep(14., 26., distance(vPlace, cameraPosition))) * step(0., gap));
          } else if (vUp > -.5) diffuseColor.rgb = mix(diffuseColor.rgb, uHaze, smoothstep(1., 15., vPlace.y) * .5);`
        );
    };
    return m;
  }
  const add = (g: BufferGeometry, material: Material, parent: Object3D = world) => {
    const m = new Mesh(own(g), material);
    parent.add(m);
    return m;
  };
  function instances(g: BufferGeometry, material: Material, count: number, parent: Object3D = world) {
    const m = new InstancedMesh(own(g), material, count);
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    for (let i = 0; i < count; i++) m.setMatrixAt(i, hidden);
    parent.add(m);
    own(m);
    return m;
  }
  /** A word on a plate that always faces the player. */
  function sign(text: string, plate: RGB, ink: RGB) {
    const key = `${text}|${plate.join()}`;
    let texture = signs.get(key);
    if (!texture) {
      const c = document.createElement('canvas'),
        long = text.length > 2;
      c.width = long ? 384 : 128;
      c.height = 128;
      const pen = c.getContext('2d')!;
      pen.fillStyle = css(plate);
      pen.beginPath();
      pen.roundRect(6, 6, c.width - 12, 116, 30);
      pen.fill();
      pen.strokeStyle = css(ink, 0.55);
      pen.lineWidth = 5;
      pen.stroke();
      pen.fillStyle = css(ink);
      pen.font = `800 ${long ? 62 : 76}px ${getComputedStyle(document.documentElement).getPropertyValue('--font-body') || 'sans-serif'}`;
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      pen.fillText(text, c.width / 2, 68);
      texture = own(new CanvasTexture(c));
      texture.colorSpace = SRGBColorSpace;
      signs.set(key, texture);
    }
    return texture;
  }
  function board(texture: CanvasTexture, wide: number, high: number) {
    const s = new Sprite(own(new SpriteMaterial({ map: texture, transparent: true, fog: false, depthWrite: false })));
    s.renderOrder = 4;
    s.scale.set(wide, high, 1);
    world.add(s);
    return s;
  }
  function clear() {
    for (const root of [world, backdrop, hands]) root.clear();
    actors.clear();
    resting.clear();
    rigs.clear();
    guns.clear();
    signs.clear();
    marks = [];
    moving = [];
    consoles = [];
    ghosts = [];
    moverPlaces = [];
    movers = crates = flags = null;
    moverEdges = null;
    beam = null;
    owned.forEach((x) => x.dispose());
    owned.clear();
  }

  /** A sky, and two rows of folded hills a long way off. */
  function buildBackdrop() {
    const dome = new IcosahedronGeometry(120, 3);
    const parts = [tint(dome, (_x, y) => mix(look.low, look.sky, smooth(y / 70)))];
    for (const [r, base, color, seed, tall] of [[104, -7, look.far, 3, 15], [88, -9, look.near, 40, 11]] as const) {
      const n = 46,
        points: number[] = [];
      for (let i = 0; i < n; i++) {
        const at = (k: number) => {
          const a = ((k % n) / n) * TAU,
            h = base + tall * (0.45 + 0.55 * speck(seed + (k % n))) * (k % 2 ? 1.25 : 0.55);
          return [Math.sin(a) * r, h, Math.cos(a) * r] as const;
        };
        const [p, q] = [at(i), at(i + 1)];
        points.push(p[0], -40, p[2], ...p, ...q, p[0], -40, p[2], ...q, q[0], -40, q[2]);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(points, 3));
      parts.push(tint(g, color));
    }
    const m = add(merge(parts), own(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, fog: false, depthWrite: false })), backdrop);
    m.renderOrder = -10;
    m.frustumCulled = false;
  }
  /** Every place the turning light can reach, worked out once; the shader shows the slice it is on. */
  function buildBeam(s: GameState) {
    const sweep = s.level.sweep;
    if (!sweep) return;
    const shape = compileWorld(s.level),
      turns = 220,
      rings = 24,
      points: number[] = [],
      angles: number[] = [];
    for (let i = 0; i < turns; i++)
      for (let j = 0; j < rings; j++) {
        const a = ((i + 0.5) / turns) * TAU,
          r1 = lerp(sweep.near, sweep.reach, j / rings),
          r2 = lerp(sweep.near, sweep.reach, (j + 1) / rings),
          x = sweep.position.x + Math.sin(a) * ((r1 + r2) / 2),
          z = sweep.position.z + Math.cos(a) * ((r1 + r2) / 2);
        const y = 7.9 - rayDistance(shape, v3(x, 7.9, z), v3(0, -1, 0), 12);
        if (y < -1 || !visible(shape, sweep.position, v3(x, y + 0.9, z), [])) continue;
        const corner = (k: number, r: number) => {
          const b = (k / turns) * TAU;
          points.push(sweep.position.x + Math.sin(b) * r, y + 0.03, sweep.position.z + Math.cos(b) * r);
          angles.push(a);
        };
        corner(i, r1); corner(i, r2); corner(i + 1, r2); corner(i, r1); corner(i + 1, r2); corner(i + 1, r1);
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(points, 3));
    g.setAttribute('turn', new Float32BufferAttribute(angles, 1));
    const angle = { value: 0 };
    const m = own(new MeshBasicMaterial({ color: paintOf(look.danger), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: DoubleSide }));
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTurn = angle;
      shader.uniforms.uHalf = { value: sweep.width / 2 };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float turn; varying float vTurn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTurn = turn;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTurn; uniform float uTurn; uniform float uHalf;')
        // Solid where it burns, and a pale edge running ahead of it.
        .replace('#include <opaque_fragment>', `float off = mod(vTurn - uTurn + 3.14159265, 6.2831853) - 3.14159265;
          diffuseColor.a = abs(off) < uHalf ? .72 : off > 0. && off < uHalf + .3 ? .26 * (1. - (off - uHalf) / .3) : 0.;
          if (diffuseColor.a < .01) discard;
          #include <opaque_fragment>`);
    };
    const mesh = add(g, m);
    mesh.renderOrder = 2;
    // The light in the air, from the lamp down to where it falls.
    const half = sweep.width / 2,
      fan: number[] = [];
    for (const side of [-1, 1]) {
      const at = (r: number, y: number) => [Math.sin(side * half) * r, y - sweep.position.y, Math.cos(side * half) * r];
      fan.push(0, 0, 0.7, ...at(sweep.near, 5), ...at(sweep.reach, 0));
    }
    const air = new BufferGeometry();
    air.setAttribute('position', new Float32BufferAttribute(fan, 3));
    const glow = add(air, own(new MeshBasicMaterial({ color: paintOf(look.danger), transparent: true, opacity: 0.13, depthWrite: false, side: DoubleSide })));
    glow.position.set(sweep.position.x, sweep.position.y, sweep.position.z);
    glow.name = 'beam-air';
    glow.renderOrder = 3;
    beam = { mesh, angle };
  }
  function build(s: GameState) {
    clear();
    level = s.level;
    const theme = readTheme(probe);
    look = lookOf(s.level.color, theme);
    const chosen = PALETTES[palette] ?? null;
    if (chosen) look.accent = theme.dark ? mix(chosen, [255, 255, 255], 0.2) : chosen;
    const host = canvas.closest<HTMLElement>('[data-game-root]');
    for (const [name, c] of Object.entries({ plate: look.plate, ink: look.plateInk, accent: look.accent, danger: look.danger, amber: look.amber, good: look.good, line: look.line, wall: look.cover, floor: look.floor }))
      host?.style.setProperty(`--proof-${name}`, css(c));
    scene.fog = new Fog(paintOf(look.low), 20, 92);
    gl.setClearColor(paintOf(look.low));
    const shadeTint = mix([255, 255, 255], look.shade, 0.3);
    for (const [h, d] of [[sky, sun], [viewSky, viewSun]] as const) {
      h.color.copy(paintOf(shadeTint)).multiplyScalar(0.74);
      h.groundColor.copy(paintOf(shadeTint)).multiplyScalar(0.46);
      d.intensity = Math.PI * 0.46;
    }
    still = stillMaterial();
    buildBackdrop();

    // The building: one mesh, and one set of drawn edges.
    const blocks: BufferGeometry[] = [],
      glass: BufferGeometry[] = [],
      edges: number[] = [];
    for (const solid of level.solids) {
      const g = solidGeometry(solid),
        e = new EdgesGeometry(g, 20);
      if (solid.surface !== 'floor') edges.push(...e.getAttribute('position').array);
      e.dispose();
      (solid.surface === 'glass' ? glass : blocks).push(tint(g, look[solid.surface]));
    }
    const landmarks = level.decor.map((d) => landmark(d, look));
    const scenery = landmarks.flatMap((l) => l.still);
    const shell = add(merge(blocks), still);
    shell.castShadow = shell.receiveShadow = true;
    if (scenery.length) {
      const m = add(merge(scenery), still);
      m.castShadow = m.receiveShadow = true;
    }
    if (glass.length) {
      const m = add(merge(glass), lambert({ transparent: true, opacity: 0.32, depthWrite: false }));
      m.renderOrder = 4;
    }
    const drawn = new BufferGeometry();
    drawn.setAttribute('position', new Float32BufferAttribute(edges, 3));
    const pen = own(new LineBasicMaterial({ color: paintOf(look.line), transparent: true, opacity: 0.8 }));
    world.add(new LineSegments(own(drawn), pen));
    for (const part of landmarks.flatMap((l) => l.moving)) {
      const m = add(part.geometry, lambert());
      m.position.set(...part.at);
      moving.push({ mesh: m, part });
    }

    // What moves: blocks with their own edges, and a dashed outline where one is going to be.
    const count = level.movers.length;
    if (count) {
      movers = instances(tint(new BoxGeometry(1, 1, 1), look.cover), lambert({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), count);
      movers.castShadow = movers.receiveShadow = true;
      const g = own(new BufferGeometry());
      g.setAttribute('position', new Float32BufferAttribute(new Float32Array(count * 72), 3).setUsage(DynamicDrawUsage));
      moverEdges = new LineSegments(g, pen);
      moverEdges.frustumCulled = false;
      world.add(moverEdges);
      const dashes = own(new LineDashedMaterial({ color: paintOf(look.accent), dashSize: 0.28, gapSize: 0.2 }));
      for (const m of level.movers) {
        const outline = new Float32Array(72);
        if (m.walkable) boxEdges(outline, 0, m.at[1], m.size, m.rotation ?? 0);
        else if (m.cycle) boxEdges(outline, 0, v3(m.at[0].x, 0.02, m.at[0].z), v3(m.size.x + 0.3, 0.001, m.size.z + 0.3), m.rotation ?? 0);
        const o = own(new BufferGeometry());
        o.setAttribute('position', new Float32BufferAttribute(outline, 3));
        const l = new LineSegments(o, dashes);
        l.computeLineDistances();
        world.add(l);
        ghosts.push(l);
      }
    }

    for (const o of level.objectives) {
      const g = new Group();
      g.position.set(o.position.x, o.position.y, o.position.z);
      world.add(g);
      add(merge([rod(look.line, [0, 0, 0], [0, 0.1, 0], 0.62, 0.58, 8), rod(look.cover, [0, 0.1, 0], [0, 0.78, 0], 0.4, 0.26, 8), rod(look.line, [0, 0.78, 0], [0, 0.9, 0], 0.32, 0.5, 8)]), still, g).castShadow = true;
      const gem = add(
        o.kind === 'packet' ? merge([box([255, 255, 255], [0, 0, 0], [0.5, 0.36, 0.5]), box([150, 150, 150], [0, 0, 0], [0.52, 0.38, 0.1]), box([150, 150, 150], [0, 0, 0], [0.1, 0.38, 0.52])])
          : o.kind === 'shield' ? merge([ball([255, 255, 255], [0, 0, 0], 0.2, 0), hoop([190, 190, 190], [0, 0, 0], 0.36, 0.045, 12)]) : ball([255, 255, 255], [0, 0, 0], [0.24, 0.32, 0.24], 0),
        lambert(), g
      );
      gem.position.y = 1.16;
      gem.scale.setScalar(0.72);
      const s2 = board(sign(String(o.id), look.plate, look.plateInk), 0.62, 0.62);
      s2.position.set(o.position.x, o.position.y + 2.15, o.position.z);
      consoles.push({ gem, sign: s2, drawn: '' });
    }
    exitSign = board(sign('EXIT', look.plate, look.plateInk), 1.5, 0.5);
    exitSign.position.set(level.exit.x, level.exit.y + 2.5, level.exit.z);
    const rack = instances(merge([
      rod(look.line, [0, 0, 0], [0, 0.08, 0], 0.5, 0.5, 6), rod(mix(look.accent, look.low, 0.25), [0, 0.08, 0], [0, 0.72, 0], 0.4, 0.4, 6), rod(look.line, [0, 0.72, 0], [0, 0.78, 0], 0.44, 0.44, 6),
      ...[0, 1, 2].map((i) => rod(look.amber, [Math.sin((i * TAU) / 3) * 0.19, 0.78, Math.cos((i * TAU) / 3) * 0.19], [Math.sin((i * TAU) / 3) * 0.19, 1.12, Math.cos((i * TAU) / 3) * 0.19], 0.1, 0.06, 7)),
    ]), still, level.terminals.length);
    level.terminals.forEach((p, i) => rack.setMatrixAt(i, new Matrix4().makeTranslation(p.x, p.y, p.z)));
    rack.castShadow = true;
    crates = instances(merge([box(mix(look.amber, look.low, 0.35), [0, 0.5, 0], [1, 1, 1]), box(mix(look.amber, look.line, 0.4), [0, 0.5, 0], [1.03, 0.16, 1.03]), box(mix(look.amber, look.line, 0.4), [0, 0.5, 0], [0.16, 1.03, 1.03])]), lambert(), level.crates.length);
    crates.castShadow = true;
    const pennant = tint(new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0.02, 1.95, 0, 0.75, 1.72, 0, 0.02, 1.5, 0], 3)) as BufferGeometry, [255, 255, 255]);
    flags = instances(merge([rod([120, 120, 120], [0, 0, 0], [0, 2, 0], 0.035, 0.025, 5), pennant]), lambert({ side: DoubleSide }), level.checkpoints.length);

    shapes = {
      ring: own(new RingGeometry(0.9, 1, 56).rotateX(-Math.PI / 2)), disc: own(new CircleGeometry(1, 48).rotateX(-Math.PI / 2)),
      strip: own(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5)), tube: own(new CylinderGeometry(1, 1, 1, 48, 1, true).translate(0, 0.5, 0)),
      bar: own(new BoxGeometry(1, 1, 1)), orb: own(new IcosahedronGeometry(1, 1)),
    };
    pickups = {
      ammo: instances(merge([-0.12, 0, 0.12].flatMap((x) => [rod(look.amber, [x, 0, 0], [x, 0.24, 0], 0.055, 0.055, 7), rod(look.line, [x, 0.24, 0], [x, 0.36, 0], 0.055, 0.015, 7)])), lambert(), TUNING.maxPickups),
      health: instances(merge([box(look.good, [0, 0.18, 0], [0.42, 0.15, 0.15]), box(look.good, [0, 0.18, 0], [0.15, 0.42, 0.15])]), lambert(), TUNING.maxPickups),
    };
    const flat = () => own(new MeshBasicMaterial({ color: 0xffffff }));
    bolts = instances(new IcosahedronGeometry(1, 1), flat(), TUNING.maxProjectiles);
    rims = instances(new IcosahedronGeometry(1, 1), own(new MeshBasicMaterial({ color: paintOf(look.foe), side: BackSide })), TUNING.maxProjectiles);
    flecks = instances(new PlaneGeometry(1, 0.6), own(new MeshBasicMaterial({ side: DoubleSide })), FLECKS);
    for (const m of [bolts, flecks]) for (let i = 0; i < m.count; i++) m.setColorAt(i, tone.setRGB(1, 1, 1));
    buildBeam(s);

    for (const id of WEAPON_IDS) {
      const model = gunModel(id, look),
        group = new Group();
      add(model.body, lambert(), group);
      const gauge = add(model.gauge, own(new MeshBasicMaterial({ vertexColors: true })), group);
      group.scale.setScalar(HELD);
      hands.add(group);
      guns.set(id, { group, gauge, model });
    }
    const star: number[] = [];
    for (let i = 0; i < 9; i++) {
      const p = (k: number, r: number) => [Math.sin((k / 18) * TAU) * r, Math.cos((k / 18) * TAU) * r, 0];
      star.push(0, 0, 0, ...p(i * 2 - 1, 0.032), ...p(i * 2, 0.115), 0, 0, 0, ...p(i * 2, 0.115), ...p(i * 2 + 1, 0.032));
    }
    flash = add(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(star, 3)) as BufferGeometry, own(new MeshBasicMaterial({ color: paintOf(look.amber), side: DoubleSide })), hands);
    flash.visible = false;
    shadowsDue = 2;
    stale = false;
  }
  /** The twelve edges of a turned box, written into a list of points. */
  function boxEdges(out: Float32Array, from: number, at: Vec3, size: Vec3, rotation: number) {
    const c = Math.cos(rotation),
      n = Math.sin(rotation);
    const corner = (i: number) => {
      const x = (i & 1 ? 0.5 : -0.5) * size.x,
        y = (i & 2 ? 0.5 : -0.5) * size.y,
        z = (i & 4 ? 0.5 : -0.5) * size.z;
      return [at.x + x * c + z * n, at.y + y, at.z - x * n + z * c];
    };
    let k = from;
    for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) {
      out.set(corner(a), k);
      out.set(corner(b), k + 3);
      k += 6;
    }
  }
  /** A flat sign on the floor or in the air for this frame only. */
  function mark(shape: MarkShape, color: RGB, alpha: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, turn = 0) {
    let m = marks[marked];
    if (!m) {
      m = { shape, mesh: new Mesh(shapes[shape], own(new MeshBasicMaterial({ transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))) };
      m.mesh.renderOrder = 3;
      world.add(m.mesh);
      marks.push(m);
    }
    marked++;
    if (m.shape !== shape) {
      m.shape = shape;
      m.mesh.geometry = shapes[shape];
    }
    const paint = m.mesh.material as MeshBasicMaterial;
    paint.color.setRGB(color[0] / 255, color[1] / 255, color[2] / 255, SRGBColorSpace);
    paint.opacity = alpha;
    m.mesh.visible = true;
    m.mesh.position.set(x, y, z);
    m.mesh.rotation.set(0, turn, 0);
    m.mesh.scale.set(sx, sy, sz);
    return m.mesh;
  }
  const from = new Vector3(),
    to = new Vector3(),
    ahead = new Vector3(0, 0, 1),
    turnTo = new Quaternion();
  function bar(color: RGB, alpha: number, a: Vec3, b: Vec3, thick: number) {
    from.set(a.x, a.y, a.z);
    to.set(b.x, b.y, b.z);
    const length = Math.max(0.01, from.distanceTo(to));
    const m = mark('bar', color, alpha, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, thick, thick, length);
    m.quaternion.copy(turnTo.setFromUnitVectors(ahead, to.sub(from).normalize()));
  }

  function wakeActor(e: Enemy): Actor {
    const spare = resting.get(e.kind)?.pop();
    if (spare) {
      spare.group.visible = true;
      return spare;
    }
    let rig = rigs.get(e.kind);
    if (!rig) {
      rig = enemyRig(e.kind, look);
      [rig.body, rig.eye, ...rig.limbs.map((l) => l.geometry)].forEach(own);
      rigs.set(e.kind, rig);
    }
    const group = new Group(),
      skin = lambert({ side: DoubleSide }),
      eye = own(new MeshBasicMaterial());
    world.add(group);
    group.add(new Mesh(rig.body, skin), new Mesh(rig.eye, eye));
    const limbs = rig.limbs.map((l) => {
      const mesh = new Mesh(l.geometry, skin);
      mesh.position.set(...l.at);
      group.add(mesh);
      return { kind: l.kind, index: l.index, angle: l.angle, mesh };
    });
    return { kind: e.kind, group, skin, eye, limbs };
  }
  function drawEnemies(s: GameState, t: number, calm: boolean) {
    const live = new Set(s.enemies.map((e) => e.id));
    for (const [id, a] of actors)
      if (!live.has(id)) {
        a.group.visible = false;
        resting.set(a.kind, [...(resting.get(a.kind) ?? []), a]);
        actors.delete(id);
      }
    const shape = compileWorld(s.level);
    for (const e of s.enemies) {
      let a = actors.get(e.id);
      if (!a) actors.set(e.id, (a = wakeActor(e)));
      const x = lerp(e.previous.x, e.position.x, t),
        y = lerp(e.previous.y, e.position.y, t),
        z = lerp(e.previous.z, e.position.z, t),
        speed = Math.hypot(e.velocity.x, e.velocity.z),
        beat = s.time * 9 + e.id * 1.7,
        stunned = e.stunFor > 0;
      const open = e.kind === 'guardian' && s.mission.objectives.includes(e.phase + 1);
      a.group.position.set(x, y + (calm || e.kind === 'flyer' || e.kind === 'guardian' ? 0 : Math.abs(Math.sin(beat)) * Math.min(0.05, speed * 0.02)), z);
      a.group.rotation.set(0, -e.yaw, 0);
      const warning = e.attacking ? 1 : 0,
        blink = e.attacking && !calm ? 0.5 + 0.5 * Math.sin(s.time * 34) : warning;
      if (e.kind === 'charger') a.group.rotation.x = e.attacking ? 0.14 : e.chargeFor > 0 ? -0.1 : stunned ? 0.24 : 0;
      if (e.kind === 'flyer') a.group.rotation.set(e.attacking ? -0.3 : 0.06, -e.yaw, calm ? 0 : Math.sin(s.time * 2 + e.id) * 0.14);
      if (stunned && !calm) a.group.rotation.z = Math.sin(s.time * 18) * 0.06;
      if (e.hurtFor > 0) a.skin.emissive.copy(paintOf(look.danger)).multiplyScalar(0.75);
      else a.skin.emissive.setRGB(0, 0, 0);
      const mood = stunned ? look.foeTrim : e.kind === 'guardian' ? (open ? look.danger : look.foeTrim) : warning ? mix(look.danger, [255, 255, 255], blink * 0.65) : look.danger;
      a.eye.color.setRGB(mood[0] / 255, mood[1] / 255, mood[2] / 255, SRGBColorSpace);
      for (const limb of a.limbs) {
        const m = limb.mesh;
        if (limb.kind === 'leg') m.rotation.x = calm ? 0 : Math.sin(beat + limb.index * (e.kind === 'charger' ? Math.PI * 0.75 : TAU / 3)) * Math.min(0.55, speed * 0.17 + (e.chargeFor > 0 ? 0.55 : 0));
        else if (limb.kind === 'wing') m.rotation.z = limb.angle * (e.attacking ? 0.5 : calm ? 0.16 : 0.16 + Math.sin(s.time * 11 + e.id) * 0.3);
        else if (limb.kind === 'crown') m.visible = limb.index >= e.phase;
        else if (e.kind === 'sentry') m.rotation.y = -limb.angle * (e.attacking ? 0.62 : 0);
        else {
          const spin = calm ? 0 : s.time * (open ? 0.25 : 0.7),
            out = open ? 0.75 : 0;
          m.rotation.y = spin;
          m.position.set(Math.sin(limb.angle + spin) * out, 0.75 + (open ? 0.35 : 0), Math.cos(limb.angle + spin) * out);
        }
      }
      // A shadow under each one, so a flyer's height and a charger's place on the floor can be read.
      const drop = e.kind === 'flyer' ? rayDistance(shape, v3(x, y + 0.3, z), v3(0, -1, 0), 16) - 0.3 : 0;
      const size = e.kind === 'guardian' ? 1.7 : e.kind === 'charger' ? 0.8 : e.kind === 'flyer' ? 0.6 : 0.52;
      mark('disc', look.shade, 0.34, x, y - drop + 0.02, z, size, 1, size);
      if (stunned) mark('ring', look.amber, 0.9, x, y + (e.kind === 'charger' ? 1.65 : 1.8), z, 0.42, 1, 0.42);
      if (e.kind === 'charger' && e.charge && (e.attacking || e.chargeFor > 0)) {
        const turn = Math.atan2(-e.charge.x, -e.charge.z),
          long = 13.2 * (e.attacking ? 1 : e.chargeFor / 1.2);
        mark('strip', look.danger, 0.24, x, y + 0.03, z, 1.5, 1, long, turn);
        if (e.attacking) mark('strip', look.danger, 0.5, x, y + 0.035, z, 1.5, 1, long * (1 - Math.max(0, e.windup) / 0.8), turn);
      }
      if (!e.attacking) continue;
      const c = enemyCenter(e);
      if (e.kind === 'flyer') {
        const aim = e.aim ?? v3(s.player.position.x, s.player.position.y + 0.9, s.player.position.z),
          d = Math.hypot(aim.x - c.x, aim.y - c.y, aim.z - c.z) || 1,
          dir = v3((aim.x - c.x) / d, (aim.y - c.y) / d, (aim.z - c.z) / d),
          far = rayDistance(shape, c, dir, 34);
        bar(look.danger, e.aim ? 0.85 : 0.4, c, v3(c.x + dir.x * far, c.y + dir.y * far, c.z + dir.z * far), e.aim ? 0.07 : 0.025);
      } else if (e.kind === 'guardian') {
        const move = guardianMove(e),
          k = 1 - Math.max(0, e.windup) / { fan: 0.9, wave: 1.2, call: 0.8 }[move];
        if (move === 'wave') {
          mark('disc', look.danger, 0.2 + 0.35 * k, x, y + 0.04, z, 2.4 * k, 1, 2.4 * k);
          mark('ring', look.danger, 0.9, x, y + 0.05, z, 2.4, 1, 2.4);
        } else if (move === 'call') mark('tube', look.amber, 0.35, x, y, z, 0.5 + k * 0.4, 9, 0.5 + k * 0.4);
        else {
          const wide = e.phase ? 2 : 1,
            face = Math.atan2(s.player.position.x - x, s.player.position.z - z);
          for (let i = -wide; i <= wide; i++) mark('strip', look.danger, 0.12 + 0.3 * k, x, y + 0.04, z, 0.35, 1, 3 + 9 * k, face + Math.PI - i * 0.17);
        }
      } else if (e.kind === 'scout') {
        const k = Math.max(0, e.windup) / 0.55;
        mark('ring', look.danger, 0.85, x, y + 0.03, z, 0.55 + k * 0.8, 1, 0.55 + k * 0.8);
      }
    }
  }
  function drawMission(s: GameState, calm: boolean) {
    const target = objectiveTarget(s).position,
      drift = calm ? 0 : s.time;
    s.level.objectives.forEach((o, i) => {
      const done = s.mission.objectives.includes(o.id),
        working = s.mission.working === o.id,
        next = !done && target.x === o.position.x && target.y === o.position.y && target.z === o.position.z,
        c = consoles[i],
        state = done ? 'done' : next ? 'next' : 'later';
      if (c.drawn !== state) {
        c.drawn = state;
        const [text, plate, ink]: [string, RGB, RGB] = done ? ['✓', look.good, [255, 255, 255]] : next ? [String(o.id), look.accent, look.plate] : [String(o.id), look.plate, look.plateInk];
        c.sign.material.map = sign(text, plate, ink);
        const gem = c.gem.material as MeshLambertMaterial;
        gem.color.copy(paintOf(done ? look.good : next ? look.amber : look.deck));
      }
      // Up close the number and the column of light have done their work.
      const near = smooth((Math.hypot(camera.position.x - o.position.x, camera.position.z - o.position.z) - 2) / 2.5);
      c.sign.visible = near > 0.02;
      c.sign.material.opacity = near * (state === 'later' ? 0.6 : 1);
      c.gem.visible = !(done && o.kind === 'packet');
      c.gem.rotation.y = next || working ? drift * 1.4 : 0;
      c.gem.position.y = 1.18 + (next && !calm ? Math.sin(s.time * 2.4) * 0.04 : 0) - (done ? 0.08 : 0);
      if (next && near > 0.02) mark('tube', look.accent, 0.16 * near, o.position.x, o.position.y, o.position.z, 0.42, 11, 0.42);
      if (working && o.seconds) {
        // Stay inside the ring; the disc fills as the console works.
        const reach = o.reach ?? 8,
          k = s.mission.work / o.seconds,
          here = holding(s);
        mark('ring', here ? look.accent : look.danger, 0.75, o.position.x, o.position.y + 0.05, o.position.z, reach, 1, reach);
        mark('disc', here ? look.accent : look.danger, 0.16, o.position.x, o.position.y + 0.045, o.position.z, reach * k, 1, reach * k);
      }
    });
    const e = s.level.exit,
      open = s.mission.exitOpen;
    exitSign.visible = open;
    if (open) {
      mark('tube', look.good, 0.22, e.x, e.y, e.z, 1.2, 9, 1.2);
      mark('ring', look.good, 0.9, e.x, e.y + 0.04, e.z, 1.35, 1, 1.35);
    }
    s.level.crates.forEach((p, i) => crates!.setMatrixAt(i, (s.mission.crates[i]?.hp ?? 0) > 0 ? spotAt(p.x, p.y, p.z) : hidden));
    crates!.instanceMatrix.needsUpdate = true;
    s.level.checkpoints.forEach((p, i) => {
      const reached = s.mission.checkpoints.includes(i);
      flags!.setMatrixAt(i, spotAt(p.x, p.y, p.z, calm ? 0 : Math.sin(s.time * 1.3 + i) * 0.2));
      flags!.setColorAt(i, paintOf(reached ? look.good : mix(look.deck, look.line, 0.35)));
    });
    flags!.instanceMatrix.needsUpdate = true;
    if (flags!.instanceColor) flags!.instanceColor.needsUpdate = true;
    s.level.shortcuts.forEach((p, i) => {
      if (!p.lift) return;
      const awake = shortcutOpen(s, i),
        c = awake ? look.accent : look.line;
      mark('disc', c, awake ? 0.5 : 0.18, p.from.x, p.from.y + 0.04, p.from.z, 1, 1, 1);
      mark('ring', c, 0.9, p.from.x, p.from.y + 0.05, p.from.z, 1.15, 1, 1.15);
      if (awake) for (let k = 0; k < 3; k++) { const h = calm ? k / 3 : (s.time * 0.8 + k / 3) % 1; mark('ring', c, 0.8 * (1 - h), p.from.x, p.from.y + 0.1 + h * 2.6, p.from.z, 0.95 - h * 0.3, 1, 0.95 - h * 0.3); }
    });
    s.level.hazards.forEach((h, i) => {
      const phase = hazardPhase(s, i),
        hot = phase === 'active';
      mark('disc', phase === 'safe' ? look.line : look.danger, hot ? 0.6 : phase === 'warning' ? 0.32 : 0.08, h.position.x, h.position.y + 0.02, h.position.z, h.size.x / 2, 1, h.size.z / 2);
      if (phase !== 'safe') mark('ring', look.danger, 0.9, h.position.x, h.position.y + 0.03, h.position.z, h.size.x / 2, 1, h.size.z / 2);
      if (hot) mark('tube', look.danger, 0.3, h.position.x, h.position.y, h.position.z, h.size.x / 2, 2.6, h.size.z / 2);
    });
    const ray = sweepBeam(s),
      air = world.getObjectByName('beam-air');
    if (beam) {
      beam.mesh.visible = Boolean(ray);
      if (air) air.visible = Boolean(ray);
      if (ray) {
        beam.angle.value = ray.angle;
        if (air) air.rotation.y = ray.angle;
      }
    }
    for (const { mesh, part } of moving) {
      if (part.spin === 'slow') mesh.rotation.y = drift * (part.index ? 0.8 : 0.12);
      else if (part.spin === 'beam') mesh.rotation.y = ray?.angle ?? mesh.rotation.y;
      else if (part.spin === 'slide') mesh.position.x = part.at[0] + Math.sin(drift * 0.16 + part.index) * 11;
      else {
        mesh.visible = !s.mission.objectives.includes(part.index + 1);
        mesh.rotation.set(0.5 + part.index * 0.9 + drift * 0.2, drift * (0.3 - part.index * 0.17), 0);
      }
    }
  }
  function spotAt(x: number, y: number, z: number, turn = 0, size = 1) {
    spot.position.set(x, y, z);
    spot.rotation.set(0, turn, 0);
    spot.scale.setScalar(size);
    spot.updateMatrix();
    return spot.matrix;
  }
  function drawMovers(s: GameState) {
    if (!movers || !moverEdges) return;
    const edge = moverEdges.geometry.getAttribute('position');
    s.level.movers.forEach((m, i) => {
      const k = moverPlace(s, i),
        gone = m.gone && k >= 1,
        at = v3(lerp(m.at[0].x, m.at[1].x, k), lerp(m.at[0].y, m.at[1].y, k), lerp(m.at[0].z, m.at[1].z, k));
      if (moverPlaces[i] === k) return;
      moverPlaces[i] = k;
      shadowsDue = Math.max(shadowsDue, 1);
      spot.position.set(at.x, at.y, at.z);
      spot.rotation.set(0, m.rotation ?? 0, 0);
      spot.scale.set(gone ? 0 : m.size.x, m.size.y, m.size.z);
      spot.updateMatrix();
      movers!.setMatrixAt(i, spot.matrix);
      movers!.instanceMatrix.needsUpdate = true;
      boxEdges(edge.array as Float32Array, i * 72, at, gone ? v3() : m.size, m.rotation ?? 0);
      edge.needsUpdate = true;
      ghosts[i].visible = m.walkable ? k === 0 : Boolean(m.cycle);
    });
  }
  function drawShots(s: GameState, t: number, calm: boolean, low: boolean) {
    const side = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    for (let i = 0; i < TUNING.maxProjectiles; i++) {
      const p = s.projectiles[i];
      if (!p) {
        bolts.setMatrixAt(i, hidden);
        rims.setMatrixAt(i, hidden);
        continue;
      }
      const x = lerp(p.previous.x, p.position.x, t),
        y = lerp(p.previous.y, p.position.y, t),
        z = lerp(p.previous.z, p.position.z, t),
        size = p.hostile ? 0.17 : 0.2;
      bolts.setMatrixAt(i, spotAt(x, y, z, 0, size));
      bolts.setColorAt(i, paintOf(p.hostile ? look.danger : look.good));
      rims.setMatrixAt(i, spotAt(x, y, z, 0, size * 1.32));
    }
    for (const m of [bolts, rims]) m.instanceMatrix.needsUpdate = true;
    if (bolts.instanceColor) bolts.instanceColor.needsUpdate = true;
    for (const b of s.blasts) {
      const k = blastRing(b);
      mark('ring', look.danger, 0.95, b.position.x, b.position.y + 0.05, b.position.z, b.radius, 1, b.radius);
      mark('disc', look.danger, 0.22, b.position.x, b.position.y + 0.04, b.position.z, b.radius, 1, b.radius);
      mark('disc', look.danger, 0.42, b.position.x, b.position.y + 0.045, b.position.z, b.radius * k, 1, b.radius * k);
      mark('orb', look.foe, 1, lerp(b.from.x, b.position.x, k), lerp(b.from.y + 0.9, b.position.y, k) + Math.sin(k * Math.PI) * 4.5, lerp(b.from.z, b.position.z, k), 0.24, 0.24, 0.24);
    }
    for (const w of s.waves) {
      const r = waveRadius(w),
        fade = 1 - r / WAVE.reach;
      mark('tube', look.danger, 0.35 + 0.35 * fade, w.center.x, w.center.y, w.center.z, r, WAVE.height, r);
      mark('ring', look.danger, 0.6, w.center.x, w.center.y + 0.05, w.center.z, r, 1, r);
    }
    let used = 0;
    const effects = low ? s.effects.slice(-14) : s.effects;
    for (const e of effects) {
      const k = 1 - e.life / e.duration;
      if (e.kind === 'tracer') {
        // Your own shots leave from the weapon, not from between the eyes.
        const start = e.hostile ? e.position : v3(e.position.x + side.x * 0.17, e.position.y - 0.14, e.position.z + side.z * 0.17);
        bar(e.hostile ? look.danger : look.accent, (1 - k) * (e.hostile ? 0.95 : 0.7), start, e.end, e.hostile ? 0.1 * (1 - k) + 0.02 : 0.018);
        continue;
      }
      if (e.kind === 'blast') {
        const r = 0.3 + smooth(k) * (e.hostile ? 2.2 : 1.1);
        mark('ring', e.hostile ? look.danger : look.amber, (1 - k) * 0.9, e.position.x, e.position.y, e.position.z, r, 1, r);
        if (k < 0.3) mark('orb', e.hostile ? look.danger : look.amber, 0.85 * (1 - k / 0.3), e.position.x, e.position.y, e.position.z, 0.25 + k * 1.6, 0.25 + k * 1.6, 0.25 + k * 1.6);
      }
      // Scraps of paper, thrown from where it happened.
      const n = calm ? 0 : e.kind === 'blast' ? 16 : e.kind === 'hit' ? 6 : e.kind === 'pickup' ? 8 : 3;
      for (let i = 0; i < n && used < FLECKS; i++) {
        const seed = e.id * 7.3 + i * 13.1,
          a = speck(seed) * TAU,
          up = 0.4 + speck(seed + 1) * 1.1,
          push = (0.35 + speck(seed + 2) * 0.65) * (e.kind === 'blast' ? 4.4 : 1.9),
          at = k * e.duration;
        spot.position.set(e.position.x + Math.cos(a) * push * at, e.position.y + up * push * at - 6 * at * at, e.position.z + Math.sin(a) * push * at);
        // A scrap about to land in the eye would fill the picture.
        if (spot.position.distanceTo(camera.position) < 1.6) continue;
        spot.rotation.set(seed + k * 9, seed * 2 + k * 7, seed);
        spot.scale.setScalar((e.kind === 'blast' ? 0.19 : 0.085) * (1 - k * k));
        spot.updateMatrix();
        flecks.setMatrixAt(used, spot.matrix);
        flecks.setColorAt(used++, paintOf([look.danger, look.amber, look.accent, look.foe][e.kind === 'pickup' ? 1 + (i % 2) : e.kind === 'impact' ? 2 + (i % 2) : i % 4]));
      }
    }
    for (let i = used; i < FLECKS; i++) flecks.setMatrixAt(i, hidden);
    flecks.instanceMatrix.needsUpdate = true;
    if (flecks.instanceColor) flecks.instanceColor.needsUpdate = true;
    const next = { ammo: 0, health: 0 };
    for (const p of s.pickups) {
      const lift = calm ? 0 : Math.sin(s.time * 2.6 + p.id) * 0.06;
      if (next[p.kind] < TUNING.maxPickups) pickups[p.kind].setMatrixAt(next[p.kind]++, spotAt(p.position.x, p.position.y + 0.32 + lift, p.position.z, calm ? 0 : s.time * 1.5, 1.25));
      mark('disc', p.kind === 'ammo' ? look.amber : look.good, 0.35, p.position.x, p.position.y + 0.03, p.position.z, 0.42, 1, 0.42);
    }
    for (const kind of ['ammo', 'health'] as const) {
      for (let i = next[kind]; i < TUNING.maxPickups; i++) pickups[kind].setMatrixAt(i, hidden);
      pickups[kind].instanceMatrix.needsUpdate = true;
    }
  }
  let held: WeaponId = 'carbine',
    drawnAt = -9,
    swayX = 0,
    swayY = 0,
    lastYaw = 0,
    lastPitch = 0,
    dip = 0;
  function drawHands(s: GameState, settings: ArcadeSettings, calm: boolean) {
    const p = s.player,
      motion = calm ? 0 : settings.motion / 0.35,
      speed = Math.min(1, Math.hypot(p.velocity.x, p.velocity.z) / TUNING.sprintSpeed);
    if (held !== p.weapon) {
      held = p.weapon;
      drawnAt = s.time;
    }
    if (s.time < drawnAt) drawnAt = -9;
    const turned = Math.atan2(Math.sin(p.yaw - lastYaw), Math.cos(p.yaw - lastYaw));
    swayX = lerp(swayX, Math.max(-0.06, Math.min(0.06, turned * 0.9)), 0.18);
    swayY = lerp(swayY, Math.max(-0.05, Math.min(0.05, (p.pitch - lastPitch) * 0.9)), 0.18);
    lastYaw = p.yaw;
    lastPitch = p.pitch;
    dip = lerp(dip, p.grounded ? 0 : Math.max(-1, Math.min(1, -p.velocity.y / 9)), 0.2);
    const tool = WEAPONS[p.weapon],
      reload = p.reloading > 0 ? Math.sin(Math.min(1, 1 - p.reloading / tool.reload) * Math.PI) : 0,
      raise = 1 - smooth((s.time - drawnAt) / 0.22),
      kick = Math.max(0, s.muzzleFor) / 0.08;
    const walk = s.time * 9.5;
    hands.position.set(
      0.29 * Math.max(0.6, Math.min(1, camera.aspect / 1.35)) + (Math.sin(walk / 2) * 0.011 * speed - swayX) * motion,
      -0.215 + (-Math.abs(Math.cos(walk / 2)) * 0.012 * speed + swayY + dip * 0.02) * motion - reload * 0.13 - raise * 0.3,
      -0.8 + Math.min(1, kick) * (p.weapon === 'carbine' ? 0.035 : 0.075) * (calm ? 0.4 : 1)
    );
    hands.rotation.set(0.03 + Math.min(1, kick) * (p.weapon === 'carbine' ? 0.05 : 0.16) * (calm ? 0.3 : 1) - reload * 0.55 - raise * 0.6, 0.075, -reload * 0.5);
    for (const [id, gun] of guns) {
      gun.group.visible = id === p.weapon;
      if (id !== p.weapon) continue;
      gun.gauge.scale.x = Math.max(0.02, p.magazines[id] / tool.capacity);
      flash.visible = s.muzzleFor > 0 && s.status === 'playing';
      flash.position.set(...gun.model.muzzle).multiplyScalar(HELD);
      flash.rotation.z = s.shots * 1.3;
      flash.scale.setScalar(id === 'carbine' ? 0.75 : 1.15);
    }
  }

  function resize() {
    if (disposed || lost) return;
    const rect = canvas.getBoundingClientRect(),
      width = Math.max(1, Math.round(rect.width)),
      height = Math.max(1, Math.round(rect.height)),
      coarse = matchMedia('(pointer: coarse)').matches,
      dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.75 : 2) * quality;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      gl.setPixelRatio(dpr);
      gl.setSize(width, height, false);
    }
    camera.aspect = viewCamera.aspect = width / height;
    camera.updateProjectionMatrix();
    viewCamera.updateProjectionMatrix();
  }
  const announce = (gone: boolean) => canvas.dispatchEvent(new CustomEvent('proof:context', { detail: { lost: gone }, bubbles: true }));
  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    announce(true);
  };
  const onRestored = () => {
    lost = false;
    lastTime = 0;
    stale = true;
    resize();
    announce(false);
  };
  const onTheme = () => {
    stale = true;
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  document.addEventListener('khc:theme-change', onTheme);

  function draw(settings: ArcadeSettings, reduced: boolean, timestamp: number, alpha: number) {
    if (disposed || lost) return;
    const s = getState(),
      coarse = matchMedia('(pointer: coarse)').matches;
    if (palette !== settings.palette) {
      palette = settings.palette;
      stale = true;
    }
    if (stale || level !== s.level) build(s);
    if (settings.graphics !== graphics) {
      graphics = settings.graphics;
      quality = graphics === 'low' ? 0.7 : 1;
      const cast = graphics !== 'low';
      if (cast !== gl.shadowMap.enabled) {
        gl.shadowMap.enabled = sun.castShadow = cast;
        still.needsUpdate = true;
      }
      shadowsDue = 2;
      resize();
    }
    const t = s.status === 'playing' ? Math.max(0, Math.min(1, alpha)) : 1,
      p = s.player,
      fallen = s.status === 'over';
    camera.position.set(lerp(p.previous.x, p.position.x, t), lerp(p.previous.y, p.position.y, t) + (fallen ? 0.5 : TUNING.eyeHeight), lerp(p.previous.z, p.position.z, t));
    const shake = reduced ? 0 : Math.max(0, s.damageFor) * settings.motion * 0.09;
    camera.rotation.set(p.pitch, -p.yaw, fallen ? 0.35 : Math.sin(s.time * 60) * shake, 'YXZ');
    const fast = !reduced && s.status === 'playing' && Math.hypot(p.velocity.x, p.velocity.z) > TUNING.moveSpeed + 0.6 ? 5 * settings.motion : 0,
      // The setting is the width of a wide board; a tall one keeps the same sense of the sides.
      wide = settings.fov * (camera.aspect < 1.2 ? 1.06 : 0.92),
      fov = lerp(camera.fov, wide + fast, s.status === 'playing' && !reduced ? 0.2 : 1);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    backdrop.position.set(camera.position.x, 0, camera.position.z);
    marked = 0;
    drawMovers(s);
    drawMission(s, reduced);
    drawEnemies(s, t, reduced);
    drawShots(s, t, reduced, graphics === 'low');
    for (let i = marked; i < marks.length; i++) marks[i].mesh.visible = false;
    drawHands(s, settings, reduced);
    if (shadowsDue > 0 && gl.shadowMap.enabled) {
      gl.shadowMap.needsUpdate = true;
      shadowsDue--;
    }
    gl.info.reset();
    gl.clear();
    gl.render(scene, camera);
    if (s.status !== 'ready' && !fallen) {
      gl.clearDepth();
      gl.render(view, viewCamera);
    }
    frames++;
    if (lastTime && timestamp - lastTime > 8 && timestamp - lastTime < 100 && s.status === 'playing') {
      average = average * 0.98 + (timestamp - lastTime) * 0.02;
      samples++;
      if (graphics === 'auto' && samples > 180 && average > (coarse ? 37 : 23) && quality > 0.65) {
        quality = Math.max(0.65, quality - 0.12);
        samples = 0;
        resize();
      }
    }
    lastTime = timestamp;
  }
  return {
    draw,
    resize,
    look: () => look,
    project(q) {
      const at = new Vector3(q.x, q.y, q.z).applyMatrix4(camera.matrixWorldInverse),
        ahead = at.z < -0.05;
      at.applyMatrix4(camera.projectionMatrix);
      return { x: at.x / 2 + 0.5, y: 0.5 - at.y / 2, ahead };
    },
    stats: () => ({
      frames, calls: gl.info.render.calls, triangles: gl.info.render.triangles, width: canvas.width, height: canvas.height, quality, lost,
      geometries: gl.info.memory.geometries, textures: gl.info.memory.textures,
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      document.removeEventListener('khc:theme-change', onTheme);
      clear();
      sun.shadow.map?.dispose();
      gl.dispose();
      gl.forceContextLoss();
    },
  };
}
