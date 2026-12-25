/** DOM-free geometry shared by the simulation and WebGL presentation. Y is up; positions are feet. */
import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Ray, Triangle, Vector3 } from 'three';
import { Capsule } from 'three/addons/math/Capsule.js';
import { Octree } from 'three/addons/math/Octree.js';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export type Surface = 'floor' | 'wall' | 'deck' | 'ramp' | 'cover' | 'glass';
export interface Solid {
  id: string;
  /** An octagon is as wide as `size.x` from side to side, and stands with one side facing north. */
  kind: 'box' | 'ramp' | 'octagon';
  position: Vec3;
  size: Vec3;
  surface: Surface;
  walkable?: boolean;
  rotation?: number;
}
/** A step from one node to the next. `bridge` and `shortcut` name what has to be ready first. */
export interface NavLink {
  to: number;
  bridge?: number;
  shortcut?: number;
}
export interface NavNode extends Vec3 {
  id: number;
  links: NavLink[];
  bridge?: number;
}
/** A box that slides between two places: a door, a shelf, sinking cover or a bridge. */
export interface MoverShape {
  size: Vec3;
  at: readonly [Vec3, Vec3];
  rotation?: number;
  walkable?: boolean;
}
/** One way only: a launch pad with `lift` metres a second, or a ledge to drop from without it. */
export interface Shortcut {
  from: Vec3;
  to: Vec3;
  lift?: number;
}
export interface WorldShape {
  solids: Solid[];
  movers?: readonly MoverShape[];
  shortcuts?: readonly Shortcut[];
}
/** What a traveller may use at this moment. Without it, neither bridges nor shortcuts are open. */
export interface PathOptions {
  bridge?: (mover: number) => boolean;
  shortcut?: (index: number) => boolean;
}
export interface DynamicBox {
  id: number;
  position: Vec3;
  size: Vec3;
  rotation?: number;
}
export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const add = (a: Vec3, b: Vec3): Vec3 => v3(a.x + b.x, a.y + b.y, a.z + b.z);
export const scale = (a: Vec3, n: number): Vec3 => v3(a.x * n, a.y * n, a.z * n);
export const subtract = (a: Vec3, b: Vec3): Vec3 => v3(a.x - b.x, a.y - b.y, a.z - b.z);
export function unit(a: Vec3): Vec3 {
  return scale(a, 1 / (Math.hypot(a.x, a.y, a.z) || 1));
}
export function direction(yaw: number, pitch = 0): Vec3 {
  return v3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
}

/** Turn a point about the upright axis the way Three's rotateY does. */
function spin(p: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return v3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
}

/** The exact same triangles are fed to the renderer and the collision Octree. */
export function solidGeometry(s: Solid): BufferGeometry {
  let geometry: BufferGeometry;
  if (s.kind === 'box') geometry = new BoxGeometry(s.size.x, s.size.y, s.size.z);
  else if (s.kind === 'octagon') {
    const corner = s.size.x / 2 / Math.cos(Math.PI / 8);
    geometry = new CylinderGeometry(corner, corner, s.size.y, 8, 1, false, Math.PI / 8);
  }
  else {
    const w = s.size.x / 2,
      l = s.size.z / 2,
      h = s.size.y;
    const points = [
      [-w, 0, l],
      [w, 0, l],
      [w, h, -l],
      [-w, h, -l],
      [-w, 0, -l],
      [w, 0, -l],
    ];
    const indices = [0, 1, 2, 0, 2, 3, 0, 4, 5, 0, 5, 1, 3, 2, 5, 3, 5, 4, 0, 3, 4, 1, 5, 2];
    geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute(
        indices.flatMap((i) => points[i]),
        3
      )
    );
    // Box stair treads and wedge ramps must share attributes when the renderer batches them.
    geometry.setAttribute(
      'uv',
      new Float32BufferAttribute(
        indices.flatMap((i) => [(points[i][0] + w) / (2 * w), (points[i][2] + l) / (2 * l)]),
        2
      )
    );
    geometry.computeVertexNormals();
  }
  if (s.rotation) geometry.rotateY(s.rotation);
  geometry.translate(s.position.x, s.position.y, s.position.z);
  return geometry;
}

