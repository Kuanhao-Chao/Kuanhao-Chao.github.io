# Jetpack Joyride

Rules in `src/lib/jetpackJoyride.ts`, controls in `src/scripts/jetpackJoyride.ts`, drawing in
`src/scripts/jetpackJoyrideArt.ts`.

## Ways to play

One button: hold to rise, let go to fall. "Tap to switch" turns that into one press up and one press down, for
anyone who cannot hold.

- **Six flights** through a cell, each with its own place and one new danger: bars, sliding doors, beams,
  missiles, turning bars, and currents that push. A flight opens with its own danger and then mixes in the
  earlier ones.
- **Endless:** all six places in turn, faster as it goes.
- **Practice** draws one way through and goes on after a hit. It is never remembered.

Every run has three goals. The first hit takes the shield and the second ends the run.

## What the rules promise

Each line has a test in `src/lib/jetpackJoyride.test.ts`. The scripted player that several of them use is
`scripts/lib/jetpackPilot.mjs`.

- Every stretch can be flown from its beginning at any height, rising, level or falling. `passable` proves it
  with the game's own physics before a stretch is used. Its pilot is a little wider than the player and slower
  to change its mind.
- A second search, which knows nothing about the first, finds a way through too. It found a stretch that ended
  beside the tip of a turning bar, so a stretch now ends only when everything in it is behind the flyer.
- Doing nothing loses, and so does holding the button down. Half of all patterns come upside down, so no height
  is the safe one.
- Everything that moves is a function of the distance flown, so the same number gives the same course.

Two more hold by the way a course is built. A gold base sits off the easy way, and is placed only where the
pilot has flown out and taken it. A beam or a missile always has its warning first.

## Adding a pattern

Write it one way up in `PATTERNS`: its dangers, and at least one way through. Add its name to `NEW` under the
flight that teaches it. A pattern that cannot be proved is not drawn; the plainest one stands in, and
`state.plain` counts how often. It is zero in the 31 courses the tests build, and they fail if that changes.

## What is remembered

`khc-jetpack-joyride-best-v3` is the endless best and `khc-jetpack-joyride-progress` the goals met on each
flight. The rules changed in December 2026, so the two older bests (`khc-jetpack-joyride-best` and
`khc-arcade-jetpack-v2`) are kept and shown as "earlier version". Links carry `?flight=`, `?seed=` and `v=3`.

## Checks

`npm run audit:games` plays through the page (`scripts/lib/jetpackPage.mjs`): holding and letting go by key and
by finger, tap to switch, pausing, practice, a whole flight won and remembered, and an endless run.
`window.__jetpackJoyride` has the state, `load(flight, seed)`, `hold(on)`, and `tick(steps)` to skip the
waiting.
