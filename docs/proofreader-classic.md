# Proofreader Classic

`/games/proofreader-classic/` is a small pixel-art shooter seen from inside, drawn at 320×240. In December 2026 it
got new rules, new maps and a new picture. Until then it was the old Proofreader, brought back from `de01fa48`, the
last version before the 3D game. So do not call it a preserved original. The 3D game is separate: see
[proofreader-3d.md](proofreader-3d.md).

The picture is the owner's pick from three playable looks: flat paper colours that follow the page's theme. The logo is
the game's own Substitution, pixel for pixel.

## The game

One tool, two shots. **Fire** uses one charge and hits one enemy. **Pulse** uses three and goes through everything in
front of you. Each enemy has one good answer:

| Enemy | What it does | What to do |
| --- | --- | --- |
| Substitution, two halves that do not match | Walks up and bites | Shoot it first |
| Insertion, horned | Marks a lane on the floor for 0.7 s, then charges | Step aside. It stuns itself on the wall, and one shot is enough |
| Deletion, on three legs | Behind a shutter. Opens to fire, or when you are close | Shoot while it is open |
| Repeat, two joined copies | A shot splits it into two quick ones | Pulse it |
| Guardian | Three shells at first, then charges, then five shells and two small repeats | Fire while it is open after each attack |

| Mission | Its own idea |
| --- | --- |
| Replication Fork | Two arms, a console in each |
| Cover Circuit | Cracked walls that only a charging insertion can break |
| Gap Chamber | Gaps you can see and shoot across but not walk over. Each console brings out a bridge |
| Supply Run | Each packet opens the door marked with the base it pairs with |
| Signal Lock | No light until the consoles are on. A shot wakes whoever hears it |
| Fidelity Core | The guardian |

Endless is one hall with growing waves. Practice has no damage and unlimited charges, and keeps no records. On
Expert, enemies do half as much damage again, move a fifth faster and give a fifth less warning.

## Where things are

| File | What it holds |
| --- | --- |
| `src/lib/proofreaderClassicMaps.ts` | The six floor plans as text, one letter for each square, and `ARENA` for Endless |
| `src/lib/proofreaderClassic.ts` | The rules. `TUNING` has every number. No page, no picture |
| `src/lib/proofreaderClassicSprites.ts` | Enemies, things to pick up and the tool, drawn by code |
| `src/lib/proofreaderClassicView.ts` | Turns a game into 320×240 material numbers and light levels |
| `src/scripts/proofreaderClassicArt.ts` | Turns those numbers into colours |
| `src/scripts/proofreaderClassic.ts` | Keys, mouse, touch, and the shared shell (`ArcadeShell.astro`, `arcadeBrowser.ts`) |
| `scripts/lib/proofreaderClassicAgent.mjs` | A scripted player that only turns, walks and fires |

## Traps

- **A square is a wall, a gap or a floor for three different questions.** `solid` stops shots and looks; `walkable`
  stops feet. A gap is not walkable and not solid. An enemy that walks must use its own width (`fits`), or it catches
  on corners.
- **The way out needs every gate open, not only every console on.** In Supply Run the last door is still shut when
  the last packet is taken.
- **`state.events` is emptied by the page after every step.** Rules only add to it. A sound comes from
  the table `SOUNDS` in the controller, which maps an event to a name the shell already knows.
- **The next task is text on the page (`data-proofclassic-task`), not in the picture.** At 320 pixels a line of canvas text
  is under 12 px on a phone.
- **Nothing in a map test proves a mission can be finished.** `proofreaderClassicPlay.test.ts` plays all six at five
  speeds on Standard and at least one on Expert. It shows that they can be won. It does not show how hard they are for a
  person.

## Saves

Rules version 3: `khc-arcade-proofreader-classic-v3` and `khc-arcade-proofreader-classic-settings-v3`. On the first
visit `carrySaves` copies opened missions and settings from the version before. If there is none, it reads the save
from when both Proofreaders were one game (`khc-arcade-proofreader-v2`). Records start again, because the maps are different.
The best older score is shown as "Earlier version best". Old saves are only read, never changed.

## The biology

When a DNA polymerase adds a wrong base, its proofreading part (3′→5′ exonuclease) removes that base from the end of
the new strand, and copying goes on ([Scheuermann and Echols, 1984](https://pmc.ncbi.nlm.nih.gov/articles/PMC392229/)).
The page says what is true: this, A with T and C with G, and that extra or missing copies often come from repeats,
where the strand slips. It also says what is a game: errors have no legs, and not every change in DNA is harmful.

## Checks

```sh
npx vitest run src/lib/proofreaderClassic
npm run build:site
GAME_UI_AUDIT_OFFLINE=1 npm run audit:proofreader-classic
GAME_UI_AUDIT_OFFLINE=1 ARCADE_UI_GAMES=proofreader-classic npm run audit:arcade
GAME_UI_AUDIT_OFFLINE=1 GAME_CONTROLS_GAMES=proofreader-classic npm run audit:game-controls
```

`audit:arcade` plays all six missions in Chromium and WebKit; `ARCADE_UI_DIFFICULTY=expert` does the same on Expert.