export interface CompiledWorld {
  tree: Octree;
  nodes: NavNode[];
}
const worlds = new WeakMap<WorldShape, CompiledWorld>();
export function compileWorld(shape: WorldShape): CompiledWorld {
  const existing = worlds.get(shape);
  if (existing) return existing;
  const tree = new Octree();
  for (const solid of shape.solids) {
    const geometry = solidGeometry(solid);
    const positions = geometry.getAttribute('position');
    const index = geometry.index;
    const count = index?.count ?? positions.count;
    for (let i = 0; i < count; i += 3) {
      const vertex = (j: number) =>
        new Vector3().fromBufferAttribute(positions, index ? index.getX(j) : j);
      tree.addTriangle(new Triangle(vertex(i), vertex(i + 1), vertex(i + 2)));
    }
    geometry.dispose();
  }
  // Three pads only the lower side of its search box, so a face flush with the upper side can be missed.
  tree.bounds.max.addScalar(0.01);
  tree.build();
  const world: CompiledWorld = { tree, nodes: [] };
  worlds.set(shape, world);
  world.nodes = buildNavigation(shape, world);
  return world;
}

export function makeCapsule(feet: Vec3, height = 1.75, radius = 0.3): Capsule {
  return new Capsule(
    new Vector3(feet.x, feet.y + radius, feet.z),
    new Vector3(feet.x, feet.y + height - radius, feet.z),
    radius
  );
}

/** Nearest solid hit. Dynamic doors/crates use the same box extents as their meshes. */
export function rayDistance(
  world: CompiledWorld,
  origin: Vec3,
  dir: Vec3,
  max = 100,
  boxes: readonly DynamicBox[] = []
): number {
  const hit = world.tree.rayIntersect(
    new Ray(new Vector3(origin.x, origin.y, origin.z), new Vector3(dir.x, dir.y, dir.z))
  );
  let result = hit ? Math.min(max, hit.distance) : max;
  for (const box of boxes) result = Math.min(result, rayBox(origin, dir, box, max));
  return result;
}

export function rayBox(
  origin: Vec3,
  dir: Vec3,
  box: Pick<DynamicBox, 'position' | 'size' | 'rotation'>,
  max = 100
): number {
  if (box.rotation) {
    const local = add(box.position, spin(subtract(origin, box.position), -box.rotation));
    return rayBox(local, spin(dir, -box.rotation), { position: box.position, size: box.size }, max);
  }
  let near = 0,
    far = max;
  for (const axis of ['x', 'y', 'z'] as const) {
    const lo = box.position[axis] - box.size[axis] / 2;
    const hi = box.position[axis] + box.size[axis] / 2;
    if (Math.abs(dir[axis]) < 1e-9) {
      if (origin[axis] < lo || origin[axis] > hi) return max;
    } else {
      const a = (lo - origin[axis]) / dir[axis],
        b = (hi - origin[axis]) / dir[axis];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
      if (far < near) return max;
    }
  }
  return near <= max ? near : max;
}

export function visible(
  world: CompiledWorld,
  a: Vec3,
  b: Vec3,
  boxes: readonly DynamicBox[] = []
): boolean {
  const d = distance(a, b);
  return d < 0.001 || rayDistance(world, a, unit(subtract(b, a)), d, boxes) >= d - 0.025;
}

