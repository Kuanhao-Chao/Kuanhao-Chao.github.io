# Genome Jumper

An endless climb in which each chapter changes how you have to move.

## The climb

- **Four chapters of 600 m, then again, harder.** Each has its own scenery, footing, hazard and goal.

| chapter | footing | hazard | goal |
| --- | --- | --- | --- |
| Initiation | false starts hold for one bounce | none | collect bases |
| Elongation | rungs that slide along a rail | lesions, sitting still | clear lesions |
| Chromatin traffic | round beads that throw you aside | replication forks crossing on a line | bounce on beads |
| Beyond the runway | bubbles that open and close | torpedoes from below | dodge torpedoes |

- **Nothing arrives unannounced.** A hazard above the picture shows as a marker at the top edge, a fork
  draws the line it keeps to, and a torpedo lights its column 1.15 s before it comes up it.
- **Landing on top of a lesion or a fork clears it.** Before December 2026 it ended the run.
- **Twelve bases make a cap**, which mends the next mistake, a fall included.
- **The climb belongs to the seed, not to the player.** It used to be built from the live difficulty, so the
  same number gave two players two climbs.
- **Every rung is reachable** from the ones below it, and no rung sits straight above the last two, so
  standing still gets nowhere.

`genomeJumper.test.ts` holds all of this, with scripted climbers of four skills over 100 climbs: the careful
one must see every chapter on most of them, one who never steers must stay near the ground, and no single
cause may end more than 70% of the runs. The old climb ended on an enemy 98 times in 100.

## Controls

Hold left or right; the bounce is automatic and the two edges are joined. By touch or mouse the climber goes
to where the finger is, and a second finger anywhere fires, as do Space, F and the Fire button.

## Drawing

The same paper look as Dino Run, from the same kit (`src/scripts/paperArt.ts`): one hue per chapter, mixed
over the page's own background, and strong colors only for what can end a run. The climber has two lobes
with a groove between them, as a polymerase does, and trails the last eight bases it really collected. The
ways to stand are told apart by outline and not only by color. The logo uses the climber's own outline. With
reduced motion the scenery, sparks and warnings keep still.

## Files

| part | file |
| --- | --- |
| rules | `src/lib/genomeJumper.ts`, `genomeJumper.test.ts` |
| drawing | `src/scripts/genomeJumperArt.ts` |
| input, loop, storage | `src/scripts/genomeJumper.ts` |
| page | `src/pages/games/genome-jumper.astro` |

## Saved in the browser

`khc-genome-jumper-best-v3` is the best on this climb. The bests before it (`-v2` and the first key) stay and
are shown as the earlier game's. `khc-genome-jumper-met` lists what the player has already been told about.
A challenge link carries `v=3`; one without it opens with a note that the climb has changed.

## Biology

The jumping, firing and repairing are a game. What the chapters are named after is real, checked against:

- False starts: Holstege, Fiedler and Timmers 1997, *EMBO Journal* 16:7468, on the switch from abortive to
  productive RNA synthesis.
- P-TEFb: Marshall and Price 1995, *Journal of Biological Chemistry* 270:12335, and later reviews of pause
  release.
- The cap: Rasmussen and Lis 1993, *PNAS* 90:7923. On three fruit fly
  genes, most capping happened while the RNA was 20 to 30 bases long.
- Lesions: Brueckner et al. 2007, *Science* 315:859, polymerase II stalled at a UV lesion.
- Forks: Hamperl et al. 2017, *Cell* 170:774, on conflicts between transcription and replication.
- AAUAAA: Proudfoot and Brownlee 1976, *Nature* 263:211.
- The torpedo: West, Gromak and Proudfoot 2004, *Nature* 432:522, Xrn2 in human cells.

The page says what is made up: a cap does not mend damage, and the torpedo is how transcription ends
properly, not a failure. The bases collected are the ones touched, never called a transcript.
