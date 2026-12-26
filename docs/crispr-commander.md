# CRISPR Commander

A cutting game about how a bacterium tells phage DNA from its own. Rules in `src/lib/crisprCommander.ts`,
controls in `src/scripts/crisprCommander.ts`, drawing in `src/scripts/crisprCommanderArt.ts`.

## What the rules promise

- Every mission can be won, and using only one enzyme loses every mission that mixes them
  (`src/lib/crisprCommander.test.ts`).
- With no PAM nothing is cut, and that enzyme is busy for a second. Cutting at everything costs more than
  reading.
- The cell's own strands have no PAM. They cannot be cut and do no harm.
- The same start number always sends the same strands.

## What is real

- Cas9 reads NGG on the right of its target and Cas12a reads TTTV on the left, on the strand written 5′ to 3′.
- Bacteria keep copies of phage DNA. The repeats beside those copies have no PAM, so the cell does not cut
  itself ([PMC4385744](https://pmc.ncbi.nlm.nih.gov/articles/PMC4385744)).
- Phages escape by changing a letter of the PAM or the target
  ([PMC2238228](https://pmc.ncbi.nlm.nih.gov/articles/PMC2238228)).
- T4 rejoins broken DNA ([Wu et al. 2021](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8262927/)).
- AcrIIA4 stops this Cas9 ([PMC5507636](https://pmc.ncbi.nlm.nih.gov/articles/PMC5507636/)) and AcrVA1 stops this
  Cas12a ([Knott et al. 2019](https://www.nature.com/articles/s41594-019-0208-z)).

## What is made up, and the page says so

A matching guide is always ready, although a PAM alone is not enough for a real cut. Cells do not hold both of
these enzymes side by side, DNA does not sink towards a line, one phage does not carry both blockers, and the four
powers are inventions of the game.