/** Resolve a capsule against static triangles and upright dynamic boxes without DOM or GPU state. */
export function resolveBody(
  world: CompiledWorld,
  feet: Vec3,
  velocity: Vec3,
  height = 1.75,
  radius = 0.3,
  boxes: readonly DynamicBox[] = []
): { position: Vec3; grounded: boolean } {
  const capsule = makeCapsule(feet, height, radius);
  let grounded = false;
  for (let i = 0; i < 5; i++) {
    const hit = world.tree.capsuleIntersect(capsule);
    if (!hit || hit.depth < 1e-7) break;
    if (hit.normal.y > Math.SQRT1_2) grounded = true;
    const into = hit.normal.x * velocity.x + hit.normal.y * velocity.y + hit.normal.z * velocity.z;
    if (into < 0) {
      velocity.x -= hit.normal.x * into;
      velocity.y -= hit.normal.y * into;
      velocity.z -= hit.normal.z * into;
    }
    capsule.translate(hit.normal.multiplyScalar(hit.depth + 1e-5));
  }
  const result = v3(capsule.start.x, capsule.start.y - radius, capsule.start.z);
  for (const box of boxes) {
    const top = box.position.y + box.size.y / 2;
    if (result.y + height <= box.position.y - box.size.y / 2 || result.y >= top) continue;
    // Work in the box's own frame, where its sides are square to the axes.
    const turn = box.rotation ?? 0;
    const local = spin(subtract(result, box.position), -turn);
    const halfX = box.size.x / 2,
      halfZ = box.size.z / 2;
    const dx = local.x - Math.max(-halfX, Math.min(halfX, local.x)),
      dz = local.z - Math.max(-halfZ, Math.min(halfZ, local.z)),
      d = Math.hypot(dx, dz);
    if (d >= radius) continue;
    if (feet.y >= top - 0.12 && velocity.y <= 0) {
      result.y = top;
      velocity.y = 0;
      grounded = true;
      continue;
    }
    let out: Vec3;
    if (d > 1e-6) out = v3(dx / d, 0, dz / d);
    else if (halfX - Math.abs(local.x) < halfZ - Math.abs(local.z)) out = v3(Math.sign(local.x) || 1, 0, 0);
    else out = v3(0, 0, Math.sign(local.z) || 1);
    const push =
      d > 1e-6
        ? radius - d + 1e-5
        : radius + (out.x ? halfX - Math.abs(local.x) : halfZ - Math.abs(local.z));
    out = spin(out, turn);
    result.x += out.x * push;
    result.z += out.z * push;
    const into = velocity.x * out.x + velocity.z * out.z;
    if (into < 0) {
      velocity.x -= out.x * into;
      velocity.z -= out.z * into;
    }
  }
  return { position: result, grounded };
}

/** A modest step-up is allowed only with headroom, horizontal clearance, and floor support. */
export function moveBody(
  world: CompiledWorld,
  from: Vec3,
  velocity: Vec3,
  dt: number,
  grounded: boolean,
  boxes: readonly DynamicBox[] = []
) {
  const original = { ...velocity },
    wanted = add(from, scale(velocity, dt));
  const result = resolveBody(world, wanted, velocity, 1.75, 0.3, boxes);
  if (
    !grounded ||
    original.y > 0 ||
    Math.hypot(result.position.x - wanted.x, result.position.z - wanted.z) < 0.002
  )
    return result;
  const raised = add(wanted, v3(0, 0.26, 0)),
    trialVelocity = { ...original, y: 0 };
  const trial = resolveBody(world, raised, trialVelocity, 1.75, 0.3, boxes);
  if (
    trial.position.y < raised.y - 0.01 ||
    Math.hypot(trial.position.x - wanted.x, trial.position.z - wanted.z) > 0.002
  )
    return result;
  const down = rayDistance(world, add(trial.position, v3(0, 0.03, 0)), v3(0, -1, 0), 0.38, boxes);
  if (down >= 0.38) return result;
  trial.position.y += 0.03 - down + 0.001;
  velocity.x = original.x;
  velocity.z = original.z;
  velocity.y = 0;
  return { position: trial.position, grounded: true };
}

/** Where a point falls on a solid seen from above, or null outside it. */
function footprint(s: Solid, x: number, z: number, margin: number): Vec3 | null {
  const local = spin(v3(x - s.position.x, 0, z - s.position.z), -(s.rotation ?? 0));
  const inside = Math.abs(local.x) < s.size.x / 2 + margin && Math.abs(local.z) < s.size.z / 2 + margin;
  const cut = s.kind === 'octagon' && (Math.abs(local.x) + Math.abs(local.z)) * Math.SQRT1_2 >= s.size.x / 2 + margin;
  return inside && !cut ? local : null;
}

function surfaceHeight(s: Solid, x: number, z: number): number | null {
  const local = footprint(s, x, z, 0.02);
  if (!local) return null;
  return s.kind === 'ramp'
    ? s.position.y + (0.5 - local.z / s.size.z) * s.size.y
    : s.position.y + s.size.y / 2;
}

