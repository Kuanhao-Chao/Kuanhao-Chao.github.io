# Switchable ambient backgrounds

## Visitor experience

October 2026 update: the default final form is now the published Rap1 sequence logo; the original attention arcs are the `motif` Easter-egg alternate. See [motif finale design, provenance, and verification](motif-finale-design.md). The seven internal chapter ids and all earlier forms remain unchanged. Homepage art windows are 176px high at widths up to 640px and `clamp(192px, 20vw, 250px)` above that; four nucleotide inks join the three core drawing inks. The lifecycle configuration adds finale selection and focused motif positions. Historical attention-specific descriptions below apply to the preserved alternate.

Open **Appearance** (the theme icon in the header), then **Background**:

- **Diffusion** is the default since December 2026. Fine dust beside the homepage portrait settles into a double helix, a chromosome, a cell, a neural network and a signal track, in a 45-second loop. It belongs to the opening screen and scrolls away with it. The other pages have one small drawing beside the title, in the same dust, that draws itself once and rests. See [Diffusion](#diffusion) and [The drawing beside each title](#the-drawing-beside-each-title).
- **Sequence → Function** was the default from October to December 2026. It follows DNA → RNA splicing → folded protein → cell → splice-aware expression → neural model → Rap1 DNA motif (or the remembered attention alternate). Homepage scrolling guides the seven-form story, with slow motion within settled forms; ordinary content pages show a quiet cell. Its explorer offers animated form buttons, a keyboard-operable scrubber, structure labels, pointer nudges, playback, single step, and reset. It was called Genome → Cell until October 2026; its stored scene id is still `morph`.
- **Cells** is the living-cell simulation and the homepage DNA ribbon, as before: select it and it stays selected.
- **Off** hides decorative backgrounds, including the hero ribbon. It is an accessibility control, not an animation.

Reading areas use a faint veil: homepage text and translucent cards transmit 18% of the artwork; ordinary-page prose transmits 10%. These are transmission fractions, not the renderer's global opacity. Ordinary pages retain the same single quiet cell, geometry, placement, and timing. Scientific figures, SVGs, equations, code, media, tables, controls, terminals, protected widgets, the header, and the footer stay fully cleared.

Flow Field and Learning Landscape were retired in October 2026. A visitor whose browser still stores `flow` or `landscape` opens on the default scene and keeps their valid saved Motion choice.

The Calico-inspired refinement adds a small copper-highlight population, quiet braided atmospheric dots, eased perspective, and a stronger composition in the homepage's open artwork regions. Move a mouse over exposed homepage artwork for a bounded parallax/local particle response; click or tap it for a brief spring-settled swirl. Text, links, images, controls, selections, drag gestures, and scrolling do not trigger it. The explorer also has a keyboard-operable **Stir particles** button and hover response during playback. Reduced motion disables physical hover/stirring; motif selections redraw a still highlight, and explicit form changes still work immediately. Cells stays selectable and unchanged; the default change and the two retired scenes are covered under Preferences and lifecycle.

**Ambient**, **Calm**, and **Paused** apply to every animated scene. Reduced-motion preferences override autoplay and show a still composition, but explicit single stepping remains available. The site-wide canvases never intercept clicks, touch scrolling, or trackpad scrolling. Opening a demo suspends the ambient scene, locks document scrolling, and restores focus and reading position on close. Native dialogs provide modal focus containment and Escape dismissal.

Appearance puts Light/Dark first, then native Background and Motion selects. More themes (Parchment, Nord, Monokai, Cyberdeck) and Retro effects are collapsed disclosures whose summaries show the active advanced choice. Adjusting settings keeps the panel open; its close button, Escape, or an outside click dismisses it. Escape and explicit close restore trigger focus. Appearance, Labs, and the mobile drawer are mutually exclusive. All theme/CRT changes still go through BaseLayout's single delegated owner; the footer remains synchronized. The panel is 288px wide on desktop and inset 16px from both edges on phones, with viewport-bounded vertical scrolling.

Choices persist across ordinary content pages. Dedicated `/lab/`, `/games/`, `/nn-lab/`, `/shorkie-lab/`, `/algorithms/`, `/terminal/`, `/chromatin/`, and `/sonic-genome/` experiences remain independent. The Cells explore button opens Cell Lab.

## Implementation map

- `src/lib/backgroundModel.ts` contains validated preferences (scenes `diffusion | cells | morph | off`, motion `ambient | calm | paused`, the default scene and its one-time migration flag), the retired-scene migration, and route exclusions. It has no DOM dependencies.
- `src/lib/diffusionModel.ts` is the Diffusion scene as pure geometry and time, with its tests beside it. `src/lib/diffusionRenderer.ts` draws it with WebGL2, or once in 2D where WebGL2 is missing. `src/components/HeroArt.astro` measures the page and starts and stops it.
- `src/lib/morphStory.ts` supplies the shared seven-stage registry (ids `dna rna protein cell signal network attention`), canonical progress, descriptions, chapter holds, 60-second playback and form-button timing. `src/lib/morphTargets.ts` supplies the DOM-free protein and network samplers; `src/data/morphProtein.ts` bundles experimental coordinates and provenance. `src/lib/morphModel.ts` retains deterministic anatomical groups, DNA and cell geometry, the sampler dispatch, six adjacent transitions and exact damped-spring updates. `src/lib/morphRenderer.ts` projects and animates them in Canvas2D using caller-owned scratch points. `src/lib/sceneRenderer.ts` is the shared lifecycle interface; its optional progress setter accepts immediate/smooth transitions, and configuration accepts structure labels, finale selection, and focused motif positions.
- The three diagram scenes are pure models with their own tests, each the only place its geometry is written: `src/lib/morphSplice.ts` (RNA splicing), `src/lib/morphLocus.ts` (splice-aware coverage) and `src/lib/morphAttention.ts` (attention arcs). The renderer draws only what they return, and the coverage scene takes its exon and intron boundaries from the splicing model, so the two cannot disagree about the gene.
- `src/lib/morphLife.ts` holds the deterministic, bounded life helpers (read head, network packets, attention pulses, protein turntable, streak strength, bokeh) over a `LifeClock`. `src/lib/morphLighting.ts` holds `fitHorizontal`, the one pure calculation that keeps the whole DNA view inside a 16px inset. `src/lib/readingVeil.ts` holds page-specific veil defaults and the two foreground selectors; `tokens.css` supplies the matching transmission tokens and derived homepage card fill. The pure helpers are unit-tested; the renderer only draws what they return.
- `src/scripts/background.ts` owns storage, scene switching, homepage scroll chapters, content masks, Astro navigation, visibility, reduced motion, dialogs, and keyboard controls. It lazy-loads drawing adapters only when selected.
- `src/components/BackgroundControls.astro` and `BackgroundExplorer.astro` provide the Appearance choices and opt-in demonstrations. `SiteBackground.astro` provides persistent canvases and early preference hydration.
- Cell physics and the dedicated lab are unchanged. The homepage `HeroBackground.astro` ribbon appears only with Cells. It reads the same native colour tokens as the other renderers, so CRT modes recolour it, and it listens for `khc:crt-change`.

The codebase-design skill informed the renderer seam: the controller retains one lifecycle interface while each drawing adapter owns its math, rendering, and cleanup.

## Preferences and lifecycle

The local-storage key remains `khc-background-v1`; its default value is `{ "scene": "diffusion", "motion": "ambient" }`. Valid scenes are `diffusion`, `cells`, `morph` and `off`. A stored `flow` or `landscape` (the two retired scenes) opens as the default scene **and keeps a valid saved motion**: an unknown scene must not also reset Motion. The same rule is mirrored in the pre-hydration script of `SiteBackground.astro`, so the page never flashes the wrong scene; change `resolveBackground` and that script together (a unit test executes the script text against `resolveBackground` over every combination). Invalid storage falls back safely.

**Changing the default is a migration.** Every build so far has written the resolved preference to storage on a visitor's first visit, so a returning visitor has the old default saved whether or not they chose it. A new constant alone would change nothing for them. `resolveBackground(raw, legacy, seenDefault)` therefore reads a second key, `khc-background-default`, which names the last default the visitor has seen:

| Saved scene | Flag absent (before October 2026) | `sequence-function-1` | `diffusion-1` (current) |
| ----------- | --------------------------------- | --------------------- | --------------------------- |
| `cells`     | moves to Diffusion                | kept: it was picked by hand | kept                  |
| `morph`     | moves                             | moves                 | kept                        |
| `off`       | kept                              | kept                  | kept                        |

A saved Motion always survives the move, so someone who had paused the old default opens on a still picture of the new one. `initBackground` writes the flag; the pre-hydration script mirrors the rule without writing. The known cost is that a visitor who deliberately picked Sequence → Function while it was the default is moved once. `migrationChecks` in the background audit covers each row.

Only one ambient renderer runs. Diffusion isn't one of them: it lives in the hero with its own canvas, and `background.ts` draws nothing while it is selected. Cells detach when Sequence → Function is selected; the hero ribbon stops and hides. Generation tokens discard outdated imports and switches. Navigation disconnects observers and disposes renderers/dialogs. Page visibility, pause, reduced motion, and an open demo gate animation. Selecting foreground text also stops Genome to Cell motion. Selection events only update the ambient lifecycle: replacing explorer status text can itself generate a selection event, and must not cancel explicit form transitions. Theme and CRT changes redraw the current frame without resetting simulation state.

## Diffusion

### What it shows

| Seconds | Shape          | What moves while it rests                                              |
| ------- | -------------- | ---------------------------------------------------------------------- |
| 0       | Double helix   | It turns about its axis, right-handed                                  |
| 9       | Chromosome     | Its loops sway, it turns a few degrees, and dust runs along the thread |
| 18      | Three cells    | The edges breathe a little, and copper specks leave the largest nucleus |
| 27      | Neural network | A copper signal takes one path through it, another path in each loop    |
| 36      | Signal track   | Peaks rise and fall slowly, and the tallest tip is copper              |

Each shape rests for 5 seconds and takes 4 to become the next. The dust is the same throughout: 30,720 grains on a computer, 23,040 on a tablet and 11,264 on a phone (`dustLayers`). The shapes are drawings. The helix is right-handed, the DNA goes round each bead (nucleosome) about 1.65 times to the left, the chromosome's halves are copies, and both tracks share their peaks. Sizes and timing are chosen for the page, and the tracks are not data. The network and the cells are illustrations too: the network is a plain one from left to right, not one of the published models.

The first three changes tell one story, and each has its own order in `pointAt`:

- **Helix to chromosome:** the lower left end leaves first and winds into beads. The upper right end folds into the X last.
- **Chromosome to cell:** the view zooms out. The thread and beads run back behind the photo, and the X loosens into the nucleus of the largest cell. Its other parts and the two small cells close in from outside. The X is never drawn inside a finished nucleus, because chromosomes loosen as the nuclear edge forms.
- **Cell to network:** the cells' edges loosen first. The nuclei and other parts tighten into nodes.

The cells and the network are the owner's picks from drafts (December 2026):

- **Cells:** three small ones beside the photo, about 210, 130 and 90 pixels wide on a laptop and 100, 60 and 45 on a phone. One large cell round the photo came before them. It stretched to fill the page, so it was a tube on a small laptop and a flat disc on a phone, and it was too large everywhere. So `cellPlaces` sizes the cells by the photo and never stretches them. A corner of a tall photo may cover a little of the largest one.
- **Inside the largest cell** (`partsOf`): a nucleus about 40% of its width with DNA and a nucleolus, one set of folds, up to 4 mitochondria and 1 or 2 copper specks. A part is placed only where it has room, and is left out otherwise. The small cells have a nucleus only.
- **Quiet life:** the edges breathe by at most 2% and no part drifts more than 3 pixels.
- **Network:** it goes all round the photo, with 30 to 40 nodes in layers from left to right (`netOf`). The middle layers part above and below the photo, so no node is hidden behind it. On a phone the name is right under the photo, so the layers there stay above it.
- **Signals:** `routesOf` picks four paths, each from the first layer to the last along real links. The loop's number decides which one is lit, so the whole animation repeats after four loops (180 seconds). A node or link belongs to several paths at once, which is why `kind` holds one bit for each.

`placesOf` also looks for the largest chromosome that is in full view.

Below about 1250 pixels there is little page to the right of the photo. The double helix is steeper there (`narrow`), so that at least one full turn stays in view above the photo.

The scene has to stay quieter than the words next to it. At rest it covers at most 2.5% of the first screen, changes at most 4% of it a second, fills at most 35% of the space round the photo (55% for the network, which has to be on all four sides of it; at 1024 pixels the limits are 40% and 65%, but still 35% for the cells), and never touches text. `audit:hero` measures all of these.

### How it draws

- **Grains belong to rows.** In every shape a row follows one curve, stored in two poses that the shape eases between. `buildShapes` writes the curves into a texture and the vertex shader moves the grains along them.
- **The shader repeats `pointAt`.** Change the two together. `drawStill` calls `pointAt` itself.
- **A row marked `closed` has to be a true loop**, with the same place at both ends, because nothing fades there.
- **In the zoom, a grain changes places halfway**, when both its shapes are unseen. Move that moment and grains blink; the unit test catches it.
- **A grain that reaches the end of its row starts again unseen.** During a change it belongs to two rows, so both have to fade it (`restart`). When only one did, a few grains a frame jumped across the page. The unit test that follows single grains through the whole loop found that.
- **`HeroArt.astro` passes the boxes of the words**, and the shader thins the dust near them. The photo isn't one of them, because it is opaque and in front.
- **Paused and reduced motion hold the shape on screen**, which is the helix on a fresh page. A network that is held shows no signal, so none is stopped halfway. Calm runs at 0.6 speed and is paler. Drawing stops when the tab is hidden or the hero is off screen.
- **Without WebGL2**, or when a lost context doesn't return within 3 seconds, the helix is drawn once on a fresh 2D canvas. A canvas keeps the first kind of context it gave out.
- **Nothing is downloaded** for a visitor who chose another scene.

The Pause button under the photo is a shortcut for Motion in Appearance. It goes back to Ambient or Calm, whichever was last playing.

### The drawing beside each title

With Diffusion chosen, each section has its own drawing in the space beside the page's title (December 2026, the owner's picks from drafts). It draws itself once in 4 seconds and then rests, so the page needs no pause button for it.

