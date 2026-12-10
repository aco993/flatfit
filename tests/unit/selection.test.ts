import { describe, expect, it } from 'vitest';
import rs from '../../src/data/catalogs/rs.json';
import de from '../../src/data/catalogs/de.json';
import at from '../../src/data/catalogs/at.json';
import ba from '../../src/data/catalogs/ba.json';
import hr from '../../src/data/catalogs/hr.json';
import type { Catalog, Project, SlotId } from '../../src/types';
import { DEMO, RS_PRESETS } from '../../src/data/demo';
import { fromTemplate } from '../../src/data/templates';
import { autoLayout, WARDROBE_PASSAGE } from '../../src/domain/layout';
import { activeSlots } from '../../src/domain/slots';
import {
  decodeSelection,
  dimsOf,
  effectivePrice,
  encodeSelection,
  family,
  fitIssues,
  fixDeps,
  ownProducts,
  generate,
  panelsFor,
  rodLength,
  indexCatalog,
  lines,
  total,
  unitsNeeded,
  USE,
  baseFit,
} from '../../src/domain/selection';

const ixRS = indexCatalog(rs as Catalog),
  ixDE = indexCatalog(de as Catalog),
  ixAT = indexCatalog(at as Catalog);
const ixBA = indexCatalog(ba as Catalog),
  ixHR = indexCatalog(hr as Catalog);
const TODAY = '2026-10-30';

describe('units needed', () => {
  it('counts curtains by window width and buys pairs as one pack', () => {
    // a pair of 145 cm panels for an ordinary window, two pairs for the 2.4 m living-room window of the demo
    expect(panelsFor(0.8, 145)).toBe(2);
    expect(panelsFor(1.6, 145)).toBe(2);
    expect(panelsFor(2.4, 145)).toBe(4);
    expect(panelsFor(2.4, undefined)).toBe(2);
    const pair = { ...ixDE.bySlot.get('curtains')!.find(p => p.pack === 2)!, w: 145 };
    // demo: 4 panels in the living room, 2 in the bedroom → 6 panels → 3 pairs
    expect(unitsNeeded('curtains', pair, DEMO, { curtains: pair.id }, ixDE)).toBe(3);
    expect(unitsNeeded('rods', ixDE.bySlot.get('rods')![0], DEMO, {}, ixDE)).toBe(2);
  });
  it('picks a curtain rod long enough for the widest window', () => {
    const rods = ixRS.bySlot.get('rods')!;
    expect(rodLength(rods.find(r => /IRJA/.test(r.name)))).toBe(1.4);
    expect(rodLength({ ...rods[0], w: undefined, name: 'Set garnišni, bela, 120-210 cm' })).toBe(2.1);
    for (const style of ['cheap', 'light', 'warm'] as const) {
      const sel = generate(style, DEMO, ixRS, TODAY);
      // the demo living-room window is 2.4 m wide, so the rod has to reach 2.6 m
      expect(rodLength(ixRS.byId.get(sel.rods!)), style).toBeGreaterThanOrEqual(2.6);
    }
    // without a flat there is nothing to measure against: the cheapest rod
    const cheapestRod = rods.slice().sort((a, b) => a.price - b.price)[0];
    expect(fixDeps({ curtains: ixRS.bySlot.get('curtains')![0].id }, ixRS).rods).toBe(cheapestRod.id);
  });
  it('needs no chairs when the table set includes them, otherwise four', () => {
    const set = ixRS.cat.products.find(p => p.slot === 'table' && p.includesChairs);
    const plain = ixRS.cat.products.find(p => p.slot === 'table' && !p.includesChairs)!;
    const chair = ixRS.bySlot.get('chairs')![0];
    expect(unitsNeeded('chairs', chair, DEMO, { table: plain.id, chairs: chair.id }, ixRS)).toBe(4);
    if (set) expect(unitsNeeded('chairs', chair, DEMO, { table: set.id, chairs: chair.id }, ixRS)).toBe(0);
  });
  it('covers the kitchen length with worktop pieces', () => {
    const k = ixRS.cat.products.find(p => p.slot === 'kitchen' && p.needsWorktop && (p.w || 0) > 150)!;
    const wt = ixRS.bySlot.get('worktop')!.find(p => p.w === 100)!;
    expect(unitsNeeded('worktop', wt, DEMO, { kitchen: k.id, worktop: wt.id }, ixRS)).toBe(Math.ceil(((k.w || 0) - 1) / 100));
  });
  it('uses two narrow slatted bases for a 160 cm bed', () => {
    const bed = ixDE.bySlot.get('bed')!.find(p => p.needsBase)!;
    const narrow = ixDE.bySlot.get('base')!.find(p => (p.w || 0) <= 90)!;
    expect(unitsNeeded('base', narrow, DEMO, { bed: bed.id, base: narrow.id }, ixDE)).toBe(2);
  });
  it('lays bases side by side only when together they match the mattress', () => {
    const b = (w: number) => ({ id: 'b', slot: 'base', store: 'x', name: 'b', url: 'https://x', price: 1, color: '', w }) as const;
    expect(baseFit(b(80), 160)).toEqual({ n: 2, fits: true });
    expect(baseFit(b(79.7), 160)).toEqual({ n: 2, fits: true });
    expect(baseFit(b(90), 160)).toEqual({ n: 2, fits: false });
    expect(baseFit(b(90), 180)).toEqual({ n: 2, fits: true });
    expect(baseFit(b(140), 160).fits).toBe(false);
    expect(baseFit(b(160), 160)).toEqual({ n: 1, fits: true });
  });
  it('never pairs a 160 bed with two 90 cm bases, and says why when the user did', () => {
    const bed = ixRS.bySlot.get('bed')!.find(p => p.needsBase && p.w && p.w >= 160 && p.w < 180)!;
    const m = ixRS.bySlot.get('mattress')!.find(p => p.w === 160)!;
    const s = fixDeps({ bed: bed.id, mattress: m.id }, ixRS, DEMO);
    const base = ixRS.byId.get(s.base!)!;
    expect(baseFit(base, 160).fits, base.id).toBe(true);
    expect(unitsNeeded('base', base, DEMO, s, ixRS) * (base.w || 160)).toBeGreaterThanOrEqual(155);
    // a chosen 90 cm base is swapped for one that fits
    const wide = ixRS.bySlot.get('base')!.find(p => p.w === 90)!;
    expect(baseFit(ixRS.byId.get(fixDeps({ ...s, base: wide.id }, ixRS, DEMO).base!)!, 160).fits).toBe(true);
    // and when only a misfit is left, the fit check names it
    const issues = fitIssues(DEMO, { ...s, base: wide.id }, ixRS);
    expect(issues.find(i => i.code === 'baseWidth')?.v).toMatchObject({ n: 2, w: 90, sum: 180, mattress: 160 });
  });
});

