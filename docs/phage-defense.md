# Phage Defense

A tower defense game about one question: what is this phage made of? Rules in `src/lib/phageDefense.ts`,
controls in `src/scripts/phageDefense.ts`, drawing in `src/scripts/phageDefenseArt.ts`.

## What the rules promise

Each line has a test in `src/lib/phageDefense.test.ts`. The scripted player that several of them use is
`scripts/lib/phageDefenseAgent.mjs`.

- No single kind of defense wins the full outbreak, with or without a ligase. At least three different
  mixes do.
- Each of the first five missions is won with the defenses it offers, and lost without the one it introduces.
- Phages that were spaced out before a Hold are still spaced out after it. The wave clock stops too; when it
  did not, everything that should have arrived during the freeze arrived together at the end.
- The cell mends only while a wave is on, so waiting between waves is worth nothing.
- Two ligases beside one defense do not add up.
- A defense recycled before the next wave gives everything back. After that it gives 70%.
- There is no chance in the rules: the same moves always end the same way.

## Which defense works on which phage

| Phage | Made of | What works, and why |
| --- | --- | --- |
| λ | DNA, 48,502 letters | EcoRI: its genome has five GAATTC sites. Cas9 works too. |
| T7 | DNA, 39,937 letters | No GAATTC at all, so EcoRI has nothing to cut. Cas9 works. |
| MS2 | RNA | EcoRI and Cas9 cut DNA. Cas13a cuts RNA. |
| T4 | DNA with a sugar on every C | The sugar stops EcoRI. GmrSD cuts only sugared DNA. |
| φKZ | DNA inside a protein shell | The shell keeps Cas9 and EcoRI out. Its RNA has to leave, and Cas13a waits there. |

The GAATTC counts are my own, made on NCBI genomes: λ NC_001416 has 5, T7 NC_001604 has 0, T4 NC_000866 has
76 (written with its sugared C), φKZ NC_004629 has 92.

Sources: φKZ's shell and Cas13a, [Mendoza et al. 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC6949375).
Cas13a against MS2, [Abudayyeh et al. 2016](https://doi.org/10.1126/science.aaf5573). Cas13a also cuts the
host's RNA, [Meeske et al. 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6570424). GmrSD,
[Bair and Black 2007](https://pmc.ncbi.nlm.nih.gov/articles/PMC1855630). T4's sugar and EcoRI,
[PubMed 863878](https://pubmed.ncbi.nlm.nih.gov/863878/).

**Reports disagree about T4 and Cas9.** [Vlot et al. 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC5778469)
found much weaker cutting of sugared DNA, and
[Yaung et al. 2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC4041780) found no difference. In the game Cas9
works a little on T4, and the page says why.

## What is made up, and the page says so

Walking routes, health, energy and the three powers. A phage injects its genome; it does not walk to the
chromosome. One cell does not hold all these defenses. φKZ infects *Pseudomonas*, the others *E. coli*. Cas13a
can stop DNA phages in the laboratory, while here it only slows them. Some T4 carry a protein that blocks GmrSD.
Ligase joins DNA, but it does not speed up its neighbors.

## Checks

`npm run audit:games` builds, upgrades, aims and recycles with real clicks or taps, then wins the first mission
through the page's own buttons. `window.__phageDefense` has the state, `where(c, r)` for the middle of a square on
the screen, and `tick` to skip the waiting.

On a phone the map stands upright: `place(x, y, upright)` turns a square into a point, and nothing else knows
which way up the board is.
