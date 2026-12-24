# Five games refresh: design

Approved by the owner on 2026-12-23. Covers Dino Run, Genome Jumper, Proofreader (3D), Proofreader
Classic and BayRoute, plus the code they share with eight other games.

## Why

Playing the live games and running scripted players through their rules found sound engines with weak
starts, weak endings and little change during play:

- With nothing focused, Space scrolled the page instead of reaching the game (Dino Run in three
  browsers, Genome Jumper in Chromium). The code is shared by 13 games.
- One key or tap right after losing started a new run, so the score was missed.
- Restart kept the keyboard focus, so steering and ducking stopped working.
- No board was fully visible on arrival; three started below the first phone screen.
- Dino Run never needed ducking (a jump-only player survived 3 minutes on 200 of 200 seeds).
- Genome Jumper's chapters only changed a tint; 98 of 100 scripted runs ended on an enemy.
- Proofreader's six missions shared one building; Classic's six stages shared four maps.
- BayRoute printed the answer before the search and its legend disagreed with its map.

## The owner's decisions

1. **More to discover.** Short runs that keep changing: new places, new obstacles, small goals. Each
   game keeps its main idea.
2. **Flat but lively art.** Clean flat shapes, few colours, more character and motion, scenery that
   changes by place. Each game keeps its own look. Drafts are picked by eye on the real page.
3. **Classic becomes a better retro game**, clearly different from the 3D one.
4. **Publish each game when it is ready**, in this order: shared fixes, Dino Run, Genome Jumper,
   Proofreader 3D, Classic, BayRoute.

## Approaches considered

| Approach | Trade-off | Verdict |
| --- | --- | --- |
| One shared page frame and input rules, then each game on its own engine | Shared bugs are fixed once; the games keep their identity | Chosen |
| Patch each game separately | Smaller steps, but the same bug is fixed five times and comes back in the next game | Rejected |
| Rewrite all five on one engine | Uniform code, but it throws away tested rules and makes the games alike | Rejected |

## Shared rules (all games on `GameTools`)

- **Who gets a key.** With nothing focused and at least 60% of the board on screen, an unmodified game
  key goes to the board. Text fields, menus and every other page control keep theirs. If the game does
  not use the key, the page still does.
- **After a run ends.** Input is ignored for 600 ms. Then only Enter, Space or the Play again button
  starts another run. Movement keys, steering taps and clicks elsewhere never do.
- **Focus.** Start, Restart and Resume return the keyboard to the board.
- **Board first.** Title row, then the board in one frame with its score, Pause and Sound. Everything
  else goes below. Board and touch buttons fit without scrolling at 1440×900, 1280×720, 390×844 and
  390×664.
- **Cards.** Start, pause and result are real page text over the board, in the page's own colours.

## Per game

- **Dino Run:** five places along a gene (promoter, exon, intron, splice site, poly-A tail), each
  adding one obstacle; arches that must be ducked; three goals a run; hold to jump higher.
- **Genome Jumper:** the four chapters become places with their own platforms, hazards and scenery;
  threats are announced; one goal per chapter; finger-follow steering.
- **Proofreader 3D:** six different buildings with one mechanic each; enemies told apart by outline and
  movement; health and ammunition inside the picture. Three weapons, checkpoints and medals stay.
- **Proofreader Classic:** 320×240 pixels and simple rules stay; six different maps, textured walls,
  floors and ceilings, animated enemies that each need a different response.
- **BayRoute:** predict a route, watch the search, compare the cost, then read why. About 12 puzzles,
  each teaching one idea. Free exploration stays.

## Boundaries

- Addresses, names and list order stay. No accounts, leaderboards, music or new downloads.
- New rules use new score records; old bests stay saved and are shown as an earlier version. Unlocked
  missions stay unlocked.
- Named molecules stay accurate, and each page says what is a game metaphor. Variants are never called
  inherently harmful.
- Full keyboard play, 44 px touch targets, reduced motion, six themes, sound off by default.

## Left to the builder

Obstacle spacing, enemy numbers, exact goals, puzzle graphs, colours within the site's tokens, and file
layout, as long as the scripted players in the plan's verification section pass.