describe('prices', () => {
  it('falls back to the regular price after a promotion ends', () => {
    const p = ixRS.cat.products.find(x => x.until && x.regular)!;
    expect(effectivePrice(p, '2026-10-01').price).toBe(p.price);
    const after = new Date(Date.parse(p.until!) + 86400000).toISOString().slice(0, 10);
    expect(effectivePrice(p, after)).toMatchObject({ price: p.regular, expired: true });
  });
  it('totals equal the sum of lines', () => {
    const sel = fixDeps({ ...RS_PRESETS.scandi }, ixRS);
    const ls = lines(DEMO, sel, ixRS, TODAY);
    expect(total(ls)).toBe(ls.reduce((s, l) => s + l.unitPrice * l.units, 0));
    expect(total(ls)).toBeGreaterThan(100000);
  });
});

describe('dependencies', () => {
  it('adds a worktop when the kitchen needs one and removes it when not', () => {
    const k1 = ixRS.cat.products.find(p => p.slot === 'kitchen' && p.needsWorktop)!;
    const k2 = ixRS.cat.products.find(p => p.slot === 'kitchen' && !p.needsWorktop)!;
    expect(fixDeps({ kitchen: k1.id }, ixRS).worktop).toBeTruthy();
    expect(fixDeps({ kitchen: k2.id, worktop: 'fi-wt-hrast' }, ixRS).worktop).toBeUndefined();
  });
});

describe('fit checks', () => {
  it('flags a kitchen + fridge longer than the niche', () => {
    const big = ixRS.cat.products.filter(p => p.slot === 'kitchen').sort((a, b) => (b.w || 0) - (a.w || 0))[0];
    const fr = ixRS.bySlot.get('fridge')![0];
    const iss = fitIssues(DEMO, { kitchen: big.id, fridge: fr.id }, ixRS);
    expect(iss.some(i => i.code === 'kitchenRun')).toBe((big.w || 0) + (fr.w || 0) > 248);
  });
  it('soft warning for 10 cm or less, hard above', () => {
    const iss = fitIssues(DEMO, { sofa: 'fi-vegas' }, ixRS);
    for (const i of iss) if (i.v.over !== undefined) expect(i.hard).toBe(Number(i.v.over) > 10);
  });
});

