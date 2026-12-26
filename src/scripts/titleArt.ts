/** Finds the free space beside a page's title and draws the section's art in it, once. */
import { palette } from '../lib/dust';
import { buildArt, drawingFor, grainAt, SETTLED, type Art } from '../lib/titleArt';
import { onVisible } from './motion';

interface Room {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Kept between the art and any words. */
const CLEAR = 26;
/** Articles have art from this width on. */
const WIDE = 1180;

const inner = (el: Element) => {
  const [box, style] = [el.getBoundingClientRect(), getComputedStyle(el)];
  return box.right - parseFloat(style.paddingRight);
};
/** The boxes of the words and pictures in a block, down to a height on the screen. */
function words(block: Element, bottom: number): DOMRect[] {
  const boxes: DOMRect[] = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const range = document.createRange();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    // The gene ruler under the title is not part of its words.
    if ((node instanceof Element ? node : node.parentElement)?.closest('.page-axis')) continue;
    if (node instanceof Element) {
      const box = node.matches('img, svg, canvas, video, button, input, select, .btn') && node.getBoundingClientRect();
      if (box && box.width && box.top < bottom) boxes.push(box);
      continue;
    }
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    // The page reads downwards, so the first words far below end the search.
    if (range.getBoundingClientRect().top > bottom + 400) break;
    for (const box of range.getClientRects()) if (box.width > 1 && box.top < bottom) boxes.push(box);
  }
  return boxes;
}
/** Whether something outside the title's block, such as a table of contents, already stands there. */
function taken({ x, y, w, h }: Room, block: Element): boolean {
  for (let i = 0; i <= 6; i++)
    for (let j = 0; j <= 4; j++)
      for (const el of document.elementsFromPoint(x + (w * i) / 6, y + (h * j) / 4))
        if (el !== block && !el.contains(block) && !block.contains(el) && !el.closest('header.site-header, astro-dev-toolbar')) return true;
  return false;
}

/** Where the art goes, in page coordinates, or null where there is too little room. */
export function findRoom(): Room | null {
  const title = document.querySelector('main h1');
  if (!title || title.closest('.visually-hidden')) return null;
  const range = document.createRange();
  range.selectNodeContents(title);
  const name = range.getBoundingClientRect();
  if (!name.width) return null;
  const width = document.documentElement.clientWidth;
  const head = title.closest('.page-head');
  const block = head?.firstElementChild ?? title.closest('.container, article') ?? title.parentElement!;
  const edge = inner(block);
  let room: Room | null = null;
  if (head) {
    const axis = head.querySelector('.page-axis')?.getBoundingClientRect().top ?? name.bottom + 120;
    const text = words(block, axis);
    const left = Math.max(...text.map((box) => box.right)) + CLEAR;
    const [top, bottom] = [Math.max(head.getBoundingClientRect().top + 12, name.top - 34), axis - 14];
    const w = Math.min(310, edge - left);
    const h = Math.min(168, 0.6 * w, bottom - top);
    if (w >= 170 && h >= 84) room = { x: edge - w, y: clampTo((name.top + Math.max(...text.map((b) => b.bottom))) / 2 - h / 2, top, bottom - h), w, h };
    else {
      // One row, beside the title alone.
      const row = Math.min(60, name.height + 4);
      const free = Math.min(260, edge - name.right - 18);
      const under = Math.min(...text.map((box) => box.top).filter((y) => y > name.top + name.height / 2));
      if (free >= 84 && name.height < 80) room = { x: edge - free, y: Math.min(name.top + name.height / 2 - row / 2, under - 10 - row), w: free, h: row };
    }
  } else {
    // An article: right of its words, where the screen is wide enough. In a wide column that is still
    // inside it, and otherwise in the page's margin.
    const text = Math.max(...words(block, name.top + 170).filter((box) => box.bottom > name.top - 8).map((box) => box.right));
    const inside = edge - text - CLEAR >= 170;
    const free = inside ? edge - text - CLEAR : width - Math.max(edge, text) - 2 * CLEAR;
    const w = Math.min(270, free);
    if (width >= WIDE && w >= 170) room = { x: inside ? edge - w : Math.max(edge, text) + CLEAR + (free - w) / 2, y: name.top, w, h: 0.6 * w };
  }
  if (!room || taken(room, block)) return null;
  return { x: Math.round(room.x + scrollX), y: Math.round(room.y + scrollY), w: Math.round(room.w), h: Math.round(room.h) };
}
const clampTo = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

