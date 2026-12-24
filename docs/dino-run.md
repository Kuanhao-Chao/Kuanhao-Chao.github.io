# Dino Run

A one-button-and-a-half runner. What keeps it interesting is that a run goes somewhere.

## The run

- **Five places, then again.** A gene is five stretches of 480 bp (4,800 track units): promoter, exon,
  intron, splice site, poly-A tail. Each opens with a clear stretch and then with the one thing it adds:
  low blocks, tall repeat stacks, arches, missing track. The last place mixes them. The next gene starts
  faster, and from then on anything can turn up anywhere.
- **Both moves matter.** An arch has no top, so it cannot be jumped; blocks, stacks and gaps cannot be
  ducked. `dino.test.ts` runs a jump-only and a duck-only player over 200 courses and both must lose on
  every one, while a player who uses both must clear all five places on every one. Before December 2026 a
  jump-only player survived three minutes on 200 of 200.
- **Spacing is a promise.** `pause` in `src/lib/dino.ts` is the time to come down from the last obstacle
  plus the time to see and answer the next one, at the speed the runner will have there.
- **Three goals a run**, harder once the player has been further. **Twelve bases** make a repair, and a
  repair mends the next mistake.
- **The course belongs to the seed, not to the screen.** Obstacles live in world coordinates, so a phone
  and a laptop run the same track.

## Controls

Jump acts on the press; letting go early makes a lower jump. Down on the ground ducks, and in the air it
drops fast and lands ducking. A jump pressed up to 120 ms before landing still counts. On a phone the
right half of the board jumps and the left half ducks, under the two buttons.

## Drawing

Flat paper shapes in one hue per place, mixed over the page's own background, so all six themes follow.
The owner picked this from three drafts in December 2026. What moves is what makes it lively: clouds and a
pair of flyers cross slowly, two rows of landmarks slide past at their own speeds, and small growth on the
verge moves with the track, which is how speed is felt. Anything that can end a run is in a strong color
(coral, amber, plum); nothing in the scenery is. The logo is drawn from the same outline as the runner.
With reduced motion the scenery stays put and only the track and what stands on it move.

## Files

| part | file |
| --- | --- |
| rules | `src/lib/dino.ts`, `dino.test.ts` |
| drawing | `src/scripts/dinoArt.ts` |
| input, loop, storage | `src/scripts/dino.ts` |
| page | `src/pages/games/dino-run.astro` |

Text on the canvas is only what belongs to the picture: the place's name, a first-time hint on each kind of
obstacle, and short notes. Cards, goals and scores are page text.

## Saved in the browser

`khc-dino-run-best-v2` is the best on this course. The best on the course before it stays under
`khc-dino-run-best` and is shown as the earlier one. `khc-dino-met` lists the obstacles already met, so
their hints are not repeated. A challenge link carries `v=2`; one without it opens with a note that the
course has changed.

## Biology

The obstacles are a game. The bases spell real signals, checked against:

- TATAAA: Yang et al. 2007, *Gene*. About 24% of human genes have a TATA-like element and about a tenth of
  those have the canonical box, so the page says "some promoters".
- GTAAGT and TTTCAG: Mount 1982, *Nucleic Acids Research* 10:459, donor consensus `AG/GTRAGT` and acceptor
  `(Y)nNYAG/G`.
- AATAAA: Proudfoot and Brownlee 1976, *Nature* 263:211, about 20 bases before the poly(A).

The tail itself is added to the RNA and is not written in the gene, and most variants do no harm. The page
says both.
