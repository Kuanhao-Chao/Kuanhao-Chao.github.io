import {
  createGame,
  start,
  pause,
  step,
  fire,
  reload,
  interact,
  switchWeapon,
  setAimAssist,
  turnBy,
  retryCheckpoint,
  proofResult,
  pathTo,
  objectiveTarget,
  holding,
  hasLineOfSight,
  floorAt,
  sweepBeam,
  distance,
  normalizeAngle,
  WEAPON_IDS,
  WEAPONS,
  IDLE_INPUT,
  type GameState,
  type StepInput,
  type Vec3,
  type WeaponId,
} from '../lib/proofreader';
import { mountArcade } from './arcadeBrowser';
import { createProofMap, waypoint } from './proofreaderHud';
import { createProofreaderPresentation, type ProofPresentation } from './proofreaderScene';
import { setLabel } from '../lib/domLabel';

interface ProofreaderTestApi {
  state(): GameState;
  start(): void;
  restart(): void;
  tick(frames?: number): void;
  setInput(input: Partial<StepInput>): void;
  turn(yaw: number, pitch?: number): void;
  fire(): boolean;
  weapon(id: WeaponId): void;
  interact(): boolean;
  route(to: Vec3): Vec3[];
  floor(at: Vec3): boolean;
  beam(): ReturnType<typeof sweepBeam>;
  visible(a: Vec3, b: Vec3): boolean;
  target(): ReturnType<typeof objectiveTarget>;
  pause(): void;
  resume(): void;
  endRun(): void;
  share(): Promise<void>;
  isRunning(): boolean;
  graphics(): ReturnType<ProofPresentation['stats']>;
}
declare global {
  interface Window {
    __proofreader?: ProofreaderTestApi;
    __proofreaderInstances?: number;
  }
}
export interface ProofreaderController {
  destroy(): void;
}

