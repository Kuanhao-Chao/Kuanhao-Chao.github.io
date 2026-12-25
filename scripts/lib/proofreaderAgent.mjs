/** A legal-input completion witness, not a claim about human difficulty or balance.
 * The same interface drives the pure engine and the real browser controller.
 * No position, health, enemy, objective, progress, or win-state writes are permitted.
 */
/**
 * @typedef {{state:()=>import('../../src/lib/proofreader').GameState,
 * target:()=>{position:import('../../src/lib/proofreader').Vec3,label:string},
 * route:(to:import('../../src/lib/proofreader').Vec3)=>import('../../src/lib/proofreader').Vec3[],
 * visible:(a:import('../../src/lib/proofreader').Vec3,b:import('../../src/lib/proofreader').Vec3)=>boolean,
 * turn:(yaw:number,pitch:number)=>void,setInput:(input:Partial<import('../../src/lib/proofreader').StepInput>)=>void,
 * floor?:(at:import('../../src/lib/proofreader').Vec3)=>boolean,
 * beam?:()=>{angle:number,width:number}|null,
 * interact:()=>boolean,tick:(frames:number)=>void}} ProofInputApi
 * @param {{api?:ProofInputApi,maxIterations?:number,frames?:number}} [options]
 */
export function driveProofreader3D({ api: supplied, maxIterations = 12000, frames = 12 } = {}) {
  const api = supplied ?? window.__proofreader;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const wrap = (a) => ((((a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  let route = [],
    lastGoal = null,
    lastRoute = -10,
    stuck = 0,
    lastPosition = null;
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const s = api.state(),
      p = s.player;
    if (s.status !== 'playing')
      return {
        status: s.status,
        time: s.runTime,
        health: p.health,
        kills: s.kills,
        score: s.score,
        iteration,
        objectives: s.mission.objectives,
        triggered: s.mission.triggered,
        retries: s.retries,
      };
    const eye = { ...p.position, y: p.position.y + 1.58 };
    const center = (e) => ({
      ...e.position,
      y: e.position.y + (e.kind === 'guardian' ? 1.7 : e.kind === 'flyer' ? 0.35 : 0.8),
    });
    const targets = s.enemies
      .filter(
        (e) =>
          e.alive &&
          (e.kind !== 'guardian' || s.mission.objectives.includes(e.phase + 1)) &&
          dist(center(e), eye) < 42 &&
          api.visible(eye, center(e))
      )
      .sort((a, b) => dist(center(a), eye) - dist(center(b), eye));
    const target = targets[0];
    let goal = api.target().position;
    if (p.magazines.carbine + p.reserves.carbine < 16)
      goal = s.level.terminals.reduce((a, b) =>
        dist(a, p.position) < dist(b, p.position) ? a : b
      );
    if (p.grounded && (!lastGoal || dist(lastGoal, goal) > 2 || s.time - lastRoute > 1.2 || stuck > 12)) {
      route = api.route(goal);
      lastGoal = { ...goal };
      lastRoute = s.time;
    }
    while (
      route.length &&
      Math.hypot(route[0].x - p.position.x, route[0].z - p.position.z) < 0.62 &&
      Math.abs(route[0].y - p.position.y) < 0.8
    )
      route.shift();
    const waypoint = route[0] ?? goal;
    let dx = waypoint.x - p.position.x,
      dz = waypoint.z - p.position.z;
    const n = Math.hypot(dx, dz);
    if (n > 0.2) {
      dx /= n;
      dz /= n;
    } else {
      dx = 0;
      dz = 0;
    }
    const airborne = p.thrown || !p.grounded;
    let jump = false,
      run = false;
    if (target) {
      const d = dist(center(target), eye);
      const a = Math.atan2(target.position.x - p.position.x, -(target.position.z - p.position.z));
      const side = Math.floor(s.time / 1.7) % 2 ? 1 : -1;
      const plate =
        target.kind === 'sentry' &&
        !target.attacking &&
        Math.cos(a + Math.PI - target.yaw) > 0.5;
      // Hold the console, or stand off and shoot; keep stepping sideways either way.
      if (d < 38) {
        dx = Math.cos(a) * side * 0.8;
        dz = Math.sin(a) * side * 0.8;
        if (plate && d > 5) {
          dx += Math.sin(a);
          dz -= Math.cos(a);
        }
      }
      if (d < 3.3) {
        dx -= Math.sin(a);
        dz += Math.cos(a);
      }
      const working = s.level.objectives.find((o) => o.id === s.mission.working);
      if (working && dist(working.position, p.position) > (working.reach ?? 8) * 0.55) {
        dx = waypoint.x - p.position.x;
        dz = waypoint.z - p.position.z;
      }
    }
    // Everything on its way here: how bad would it be to be at (x, z) from now on?
    const chest = { ...p.position, y: p.position.y + 0.9 };
    const near = (y, reach = 1.5) => Math.abs(p.position.y - y) < reach;
    const bolts = s.projectiles.filter((q) => q.hostile && dist(q.position, chest) < 14);
    const lanes = s.enemies.filter(
      (e) => e.charge && (e.attacking || e.chargeFor > 0) && dist(e.position, p.position) < 14 && near(e.position.y)
    );
    const beams = s.enemies.filter((e) => e.aim && dist(e.position, p.position) < 34);
    const danger = (vx, vz) => {
      let bad = 0;
      for (const q of bolts) {
        const rx = p.position.x - q.position.x,
          rz = p.position.z - q.position.z,
          wx = vx - q.velocity.x,
          wz = vz - q.velocity.z,
          t = Math.max(0, Math.min(1.1, -(rx * wx + rz * wz) / (wx * wx + wz * wz)));
        bad += Math.max(0, 1.05 - Math.hypot(rx + wx * t, rz + wz * t)) * (1.4 - t);
      }
      for (const b of s.blasts) {
        if (!near(b.position.y, 2)) continue;
        const t = Math.min(0.8, b.fuse);
        bad += Math.max(0, b.radius + 0.5 - Math.hypot(p.position.x + vx * t - b.position.x, p.position.z + vz * t - b.position.z));
      }
      for (const e of lanes) {
        const ox = p.position.x + vx * 0.4 - e.position.x,
          oz = p.position.z + vz * 0.4 - e.position.z;
        if (ox * e.charge.x + oz * e.charge.z < -1) continue;
        bad += Math.max(0, 1.8 - Math.abs(ox * -e.charge.z + oz * e.charge.x));
      }
      for (const e of beams) {
        const lx = e.aim.x - e.position.x,
          lz = e.aim.z - e.position.z,
          l = Math.hypot(lx, lz) || 1;
        bad += Math.max(0, 1.2 - Math.abs(((p.position.x + vx * 0.3 - e.position.x) * -lz + (p.position.z + vz * 0.3 - e.position.z) * lx) / l));
      }
      return bad;
    };
    if (!airborne && (bolts.length || s.blasts.length || lanes.length || beams.length)) {
      const l = Math.hypot(dx, dz) || 1;
      let best = Infinity;
      const wish = { x: dx / l, z: dz / l },
        speed = s.blasts.length || lanes.length ? 6.5 : 4.8;
      for (let k = -1; k < 16; k++) {
        const x = k < 0 ? 0 : Math.sin((k * Math.PI) / 8),
          z = k < 0 ? 0 : Math.cos((k * Math.PI) / 8);
        if (k >= 0) {
          // A step into a shelf or off an edge is no step at all.
          if (!api.visible(chest, { x: chest.x + x * 1.3, y: chest.y, z: chest.z + z * 1.3 })) continue;
          if (api.floor && !api.floor({ x: p.position.x + x * 0.9, y: p.position.y, z: p.position.z + z * 0.9 })) continue;
        }
        const cost = danger(x * speed, z * speed) * 6 - (x * wish.x + z * wish.z);
        if (cost < best) {
          best = cost;
          dx = x;
          dz = z;
        }
      }
      run = speed > 5;
    }
    for (const w of s.waves) {
      const gap = Math.hypot(p.position.x - w.center.x, p.position.z - w.center.z) - (1.5 + w.age * 7);
      if (gap > 0 && gap < 1.7 && near(w.center.y, 1)) jump = true;
    }
    // Run through the beam against its turn: that is the shortest time in the light.
    const beam = api.beam?.();
    if (beam) {
      const from = s.level.sweep.position,
        ox = p.position.x - from.x,
        oz = p.position.z - from.z,
        until = wrap(Math.atan2(ox, oz) - beam.angle);
      if (until > -0.2 && until < 0.55 && api.visible(from, { ...p.position, y: p.position.y + 0.9 })) {
        const l = Math.hypot(ox, oz) || 1;
        dx = -oz / l;
        dz = ox / l;
        run = true;
      }
    }
    // Never off an edge by accident: only the route may do that.
    if ((target || run) && !airborne && api.floor) {
      const l = Math.hypot(dx, dz) || 1;
      const ahead = (x, z) => api.floor({ x: p.position.x + x * 0.9, y: p.position.y, z: p.position.z + z * 0.9 });
      if (!ahead(dx / l, dz / l)) {
        if (ahead(-dx / l, -dz / l)) {
          dx = -dx;
          dz = -dz;
        } else dx = dz = 0;
      }
    }
    if (airborne) dx = dz = 0;
    // Over a ledge the way on is straight ahead, so keep going while falling off it.
    if (!p.thrown && !p.grounded && waypoint.y < p.position.y - 0.5) {
      const l = Math.hypot(waypoint.x - p.position.x, waypoint.z - p.position.z) || 1;
      dx = (waypoint.x - p.position.x) / l;
      dz = (waypoint.z - p.position.z) / l;
    }
    const aim = target ? center(target) : { ...waypoint, y: p.position.y + 1.58 };
    const ax = aim.x - eye.x,
      ay = aim.y - eye.y,
      az = aim.z - eye.z;
    const yaw = Math.atan2(ax, -az),
      pitch = Math.atan2(ay, Math.hypot(ax, az));
    api.turn(wrap(yaw - p.yaw), pitch - p.pitch);
    const f = dx * Math.sin(yaw) - dz * Math.cos(yaw),
      r = dx * Math.cos(yaw) + dz * Math.sin(yaw);
    api.setInput({
      forward: f,
      strafe: r,
      turn: 0,
      look: 0,
      fire: Boolean(target),
      reload: p.magazines.carbine === 0,
      interact: false,
      jump,
      sprint: run || !target,
    });
    if (s.context) api.interact();
    api.tick(frames);
    const next = api.state().player.position;
    if (lastPosition && dist(lastPosition, next) < 0.015 && Math.hypot(dx, dz) > 0.2) stuck++;
    else stuck = 0;
    if (stuck > 35) {
      // A legal short jump can recover an accidental lip without granting movement.
      api.setInput({ jump: true });
      api.tick(18);
      api.setInput({ jump: false });
      stuck = 0;
      lastRoute = -10;
    }
    lastPosition = { ...next };
  }
  const s = api.state();
  return {
    status: s.status,
    time: s.runTime,
    health: s.player.health,
    kills: s.kills,
    score: s.score,
    position: s.player.position,
    target: api.target(),
    route: route.slice(0, 3),
    enemies: s.enemies.map((e) => ({
      kind: e.kind,
      position: e.position,
      hp: e.hp,
      phase: e.phase,
    })),
    objectives: s.mission.objectives,
    triggered: s.mission.triggered,
    error: 'Witness iteration budget exhausted',
  };
}
