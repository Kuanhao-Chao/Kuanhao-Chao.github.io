/** What is laid over the 3D picture: the marker on your goal, and the small map. */
import { dynamicBoxes, objectiveTarget, type GameState } from '../lib/proofreader';
import type { Vec3 } from '../lib/proofreaderWorld';
import { css, mix, type RGB } from './paperArt';
import type { Look } from './proofreaderLook';

export interface Marker {
  x: number;
  y: number;
  /** Outside the picture: waiting at the side, turned toward the goal. 0 is up. */
  edge: boolean;
  angle: number;
}
/** Keep the goal's marker inside a part of the picture. All in fractions of the board. */
export function waypoint(
  at: { x: number; y: number; ahead: boolean },
  box: { left: number; right: number; top: number; bottom: number }
): Marker {
  if (at.ahead && at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom) return { x: at.x, y: at.y, edge: false, angle: 0 };
  // Behind the eye left and right change places, and up and down mean nothing.
  const dx = at.ahead ? at.x - 0.5 : at.x < 0.5 ? 1 : -1,
    dy = at.ahead ? at.y - 0.5 : 0;
  const reach = (d: number, low: number, high: number) => (d > 0 ? (high - 0.5) / d : d < 0 ? (low - 0.5) / d : Infinity),
    k = Math.min(reach(dx, box.left, box.right), reach(dy, box.top, box.bottom));
  return {
    x: Math.max(box.left, Math.min(box.right, 0.5 + dx * k)),
    y: Math.max(box.top, Math.min(box.bottom, 0.5 + dy * k)),
    edge: true,
    angle: Math.atan2(dx, -dy),
  };
}

const REACH = 1.9;
/** North is up. Only what you could walk to on this floor is drawn in full; the floor below is faint. */
export function createProofMap(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!,
    still = document.createElement('canvas'),
    base = still.getContext('2d')!;
  let drawn = '';
  function block(pen: CanvasRenderingContext2D, b: { position: Vec3; size: Vec3; rotation?: number }, round: boolean, fill: RGB, alpha = 1) {
    pen.save();
    pen.translate(b.position.x, b.position.z);
    pen.rotate(-(b.rotation ?? 0));
    pen.fillStyle = css(fill, alpha);
    pen.beginPath();
    if (round) pen.ellipse(0, 0, b.size.x / 2, b.size.z / 2, 0, 0, Math.PI * 2);
    else pen.rect(-b.size.x / 2, -b.size.z / 2, b.size.x, b.size.z);
    pen.fill();
    pen.restore();
  }
  return function draw(s: GameState, look: Look, large: boolean) {
    const wide = canvas.clientWidth,
      high = canvas.clientHeight;
    if (!wide || !high) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1),
      w = Math.round(wide * dpr),
      h = Math.round(high * dpr),
      feet = s.player.position.y,
      k = Math.min(w / 58, h / 64);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const frame = (pen: CanvasRenderingContext2D) => pen.setTransform(k, 0, 0, k, w / 2, h / 2 + 1.5 * k);
    const key = [s.level.id, Math.round(feet / 0.9), w, h, look.plate.join(), look.accent.join()].join('|');
    if (key !== drawn) {
      drawn = key;
      still.width = w;
      still.height = h;
      frame(base);
      const ground = mix(look.plate, look.plateInk, 0.1),
        wall = mix(look.plate, look.plateInk, 0.5),
        cover = mix(look.plate, look.plateInk, 0.3);
      for (const layer of [0, 1])
        for (const solid of s.level.solids) {
          const ramp = solid.kind === 'ramp',
            low = ramp ? solid.position.y : solid.position.y - solid.size.y / 2,
            top = low + solid.size.y,
            stands = !ramp && low < feet + 1.2 && top > feet + 0.7;
          if (Number(stands) !== layer || low > feet + REACH || solid.surface === 'glass') continue;
          if (stands) block(base, solid, solid.kind === 'octagon', solid.surface === 'cover' ? cover : wall);
          else block(base, solid, solid.kind === 'octagon', ramp ? mix(ground, look.accent, 0.3) : ground, top < feet - REACH ? 0.4 : 1);
        }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(still, 0, 0);
    frame(ctx);
    for (const b of dynamicBoxes(s)) if (b.position.y + b.size.y / 2 > feet - 0.3 && b.position.y - b.size.y / 2 < feet + REACH) block(ctx, b, false, mix(look.plate, look.accent, 0.55));
    const dot = (p: Vec3, r: number, c: RGB, alpha = 1) => {
      ctx.fillStyle = css(c, alpha);
      ctx.beginPath();
      ctx.arc(p.x, p.z, (r * dpr) / k, 0, Math.PI * 2);
      ctx.fill();
    };
    const size = large ? 1.6 : 1;
    for (const e of s.enemies) if (e.alive) dot(e.position, (e.kind === 'guardian' ? 4.5 : 2.4) * size, look.danger, Math.abs(e.position.y - feet) < REACH ? 1 : 0.45);
    if (large)
      for (const o of s.level.objectives) {
        dot(o.position, 10, s.mission.objectives.includes(o.id) ? look.good : look.plateInk);
        ctx.fillStyle = css(look.plate);
        ctx.font = `800 ${(13 * dpr) / k}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(o.id), o.position.x, o.position.z + 0.1);
      }
    const goal = objectiveTarget(s).position;
    dot(goal, 5.5 * size, look.plate);
    dot(goal, 4 * size, look.amber);
    ctx.save();
    ctx.translate(s.player.position.x, s.player.position.z);
    ctx.rotate(s.player.yaw);
    const q = (size * dpr) / k;
    ctx.scale(q, q);
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5.5);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 5.5);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = css(look.plate);
    ctx.stroke();
    ctx.fillStyle = css(look.accent);
    ctx.fill();
    ctx.restore();
  };
}