| Section | Drawing | What it shows |
| ------- | ------- | ------------- |
| Research | `research` | A helix that turns into a signal track: from sequence to function |
| Publications | `motif` | The Rap1 binding motif, each letter as tall as JASPAR MA0359.3 has it |
| Software | `nucleosome` | One nucleosome from above, to scale: DNA round a histone core |
| Posts | `fork` | DNA being copied. Each copy keeps one old strand and gains a new one, in copper |
| Papers | `citations` | Papers from left to right in time, each citing older ones |
| Deep Dives | `manhattan` | A genome-wide association plot |
| Teaching | `network` | A small neural network |
| Algorithms | `paths` | Several genomes as paths through one graph |
| Talks, Reports | `signal` | A signal track with a few clean peaks |
| News | `chromosome` | A chromosome of two copies |
| Every other page | `helix` | A double helix |

Only the Rap1 letters are real data, and only the nucleosome is to scale. The rest are illustrations with invented sizes and numbers, and nothing on the page says otherwise.

**The nucleosome** (`duplex`, `inView`) has the sizes of `chromatinModel.ts`. A test ties them together, because an import would put that whole model on every page (`audit:load` found it). The DNA is 2 nm thick, a right-handed double helix of 10.5 base pairs a turn. It goes 1.65 times round to the left at a radius of 4.18 nm, and from both ends it runs straight on. Where it crosses itself, only the upper DNA is drawn. The core is a disc of 6.4 nm, the space inside the DNA; the eight histones are not drawn one by one, and no histone tails or H1 are shown. Linker DNA in a cell also bends, and here it is straight. The wound part is 43.5 nm long instead of 50, because a smooth path leaves out the kinks of real nucleosomal DNA (`superhelixContourNm`). It replaced a row of eleven nucleosomes that packed and opened (December 2026): the owner found that too busy, and the DNA between two of them grew from 3 nm to 34 nm, which DNA cannot do. Its dots appear where they stay (`still`), at most 2,500 of them, within 3 seconds.