describe('generated proposals', () => {
  const projects: Project[] = [DEMO, fromTemplate('studio', 's', 'de'), fromTemplate('tworoom', 't', 'de')];
  for (const [name, ix] of [
    ['rs', ixRS],
    ['ba', ixBA],
    ['hr', ixHR],
    ['de', ixDE],
    ['at', ixAT],
  ] as const) {
    for (const p of projects) {
      it(`${name} / ${p.rooms.length} rooms: "cheap" fills every required slot and nothing is a hard misfit`, () => {
        const sel = generate('cheap', p, ix, TODAY);
        for (const sd of activeSlots(p))
          if (!sd.optional && !sd.dependent && ix.bySlot.get(sd.id)?.length) expect(sel[sd.id], sd.id).toBeTruthy();
        const hard = fitIssues(p, sel, ix).filter(i => i.hard && !/needs/.test(i.code));
        expect(hard.map(i => i.slot + ':' + i.code)).toEqual([]);
      });
    }
  }
  const soft = (p: Project, sel: ReturnType<typeof generate>, ix: typeof ixRS) =>
    fitIssues(p, sel, ix)
      .filter(i => !i.hard && !/needs/.test(i.code))
      .map(i => i.slot + ':' + i.code);
  it('takes a piece without a fit warning over a cheaper one with a warning, even when a later piece causes it', () => {
    // the kitchen is picked before the fridge; every fridge makes a 2 m kitchen too long for the niche
    expect(soft(DEMO, generate('light', DEMO, ixRS, TODAY), ixRS)).not.toContain('kitchen:kitchenRun');
    // a tight walkway in front of the wardrobe stays only where every wardrobe in the catalogue makes it tight
    for (const [ix, p] of [
      [ixAT, DEMO],
      [ixRS, fromTemplate('tworoom', 't', 'rs')],
    ] as const)
      for (const st of ['cheap', 'light', 'warm', 'dark', 'color'] as const) {
        const sel = generate(st, p, ix, TODAY);
        if (soft(p, sel, ix).includes('wardrobe:passage'))
          for (const w of ix.bySlot.get('wardrobe')!)
            expect(soft(p, { ...sel, wardrobe: w.id }, ix), `${st} ${w.id}`).toContain('wardrobe:passage');
      }
  });
  it('keeps a warning only where no piece avoids it, and says so', () => {
    const sel = generate('cheap', DEMO, ixBA, TODAY);
    expect(soft(DEMO, sel, ixBA)).toContain('wardrobe:passage');
    // with this bed, every wardrobe in the Bosnian catalogue leaves less than 60 cm in the demo bedroom
    for (const w of ixBA.bySlot.get('wardrobe')!) expect(soft(DEMO, { ...sel, wardrobe: w.id }, ixBA), w.id).toContain('wardrobe:passage');
    // in Serbia's two-room template a wardrobe leaves room in front of the bed, and the proposal takes it
    const two = fromTemplate('tworoom', 't', 'rs');
    expect(soft(two, generate('cheap', two, ixRS, TODAY), ixRS)).not.toContain('wardrobe:passage');
  });
  it('warns about pieces that fit the room but not the use, and the proposal avoids them', () => {
    const sel = generate('cheap', DEMO, ixRS, TODAY);
    const use = (s: typeof sel) => fitIssues(DEMO, s, ixRS).filter(i => USE.has(i.code));
    // a 90 cm bench under a 43" TV, a 10 cm foam mattress, a 79 cm wardrobe for two
    const bench = ixRS.bySlot.get('tvunit')!.find(p => p.w === 90)!,
      tv = ixRS.bySlot.get('tv')!.find(p => (p.w || 0) > 95)!,
      thin = ixRS.bySlot.get('mattress')!.find(p => (p.h || 99) < 15)!,
      small = ixRS.bySlot.get('wardrobe')!.find(p => (p.w || 999) < 80)!;
    const bad = use({ ...sel, tvunit: bench.id, tv: tv.id, mattress: thin.id, wardrobe: small.id }).map(i => i.slot + ':' + i.code);
    expect(bad).toEqual(expect.arrayContaining(['tvunit:tvWide', 'mattress:thinMattress', 'wardrobe:smallWardrobe']));
    // no proposal goes for a bench narrower than its TV or a mattress too thin to sleep on; a small wardrobe only
    // where a wider one would make the walkway in front of the bed tight (the demo bedroom is 3.2 m deep)
    for (const st of ['cheap', 'light', 'warm', 'dark', 'color'] as const) {
      const s = generate(st, DEMO, ixRS, TODAY);
      expect(
        use(s)
          .map(i => i.slot + ':' + i.code)
          .filter(k => k !== 'wardrobe:smallWardrobe'),
        st,
      ).toEqual([]);
      if (use(s).some(i => i.code === 'smallWardrobe'))
        for (const w of ixRS.bySlot.get('wardrobe')!.filter(p => (p.w || 0) >= 100))
          expect(
            fitIssues(DEMO, { ...s, wardrobe: w.id }, ixRS).some(i => !USE.has(i.code) && i.slot === 'wardrobe'),
            `${st} ${w.id}`,
          ).toBe(true);
    }
  });
  it('"dark" prefers dark colours more often than "light"', () => {
    const dark = generate('dark', DEMO, ixRS, TODAY),
      light = generate('light', DEMO, ixRS, TODAY);
    const count = (s: typeof dark, f: string) => Object.values(s).filter(id => family(ixRS.byId.get(id!)?.hex) === f).length;
    expect(count(dark, 'dark')).toBeGreaterThan(count(light, 'dark'));
  });
});