const STEP = 2;
const PROBES = [
  [0, 0],
  [0.34, 0],
  [-0.34, 0],
  [0, 0.34],
  [0, -0.34],
];
function buildNavigation(shape: WorldShape, world: CompiledWorld): NavNode[] {
  const nodes: NavNode[] = [];
  const bridges = (shape.movers ?? []).flatMap((m, index) =>
    m.walkable
      ? [{ index, solid: { id: '', kind: 'box', position: m.at[1], size: m.size, rotation: m.rotation, surface: 'deck', walkable: true } as Solid }]
      : []
  );
  const floors = shape.solids.filter((s) => s.walkable);
  const holds = (s: Solid, x: number, y: number, z: number) => {
    const height = surfaceHeight(s, x, z);
    // Includes the navigation clearance offset and the foot radius at slope transitions.
    return height !== null && Math.abs(y - height) < 0.4;
  };
  /** -1 on solid ground, the bridge's number when only a bridge is there, or null over a drop. */
  const support = (p: Vec3): number | null => {
    let bridge = -1;
    for (const [dx, dz] of PROBES) {
      if (floors.some((s) => holds(s, p.x + dx, p.y, p.z + dz))) continue;
      const on = bridges.find((b) => holds(b.solid, p.x + dx, p.y, p.z + dz));
      if (!on) return null;
      bridge = on.index;
    }
    return bridge;
  };
  // Triangle contact alone cannot detect a capsule completely enclosed by a box.
  const boxes = shape.solids.filter((s) => s.kind !== 'ramp');
  const occupied = (p: Vec3) =>
    boxes.some((s) => {
      if (p.y >= s.position.y + s.size.y / 2 - 0.04 || p.y + 1.75 <= s.position.y - s.size.y / 2 + 0.04) return false;
      return Boolean(footprint(s, p.x, p.z, 0.29));
    });
  const buckets = new Map<string, NavNode[]>();
  const walkable = [...floors, ...bridges.map((b) => b.solid)];
  let west = Infinity,
    east = -Infinity,
    north = Infinity,
    south = -Infinity;
  for (const s of walkable) {
    const reach = s.rotation ? Math.hypot(s.size.x, s.size.z) / 2 : 0;
    west = Math.min(west, s.position.x - (reach || s.size.x / 2));
    east = Math.max(east, s.position.x + (reach || s.size.x / 2));
    north = Math.min(north, s.position.z - (reach || s.size.z / 2));
    south = Math.max(south, s.position.z + (reach || s.size.z / 2));
  }
  for (let x = Math.ceil(west / STEP) * STEP; x <= east; x += STEP)
    for (let z = Math.ceil(north / STEP) * STEP; z <= south; z += STEP) {
      const heights = new Set<number>();
      const bucket: NavNode[] = [];
      for (const solid of walkable) {
        const y = surfaceHeight(solid, x, z);
        if (y === null || heights.has(Math.round(y * 20))) continue;
        heights.add(Math.round(y * 20));
        const point = v3(x, y + 0.08, z);
        if (occupied(point)) continue;
        const on = support(point);
        if (on === null) continue;
        const hit = world.tree.capsuleIntersect(makeCapsule(point));
        if (hit && hit.depth >= 0.055) continue;
        const node: NavNode = { ...point, id: nodes.length, links: [] };
        if (on >= 0) node.bridge = on;
        nodes.push(node);
        bucket.push(node);
      }
      if (bucket.length) buckets.set(`${x},${z}`, bucket);
    }
  // Every pair once; a way on foot works in both directions.
  for (const node of nodes)
    for (const [dx, dz] of [
      [STEP, 0],
      [0, STEP],
      [STEP, STEP],
      [STEP, -STEP],
    ])
      for (const other of buckets.get(`${node.x + dx},${node.z + dz}`) ?? []) {
        if (Math.abs(other.y - node.y) > 1.25) continue;
        const between = [0.25, 0.5, 0.75].map((t) => support(add(scale(node, 1 - t), scale(other, t))));
        if (between.includes(null)) continue;
        const across = unit(v3(other.z - node.z, 0, node.x - other.x));
        const clear = [-0.31, 0, 0.31].every((offset) =>
          [0.35, 1.4].every((height) => {
            const shift = add(scale(across, offset), v3(0, height, 0));
            return visible(world, add(node, shift), add(other, shift));
          })
        );
        if (!clear) continue;
        const bridge = [node.bridge ?? -1, other.bridge ?? -1, ...(between as number[])].find((b) => b >= 0);
        node.links.push({ to: other.id, bridge });
        other.links.push({ to: node.id, bridge });
      }
  if (nodes.length)
    (shape.shortcuts ?? []).forEach((s, shortcut) => {
      nodes[nearestNode(nodes, s.from)].links.push({ to: nearestNode(nodes, s.to), shortcut });
    });
  return nodes;
}