- `src/lib/titleArt.ts` holds the drawings as pure functions of a box and the time. `src/scripts/titleArt.ts` finds the room and draws. `src/components/TitleArt.astro` is in `BaseLayout`, and it loads the script when the browser is idle and only with Diffusion chosen.
- **It takes no room in the layout.** `findRoom` measures the words near the title and uses what is free: a large box beside the introduction, or one row beside the title on a phone. Where there is too little room, or something else stands there, there is no drawing. Articles have one only from 1180px on.
- **Software has shorter lines in its introduction** (`wideArt` on `PageLayout`), so its drawing is larger.
- **The ruler under the title stops moving**, so that a page has one movement.
- Pages with art of their own have none: the homepage, the games, Sonic Genome and the bare pages (`SECTIONS`). Print, Off, Cells and Sequence → Function have none either. Paused and reduced motion show the finished drawing.

`npm run audit:title-art` checks it after a build, in Chromium and WebKit, in about a minute: sixteen pages at five widths, its distance from every word, that it plays once and stops, all six themes, and the settings above. It is local only.

### Checks

`npm run audit:hero` runs Chromium and WebKit on desktop, small laptop, tablet and phone sizes in light and dark, and takes about a minute after a build. It also checks the opening screen at ten sizes and the type sizes of the eight main pages. `HERO_UI_BASE_URL` points it at a running server, `HERO_UI_BROWSERS` picks engines, and `--quick` is Chromium alone. It is local only, because WebGL2 in the `site-audit.yml` browsers is unconfirmed.

- **WebGL has no pixels to read back** after a frame. The audit compares screenshots with the canvas shown and hidden.
- **Freeze the clock between those screenshots** (`clock.pauseAt`), since an installed Playwright clock keeps running.
- **Frames are not motion.** A still picture is redrawn for a resize or a theme, so the audit waits for the loop's own clock (`data-seconds`) to advance.
- **`khc:dust` jumps to a moment of the loop**: 0 to 4 are the five shapes, and 1.78 is the middle of the change after the chromosome.

