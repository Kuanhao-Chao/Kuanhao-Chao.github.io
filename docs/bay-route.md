# BayRoute

Maps, searches and what a tap means are in `src/lib/bayRoute.ts`. The page's controls are in
`src/scripts/bayRoute.ts`, its styles in `src/styles/bayRoute.css`.

The picture is the owner's pick from three playable looks (December 2026): a paper map with a few trees and houses.

## The twelve maps

Each map teaches one idea, and there are three kinds.

- **Draw:** pick a route, then watch the search and compare. The direct road, one-way streets, looking close,
  the slow first step, one busy road, and a real map of the Bay.
- **Be the search:** tap the junctions in the order the search checks them. Fewest roads, Dijkstra, Greedy and
  A*.
- **Close a road:** find the one road that matters most.

After any map, five searches can be played on it, and a table keeps their minutes and junctions checked.

## What the rules promise

Each line has a test in `src/lib/bayRoute.test.ts`.

- Every number in a question or an explanation is worked out from the map and compared with the text.
- Dijkstra, A* and the search from both ends agree with a search that tries every route, on every map.
- The ≈ guess is never higher than the minutes left, and it never drops by more than a road costs. That is why
  A* finds the quickest route. It is the straight line at the speed of the map's fastest road, rounded down.
- When several junctions are equally right as the next step, each of them is accepted.
- A wrong tap is explained, and the explanation never names the right junction.
- No name, junction or number touches another at any width from 286 pixels up. `sizesAt` holds the sizes the
  test uses, and `bayRoute.css` must use the same ones.

The minutes on the Bay map are free-flow times at the speed limit, rounded. They are not directions.

## The page

The map is SVG for the land and the roads, with real buttons for the junctions on top. So a keyboard, a screen
reader and all six themes work without extra code. A tap goes to the nearest junction or road within 30
pixels, not to the element that happens to be on top.

A `<use>` copies its symbol into a shadow tree. A style that starts from the map (`.br-map .br-crown`) cannot
reach it, and the trees and houses turn black. Style them with one class.

## The city explorer

`src/scripts/bayRouteExplorer.ts` is fetched when "Explore real cities" is opened, never before. It runs six
searches (`src/lib/pathfinding.ts`) on a selection of real junctions in five regions
(`src/lib/cityRoadGraph.ts`).

- Nothing is requested from another site until someone chooses a street map as the background. Leaflet and its
  styles are loaded then. Import the styles with `?url`: Astro puts a stylesheet imported from a script on the
  page for every visitor.
- Searches are compared by their exact minutes. Only the text is rounded, so two routes that differ by a few
  seconds say `<0.1` and not a tie.
- One green line is the quickest route. A search gets a colour of its own only when its route is slower.

## What is remembered

`khc-bay-route-v1` holds the solved maps: 2 for the first go, 1 for later. `?map=jam` opens a map.

## Checks

`npm run audit:games` plays the page (`scripts/lib/bayRoutePage.mjs`): a slow route, one map of each kind, a
wrong step, the hint, the explorer, and whether anything touches on the twelve maps. `window.__bayRoute` has
the state, `load(id)`, `tap(id)`, `close(road)`, `watch()` and `skip()`.