export function mountTitleArt(canvas: HTMLCanvasElement): void {
  const name = drawingFor(location.pathname);
  const context = name && canvas.getContext('2d');
  if (!name || !context) return;
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const over = new AbortController();
  const { signal } = over;
  let room: Room | null = null;
  let made: Art | null = null;
  let seconds = 0;
  let frame = 0;
  let last = 0;
  let seen = false;

  const still = () => calm.matches || root.dataset.backgroundMotion === 'paused';
  const shown = () => root.dataset.backgroundScene === 'diffusion' && !canvas.hidden;

  function paint() {
    if (!room || !made || !context) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const [w, h] = [Math.round(room.w * dpr), Math.round(room.h * dpr)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, room.w, room.h);
    const { colours, scale } = palette();
    for (let shade = 0; shade < 4; shade++) {
      const [r, g, b, a] = colours.subarray(shade * 4, shade * 4 + 4);
      context.fillStyle = `rgb(${r * 255} ${g * 255} ${b * 255})`;
      for (let i = 0; i < made.count; i++) {
        if (made.shades[i] !== shade) continue;
        const p = grainAt(made, i, seconds);
        if (p.alpha < 0.02) continue;
        const size = 0.84 * scale * p.size;
        context.globalAlpha = Math.min(1, a * 1.15 * p.alpha);
        context.fillRect(p.x - size / 2, p.y - size / 2, size, size);
      }
    }
    canvas.dataset.seconds = seconds.toFixed(2);
    canvas.dataset.state = seconds >= SETTLED ? 'done' : 'drawing';
  }
  function tick(now: number) {
    frame = 0;
    // A slow phone still ends on time, and a tab that was hidden goes on from where it stopped.
    seconds = Math.min(SETTLED, seconds + Math.min(0.25, (now - last) / 1000));
    last = now;
    paint();
    if (seconds < SETTLED) frame = requestAnimationFrame(tick);
  }
  function play() {
    if (!seen || !room || !shown()) return;
    if (still()) {
      cancelAnimationFrame(frame);
      frame = 0;
      seconds = SETTLED;
      paint();
    } else if (seconds >= SETTLED) paint();
    else if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  function place() {
    const next = findRoom();
    const same = next && room && next.w === room.w && next.h === room.h;
    room = next;
    canvas.hidden = !next;
    canvas.dataset.drawing = next ? name! : '';
    if (!next) return;
    // Held from the right, so a screen that turns or narrows is never wider than its page.
    const right = document.documentElement.clientWidth - next.x - next.w;
    Object.assign(canvas.style, { right: `${right}px`, top: `${next.y}px`, width: `${next.w}px`, height: `${next.h}px` });
    if (!same) made = buildArt(name!, next.w, next.h);
    play();
  }

  // One frame later: WebKit wraps the text again just after its fonts arrive.
  document.fonts.ready.then(() => requestAnimationFrame(() => {
    if (signal.aborted) return;
    place();
    const stop = onVisible(canvas.hidden ? document.querySelector('main h1')! : canvas, () => {
      seen = true;
      play();
    });
    let waiting = 0;
    let width = root.clientWidth;
    const size = new ResizeObserver(() => {
      // Out of the way until its new place is known.
      if (width !== root.clientWidth) canvas.hidden = true;
      width = root.clientWidth;
      clearTimeout(waiting);
      waiting = window.setTimeout(place, 120);
    });
    size.observe(document.querySelector('main h1')!.parentElement!);
    size.observe(root);
    signal.addEventListener('abort', () => {
      stop();
      size.disconnect();
      clearTimeout(waiting);
      cancelAnimationFrame(frame);
    });
  }));
  for (const event of ['khc:background-change', 'khc:theme-change', 'khc:crt-change']) document.addEventListener(event, () => (room ? play() : place()), { signal });
  calm.addEventListener('change', play, { signal });
  document.addEventListener('astro:before-swap', () => over.abort(), { once: true, signal });
}