Measured in December 2026 on an M1 Pro in headless Chromium: 1.6 ms a frame at 1440×900 and double density, and 14.9 KB of compressed code. Working out the shapes takes about 50 ms when the page opens or its size changes. Phones themselves were not measured.

## Reading comfort and performance

Sequence → Function draws through a cached offscreen clearance mask around text, links, controls, media, header, and footer. A soft shadow feathers each erased rectangle. Layout changes refresh document-coordinate bounds; scrolling repositions the mask without remeasuring every text element. Add `data-background-protected` for complex foreground widgets.

### Reading veil

`collectBounds` tags running text as `soft` and protected content as `solid` using the selectors in `readingVeil.ts`. It reads `--art-through: 0.18` on `/` and `--content-art-through: 0.10` elsewhere. Unreadable tokens use the corresponding pure default; zero explicitly restores full clearance. Dedicated-lab route exclusions and the optional living-Cells scene are unchanged.

`paintMask` unions soft rectangles on an opaque offscreen layer and composites that layer **once** at `1 − through`, then draws solid rectangles on top. Keep union-first compositing: painting nested paragraphs/list items/links individually at alpha would multiply transmission. Padding remains 6px and feather 18px. Protected kinds now explicitly include figures, inline SVG, KaTeX, inline code, and textareas as well as the existing media, controls, code blocks, tables, terminals, and chrome.

Homepage `.rcard--home`, `.home-tool`, and `.news--card` fill with `--veil-fill`, derived from the same homepage token (82% surface). Under Sequence → Function, `data-veiled` makes the mask skip their text: the CSS fill attenuates the art once, not twice. Solid descendants remain protected. The other scenes retain opaque cards. The 1px grid hairlines remain card outlines, with `clip-path: inset(0)` and an inset software-card focus ring.

`audit:background` measures actual canvas pixels, not just tokens: homepage prose ≤48/255, ordinary prose ≤28/255 (`ceil(255 × through) + 2`), images/terminals fully cleared, cards attenuated only by CSS, Cells opaque. A DOM-only paragraph probe guarantees overlap with the ordinary page's cell, so an empty art region cannot falsely pass. The audit waits for its bounds to be collected. Reveal sections move 10px during their entry transition; `transitionend` re-measures their bounds, and pixel checks wait for those transitions to settle before sampling.

Phone compositions keep their existing asymmetric layout and reading clearance. Sequence → Function uses **1,000/3,200 ambient particles on phone/desktop and 1,600/5,000 in its explorer**. Every group participates in each form, including a separate contextual cloud around DNA. Ordinary content pages have lower opacity than homepage artwork; Calm retains its quieter opacity. DPR is capped at 1.5/2 respectively. Ambient scenes target at most 20/24 FPS; the particle explorer targets 30/60 FPS. Adaptive quality reduces samples within every anatomical group, retaining the nucleus, organelles, and membrane, while lowering cadence to 12 FPS and eventually a static fallback. Density reductions fade over 400ms; fully faded particles skip geometry work. Static compositions still respond to chapter changes. The cell fits its artwork window with a 16px vertical inset.

The particle renderer uses six depth bands, three dot sizes, twelve opacity levels, and three core inks (theme accent, text ink, restrained copper) plus four nucleotide inks in the motif (all collapse into the selected CRT color). Reused typed arrays link particles into drawing buckets without per-frame sorting or per-dot draw calls. Thin paths are subdued structural accents rather than the principal material. Surface samples use independently mixed deterministic coordinates to avoid visible diagonal bands, and front membrane particles remain transparent enough to reveal organelles. An additional 96 phone / 240 desktop decorative stream dots are subdued around molecular/cellular forms and fade out for the coverage and attention scenes. Color and outer streams do not encode measured biology. This is Canvas2D, not a new WebGL dependency or a physical molecular simulation.

The homepage DNA is placed above rather than mostly behind the portrait on desktop. All six subsequent art windows are 176px high at widths up to 640px and `clamp(192px, 20vw, 250px)` above that, with a 16px vertical inset. They appear only for this scene; four additional windows add about 960px to the phone homepage. Higher homepage opacity is confined by the existing clearance mask; ordinary content and Calm retain their quieter opacity. Idle depth is small and eased mouse input is bounded; the coverage and attention scenes settle into flat views. Protein view changes remain rigid. `SceneRenderer.setPointer` is optional, leaving the other scene adapters unchanged. Homepage pointer handlers are passive, never capture input, and reject protected bounds; taps require a short stationary gesture with no scrolling.

`data-bg-ticks` counts updates; `data-bg-frames` includes static redraws. The particle canvas exposes requested and displayed progress separately (`data-bg-progress`, `data-bg-displayed-progress`), plus `data-bg-transitioning`, `data-bg-render-ms`, `data-bg-quality`, `data-bg-allocated`, and `data-bg-visible` for browser audits. Visible counts mean particles submitted before the reading-clearance mask, not the number of individually discernible dots on screen. These are diagnostic attributes, not visitor controls.

Additional diagnostics report the decorative stream budget (`data-bg-atmosphere`), eased hover influence (`data-bg-pointer`), and accepted disturbance count (`data-bg-interactions`). The [Calico reference study](calico_animation_inspiration_2026_09.md) records the primary-source observations and what was deliberately not copied.

## Life motion

A second pass, **life motion**, makes the genome story read as a living specimen rather than a still. It is rendering only: no sampler, target, population or physics changed, and the bundled protein coordinates are untouched. Cells received the matching treatment (Ambient rendering alpha 0.6 → 0.75, Calm 0.38 → 0.45, a membrane rim, and a dark-theme-only halo; Cell Lab paint is unchanged).