describe('layout', () => {
  it('places every piece of the demo inside its room', () => {
    const sel = fixDeps({ ...RS_PRESETS.scandi }, ixRS);
    const L = autoLayout(DEMO, s => dimsOf(sel[s] ? ixRS.byId.get(sel[s]!) : undefined, s));
    for (const pl of L.placements) {
      const r = DEMO.rooms.find(x => x.id === pl.room)!;
      expect(pl.x, pl.slot).toBeGreaterThanOrEqual(r.x - 0.01);
      expect(pl.x, pl.slot).toBeLessThanOrEqual(r.x + r.w + 0.01);
      expect(pl.z, pl.slot).toBeGreaterThanOrEqual(r.z - 0.01);
      expect(pl.z, pl.slot).toBeLessThanOrEqual(r.z + r.d + 0.01);
    }
    for (const s of ['sofa', 'tvunit', 'bed', 'wardrobe', 'kitchen', 'table', 'hall', 'washer', 'terrace'] as const)
      expect(
        L.placements.some(p => p.slot === s),
        s,
      ).toBe(true);
    expect(L.curtains.length).toBe(2);
  });
  it('keeps the bedside tables and the wardrobe out of the way of a bedroom door next to a corner', () => {
    // the demo bedroom door is in the wall x = 4, z 2.35–3.10, 10 cm from the corner with the wall z = 3.2: open,
    // it reaches 75 cm along that wall. Nothing of the bed group or the wardrobe may stand there, in any look.
    const zone = { x0: 4, x1: 4.8, z0: 2.35, z1: 3.2 };
    const box = (p: { x: number; z: number; rot: number }, w: number, d: number) => {
      const [nx, nz] = [Math.round(Math.sin(p.rot)), Math.round(Math.cos(p.rot))]; // inward, away from the wall
      const [ax, az] = [Math.abs(nz), Math.abs(nx)]; // along the wall
      const xs = [p.x - (ax * w) / 2, p.x + (ax * w) / 2, p.x + nx * d - (ax * w) / 2, p.x + nx * d + (ax * w) / 2];
      const zs = [p.z - (az * w) / 2, p.z + (az * w) / 2, p.z + nz * d - (az * w) / 2, p.z + nz * d + (az * w) / 2];
      return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
    };
    const hits = (b: ReturnType<typeof box>) =>
      b.x0 < zone.x1 - 0.01 && b.x1 > zone.x0 + 0.01 && b.z0 < zone.z1 - 0.01 && b.z1 > zone.z0 + 0.01;
    for (const st of ['cheap', 'light', 'warm', 'dark', 'color'] as const) {
      const sel = generate(st, DEMO, ixRS, TODAY);
      const D = (s: SlotId) => dimsOf(sel[s] ? ixRS.byId.get(sel[s]!) : undefined, s);
      const L = autoLayout(DEMO, D);
      const pl = (s: SlotId) => L.placements.find(p => p.slot === s && p.room === 'bedroom')!;
      const bed = D('bed'),
        night = D('night'),
        ward = D('wardrobe');
      expect(hits(box(pl('bed'), bed.w + 2 * night.w, night.d)), `${st}: bedside tables`).toBe(false);
      expect(hits(box(pl('bed'), bed.w, bed.d)), `${st}: bed`).toBe(false);
      expect(hits(box(pl('wardrobe'), ward.w, ward.d)), `${st}: wardrobe`).toBe(false);
    }
  });
  it('puts the sofa and TV on opposite walls of the living room', () => {
    const L = autoLayout(DEMO, s => dimsOf(undefined, s));
    const sofa = L.placements.find(p => p.slot === 'sofa')!,
      tv = L.placements.find(p => p.slot === 'tvunit')!;
    expect(Math.abs(Math.abs(sofa.rot - tv.rot) - Math.PI)).toBeLessThan(1e-6);
  });
});