/** Nearest by foot: a floor overhead is further away than it looks. */
function nearestNode(nodes: readonly NavNode[], p: Vec3, usable: (n: NavNode) => boolean = () => true): number {
  let best = 0,
    least = Infinity;
  for (const n of nodes) {
    if (!usable(n)) continue;
    const d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2 + 9 * (n.y - p.y) ** 2;
    if (d < least) {
      least = d;
      best = n.id;
    }
  }
  return best;
}

export function findWorldPath(
  world: CompiledWorld,
  from: Vec3,
  to: Vec3,
  boxes: readonly DynamicBox[] = [],
  { bridge = () => false, shortcut = () => false }: PathOptions = {}
): Vec3[] {
  const nodes = world.nodes;
  if (!nodes.length) return [];
  const usable = (n: NavNode) => n.bridge === undefined || bridge(n.bridge);
  const start = nearestNode(nodes, from, usable),
    goal = nearestNode(nodes, to, usable);
  const came = new Map<number, number>(),
    cost = new Map([[start, 0]]),
    done = new Set<number>();
  // A small binary heap: a map has a thousand places, and enemies ask for a new way every second.
  const heap: { id: number; f: number }[] = [{ id: start, f: 0 }];
  const swap = (i: number, j: number) => ([heap[i], heap[j]] = [heap[j], heap[i]]);
  const push = (id: number, f: number) => {
    let i = heap.push({ id, f }) - 1;
    while (i && heap[(i - 1) >> 1].f > heap[i].f) {
      swap(i, (i - 1) >> 1);
      i = (i - 1) >> 1;
    }
  };
  const pop = () => {
    const top = heap[0],
      last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let least = i;
        for (const child of [2 * i + 1, 2 * i + 2])
          if (child < heap.length && heap[child].f < heap[least].f) least = child;
        if (least === i) break;
        swap(i, least);
        i = least;
      }
    }
    return top.id;
  };
  while (heap.length) {
    const current = pop();
    if (done.has(current)) continue;
    done.add(current);
    if (current === goal) {
      const route: Vec3[] = [to];
      for (let id = goal; id !== start; id = came.get(id)!)
        route.unshift(v3(nodes[id].x, nodes[id].y, nodes[id].z));
      return route;
    }
    const here = nodes[current];
    for (const link of here.links) {
      if (done.has(link.to)) continue;
      const there = nodes[link.to];
      if (link.bridge !== undefined && !bridge(link.bridge)) continue;
      if (link.shortcut !== undefined) {
        if (!shortcut(link.shortcut)) continue;
      } else if (boxes.length && !clearOf(boxes, add(here, v3(0, 0.9, 0)), add(there, v3(0, 0.9, 0)))) continue;
      const next = cost.get(current)! + distance(here, there);
      if (next >= (cost.get(link.to) ?? Infinity)) continue;
      cost.set(link.to, next);
      came.set(link.to, current);
      push(link.to, next + distance(there, nodes[goal]));
    }
  }
  return [];
}

/** Links are already clear of the building, so only the moving boxes can be in the way. */
function clearOf(boxes: readonly DynamicBox[], a: Vec3, b: Vec3): boolean {
  const d = distance(a, b),
    dir = unit(subtract(b, a));
  return boxes.every((box) => rayBox(a, dir, box, d) >= d - 0.025);
}
