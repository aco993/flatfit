# FlatFit

**Furnish a flat in 3D with real furniture from local stores — prices by country, fit checks, and photoreal path-traced renders, all in the browser.**

[![CI](https://github.com/aco993/flatfit/actions/workflows/ci.yml/badge.svg)](https://github.com/aco993/flatfit/actions/workflows/ci.yml)
[![Prices](https://github.com/aco993/flatfit/actions/workflows/catalog.yml/badge.svg)](https://github.com/aco993/flatfit/actions/workflows/catalog.yml)
[![CodeQL](https://github.com/aco993/flatfit/actions/workflows/codeql.yml/badge.svg)](https://github.com/aco993/flatfit/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Live demo](https://aco993.github.io/flatfit/)** · English · Deutsch · Srpski · Bosanski · Hrvatski · 🇷🇸 🇧🇦 🇭🇷 🇩🇪 🇦🇹

![FlatFit: a wish in one sentence furnishes the flat from the Serbian catalogue within the budget; a follow-up changes only the coffee table and the rug; the living room in 3D; the bedroom with an upholstered bed and a wardrobe with long handles; the bedroom made L-shaped in the floor-plan editor](docs/demo.gif)

<sub>Recorded on the built site with an Intel laptop GPU. The AI stylist's two answers come from a stand-in here; with your own Gemini or Claude key the model answers the same way, with settings only, and FlatFit picks the products.</sub>

**[Read the case study](docs/case-study.md)** for the problems behind it: GPU driver resets, honest price data, testing with personas, performance. The main design decisions are written up as [architecture decision records](docs/adr/README.md).

### At a glance

| | |
|---|---|
| **Stack** | TypeScript (strict), three.js, three-gpu-pathtracer, Intel OIDN on WebGPU, Gemini or Claude API (vision + structured output, optional, the user's own key), Vite, Vitest, Playwright + axe-core, GitHub Actions, GitHub Pages |
| **Size** | ~10,000 lines of TypeScript (formatted by Biome), no UI framework ([why](docs/adr/0001-no-ui-framework.md)); domain logic has no DOM or three.js imports |
| **Data** | 5 markets, ~590 real products; every price re-checked daily by a GitHub Action and committed to git ([why](docs/adr/0002-static-site-git-scraped-prices.md)); IKEA prices checked live from the browser on request |
| **Quality** | Biome lint and format in CI, 269 unit tests (including a geometry snapshot of the 3D scene, built in Node without a GPU), 54 end-to-end runs (18 persona journeys, an accessibility scan of every dialog, a visual check of the 3D view, 10 URL/device combinations in Chromium, Firefox and WebKit, a price-refresh test), accessibility scan, Lighthouse desktop 94–96 / mobile 68–70, CodeQL, Dependabot |
| **Hard parts** | GPU driver resets during path tracing, a cold-cache shader stall found with a CPU profile, collision checks on every pointer move, a budget solved as a multiple-choice knapsack, honest labelling of prices that cannot be checked automatically |

I built FlatFit while furnishing a small flat I rent out: I wanted to see what a cheap but nice setup looks like *with the actual products I can buy*, know the total before I go shopping, and be sure the sofa fits the wall. It grew into a general tool: draw any apartment, pick a country, and it proposes a furnished layout from that market's real catalogue. The demo is that flat, 44.6 m²: furnished from about €2,450 at Serbian prices (November 2026), every piece checked to fit.

### Why not Planner 5D or IKEA Kreativ?

They are better at what they do: huge model libraries, realistic renders, scanning a real room. None of them answers *what exactly do I buy in my country, for how much, and does it fit?* FlatFit is built around that question: real products from local stores in five markets, prices checked every day with their history, fit checks in centimetres, a budget, delivery per store and a shopping list to tick off. It is free, needs no account, and keeps your plans in your browser.

## What it does

- **Any apartment.** Draw rooms on a grid (drag, resize, keyboard), give a room an extension to make it L- or U-shaped (one room, one area, no wall inside, furnished as one), add doors and windows (a door clicked onto a wall may run past a short room's corner, as an entrance does where the hall opens into the dining room), radiators and the TV socket, mark open-plan connections. Only have a picture of the plan, or a sketch? Load it, click the two ends of a wall whose length you know, then drag over it to draw rooms and click on walls to put doors and windows. Or let an AI read it: free with a Google Gemini key (daily quota), or with a paid Claude key (best with dimension lines). The picture goes from your browser straight to the service you chose, comes back as rooms, doors and windows laid over the picture, and you correct what it got wrong. When the free quota runs out, the app says so and what a paid key would take ([how](docs/adr/0005-reading-plans-with-claude-from-the-browser.md)). Walls, floors and camera views are derived from the plan. A real two-room flat (44.6 m²) ships as the demo.
- **Real products, by country.** Serbia (Forma Ideale, JYSK, IKEA, XXXLesnina, mömax, Emmezeta, Gigatron, Win Win — 151 products), Bosnia and Herzegovina (JYSK, Technoshop, prices in KM — 97), Croatia (IKEA, Chipoteka — 109), Germany (IKEA, Elektro Köck, TechnikDirekt — 115) and Austria (IKEA, Elektro Köck, Neckermann — 115). Every 3D piece is built from the chosen product's width, depth, height and colour, and links to the store page. Armchairs, round coffee tables, TV benches and nightstands use CC0 models from Poly Haven, stretched to the product's exact size and repainted in its colour on a canvas (so the path tracer sees the same colour); sofas, beds and wardrobes are built procedurally, because no modern CC0 model exists and a period piece would misrepresent what the store sells. Dining chairs are built from their name too: a metal frame with a seat pad and a wooden backrest (GRÖTÅN, SANDSBERG), upholstered on thin legs (KRYLBO, JONSTRUP), a moulded shell (TEODORES) or wooden spindles (PINNTORP), in up to three colours (seat, frame, backrest), since one model repainted made every chair look like a chair no store here sells. Their front follows the product name: “3V2F” or “2 vrata 3 ladice” gives a wardrobe three or two doors and its drawers, “4K1F1O” adds a mirror door, “kliznim vratima” or “Schiebetür” gives sliding panels, an upholstered bed gets a padded headboard in channels and a bed with storage gets drawers down to the floor.
- **Prices that keep up with sales.** *Refresh prices* checks every IKEA price live from your browser, including when a sale ends, and takes the other stores from the daily check that a GitHub Action commits to this repository. Where no local store sells online with sizes (kitchen units in Bosnia), the price is an estimate from a neighbouring market and labelled as one. Appliances and TVs come from the shops that were cheapest for the model on the country's price-comparison site (geizhals for Germany and Austria; shop listings in Serbia and Croatia), and each one with a model code links to that site, so you can check whether someone sells it for less today. FlatFit never fetches the comparison sites: they answer scripts with a bot challenge or forbid automated reading in their terms.
- **Automatic layout.** A rule-based planner finds free wall stretches (doors and their swing, windows and radiators for tall items), puts the TV by its socket and the sofa opposite it, the bed against the best wall with bedside tables, the wardrobe where it does not block the bed, the kitchen run with the fridge in the niche, the table where people can sit, and an optional sideboard (komoda) on the free wall beside the sofa or the TV bench, or another wall, out of the way of windows, radiators, a door swinging round the corner, the armchair and the coffee table.
- **Walk through the flat.** Inside a room, rings on the floor (with the next room's name in the doorway) lead through each door and across open-plan seams; the camera walks to the doorway, through it, around furniture standing right behind it, and turns to look into the room, and the room's tab is marked. Click the floor, or hold W A S D (▲ ▼ on a phone) to walk inside a room at a walking pace, sliding along walls and furniture instead of stopping dead; from a spot where a view's camera stands but one could not walk to (by a wall, above a low TV bench) the first step goes to the nearest free spot. Dragging turns the view the way the picture follows the hand, as in a 360° photo and in the whole-flat view. Where one may go comes from the plan alone (doors, balcony doors, open-plan pairs), so it works for any flat: the camera never crosses a wall elsewhere, keeps off the walls and stays out of furniture, and squeezes through a 50 cm gap between a bed and a wardrobe as a person does.
- **Move things yourself.** Select a piece and drag it in the 3D view: it snaps to a 5 cm grid, turns its back to a wall when you bring it close, and its frame turns red while it would hit another piece, a wall or a door's swing. `T` turns it, Shift + arrows nudge it, and every change can be undone (Ctrl+Z / Ctrl+Y).
- **Fit checks with numbers.** “Kitchen and fridge need 245 cm, the wall has 248 cm”, “only 38 cm between wardrobe and bed”. Overruns up to 10 cm are “measure first”, more is “does not fit”. The ready-made looks never pick a piece that does not fit, and pick one without a warning unless it costs more than twice as much; a warning that is left is one no product in the catalogue avoids (the demo bedroom is 3.2 m deep; with the beds and wardrobes sold in Serbia and Bosnia a wardrobe opposite the bed leaves 37–50 cm, while Croatia, Germany and Austria sell pieces that leave 60).
- **Quantities and totals that match a real shopping trip.** Curtains per window (pairs count as one pack), worktop pieces to cover the kitchen length, two narrow slatted bases for a 160 cm bed, chairs only if the table set has none. Expired promotions fall back to the regular price.
- **Looks and proposals.** Hand-picked looks for Serbia plus generated ones for every market (*cheapest that fits*, *best value light / warm / dark / colourful*), scored by price, colour family and fit.
- **Photoreal render.** One click path-traces the current view on the GPU (three-gpu-pathtracer) and denoises it with Intel Open Image Denoise running as a neural network on WebGPU. Built to survive weak hardware (below).
- **A budget.** Type an amount and the planner spends it where it shows: a multiple-choice knapsack over the catalogue (dynamic programming, value = typical price × log of what a slot costs), then the real total and the fit checks are recomputed. 9,000 KM for the demo flat adds a TV, an armchair, lamps and a bed with storage, and stays under the amount.
- **Describe it in a sentence (AI stylist).** “Calm and warm, for renting to couples, under 2,500 €, guests can sleep on the sofa” goes to Gemini (free, your own key) or Claude, which answers with settings only: a look, a budget, the optional pieces wanted or not wanted, a sofa bed or not, all checked against a JSON schema. FlatFit's own planner then picks real products for them, keeps the budget, and adds back each wish that still fits it. Then it is a conversation: “a cheaper TV”, “another sofa, darker”, “under 2,000 € but keep the bed” come back as the pieces to change, the pieces to keep and which way to go, and the list shows exactly what changed and the new total; everything not named stays as it was, and the budget solver spends around the pieces kept. The model never names a product, so it cannot invent one that is not for sale. With a Claude key the stylist uses Claude Haiku, the small model, at less than a cent per wish.
- **Assembly, store by store.** Flat-pack pieces and appliances to connect are counted per store, and where a store publishes its assembly prices the list shows the least it costs (IKEA Serbia from 1,999 RSD a visit, Croatia 70 €, Austria 99 €, Germany a 39 € minimum; Neckermann connects a washer for 29.99 €), plus the total with delivery and assembly. Most stores price assembly only in the basket or on request: they are named, with the number of pieces to ask about, instead of a guessed amount ([sources](src/data/assembly.ts), checked 22 November 2026).
- **Delivery, store by store.** Each store's published home-delivery terms (tiers by order value, free-delivery thresholds, per-appliance fees) give the total with delivery; stores that only show the price in the basket are named instead of guessed.
- **A measuring sheet.** No exact measurements yet? Print the floor plan with every wall, door, window, radiator and socket numbered, and a table with the value in the plan and an empty column for what you measure.
- **A listing sheet.** One click photographs the furnished rooms from the 3D view (or uses the last photoreal render), and lays them out with the floor plan, the areas, an editable title and description, and what the flat is furnished with (prices on request). The browser's print dialog saves it as a PDF for a rental or sales listing.
- **Price history from git.** Every daily price check is a commit, so the repository already holds each product's price day by day. At build time `scripts/history.mjs` reads the catalogues' git history into a small file per country: the product card draws the price since the history starts, says what it was before the last drop, and marks a price that is the *lowest in 30 days*. The same script writes an RSS feed of the last 14 days' price drops for each country, so anyone can follow sales without an account or a server.
- **A shopping list for the shopping trip.** The list grouped by store, the store with the most left to pay first, its delivery terms, a tick for every item bought and what is still left to pay. Ticks stay in the browser with the flat.
- **Anything from any store.** Found a sofa at a market or second hand? Add it with its price, link, size and colour: it goes into the 3D view, the fit check, the total and the shopping list like any catalogue product, and stays in the browser only.
- **Walls and floor.** Paint in litres and buckets, laminate in square metres and packs, skirting board in metres, worked out from the plan: walls between rooms count on both faces, open-plan edges and openings are left out, bathrooms and terraces are skipped. Pick a wall colour and the 3D view is repainted.
- **Payback for landlords.** Type the rent with and without furniture: FlatFit shows the furniture cost with delivery, the months until the extra rent has paid it back, wear per month from typical lifespans in a rented flat, and which pieces will need replacing first.
- **Works offline.** After one visit the app, the catalogue and your lists open without a network (a service worker), so the shopping list works in a store with no signal.
- **Share and export.** A link restores the country, language, flat, every chosen product and where you moved things; custom floor plans travel inside the link. Shopping list as CSV; print view.
- **Accessible and responsive.** Keyboard shortcuts for everything, skip link, live regions, focus management in dialogs, reduced-motion support, light/dark theme, phone/tablet/desktop layouts.

| Desktop | Phone | Floor-plan editor | Photoreal render |
|---|---|---|---|
| ![The living room in 3D with a sofa bed, coffee table and rug, next to the shopping list](docs/screenshot-desktop.jpg) | ![The living room on a phone, in Serbian, with the sofa and its cushions on slim legs](docs/screenshot-phone.jpg) | ![The floor-plan editor with the bedroom extended into an L shape](docs/screenshot-editor.jpg) | ![The living room path-traced on the GPU and denoised](docs/screenshot-render.jpg) |

| Price history | Shopping list by store | Payback for landlords | Walls and floor |
|---|---|---|---|
| ![The product card: price since 30 October, was 35,799, lowest in 30 days](docs/screenshot-history.jpg) | ![The shopping list grouped by store with ticks and what is left to pay](docs/screenshot-shopping.jpg) | ![Furniture with delivery, months to pay back from the extra rent, wear per month](docs/screenshot-payback.jpg) | ![Paint, laminate and skirting worked out from the plan, wall colours](docs/screenshot-walls.jpg) |

## Path tracing that does not crash laptops

The first version froze or showed a black image on an Intel UHD laptop. The causes, and what the render pipeline does now:

1. **GPU driver resets (Windows TDR).** If one submission keeps the GPU busy for ~2 s, Windows resets the driver and the canvas goes black. FlatFit splits each pass into tiles and only queues the next tile when a `WebGLSync` fence reports the previous one finished, so work never piles up. Tile count adapts to the measured time per tile.
2. **Recovering anyway.** A lost context or an all-black frame is detected; the renderer starts over on a fresh canvas with smaller tiles (up to two retries) and tells the user.
3. **Quality by hardware.** The GPU name picks *fast* (16 passes, 640 px) for integrated/mobile GPUs, *balanced* or *high* (128 passes, 1440 px) for discrete ones; the user can override.
4. **Always in control.** *Finish now* denoises what is done; *Cancel* or **Esc** stops at any phase. First-time shader compilation (1–3 min on Windows/ANGLE) shows a live timer instead of looking frozen.
5. **Few samples, clean image.** Intel OIDN with albedo and normal guide buffers (rendered by the raster pipeline from the same camera) makes 16–40 passes look clean; without WebGPU a bilateral filter with outlier removal is used.

## Performance

Lighthouse on a laptop with Intel UHD graphics (real GPU, fresh browser profile, production build):

| | Before | After |
|---|---|---|
| Performance, desktop | 32 | **94–96** |
| Performance, mobile (4× CPU throttling) | 15 | **68–70** |
| Total blocking time, desktop · mobile | 2,440 ms · 9,160 ms | **160 ms · 1,600 ms** |
| Layout shift (CLS), desktop | 0.89 | **0.05** |
| Accessibility · best practices · SEO | 100 · 100 · 91 | **100 · 100 · 100** |

What moved the numbers: space reserved for UI that fills in late, one scene build at startup instead of three, a geometry cache shared between builds, and above all **compiling shaders in parallel** (`KHR_parallel_shader_compile`) before the first frame. A CPU profile found the last 3-second freeze on a cold Windows shader cache: three's PMREM environment baking compiled its GGX filter twice, because the warm-up mesh had no position attribute and so compiled a different shader variant. A second round on the throttled mobile profile took blocking time from 9.2 s to 1.6 s: the flat is drawn without per-frame frustum culling (it tested every mesh's bounding sphere on every frame), the shadow map is redrawn only when furniture changes, room labels use the size kept by a ResizeObserver instead of forcing a layout every frame, and the 3 MB of decorative models load on the first interaction or when the page is idle, with textures at 512 px. Reserving the scrollbar gutter removed the last layout shift. Details in the [case study](docs/case-study.md).

**The list first, then the 3D view (November 2026).** three.js, the viewer and the furniture builder now live in one module (`src/three/kit.ts`) that loads after the shopping list is on screen; the path tracer loads when a render starts. Browsers that draw WebGL on the CPU (SwiftShader, llvmpipe: virtual machines, remote desktops, and the headless Chrome that Lighthouse and CI use) are recognised from a throwaway canvas without three.js: there the 3D view waits behind a *Show the 3D view* button, because compiling a dozen shaders on the CPU froze the page for 4–8 seconds, and once asked for it starts by itself on later visits. Measured on an emulated Pixel 7 with 4× CPU throttling and software WebGL, old and new build side by side under the same load: the list is readable after about 2 s instead of 5 s, total blocking time fell from 4–11 s to 1–2.5 s, and 233 KB of JavaScript is loaded instead of 919 KB until the 3D view is asked for. A browser with a real GPU starts the 3D view by itself as before, about half a second after the list.

## Architecture

```mermaid
flowchart LR
  subgraph data [Data]
    P[Project JSON<br/>rooms · openings · open plan] 
    C[Catalogue per country<br/>rs · ba · hr · de · at .json]
    R[refresh.ts<br/>IKEA live · daily check from git]
  end
  subgraph domain [Domain · pure TypeScript, unit-tested]
    G[geometry.ts<br/>rooms → walls with openings]
    L[layout.ts<br/>free wall spans → placements, views]
    S[selection.ts<br/>quantities · totals · fit checks · proposals]
    MV[moves.ts<br/>drag · snap · collisions]
  end
  subgraph ui [Browser]
    B[three/build.ts + furniture/*<br/>meshes from product sizes]
    V[viewer.ts<br/>orbit + look-around, picking]
    PT[pathtrace.ts<br/>tiles · fences · OIDN]
    E[editor/*<br/>SVG floor plan]
    A[app.ts<br/>list · presets · i18n · share]
  end
  P --> G --> L --> MV --> S
  C --> S
  R --> C
  L --> B --> V --> PT
  S --> A
  E --> P
```

- `src/domain` has no DOM or three.js imports, so the planner, fit checks and pricing run in Node tests.
- `src/ui/app.ts` holds the state and the glue; the list, product card, keyboard shortcuts, flats, price refresh, share links, undo history, shopping list, own products, payback and walls-and-floor sheets are separate modules.
- The floor-plan editor (`src/ui/editor/`) shares one state object between its view, pointer handling, side-panel actions, plan picture and AI reading; the geometry of editing (snapping, nearest wall, resizing) is in `src/domain/planedit.ts`. The 3D builder makes one context and calls a module per part of the flat (`src/three/furniture/`).
- Products are referenced by stable ids; share links store `{slot: id}` compressed with lz-string.
- Everything is static: the site is a Vite build on GitHub Pages; plans and choices stay in the visitor's browser (`localStorage`).

## Catalogue pipeline

| Script | What it does | When |
|---|---|---|
| `scripts/prices.mjs rs\|ba\|hr\|de\|at` | Re-checks every price on the store's own page: IKEA's search endpoint (current price, previous price, when the sale ends), schema.org offers (JYSK, Gigatron), shop data (Forma Ideale, Technoshop, Emmezeta). Prices only, so product ids and saved choices stay valid. | Daily, GitHub Action |
| `scripts/ikea-catalog.mjs de\|at\|hr\|rs [slots]` | Rebuilds an IKEA market: price, measurements tab (W/D/H, diameter, length), colour, flags such as *bed frame without slatted base* or *curtains sold in pairs*. Search phrases and measurement names per language. Serbia's catalogue has other stores too, so there the IKEA pieces found are merged in (known ones keep their ids; a piece that drops out of the first search results stays until the daily price check finds it no longer sold). | Mondays, or *Actions → Refresh catalogues → Run workflow* with *Also look for new products* |
| `scripts/jysk-rs.mjs [slots]` | Adds JYSK Serbia's furniture (sofas, armchairs, tables, chairs, beds and mattresses in their 160×200 variant, wardrobes, bedside tables, shoe cabinets) from the category pages' schema.org lists and each product's specification table, merged into the Serbian catalogue like IKEA's. Shares `scripts/lib/jysk.mjs` with the Bosnian catalogue. | Mondays, or with *Run workflow* as above |
| `scripts/ba-catalog.mjs` | Builds Bosnia and Herzegovina from JYSK BiH category pages (schema.org item lists), Technoshop product pages, and IKEA Croatia estimates converted to KM. | By hand |

The Action runs the unit tests on the new data (schema, sizes, sale dates, links, presets) and commits it to `main` only if they pass, then redeploys. Stores that answer with a bot challenge (XXXLesnina, mömax) are skipped rather than worked around, and the app labels their prices as checked by hand with the date.

Adding a country: a catalogue JSON in `src/data/catalogs/`, an entry in `src/data/countries.ts`, a name in `src/i18n.ts`, and a line in `.github/workflows/catalog.yml`.

## Tests

| Layer | Tool | What |
|---|---|---|
| Unit (269) | Vitest | the AI stylist (only known fields and values are accepted, every product is from the catalogue and fits, the budget is kept, wishes are kept where the budget allows), L- and U-shaped rooms, wall derivation, demo areas, quantities (curtain panels by window width, a rod long enough for the widest window), promotions, dependencies, fit checks and use checks (a TV wider than its bench, a mattress too thin for every night, a small wardrobe for two), layout inside rooms (bedside tables and wardrobes kept out of the swing of a bedroom door next to a corner), what a price includes (a bed frame without its slatted base, a kitchen without a worktop, a table without chairs), generated proposals fit for 5 markets × 3 flats, walking through the flat (doorways, open seams, walls, furniture, sliding along a wall, stepping out from a camera spot), a sideboard against a free wall, clear of every other piece, and too wide where no stretch is long enough, dining chairs drawn by their build (metal frame, upholstered, moulded shell, wooden spindles), moving pieces (rigid groups, snapping, turning, collisions with furniture, walls, doors and radiators), TV socket and radiators in the planner, share links, catalogue schema, sale dates and estimates, live price refresh (stubbed network), budget solver, delivery rules, measuring sheet, translation key parity and an ijekavian check for Bosnian and Croatian, share links, undo history, the listing sheet, and reading a plan picture (cleaning the AI's answer, lining up walls, placing the picture, both providers' requests, answers and errors such as a used-up free quota) |
| End to end | Playwright | persona journeys and a URL matrix, see below |
| Accessibility | axe-core | WCAG 2 A/AA, no serious or critical violations |
| Visual | Playwright | the 3D view of the demo flat from three cameras, each reduced to a 32 × 20 grid of average colours and compared with the stored grid (`tests/e2e/visual.spec.ts`): the same machine gives the identical grid, small driver differences pass, and the test also checks that a living room without its sofa fails it |

Personas (`tests/e2e/personas.spec.ts`):

- **Ana**, renting out a flat in Novi Sad, on her phone in Serbian: picks the cheapest look, checks the total drops, opens a product card and its store link, and the page never scrolls sideways.
- **Jonas** in Berlin, desktop, German: switches to Germany, verifies every link goes to IKEA Germany, swaps the sofa, shares the link and opens it in a new tab with the same total.
- **Mira**, keyboard and screen reader only: skip link, view shortcuts, help dialog, language cycling, axe scan.
- **Luka**, a landlord: draws a studio from a template, adds a bedroom with the keyboard, saves, reloads, exports JSON, deletes.
- **Nina**, only a picture of her plan: loads it, sets the scale from the 8 m dimension line, draws the living room to it, saves; the picture never goes into share links.
- **Dario**, has a picture of a plan and his own Claude API key: lets Claude read it (the API is stubbed; the test checks the request), gets two rooms over the picture, draws a third by dragging, clicks a window onto its wall, saves.
- **Tea** (`tests/e2e/walk.spec.ts`), walks through the demo flat: from the living room through the bedroom door, around inside holding W A S D (more than a metre in all) without ever leaving the room's walls, and back through the same door.
- **Lea**, wants it free: reads the plan with a Google AI Studio key (stubbed), sees the free-tier privacy note first, and when the quota runs out is told a paid key is needed while her rooms stay.
- **Sara**, rearranging: selects the sofa, drags it with the mouse into the coffee table, sees the warning, turns it with `T`, undoes everything with the button and Ctrl+Z, redoes with Ctrl+Y.
- **Petra**, old laptop: starts a photoreal render, cancels it mid-way, the page stays usable.
- **Emir** in Sarajevo, in Bosnian, 9,000 KM to spend: sets the budget, checks the total stays under it with nothing that does not fit, sees delivery store by store, and opens the measuring sheet.
- **Vesna** (`tests/e2e/stylist.spec.ts`), knows what she wants but not what to buy: describes it in a sentence, gets a setup within her budget with a sofa bed and no coat stand, then asks for another coffee table and sees that nothing else in the list moved; the test checks the key went in a header and not the URL, that the follow-up carries the earlier wish and the current list, that a Claude key asks the small model for the schema only, and that an unusable answer changes nothing.
- **Marko**, renting the flat out: makes a listing sheet and checks it has photos of the rooms, the plan, the areas and the furniture, an editable title, prices only when he asks, and the 3D view left as it was.

URL matrix (`tests/e2e/matrix.spec.ts`), in Chromium, Firefox and WebKit: every market and all five languages, Bosnia on a phone, Croatia in dark mode, a link with moved furniture, a link carrying a whole floor plan, and a deliberately broken link. Each must load without console errors, show the total in the right currency and never scroll sideways. A separate test stubs IKEA's endpoint and checks that *Refresh prices* applies a new sale and remembers it after a reload.

CI (`.github/workflows/ci.yml`): lint (Biome) → typecheck → unit tests → build → Playwright (Chromium, Firefox, WebKit) → deploy to GitHub Pages on `main`. CodeQL scans the code weekly and on every pull request; Dependabot proposes dependency updates monthly.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests
npm run lint         # Biome lint + format check (npm run format fixes)
npm run build && npx playwright test
```

## Keyboard

`0–9` camera views · arrows look around · `+`/`−` zoom · `T` turn the selected piece · Shift + arrows nudge it · Ctrl+Z / Ctrl+Y undo/redo · `R` photoreal render · `E` floor plan · `L` language · `Esc` close/cancel · `?` help

## Roadmap

- Paint and laminate as real products with prices, on top of the quantities the plan gives today.
- “Place it in my room”: export the chosen piece to AR on a phone, at its real size.
- Angled walls; more than one floor.
- A performance budget in CI.

## Limits

- Rooms are rectangles, or L and U shapes made of a main rectangle and extensions; there are no angled walls yet.
- The AI stylist needs your own key too, and only steers the planner: it does not see pictures of the rooms or choose individual products.
- Reading a plan needs your own key: Gemini is free up to a daily quota (and on the free tier Google may use what is sent), Claude is paid (a few cents per plan). Either way it is a first draft: check the rooms against the picture before saving.
- The planner is rule-based; it proposes, you drag things where you want them. Fit checks use the plan, not a laser measure.
- Prices are at most a day old (IKEA: live on *Refresh prices*); stores behind a bot challenge are checked by hand, and the app shows the date.
- The interface is in English, German, Serbian, Bosnian and Croatian. Croatian is a layer over Bosnian with only the words that differ (hladnjak, kupaonica, tlocrt), and a unit test fails if an ekavian word slips into either.

Tried it on your flat? [Send feedback](https://github.com/aco993/flatfit/issues/new?template=feedback.yml) — what was unclear or missing helps most.

MIT licensed. Third-party assets: see [THIRD_PARTY.md](THIRD_PARTY.md).
