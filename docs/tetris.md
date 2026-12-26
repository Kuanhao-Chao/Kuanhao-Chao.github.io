# Tetris

Rules in `src/lib/tetris.ts`, controls in `src/scripts/tetris.ts`, drawing in `src/scripts/tetrisArt.ts`.

## Ways to play

- **Marathon:** 100 lines, faster after every ten. The end is a win, and you can go on from there.
- **40 lines:** a race at one speed. **Two minutes:** points against the clock.
- **Twelve puzzles:** a board, a few pieces and one thing to do. Nothing falls until you drop it, and Undo
  takes back a piece.

The runs have three goals each. Goals met in different runs add up, and all three bring three harder ones,
twice.

## What the rules promise

Each line has a test in `src/lib/tetris.test.ts`. The scripted player that several of them use is
`scripts/lib/tetrisAgent.mjs`.

- Nothing moves, falls, scores or counts time while the game is paused. It used to do all four.
- The key that starts or resumes the game is not also a move, and a key held down when the game pauses has to
  be pressed again.
- The pieces, their turns and the five nudges a turn may try are the usual ones (the Super Rotation System),
  and they come in shuffled bags of seven.
- A piece on the ground locks after half a second. Moving it restarts that wait, up to a limit, so spinning
  cannot hold off the end.
- Every puzzle has a solution, found by trying every place each piece can be steered to. The ones about
  sliding, holding or turning a piece under a ledge have none without that move.
- The marathon can be finished by someone who places about one piece a second. Doing nothing, or only
  dropping, loses it.
- The same start number gives the same pieces, whatever the frame rate.

## Drawing

`joins` in the game state remembers which blocks came from one piece, so a piece is drawn as one shape and a
cleared row really cuts it. Puzzle blocks are one mass. `cut` in a clear event is what the vanished rows held.
Neither affects play.

The board is on one canvas and Hold and Next each have their own, redrawn once a piece. Shared code that hands
keys to the board looks for `data-game-board`, because the board is not the first canvas on this page.

## What is remembered

`khc-tetris-best-v2` holds a best per way to play. The scoring changed in December 2026, so the older
`khc-tetris-best` is kept and shown as "earlier version". `khc-tetris-progress` holds the goals and the solved
puzzles. Links with `?seed=` still open the same pieces; `?mode=sprint` and `?mode=puzzle-3` pick the way to
play.

## Checks

`npm run audit:games` plays through the page (`scripts/lib/tetrisPage.mjs`): every key, button and gesture,
pausing, a loss, a puzzle with an undo, and a whole 40-line run. `window.__tetris` has the state, `load(way)`,
`press`, `release`, and `tick(ms)` to skip the waiting.
