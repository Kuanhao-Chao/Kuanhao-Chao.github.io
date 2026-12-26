# Snake

Rules in `src/lib/snake.ts`, controls in `src/scripts/snake.ts`, drawing in `src/scripts/snakeArt.ts`.
The picture is the owner's pick from three playable looks (December 2026): flat paper shapes in the page's own
colors, like Tetris and Jetpack Joyride.

## Ways to play

Turn with the arrow keys, WASD, a swipe, or the four arrows under the board on a touch screen. Two quick turns
are kept, so a fast corner is not lost.

- **Six gardens**, each with one new idea: an open bed, gates that take turns, open edges, one-way lanes,
  rolling logs, and cutters that shorten you. Each has three goals: quick bases in a row, gold chips, and a time.
- **Endless:** the open bed, faster with every base, down to a limit.
- **Motif Hunt:** eat bases in the order of a real DNA motif. A wrong base starts the motif again and costs
  nothing else.
- **Practice** stops at a wall instead of ending the run. It is never remembered.

Hitting something does not end the run at once. The snake waits one step, and only a second blocked step in a
row is the end.

## What the rules promise

Each line has a test in `src/lib/snake.test.ts`. The scripted player is `scripts/lib/snakePilot.mjs`.

- A base only appears where the snake can get in and out again, and never under a gate, a log's track, an arrow
  or a cutter.
- The gold chip walks about, never touches a base or the snake, and leaves after 48 steps. It is only called
  missed when there was one.
- One of the two gates in each wall is always open. A gate never closes on you or right in front of you, and a
  log waits rather than hit you.
- The scripted player wins at least 16 of 20 runs of every garden, and the time goal is 1.1 to 1.4 times its
  usual time.
- The same number gives the same run.

The scripted player is careful, not clever. On One Way and The Trimmer it sometimes circles for minutes beside a
base that is easy to reach. That is the player, not the garden: in all 11 such runs out of 160, a search
through the real rules ate the base within 34 steps.

## What is real

The motifs are real sequences, written 5′ to 3′, each with a fact on the page. The snake's body lists the bases
it ate, in order. Snakes, gardens and gold chips have nothing to do with how DNA is copied.

## What is remembered

`khc-snake-endless-v3` and `khc-snake-motif-v3` are the two bests, and `khc-snake-progress-v3` the goals met in
each garden. The rules changed in December 2026, so older bests (`khc-snake-best`, `khc-arcade-snake-v1` and
`-v2`) are read, shown as "earlier version", and never written. Links carry `?garden=`, `?seed=` and `v=3`.

## Checks

`npm run audit:games` plays through the page (`scripts/lib/snakePage.mjs`): keys, arrows, two swipes in one
touch, pausing, practice, a garden won and remembered, and a motif found. `window.__snake` has the state,
`load(garden, seed)`, `turn(way)`, and `tick(steps)` to skip the waiting.