describe('share links', () => {
  it('round-trip a selection and drop unknown or mismatched ids', () => {
    const sel = { sofa: 'fi-vegas', bed: 'fi-varadero' } as const;
    const code = encodeSelection(sel);
    expect(decodeSelection(code, ixRS)).toEqual(sel);
    expect(decodeSelection(encodeSelection({ sofa: 'fi-varadero', bed: 'nope' } as never), ixRS)).toEqual({});
    expect(decodeSelection('garbage%%', ixRS)).toEqual({});
  });
});

describe('colour families', () => {
  it('classifies typical furniture colours', () => {
    expect(family('#1d1e20')).toBe('dark');
    expect(family('#f2f1ec')).toBe('light');
    expect(family('#c9a679')).toBe('warm');
    expect(family('#3c5a85')).toBe('color');
  });
});

describe('a saved selection from another country', () => {
  it('is not taken as this country’s choice; a few delisted products are tolerated', () => {
    const rsIx = indexCatalog(rs as Catalog),
      baIx = indexCatalog(ba as Catalog);
    const baSel = generate('light', DEMO, baIx, '2026-11-09'),
      rsSel = generate('light', DEMO, rsIx, '2026-11-09');
    expect(ownProducts(baSel, rsIx)).toBe(false);
    expect(ownProducts(rsSel, rsIx)).toBe(true);
    expect(ownProducts({ ...rsSel, sofa: 'rs-gone-since-last-week' }, rsIx)).toBe(true);
    expect(ownProducts({}, rsIx)).toBe(false);
  });
});

describe('wardrobe and bed in a bedroom that is wide but not deep', () => {
  // A made-up flat: a living room on top, under it a bedroom 3.5 m wide and 3.05 m deep with its door
  // near the top of the east wall (from the hall) and its window on the west wall. The usual
  // arrangement put the bed on the long north wall and the wardrobe facing it, about 30 cm away.
  const flat: Project = {
    id: 't-bed',
    name: 'Bedroom test',
    country: 'rs',
    wallHeight: 2.6,
    rooms: [
      { id: 'liv', type: 'living', x: 0, z: 0, w: 4.9, d: 3.4 },
      { id: 'bed', type: 'bedroom', x: 0, z: 3.4, w: 3.5, d: 3.05 },
      { id: 'hal', type: 'hall', x: 3.5, z: 3.4, w: 1.4, d: 3.05 },
    ],
    open: [['liv', 'hal']],
    openings: [
      { id: 'o1', kind: 'entry', room: 'hal', side: 's', at: 0.25, width: 0.9 },
      { id: 'o2', kind: 'door', room: 'bed', side: 'e', at: 0.3, width: 0.8 },
      { id: 'o3', kind: 'window', room: 'liv', side: 'w', at: 1, width: 1.6 },
      { id: 'o4', kind: 'window', room: 'bed', side: 'w', at: 0.8, width: 1.2 },
    ],
  };
  for (const [name, ix] of [
    ['rs', ixRS],
    ['ba', ixBA],
    ['de', ixDE],
  ] as const)
    it(`${name}: leaves at least 60 cm in front of the wardrobe, with the bed and both bedside tables in place`, () => {
      const sel = generate('light', flat, ix, TODAY);
      // (a use warning such as a small wardrobe is not about fitting the room)
      const issues = fitIssues(flat, sel, ix).filter(
        i => (i.slot === 'wardrobe' || i.slot === 'bed' || i.slot === 'night') && !USE.has(i.code),
      );
      expect(issues.map(i => i.slot + ':' + i.code)).toEqual([]);
      const D = (s: SlotId) => dimsOf(sel[s] ? ix.byId.get(sel[s]!) : undefined, s);
      const w = autoLayout(flat, D).placements.find(p => p.slot === 'wardrobe');
      expect(w, 'a wardrobe is planned').toBeTruthy();
      expect(w!.gap === undefined || w!.gap >= WARDROBE_PASSAGE).toBe(true);
    });
});
