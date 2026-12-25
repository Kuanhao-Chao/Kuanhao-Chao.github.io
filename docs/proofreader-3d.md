# Proofreader (3D)

A first-person shooter through six buildings. Each has its own floor plan and does one thing the others do
not. Rules version 4, December 2026. Until then all six missions shared one building and the scripted player
finished them in about five minutes.

## The six buildings

| mission | plan | its one trick |
| --- | --- | --- |
| Replication Fork | two arms, two floors | a console joins the pieces of the right arm; a running jump crosses before that |
| Cover Circuit | a ring, two floors | blocks of cover rise and sink in turn, and lift whoever stands on them |
| Gap Chamber | four floors round a reactor | launch pads instead of stairs; each console wakes the next pad |
| Supply Run | an archive, two floors | taking a packet slides the crates to other aisles |
| Signal Lock | a hill under open sky, three levels | a beam goes round the mast; standing stones stop it |
| Fidelity Core | a pit and its rim | three shields, each held up by its own console, and the guardian |

A console takes time. It works only while the player stays near, and it brings company, so each one is a place
to hold and not a button to touch.

`proofreaderLevels.ts` is data. The boxes in it are the walls you see and the walls you hit. Its tests check
that no two buildings share a plan, that each has something the others lack, that every console can be reached
in order, that nobody can be locked in, that nothing stands inside a wall, and that nothing blocks the opening
view.

## Enemies

Every attack is announced, and each kind asks for a different answer.

| enemy | warning | answer |
| --- | --- | --- |
| scout | a closing ring | keep moving |
| charger | its lane, fixed before it runs | step aside; a wall stuns it, and stunned it takes double damage |
| sentry | a ring where the shell will land | leave the ring; its front plate opens only when it fires, or go round it |
| flyer | a line that locks just before it fires | cover, or a sidestep |
| guardian | the warnings above, plus a wave along the floor from phase two and helpers in phase three | jump the wave, or be up on the rim |

## Weapons, checkpoints and medals

- **Three weapons from the start**: carbine (24 in the magazine, precise), scatter (6, close range) and pulse
  (3, bursts; cover blocks the burst). Consoles refill all three for free.
- **Flags are checkpoints.** They save the place and fill the health bar. Going on from a flag after a defeat
  opens the next mission but sets no record.
- **Three medals**: finish, hit with 70% of the shots, lose less than 50 health.
- **Practice** opens every mission, prevents damage, uses no ammunition and saves nothing.

## Controls

- **Mouse**: pressing Start or the picture with a mouse holds it (pointer lock), and Escape lets go and pauses.
  Settings has "Hold the mouse while playing". Without the hold, or where the browser refuses, moving the mouse
  over the picture aims. The click that wakes the game is not a shot.
- **Keys**: WASD, arrows to aim, F or click, Space, Shift, R, E, 1 to 3 or Q, M, P. All can be changed. A key
  pressed and released between two steps of the rules still counts for one step (`tapped`); before that, a
  quick R did nothing on a slow frame.
- **Touch**: the left half moves, the right half aims, and Fire can be dragged to aim. Pushing the stick all
  the way sprints. The buttons show only for a coarse pointer or a narrow window.
- **A button in the picture hands the keyboard back** after a click. Someone who reached it with Tab stays on it.
- **Nothing covers the aiming cross.** On a phone the action prompt sits left of the cross, above the ammunition.
  While the large map is open, the goal, the message and the prompt step aside. The audit measures this at 320,
  360, 390 and 430 px with the longest texts.

## Drawing

Flat colors, a drawn edge on every block, no textures and no lights that shine. The look comes from the same kit
as Dino Run and Genome Jumper (`paperArt.ts`): one hue for each mission over the page's own background, so it
follows all six themes. Coral is only for what can hurt, amber for what helps.

- `proofreaderLook.ts` holds the colors. Its tests keep enemies at 3:1 or more on every surface and, on dark
  pages, keep walls apart from floors. A dark page is lifted a little first, or everything sinks into it.
- `proofreaderModels.ts` holds the shapes. Enemies differ by outline and not only by color.
- `proofreaderScene.ts` draws. The world is merged into a few meshes: 26 to 40 draw calls on entry, against a
  limit of 200.
- `proofreaderHud.ts` holds the goal marker and the map. The map shows the floor the player is on.

Things that went wrong once: the player could stand inside a console, so its marker filled the screen
(`STAND_OFF`); paper scraps drifted into the eye (skipped within 1.6 m); see-through signs wrote depth and cut
square holes in what stood behind them (`depthWrite: false`); and the ammunition readout shared its
`data-proof-reload` hook with the Reload button, so the button did nothing.

With reduced motion the scenery, scraps and weapon keep still. The rules do not change.

## Files

| part | file |
| --- | --- |
| rules | `src/lib/proofreader.ts` |
| buildings | `src/lib/proofreaderLevels.ts` |
| walls, floors, paths | `src/lib/proofreaderWorld.ts` |
| drawing | `src/scripts/proofreaderScene.ts`, `proofreaderModels.ts`, `proofreaderLook.ts`, `proofreaderHud.ts` |
| input and readouts | `src/scripts/proofreader.ts` |
| saves, settings, start and result cards | `src/scripts/arcadeBrowser.ts`, `src/lib/arcadeStorage.ts` |
| page | `src/pages/games/proofreader.astro`, `src/styles/proofreader.css` |

## Saved in the browser

`khc-arcade-proofreader-v4` and `khc-arcade-proofreader-settings-v4`. Versions 2 and 3 are read and never
written: missions already opened stay open, and the old best is shown as the earlier version's. Settings carry
over from version 3. A challenge link from an older version opens with a note that the missions have changed.

## Checks

- `scripts/lib/proofreaderAgent.mjs` plays with ordinary controls: no granted health, no removed enemies, no
  teleporting. The unit tests use it to finish all six missions on both difficulties.
- Measured in December 2026: Standard takes it about 620 seconds in total. On Expert it won missions 1 to 4 on
  every seed tried, mission 5 on 14 of 19 and mission 6 on 3 of 4. It aims better than a person and knows the
  way, so a first visit is longer.
- `npm run audit:proofreader` drives the page in Chromium and WebKit: aiming, two thumbs, reload, jump, weapons,
  the prompt, the map, readouts that overlap, a theme change, pause, a lost WebGL context, old saves and the page
  without WebGL2. It checks the mouse hold in the full Chromium build, because the headless shell refuses
  pointer lock and so does Playwright's WebKit. Safari itself was not checked for that.
- Frame rates from a headless browser say nothing about a real phone.

## Biology

The shooting, the machines and the buildings are a game. The page says so, and says that genetic variation is not
inherently harmful. The one real claim is about bacterial DNA polymerase III: its ε subunit removes a mispaired
last base (3′→5′), and α goes on copying. Source: the study linked from the page,
[PMC392229](https://pmc.ncbi.nlm.nih.gov/articles/PMC392229/).