export function initProofreader(parent: ParentNode = document): ProofreaderController | null {
  const root = parent.querySelector<HTMLElement>('[data-arcade-game="proofreader"]');
  const canvas = root?.querySelector<HTMLCanvasElement>('[data-proof-canvas]');
  if (!root || !canvas || canvas.dataset.proofReady) return null;
  canvas.dataset.proofReady = 'true';
  let state = createGame(1),
    presentation: ProofPresentation | undefined,
    contextLost = false;
  const input: StepInput = { ...IDLE_INPUT },
    held = new Set<string>();
  let mouseFire = false,
    buttonFire = false,
    mouse: { x: number; y: number } | null = null,
    locked = false;
  let move = { x: 0, y: 0 },
    pendingEvents: string[] = [];
  const pointers = new Map<
    number,
    { side: 'move' | 'look'; x: number; y: number; lastX: number; lastY: number }
  >();
  const part = <T extends HTMLElement = HTMLElement>(name: string) => root.querySelector<T>(`[data-proof-${name}]`);
  const stick = part('stick'),
    fireButton = part('fire'),
    use = part<HTMLButtonElement>('use')!,
    goal = part('waypoint')!,
    boss = part('boss')!,
    toast = part('notice')!,
    mapButton = part<HTMLButtonElement>('map-toggle')!,
    chips = [...root.querySelectorAll<HTMLButtonElement>('[data-proof-weapon]')],
    drawMap = createProofMap(part<HTMLCanvasElement>('map')!);
  let noticed = '',
    noticedAt = 0;
  /** Pressed and let go again before a step ran. It still counts, for one step. */
  const tapped = new Set<string>();
  const on = (action: string) => held.has(action) || tapped.has(action);
  function press(action: string) {
    held.add(action);
    tapped.add(action);
  }
  function advance(dt: number) {
    step(state, dt, input);
    pendingEvents.push(...state.events);
    if (!tapped.size) return;
    tapped.clear();
    keyboard();
  }
  function syncFire() {
    input.fire = on('fire') || mouseFire || buttonFire;
    fireButton?.setAttribute('aria-pressed', String(input.fire));
  }
  function keyboard() {
    input.forward = Math.max(
      -1,
      Math.min(1, Number(held.has('forward')) - Number(held.has('back')) + move.y)
    );
    input.strafe = Math.max(
      -1,
      Math.min(1, Number(held.has('right')) - Number(held.has('left')) + move.x)
    );
    input.turn = Number(held.has('turnRight')) - Number(held.has('turnLeft'));
    input.look = Number(held.has('lookUp')) - Number(held.has('lookDown'));
    input.jump = on('jump');
    input.sprint = held.has('sprint') || move.y > 0.9;
    input.reload = on('reload');
    input.interact = on('interact');
    syncFire();
  }
  function release() {
    held.clear();
    tapped.clear();
    pointers.clear();
    move = { x: 0, y: 0 };
    mouse = null;
    mouseFire = buttonFire = false;
    Object.assign(input, {
      ...IDLE_INPUT,
      look: 0,
      jump: false,
      sprint: false,
      reload: false,
      interact: false,
      weapon: undefined,
    });
    if (stick) stick.hidden = true;
    part('jump')?.setAttribute('aria-pressed', 'false');
    syncFire();
  }
  const primary = root.querySelector<HTMLButtonElement>('[data-arcade-primary]')!;
  let runtime: ReturnType<typeof mountArcade>;
  try {
    runtime = mountArcade(root, {
      game: 'proofreader',
      prefix: 'proof',
      width: 1280,
      height: 720,
      stepSeconds: 1 / 120,
      bindings: {
        forward: 'w',
        back: 's',
        left: 'a',
        right: 'd',
        turnLeft: 'ArrowLeft',
        turnRight: 'ArrowRight',
        lookUp: 'ArrowUp',
        lookDown: 'ArrowDown',
        fire: 'f',
        jump: ' ',
        sprint: 'Shift',
        reload: 'r',
        interact: 'e',
        weapon1: '1',
        weapon2: '2',
        weapon3: '3',
        cycle: 'q',
        map: 'm',
      },
      create(options) {
        release();
        pendingEvents = [];
        state = createGame(options.seed, options);
      },
      presentation(surface) {
        presentation = createProofreaderPresentation(surface, () => state);
        return presentation;
      },
      status: () => state.status,
      start() {
        if (!contextLost) start(state);
      },
      pause: () => pause(state),
      release,
      retry: () => retryCheckpoint(state),
      input(action, down) {
        if (action.startsWith('weapon') && down) {
          switchWeapon(state, WEAPON_IDS[Number(action.at(-1)) - 1]);
          return;
        }
        if (action === 'cycle' && down) {
          cycleWeapon();
          return;
        }
        if (action === 'map' && down) {
          toggleMap();
          return;
        }
        if (action === 'fire' && runtime.settings.toggle) {
          if (down) {
            if (held.has(action)) held.delete(action);
            else held.add(action);
          }
        } else if (down) press(action);
        else held.delete(action);
        keyboard();
      },
      settings(settings) {
        setAimAssist(state, settings.assist);
      },
      step(dt) {
        advance(dt);
        if (pendingEvents.length > 128) pendingEvents.splice(0, pendingEvents.length - 128);
      },
      events: () => pendingEvents.splice(0),
      result: () => proofResult(state),
      hud() {
        const p = state.player,
          w = WEAPONS[p.weapon],
          target = objectiveTarget(state);
        root.dataset.proofTool = p.weapon;
        root.dataset.proofHitting = String(state.hitFor > 0);
        root.dataset.proofKilling = String(state.killFor > 0);
        root.dataset.proofHurting = String(state.damageFor > 0);
        root.dataset.proofLow = String(p.health <= 30);
        root.dataset.proofReloading = String(p.reloading > 0);
        for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.proofWeapon === p.weapon));
        // The prompt is the button: nothing to press, nothing to see.
        use.hidden = !state.context || state.status !== 'playing';
        root.style.setProperty('--proof-health', String(Math.max(0, p.health / 100)));
        root.style.setProperty('--proof-reloading', String(p.reloading > 0 ? 1 - p.reloading / w.reload : 0));
        root.style.setProperty('--proof-hurt-from', `${normalizeAngle(state.lastDamageYaw - p.yaw)}rad`);
        const job = state.level.objectives.find((o) => o.id === state.mission.working);
        root.style.setProperty('--proof-work', String(job?.seconds ? state.mission.work / job.seconds : 0));
        root.dataset.proofHolding = !job ? 'none' : holding(state) ? 'yes' : 'no';
        const far = distance(p.position, target.position),
          up = target.position.y - p.position.y,
          tall = canvas.clientHeight < 460 || canvas.clientWidth < 560;
        const at = presentation && waypoint(
          presentation.project({ ...target.position, y: target.position.y + 2.7 }),
          tall ? { left: 0.09, right: 0.91, top: 0.27, bottom: 0.6 } : { left: 0.05, right: 0.95, top: 0.17, bottom: 0.78 }
        );
        goal.hidden = !at || state.status !== 'playing' || far < 3;
        if (at) {
          goal.style.left = `${at.x * 100}%`;
          goal.style.top = `${at.y * 100}%`;
          goal.style.setProperty('--proof-turn', `${at.angle}rad`);
          goal.dataset.edge = String(at.edge);
        }
        const guardian = state.enemies.find((e) => e.kind === 'guardian' && e.alive);
        boss.hidden = !guardian;
        if (guardian) {
          const meter = boss.querySelector('progress')!;
          meter.max = guardian.maxHp;
          meter.value = guardian.hp;
          const open = state.mission.objectives.includes(guardian.phase + 1);
          boss.dataset.open = String(open);
          setLabel(boss.querySelector('span'), `Guardian · ${open ? 'open, fire now' : `shield ${guardian.phase + 1} of 3 is up`}`);
        }
        if (state.notice !== noticed) {
          noticed = state.notice;
          noticedAt = state.time;
        }
        toast.dataset.old = String(state.status === 'playing' && state.time - noticedAt > 5);
        if (presentation) drawMap(state, presentation.look(), mapButton.getAttribute('aria-expanded') === 'true');
        return {
          health: String(Math.ceil(p.health)),
          ammo: String(p.magazines[p.weapon]),
          reserve: `/ ${p.reserves[p.weapon]}`,
          wave: String(state.wave),
          score: String(Math.floor(state.score)),
          'weapon-name': p.reloading > 0 ? 'Reloading' : w.name,
          objective: target.label,
          distance: `${Math.round(far)} m${up > 2 ? ' up' : up < -2 ? ' down' : ''}`,
          use: state.context,
          notice: state.notice,
        };
      },
    });
  } catch (error) {
    presentation?.dispose();
    root.dataset.proofUnavailable = 'true';
    setLabel(root.querySelector('[data-arcade-overlay-title]'), '3D graphics unavailable');
    setLabel(
      root.querySelector('[data-arcade-overlay-detail]'),
      'Proofreader requires WebGL2. Try enabling hardware acceleration or using a recent browser. Instructions remain available below.'
    );
    setLabel(primary, 'Retry graphics');
    primary.addEventListener('click', () => location.reload(), { once: true });
    console.warn('Proofreader WebGL initialization failed', error);
    return {
      destroy() {
        delete canvas.dataset.proofReady;
      },
    };
  }
  const engage = () => !contextLost && runtime.engage();
  function actionSound() {
    for (const e of state.events) runtime.sound(e);
    state.events = [];
    runtime.notify();
  }
  function shoot() {
    const fired = fire(state);
    actionSound();
    return fired;
  }
  function cycleWeapon(by = 1) {
    switchWeapon(state, WEAPON_IDS[(WEAPON_IDS.indexOf(state.player.weapon) + by) % 3]);
    runtime.notify();
  }
  function toggleMap() {
    mapButton.setAttribute('aria-expanded', String(mapButton.getAttribute('aria-expanded') !== 'true'));
    runtime.notify();
  }
  /** The mouse belongs to the game while you play, unless you turned that off or the browser refuses. */
  function capture() {
    if (locked || !runtime.settings.capture || state.status !== 'playing') return;
    try {
      void canvas!.requestPointerLock()?.catch(() => {});
    } catch {}
  }
  function look(dx: number, dy: number, factor = 0.003) {
    turnBy(
      state,
      Math.max(-150, Math.min(150, dx)) * factor * runtime.settings.sensitivity,
      -Math.max(-150, Math.min(150, dy)) * factor * runtime.settings.sensitivity
    );
  }

  runtime.listen<PointerEvent>(canvas, 'pointerdown', (e) => {
    if (e.button > 0) return;
    const resting = state.status !== 'playing';
    if (!engage()) return;
    canvas.focus({ preventScroll: true });
    if (e.pointerType === 'mouse') {
      capture();
      // The click that wakes the game is not a shot.
      if (resting) return;
    }
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
    if (e.pointerType === 'mouse') {
      mouse = { x: e.clientX, y: e.clientY };
      mouseFire = runtime.settings.toggle ? !mouseFire : true;
      syncFire();
      if (input.fire) shoot();
      return;
    }
    const rect = canvas.getBoundingClientRect(),
      side = e.clientX - rect.left < rect.width * 0.45 ? 'move' : 'look';
    if ([...pointers.values()].some((p) => p.side === side)) return;
    pointers.set(e.pointerId, {
      side,
      x: e.clientX,
      y: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
    });
    if (side === 'move' && stick) {
      stick.hidden = false;
      stick.style.left = `${e.clientX - rect.left}px`;
      stick.style.top = `${e.clientY - rect.top}px`;
    }
  });
  runtime.listen<PointerEvent>(canvas, 'pointermove', (e) => {
    if (state.status !== 'playing') return;
    if (e.pointerType === 'mouse') {
      if (locked) return;
      // Without the lock, moving over the picture aims, pressed or not.
      if (mouse) look(e.clientX - mouse.x, e.clientY - mouse.y);
      mouse = { x: e.clientX, y: e.clientY };
      runtime.notify();
      return;
    }
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (p.side === 'look') {
      look(e.clientX - p.lastX, e.clientY - p.lastY, 0.004);
      p.lastX = e.clientX;
      p.lastY = e.clientY;
    } else {
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y,
        active = Math.hypot(dx, dy) >= runtime.settings.deadZone;
      move = {
        x: active ? Math.max(-1, Math.min(1, dx / 52)) : 0,
        y: active ? Math.max(-1, Math.min(1, -dy / 52)) : 0,
      };
      keyboard();
      const thumb = stick?.firstElementChild as HTMLElement | null;
      if (thumb)
        thumb.style.translate = `${Math.max(-23, Math.min(23, dx / 2))}px ${Math.max(-23, Math.min(23, dy / 2))}px`;
    }
    runtime.notify();
  });
  const pointerEnd = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') {
      if (!runtime.settings.toggle || e.type === 'pointercancel') mouseFire = false;
      syncFire();
    }
    if (pointers.get(e.pointerId)?.side === 'move') {
      move = { x: 0, y: 0 };
      if (stick) stick.hidden = true;
      keyboard();
    }
    pointers.delete(e.pointerId);
    runtime.notify();
  };
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    runtime.listen<PointerEvent>(canvas, name, pointerEnd);
  runtime.listen(canvas, 'pointerleave', () => {
    mouse = null;
  });
  runtime.listen<PointerEvent>(window, 'pointerup', (e) => {
    if (e.pointerType === 'mouse' && !runtime.settings.toggle) {
      mouseFire = false;
      syncFire();
    }
  });
  runtime.listen<MouseEvent>(document, 'mousemove', (e) => {
    if (locked && state.status === 'playing') {
      look(e.movementX, e.movementY, 0.0025);
      runtime.notify();
    }
  });
  // Start, Resume and Next stage take the mouse too, when a mouse pressed them.
  let pressedWith = '';
  runtime.listen<PointerEvent>(root, 'pointerdown', (e) => {
    pressedWith = e.pointerType;
  });
  runtime.listen<MouseEvent>(root.querySelector('[data-arcade-overlay]')!, 'click', (e) => {
    if (e.detail > 0 && pressedWith === 'mouse') capture();
  });
  let turned = 0;
  runtime.listen<WheelEvent>(
    canvas,
    'wheel',
    (e) => {
      if (!locked) return;
      e.preventDefault();
      if (Math.abs(e.deltaY) < 4 || e.timeStamp - turned < 180) return;
      turned = e.timeStamp;
      cycleWeapon(e.deltaY > 0 ? 1 : 2);
    },
    { passive: false }
  );
  runtime.listen(document, 'pointerlockchange', () => {
    const before = locked;
    locked = document.pointerLockElement === canvas;
    mouse = null;
    if (before && !locked) runtime.pause();
  });
  runtime.listen<CustomEvent<{ lost: boolean }>>(canvas, 'proof:context', (e) => {
    contextLost = e.detail.lost;
    runtime.pause();
    primary.disabled = contextLost;
    setLabel(
      root.querySelector('[data-arcade-overlay-detail]'),
      contextLost ? 'The picture was interrupted. Waiting for the browser to bring it back.' : 'The picture is back. Resume when you are ready.'
    );
    if (!contextLost) runtime.notify();
  });
  function holdButton(selector: string, action: 'fire' | 'jump') {
    const button = root?.querySelector<HTMLButtonElement>(selector);
    if (!button) return;
    let lastPointer = -Infinity,
      keyboardHeld = false;
    let activePointer: number | null = null,
      aimPoint: { x: number; y: number } | null = null;
    function set(down: boolean) {
      if (action === 'fire') {
        buttonFire = down;
        syncFire();
      } else {
        if (down) press(action);
        else held.delete(action);
        keyboard();
      }
      button?.setAttribute('aria-pressed', String(down));
    }
    runtime.listen<PointerEvent>(button, 'pointerdown', (e) => {
      e.preventDefault();
      lastPointer = performance.now();
      if (!engage()) return;
      activePointer = e.pointerId;
      aimPoint = { x: e.clientX, y: e.clientY };
      try {
        button.setPointerCapture(e.pointerId);
      } catch {}
      set(action === 'fire' && runtime.settings.toggle ? !buttonFire : true);
      if (action === 'fire' && input.fire) shoot();
    });
    runtime.listen<PointerEvent>(button, 'pointermove', (e) => {
      if (
        action === 'fire' &&
        e.pointerType !== 'mouse' &&
        e.pointerId === activePointer &&
        aimPoint &&
        state.status === 'playing'
      ) {
        look(e.clientX - aimPoint.x, e.clientY - aimPoint.y, 0.004);
        aimPoint = { x: e.clientX, y: e.clientY };
        runtime.notify();
      }
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
      runtime.listen<PointerEvent>(button, name, (e) => {
        if (activePointer !== e.pointerId) return;
        activePointer = null;
        aimPoint = null;
        lastPointer = performance.now();
        if (action !== 'fire' || !runtime.settings.toggle || name !== 'pointerup') set(false);
      });
    runtime.listen<KeyboardEvent>(button, 'keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (e.repeat || !engage()) return;
        keyboardHeld = true;
        set(true);
      }
    });
    runtime.listen<KeyboardEvent>(window, 'keyup', (e) => {
      if (keyboardHeld && (e.key === ' ' || e.key === 'Enter')) {
        keyboardHeld = false;
        set(false);
      }
    });
    runtime.listen<MouseEvent>(button, 'click', (e) => {
      if (performance.now() - lastPointer < 700 || (e.detail === 0 && keyboardHeld)) return;
      if (!engage()) return;
      if (action === 'fire') {
        if (runtime.settings.toggle) set(!buttonFire);
        else shoot();
      } else {
        set(true);
        set(false);
      }
      runtime.notify();
    });
  }
  holdButton('[data-proof-fire]', 'fire');
  holdButton('[data-proof-jump]', 'jump');
  runtime.listen(part('reload')!, 'click', () => {
    if (!engage()) return;
    reload(state);
    actionSound();
  });
  runtime.listen(use, 'click', () => {
    if (!engage()) return;
    interact(state);
    actionSound();
  });
  runtime.listen(part('cycle')!, 'click', () => {
    if (engage()) cycleWeapon();
  });
  runtime.listen(mapButton, 'click', toggleMap);
  for (const button of chips)
    runtime.listen(button, 'click', () => {
      if (!engage()) return;
      switchWeapon(state, button.dataset.proofWeapon as WeaponId);
      actionSound();
    });
  // A button in the picture hands the keyboard back, or the next W goes nowhere. Someone
  // working through the buttons with Tab stays put, unless the button has just gone away.
  for (const button of [use, mapButton, part('reload')!, part('cycle')!, ...chips])
    runtime.listen<MouseEvent>(button, 'click', (e) => {
      if (e.detail > 0 || button.hidden) canvas.focus({ preventScroll: true });
    });

  window.__proofreaderInstances = (window.__proofreaderInstances ?? 0) + 1;
  window.__proofreader = {
    state: () => state,
    start: runtime.begin,
    restart: runtime.restart,
    tick(frames = 1) {
      for (let i = 0; i < Math.max(1, Math.min(36000, frames)); i++) {
        advance(1 / 120);
      }
      pendingEvents = pendingEvents.slice(-128);
      runtime.notify();
    },
    setInput: (partial) => Object.assign(input, partial),
    turn(yaw, pitch = 0) {
      turnBy(state, yaw, pitch);
    },
    fire: shoot,
    weapon(id) {
      switchWeapon(state, id);
      runtime.notify();
    },
    interact() {
      const changed = interact(state);
      actionSound();
      return changed;
    },
    route: (to) => pathTo(state, to),
    floor: (at) => floorAt(state, at),
    beam: () => sweepBeam(state),
    visible: (a, b) => hasLineOfSight(state, a, b),
    target: () => objectiveTarget(state),
    pause: runtime.pause,
    resume: runtime.begin,
    endRun() {
      state.player.health = 0;
      state.status = 'over';
      runtime.notify();
    },
    share: runtime.share,
    isRunning: runtime.running,
    graphics: () => presentation!.stats(),
  };
  return {
    destroy() {
      runtime.destroy();
      delete canvas.dataset.proofReady;
      window.__proofreaderInstances = Math.max(0, (window.__proofreaderInstances ?? 1) - 1);
      if (!window.__proofreaderInstances) delete window.__proofreader;
    },
  };
}