| Effect                    | Where               | Cap (phone / desktop)                                                |
| ------------------------- | ------------------- | -------------------------------------------------------------------- |
| Whole-view DNA fit        | hero                | one rigid scale; every strand stays inside a 16px inset at any width |
| Paired strands, read head | DNA                 | theme accent and warm ink; one bead, 12-second cycle                 |
| Light                     | hottest particles   | 100 / 250 cached radial-gradient sprites                             |
| Bokeh                     | foreground depth    | 12 / 28 faint dots, alpha ≤ .05, 1.6× pointer parallax               |
| Velocity streaks          | between stages only | ≤ ⅓ of particles, two batched strokes, off below quality .6          |
| Network packets           | neural model        | 24 / 48, travelling real edges                                       |
| Attention pulses          | attention arcs      | 6 / 12: one a period on each arc, a second on the strongest three    |
| Spliceosome glow          | RNA splicing        | ≤ 2, one per intron, while a spliceosome is gathered on it           |
| Ligation sparks           | RNA splicing        | ≤ 12, six per intron, as its exons join                              |
| Protein turntable         | folded protein      | rigid view yaw ≤ .16 rad                                             |

Every pass is driven by a `LifeClock` and is **exactly zero** whenever the renderer cannot animate (Motion Paused, reduced motion, a hidden document, or the static fallback), and 0.45× in Calm. All draw before the shared mask, so reading areas attenuate them and protected content clears them. Sprites are rebuilt only when the palette changes (theme or CRT), never per frame; light uses `lighter` blending on dark and CRT themes and ordinary compositing on light ones. Scratch objects and the previous-position and streak-band buffers are allocated once per renderer. `data-bg-life`, `-glow`, `-streaks`, `-pulses`, `-packets`, `-bokeh`, `-splice`, `-sparks`, `-palette`, `-light-blend` and `-warm-ink` report what a frame actually submitted, because a canvas has no elements to inspect. The three diagram scenes publish what they drew the same way: `-splice-phase` (the splicing loop's phase, 0 to 1), `-junctions` (3 on the coverage scene, 0 elsewhere) and `-arcs` (9 on the attention scene, 0 elsewhere), and the reading veil publishes `-veil`, `-soft` and `-solid`.

None of it encodes biology. The read-head bead is not replication or transcription kinetics, packets are not Shorkie activations, the splice glow and sparks mark the model's own timeline rather than measured spliceosome kinetics, attention pulses show direction along an arc and not a computation, streaks and bokeh show motion and depth only, and the turntable turns the view, never the fold.

The RNA scene also publishes `data-bg-transcription-open` (the local opening envelope, 0–1), `-gap` (the projected strand separation in CSS pixels at Pol II), and `-x` (the polymerase's gene-coordinate position). They are zero outside the RNA scene. These are structural diagnostics, not life-effect counts: a paused or reduced-motion RNA poster still contains separated DNA, while a closed helix can have a nonzero projected strand gap.

## Mathematical and biological interpretation

Sequence → Function is **explanatory particle artwork**, illustrating molecular information → cellular context → measurement → learning → attention, with illustrative relative scales. Dots have stable drawing identities, not tracked atomic identities. DNA opens into one repeating, illustrative splicing loop; neither molecular form claims to encode ubiquitin's sequence. Translation directs protein synthesis, but this artistic gathering into a fold does not simulate a ribosome or folding dynamics. Protein then recedes as cellular context appears; cell material becomes a splice-aware expression view of a gene, gathers into a neural sculpture, and settles into attention arcs.

The protein is ubiquitin [PDB 1UBQ](https://www.rcsb.org/structure/1UBQ), chain A: 76 unmodified C-alpha coordinates and the HELIX/SHEET intervals from the [source PDB](https://files.rcsb.org/download/1UBQ.pdb), extracted 2026-10-01 and bundled locally. Source SHA-256: `d4a6812d8951cf6594e6a0763f089e35f5a80b62acb3c117b2c5565228a7b161`. Coordinates are covered by the [RCSB CC0 usage policy](https://www.rcsb.org/pages/usage-policy). Drawing normalization uses only a rigid orientation and one uniform scale; residue order and experimental fold remain intact. Ribbons/tubes accent the backbone; idle movement changes the view, not the fold. No target needs a runtime network fetch.

The cell retains a translucent irregular particle shell, volumetric nuclear envelope, dense chromatin and nucleolus, three varied mitochondria with internal folds, and folded ER ribbons connected to the nuclear envelope. Cytoplasmic dots stay outside the nucleus. Membrane motion stays below 1% of cell radius; organelles drift within the cytoplasm. Adjacent forms use quintic easing and bounded particle-staggered curves whose displacement and first derivatives vanish at endpoints. Reverse scrubbing reconstructs the same geometry at a given animation time.

The five-layer [4, 6, 8, 6, 3] neural model and its sparse adjacent connections are generic, **not Shorkie's architecture**. The three diagram scenes below are illustrations with invented sizes, counts and weights, not measured data. Explorer labels/status explain these distinctions; homepage artwork stays decorative.

### The three diagrams

Each is a pure, separately tested model (`morphSplice.ts`, `morphLocus.ts`, `morphAttention.ts`); the renderer draws what it returns, and the dots and the strokes that outline them come from the same functions, so a stroke cannot wander off the material it describes.

**RNA splicing.** One repeating transcript, not a simulation. RNA polymerase II walks a three-exon gene (E1 70, I1 190, E2 90, I2 170, E3 100 nt; the introns are 58% of it, as they are in many genes, which also keeps the loops big enough to read). A localized transcription bubble opens before synthesis, travels with the enzyme, and closes during release. Both DNA strands persist: only the upper exposed strand templates RNA, its growing 3′ end remains next to that strand in a short hybrid, the older RNA peels away, and the DNA re-pairs behind Pol II. This relationship is supported by the [Pol II elongation-complex structure](https://pubmed.ncbi.nlm.nih.gov/11313499/) and [experiments on synchronous unwinding and rewinding](https://pubmed.ncbi.nlm.nih.gov/2843504/). The bubble and hybrid are enlarged for legibility, **not literal nucleotide counts, atomic geometry or measured kinetics**. The polymerase is translucent so the opening remains visible on a phone.

The opening uses a compact quintic window with zero slope and curvature at its edges. Its timing uses the same easing for smooth initiation and release. DNA dots and strokes share one sampler; RNA dots and strokes share one template-bound/hybrid-to-free-RNA sampler. Dim colours ahead of the enzyme annotate the gene; they are drawing material, **not pre-existing RNA or DNA being converted into RNA**. The RNA hangs from the polymerase while introns are removed. A spliceosome gathers on each intron as soon as its 3′ end has been made, while the polymerase is still working downstream, which is what _co-transcriptional_ means; the intron loops out and the exons join; a 5′ cap and a poly-A tail mark the processed mRNA before it leaves. An intron is a circular arc of conserved length whose chord shrinks to zero (`θ / sin θ = length / chord`), which gives a flat intron, an omega, then a closed lariat circle with no hand-tuned curve. The loop is 12 s of clock, and its phase is offset so that **clock 0 is a poster** (the first intron half looped and the transcription bubble open): reduced motion, Paused and the initial static fallback show a meaningful still, a running page starts there without a jump, and Pause freezes it where it stands. “Show structures” labels the transcription bubble only while it is open; homepage artwork remains unlabelled.

**Splice-aware expression.** An RNA-seq view of the same gene, boundaries taken from the splicing model. Read coverage stands on the three exons over a faint intron floor, a gene-model strip on the baseline draws the exons as boxes, and junction reads hang below it as arcs from the end of one exon to the start of the next, thicker for more reads (width `1 + 0.12 √reads` px). Two arcs join neighbouring exons (220 and 310 reads) and one, much rarer (45), skips the middle exon: alternative splicing, in a sashimi plot. Heights and counts are invented. A read head scans along the locus.

**Attention arcs.** One promoter stands on a stretch of sequence and nine distal sites take shares of its attention: a softmax over invented scores, so the shares are positive and sum to one, with the strongest three drawn warm. Each is an arc over the sequence whose height grows with its span and whose stroke grows with its weight; warm pulses leave the promoter along the arcs (one per arc and a second on the strongest, twelve in all; a phone draws the strongest six). It is not Shorkie's attention.

**Why stages 5 and 7 now differ.** They used to be a baseline under a single hill, and their occupancy overlapped by 0.610 on a 48 × 24 grid. A unit test now holds them apart: overlap must stay under 0.30 (measured 0.205 with 3,200 particles and 0.137 with 1,000), and the coverage scene's arcs hang below its baseline while the attention scene's rise above its own. A cell-count claim ("filled mass against open curves") was planned and did not hold, 277 occupied cells against 264, so it is not asserted.

References for the anatomical relationships: [NHGRI DNA fact sheet](https://www.genome.gov/about-genomics/fact-sheets/Deoxyribonucleic-Acid-Fact-Sheet), [NCBI nuclear envelope and ER](https://www.ncbi.nlm.nih.gov/books/NBK9927/), and [NCBI mitochondria and cristae](https://www.ncbi.nlm.nih.gov/books/NBK9896/).

At the top of the homepage, a 1.5-second introduction gathers dots into DNA. Canonical progress is stage index / 6:

| Stage (id)                         | Progress | Homepage position                |
| ---------------------------------- | -------- | -------------------------------- |
| DNA (`dna`)                        | 0        | Hero                             |
| RNA splicing (`rna`)               | 1/6      | Research artwork window          |
| Folded protein (`protein`)         | 1/3      | Publications artwork window      |
| Cell (`cell`)                      | 1/2      | Featured software artwork window |
| Splice-aware expression (`signal`) | 2/3      | Posts artwork window             |
| Neural model (`network`)           | 5/6      | Recent news artwork window       |
| Rap1 motif / attention (`attention`) | 1        | Genome browser artwork window    |

The neural-model window moved to Recent news when the homepage Algorithms section was removed. The story only needs the windows to stay in document order between Posts (coverage) and the genome browser (attention): `storyProgress` rejects chapters that are out of order, and then the whole story falls back to the quiet Cell.

The viewport centre determines progress across cached document-coordinate chapter centres, holding each form within `min(64px, windowHeight × .2)` around its centre and interpolating between hold zones. Existing headings and order remain intact. Forward/reverse scroll, resize, navigation and restored positions preserve deterministic geometry; missing chapter metadata and ordinary pages use quiet Cell at .5. Bounds are refreshed with reading masks, not measured per particle/frame.

Explorer autoplay holds every arrival for 2 seconds, then spends 3 seconds on each adjacent transition, traversing forward and continuously reversing over a **60-second loop**. Explicit buttons traverse the ordered story at **.9 seconds per crossed stage**, restarting from the displayed pose if interrupted (minimum .15 seconds). Scrubbing and normalized .05 single steps are immediate; Reset restores DNA, decorative clock and undisturbed geometry. Pause/resume retains playback phase and direction without catching up through suspended time. Calm slows idle decoration, not story timing. Structure labels live only in explorer gutters, including at 320px. Pointer nudges use an exact critically damped spring and settle in 1.5 seconds. Reduced motion disables automatic movement and makes explicit form changes immediate; labels remain available.

## Future concepts

Candidates, not scenes in this release: a chromatin-loop-to-contact-map transformation and a branching cell-lineage constellation. Each needs its own scientific caveat and the same reading, reduced-motion, and phone-performance checks.

## Verification

For the transcription-bubble update, local tests, builds and browser checks are deliberately skipped at the owner's request; verification runs in GitHub Actions. The existing background audit also advances the real RNA clock under fake time, pins the RNA form between frames, and asserts opening before synthesis, a moving open bubble, smooth release, re-paired DNA, restart, paused geometry and the reduced-motion poster. Chromium and WebKit each capture the elongation, labelled structures, release, re-paired DNA, pre-opening, opening and new-transcript poses on desktop and phone. CI uploads these and the existing background screenshots as `background-animation-audit` artifacts on success or failure, retained for seven days. They are CI evidence, not local validation or physical-device performance measurements.

```sh
npm test
npm run check
npm run build
npm run audit:indexing
npm run audit:links
npm run audit:terminal:ci
npm run audit:cells:ci
npm run audit:background:ci
npm run audit:hero
npm run audit:security
python3 scripts/check-jsx-spacing.py src/components/BackgroundExplorer.astro src/pages/index.astro
node scripts/profile-morph.mjs
```

The background audit (`scripts/audit-background-ui.mjs`) runs Chromium and WebKit, desktop and phone. In `--ci` mode it is **one process per engine**, each with its own preview port and screenshots, and the parent prints the line a gate should read: `[background-ui] Passed: chromium and webkit`. It covers Sequence → Function, Cells and Off, plus the default migration (`audit:hero` covers Diffusion). `newContextPlain` seeds a saved Sequence → Function, since that stopped being the default; pass `seeded: false` for a first visit; the helix fit at 320/360/390/414/768/1440px, including the terminal expanded and collapsed; life-effect counts, positive while animating and exactly zero when Paused, under reduced motion, hidden, or in the static fallback; reading-mask clearance and the reading veil (measured alpha behind text against its cap, veiled cards, solid objects, other pages, and opaque Cells cards); the default and its migration (a fresh visitor gets Sequence → Function; a saved Cells moves once; Off, Paused and an explicit morph are kept), plus a stored `flow`, `landscape` or legacy key, all before and after hydration and with storage denied; 320px controls; light/dark/CRT endpoint screenshots; all seven scroll windows and reverse scrolling; six adjacent midpoints and both sides of every canonical boundary; finite transitions, labels, interruption and resumption, exact reset; persisted scenes; keyboard switching; modal focus and scroll restoration; independent Cell Lab state; paused ticks; all seven reduced-motion selections; and denied storage. Interruption and resumption are measured by reading, clicking and reading again inside **one synchronous page task**: reading across an awaited click measured the runner, not the page. Model tests independently cover geometry, the three diagram models (the gene model, lariat geometry, the poster and loop continuity, coverage and junction geometry, attention weights and the stage 5/7 overlap gate), protein-source fidelity, transitions, quality participation and spring settling. Screenshots go to a reported temporary directory. Use a production preview: the Astro development toolbar itself reads storage without a guard. `npm run audit:background:ci` owns and cleans up its previews of `dist/` on success or failure.

**Virtual time.** The 60-second story (every arrival, hold and midpoint through the whole forward and reverse loop, including reverse pause/resume, and a paused story standing still) the minimum-quality floor (an injected, measured 11 ms per frame drives the real .35 branch without the separate static fallback, then all seven silhouettes are captured), the two exact-image properties (a paused form disturbed by Stir returns to its resting image with frames 180 ms apart, and Reset from a disturbed finale restores canonical DNA), the effect lifecycle (a form transition draws streaks within the tween's frames and a scrub or Reset leaves none; a theme or CRT change rebuilds the light sprites once and animation frames never do; reduced motion, a hidden document and the measured-cost static fallback each draw exactly zero life), the three scenes (the splicing loop shows its poster at clock 0, leaves it without a jump, advances while playing and freezes on Pause, checked with a forced draw because a paused explorer draws nothing on its own; the coverage scene draws three junction arcs and the attention scene nine arcs with pulses within the caps, and neither draws anywhere else; and under reduced motion each shows its still with none of its effects), the slow-callback property (a frame only every 180 ms still finishes a .9 s transition in seven frames, and 3.42 s of autoplay reaches a displayed progress of 0.075; a step capped at 80 ms needs twelve frames and is still in the 2 s hold, at 0), and the slow press (the Play button keeps its text node across a status refresh, and a raw mouse press that lasts 600 ms, spanning a refresh, still clicks; WebKit drops the click when the pressed button's text node is replaced between mousedown and mouseup, see `src/lib/domLabel.ts`) each run in a **fresh page under Playwright's fake clock** (`page.clock`), installed before navigation and paused once the explorer is open. Timers, `requestAnimationFrame` and `performance.now` all come from that one clock, a frame costs 0 ms of it, and `cancelAnimationFrame` is per id, so the result cannot depend on CPU speed or on another renderer's frames. The effect lifecycle used to borrow the profile's own page, where a slow runner had already stepped the explorer's adaptive quality below the 0.6 streaks need and "a streak appears" was a poll for a state that lasts the few frames a 0.9 s tween gets at 1–8 Hz; its frames are explicit now (one `fastForward(100)` per step, a dozen at most), so the streak count is 293 on desktop and 138 on a phone in both engines. The slow-callback property used to be measured on the profile's own page with `requestAnimationFrame` replaced by a 180 ms timer and real sleeps of 1.25 s and 3.4 s; a loaded CI runner did not keep those timers close enough to the page (run 37120306144). Four traps, all met the hard way (CI runs 37098355680 and 37106637361 and the runs after them):

- **Never mock `requestAnimationFrame` with a single slot.** While the explorer dialog is open, every `selectionchange` re-evaluates the suspended _ambient_ renderer, which calls `cancelAnimationFrame(0)`; a mock that clears its slot for any id then erases the explorer's pending frame whenever that event lands between two steps. On the phone profile a late `selectionchange` from the preceding tap arrives right then, so only a slower runner lost the race. The scenarios dispatch `selectionchange` mid-playback on purpose: it must never stop the explorer.
- **The explorer renderer exists only after a dynamic import, after the dialog is visible**, and autoplay starts then. The helper waits for it (it draws once on creation) and asserts "paused" before pressing Play or Reset; a click that lands first toggles a state that has not been decided yet.
- **Exact pixel equality across frames is only meaningful once adaptive quality has settled.** A slow runner steps quality down (headless WebKit on the CI runner reached 0.56), and the 400 ms fade between two levels advances per _frame_, so at 5 fps two captures of the same paused form can differ in how many particles are drawn, legitimately. Under the fake clock a frame costs 0 ms, quality cannot move, and the comparison is unconditional. The real-time versions in the profile compare only when `data-bg-quality` and `data-bg-visible` did not move between the captures, and print a line saying so when they skip.
- **Two renders of one state are not always bit-identical, and the check allows jitter and nothing else.** Chromium always is. Headless WebKit on the CI runner draws a form's _first_ frame up to 5 pixels (levels off by up to 102) in 360,000 away from where later frames draw it, while warm redraws are byte-identical to each other (CI probe 37117585115 and the audit failures of run 37117300113). `assertSameImage` therefore allows 0.05% of the pixels to differ, over twenty times that jitter, and when it fails it says how the two captures differ (count, largest level change, bounding box). A real residue is far above the allowance: a mutation that stopped clearing the spring offsets after a stir changed 2,018 of 229,000 pixels and fails it.

`BACKGROUND_UI_CPU_THROTTLE=<n>` (Chromium) emulates a slower runner; the whole chromium phone profile passes at 12×. `BACKGROUND_UI_SLOW_FRAMES=<ms>` replaces `requestAnimationFrame` with a timer in every page the audit opens (the fake-clock scenarios excepted). It exists because of a measurement: headless WebKit on the Linux CI runner delivers frames at **1–8 Hz** (a blank page 1–4, the homepage 4–8) while the renderer itself costs only 4–11 ms there, so the compositor is the limit, not the page, and the previous renderer is just as slow (6 and 5 ticks in 1.2 s against 5 and 5 for the new one). The audit passes with `BACKGROUND_UI_SLOW_FRAMES=250` and with `=500` (2 Hz). **Never assert a frame rate**: a fixed wait followed by `ticks > 5` is a statement about the runner, and it had zero margin there. Wait for the condition with `drawn()` and let it name the state if it never holds; a media-query change, a `ResizeObserver` or an `IntersectionObserver` callback, and the `cancel` event an Escape press turns into a dialog closing are delivered on the same slow cycle, so wait for the effect, never for a fixed sleep and never by reading the state on the very next line. The same goes for "it stopped": a pause reaches the renderer through an event the engine delivers a few ticks late, so `still()` waits for the tick counter to stop and then requires a 400 ms window with no change, and fails, naming the count, if it is still ticking after six seconds. The Calm amplitude check likewise waits for `data-bg-life` to read 0.45 instead of sleeping 150 ms. The audit also tolerates exactly one engine notice, `ResizeObserver loop completed with undelivered notifications`, which WebKit raises as an error event when observers settle over more than one frame on a slow compositor; it is counted and logged, and every other page error still fails the run. `BACKGROUND_UI_CLOCK_ONLY=1` runs just the nine virtual-time scenarios, both profiles and both engines (about 1 minute). `BACKGROUND_UI_SCENES_ONLY=1` runs only the three scene scenarios, `BACKGROUND_UI_VEIL_ONLY=1` only the reading veil, and `BACKGROUND_UI_MIGRATION_ONLY=1` only the default-scene migration table. `BACKGROUND_UI_PAUSE_REPEAT=<n>` repeats the profile's real-time Play, Pause choreography n times per page and prints each round's trace (a diagnostic knob; a normal run does it once). `BACKGROUND_UI_BROWSERS`, `BACKGROUND_UI_PHONE_ONLY`, `BACKGROUND_UI_LIGHT_ONLY` and `BACKGROUND_UI_EFFECT_ONLY` focus a run. The full `--ci` run takes about 2:45 locally (5:00 if the engines ran one after another). On the CI runner WebKit is the long pole: its sections take 2.5–3.5× a laptop's and the whole engine took 9.5 minutes in a standalone run (Chromium about 3), so the step's cap is 20 minutes. It is there to stop a hang, not to grade a healthy run.

Interaction checks exercise homepage mouse hover and phone taps, verify foreground controls do not disturb particles, and activate **Stir particles** with Enter. The paused explorer must visibly respond, return to its resting canvas, and stop drawing. The phone profile's stir check deliberately delivers animation callbacks 180ms apart to cover loaded browsers, and the slow-callback scenario does the same under the fake clock for the transition and the story. The spring uses real elapsed time and a 1.5-second deadline, separate from the decorative simulation's capped time step; the first rendered frame at or after that deadline clears the disturbance. This prevents low frame rates from extending a brief interaction indefinitely. Reduced motion disables the stir control. For a focused Safari phone pass, use `BACKGROUND_UI_BROWSERS=webkit BACKGROUND_UI_PHONE_ONLY=1 npm run audit:background:ci`.

`scripts/profile-morph.mjs` owns a Chromium browser and production preview, running ambient and explorer sequentially for all seven endpoints and six midpoints on desktop and a 390px phone viewport with 4× CDP CPU throttling. Each pose gets 2 seconds of warmup and at least 3 seconds of collection; only unique `data-bg-ticks` contribute `data-bg-render-ms` samples to nearest-rank p95. Explorer poses stay exact via manual scrubbing and repeated spring stirring rather than drifting through autoplay. Each row reports sample count, minimum adaptive quality and fallback, asserting p95 <6ms desktop / <10ms throttled phone and no static fallback. Results are saved in a temporary JSON artifact. These are local-host JavaScript update/draw costs, not physical-phone rendering, battery use, GPU timing or Core Web Vitals measurements.

Ambient setup waits for fonts, scrolls to expose the relevant sections, waits 650ms for the existing 550ms section-reveal translation to finish, then exercises the normal resize/cache-refresh path and recomputes the settled scroll position. This avoids profiling a first-visit reveal offset as the requested midpoint. Exact canonical inputs remain unchanged; three-decimal diagnostics are compared within .002.

The October 3, 2026 production-preview run (after the splicing, coverage and attention scenes, the reading veil and the new default) passed **all 52 pose/mode/profile checks**, collecting **4,950 unique rendered ticks**. Desktop used 1440×1000 at device scale 1; phone used 390×844 at device scale 3 (renderer DPR cap 1.5) with 4× CPU throttling. Maximum per-pose p95 values and sample ranges were:

| Profile             | Ambient p95 maximum | Explorer p95 maximum | Unique samples per pose (ambient / explorer) |
| ------------------- | ------------------- | -------------------- | -------------------------------------------- |
| Desktop             | 2.9ms               | 3.2ms                | 68–72 / 163–176                              |
| 390px phone, 4× CPU | 4.5ms               | 5.6ms                | 56–58 / 82–86                                |

Every pose retained **quality 1.00**, the approved particle budgets and **no static fallback**. The costs are higher than the October 2 run (1.9/2.8ms desktop, 3.5/4.8ms phone) and still about half the gates (6ms desktop, 10ms throttled phone): the busiest poses are the DNA arrival and the DNA → RNA transition, where every particle is sampled for both forms and the splicing sampler does the most work, and the veil, which is a mask cost rather than a render cost, is not in these numbers. No performance optimization or budget adjustment was necessary. On this host, the unchanged indexing gate used the already installed MiKTeX `pdftotext` via a process-local PATH prefix because the Homebrew extractor had a broken dylib dependency; no indexing checks were skipped.
