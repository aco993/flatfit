import LZString from 'lz-string';
import type { Catalog, Product, Project, SlotId } from '../types';
import { type SlotDef, activeSlots, curtainWindows, roomsOfType, slotDef } from './slots';
import { autoLayout, type Dims, type Layout } from './layout';
import { applyMoves, moveIssues } from './moves';

export type Selection = Partial<Record<SlotId, string>>;
export type Style = 'cheap' | 'light' | 'warm' | 'dark' | 'color';

export interface Index {
  cat: Catalog;
  byId: Map<string, Product>;
  bySlot: Map<SlotId, Product[]>;
}
export function indexCatalog(cat: Catalog): Index {
  const byId = new Map<string, Product>(),
    bySlot = new Map<SlotId, Product[]>();
  for (const p of cat.products) {
    if (p.unavailable) continue;
    byId.set(p.id, p);
    (bySlot.get(p.slot) || bySlot.set(p.slot, []).get(p.slot)!).push(p);
  }
  return { cat, byId, bySlot };
}

const DEFAULT_CM: Partial<Record<SlotId, [number, number, number]>> = {
  kitchen: [180, 60, 85],
  fridge: [55, 60, 175],
  table: [120, 80, 75],
  chairs: [45, 50, 85],
  sofa: [200, 90, 85],
  armchair: [75, 80, 80],
  coffee: [100, 55, 45],
  tvunit: [150, 40, 50],
  sideboard: [120, 40, 85],
  tv: [97, 6, 56],
  rug: [230, 160, 1],
  floorlamp: [35, 35, 150],
  bed: [168, 208, 100],
  mattress: [160, 200, 20],
  base: [160, 200, 8],
  wardrobe: [120, 55, 200],
  night: [40, 40, 50],
  lamps: [20, 20, 40],
  washer: [60, 57, 85],
  hall: [60, 30, 100],
  hooks: [50, 8, 15],
  // a bistro set as it stands on a narrow balcony: a 60 cm table with a chair at each end
  terrace: [150, 60, 75],
  curtains: [140, 2, 250],
  rods: [210, 3, 3],
  pendant: [40, 40, 30],
  sink: [56, 46, 20],
  faucet: [20, 20, 35],
  hob: [58, 50, 5],
  oven: [60, 56, 60],
  hood: [60, 50, 15],
  worktop: [100, 60, 4],
};
export function dimsOf(p: Product | undefined, slot: SlotId): Dims {
  const def = DEFAULT_CM[slot] || [50, 50, 50];
  const w = p?.w ?? def[0],
    d = p?.d ?? (p?.round ? w : def[1]),
    h = p?.h ?? def[2];
  const dims: Dims = { w: w / 100, d: d / 100, h: h / 100 };
  if (p?.corner && dims.d > 1.05) dims.corner = true;
  return dims;
}

/** Promotions expire: after `until` the regular price applies again. */
export function effectivePrice(p: Product, today: string) {
  const expired = !!p.until && p.until < today;
  return { price: expired && p.regular ? p.regular : p.price, expired, promo: !!p.until && !expired };
}

const get = (ix: Index, sel: Selection, s: SlotId) => {
  const id = sel[s];
  return id ? ix.byId.get(id) : undefined;
};

/**
 * Slatted bases for one bed: how many lie side by side, and whether together they match the mattress (within 5 cm).
 * Two 80 cm bases make a 160 bed; two 90 cm ones make 180 and do not fit its frame. A base without a width counts as one that fits.
 */
export function baseFit(p: Product, mattressCm: number): { n: number; fits: boolean } {
  if (!p.w) return { n: 1, fits: true };
  const n = Math.max(1, Math.round(mattressCm / p.w));
  return { n, fits: Math.abs(n * p.w - mattressCm) <= 5 };
}
const mattressCm = (ix: Index, sel: Selection) => get(ix, sel, 'mattress')?.w || 160;

/** How many packs of the chosen product this apartment needs. */
export function unitsNeeded(slot: SlotId, p: Product | undefined, proj: Project, sel: Selection, ix: Index): number {
  if (!p) return 0;
  const pack = p.pack || 1;
  const beds = roomsOfType(proj, 'bedroom').length;
  const per = (n: number) => Math.ceil(n / pack);
  switch (slot) {
    case 'chairs': {
      const t = get(ix, sel, 'table');
      return t?.includesChairs ? 0 : per(4);
    }
    case 'worktop': {
      const k = get(ix, sel, 'kitchen');
      if (!k?.needsWorktop) return 0;
      return Math.max(1, Math.ceil(((k.w || 180) - 1) / (p.w || 100)));
    }
    case 'base': {
      const b = get(ix, sel, 'bed');
      if (!b?.needsBase) return 0;
      return beds * baseFit(p, mattressCm(ix, sel)).n;
    }
    case 'faucet': {
      const s = get(ix, sel, 'sink');
      return s?.includesFaucet ? 0 : 1;
    }
    case 'night':
    case 'lamps':
      return per(2 * beds);
    case 'bed':
    case 'mattress':
    case 'wardrobe':
      return beds;
    case 'curtains':
      return per(curtainWindows(proj).reduce((n, o) => n + panelsFor(o.width, p.w), 0));
    case 'rods':
      return curtainWindows(proj).length;
    case 'pendant':
      return proj.rooms.filter(
        r => ['living', 'bedroom', 'dining'].includes(r.type) || (r.type === 'kitchen' && !proj.rooms.some(x => x.type === 'dining')),
      ).length;
    case 'sofa':
    case 'coffee':
    case 'tvunit':
    case 'sideboard':
    case 'tv':
    case 'rug':
    case 'armchair':
    case 'floorlamp':
      return roomsOfType(proj, 'living').length;
    case 'terrace':
      return Math.min(1, roomsOfType(proj, 'terrace').length);
    case 'washer':
      return 1;
    default:
      return per(1);
  }
}

export interface Line {
  slot: SlotId;
  product?: Product;
  units: number;
  unitPrice: number;
  total: number;
  expired: boolean;
  promo: boolean;
}
export function lines(proj: Project, sel: Selection, ix: Index, today: string): Line[] {
  return activeSlots(proj).map(sd => {
    const p = get(ix, sel, sd.id),
      units = unitsNeeded(sd.id, p, proj, sel, ix);
    const e = p ? effectivePrice(p, today) : { price: 0, expired: false, promo: false };
    return { slot: sd.id, product: p, units, unitPrice: e.price, total: e.price * units, expired: e.expired, promo: e.promo && units > 0 };
  });
}
export const total = (ls: Line[]) => ls.reduce((s, l) => s + l.total, 0);

const cheapest = (ps: Product[] | undefined, pref?: (p: Product) => boolean) => {
  const list = (ps || []).slice().sort((a, b) => a.price - b.price);
  return (pref && list.find(pref)) || list[0];
};

/**
 * Whether a saved selection belongs to this catalogue: at least half of its products are in it.
 * A few may have been delisted since; a selection made of another country's products is not ours.
 */
export function ownProducts(sel: Selection, ix: Index): boolean {
  const ids = Object.values(sel).filter((v): v is string => typeof v === 'string');
  return ids.length > 0 && ids.filter(id => ix.byId.has(id)).length * 2 >= ids.length;
}

/** A rod runs this far past the window on both sides together, so open curtains clear the glass. */
export const ROD_OVERHANG = 0.2;
/** A closed curtain hangs in folds: its fabric is about this many times as wide as the rod. */
export const CURTAIN_FULLNESS = 1.5;

/**
 * Curtain panels for one window: a pair for an ordinary window, two pairs once one pair would hang flat across a
 * wide one (a 2.4 m living-room window needs four 145 cm panels). A product without a width counts as a pair.
 */
export function panelsFor(width: number, panelCm?: number): number {
  if (!panelCm) return 2;
  return Math.max(2, 2 * Math.ceil(((width + ROD_OVERHANG) * CURTAIN_FULLNESS) / ((2 * panelCm) / 100)));
}

/** How far a curtain rod reaches, in metres: its width, or the longest length in its name ("120-210 cm"). */
export function rodLength(p: Product | undefined): number {
  if (!p) return 0;
  if (p.w) return p.w / 100;
  const m = /(\d+)(?:\s*[-–]\s*(\d+))?\s*cm/.exec(p.name);
  return m ? Number(m[2] || m[1]) / 100 : 0;
}

/**
 * The rod for a flat: the cheapest that spans its widest curtained window with some overhang, or the longest
 * there is when none does. Without a flat, simply the cheapest.
 */
function pickRod(ix: Index, proj?: Project): Product | undefined {
  const rods = (ix.bySlot.get('rods') || []).filter(r => r.price > 0);
  if (!proj) return cheapest(rods);
  const need = Math.max(0, ...curtainWindows(proj).map(o => o.width)) + ROD_OVERHANG;
  const fit = rods.filter(r => rodLength(r) >= need - 1e-6);
  return fit.length ? cheapest(fit) : rods.slice().sort((a, b) => rodLength(b) - rodLength(a))[0];
}

/** The base for a bed: the cheapest set that matches the mattress width, else the cheapest base at all. */
function pickBase(ix: Index, mw: number): Product | undefined {
  const bases = (ix.bySlot.get('base') || []).filter(p => p.price > 0);
  const cost = (p: Product) => p.price * baseFit(p, mw).n;
  const fit = bases.filter(p => baseFit(p, mw).fits).sort((a, b) => cost(a) - cost(b));
  return fit[0] || cheapest(bases);
}

/**
 * Worktop, slatted base, chairs and curtain rods follow the main piece they belong to. Given the flat, the rod is
 * picked long enough for its widest window.
 */
export function fixDeps(sel: Selection, ix: Index, proj?: Project): Selection {
  const s = { ...sel };
  const k = get(ix, s, 'kitchen');
  if (k && !k.needsWorktop) delete s.worktop;
  else if (k && !s.worktop) s.worktop = cheapest(ix.bySlot.get('worktop'), w => family(w.hex) === family(k.hex2 || k.hex))?.id;
  const b = get(ix, s, 'bed');
  if (b && !b.needsBase) delete s.base;
  else if (b) {
    const cur = get(ix, s, 'base'),
      mw = mattressCm(ix, s);
    if (!cur || !baseFit(cur, mw).fits) s.base = pickBase(ix, mw)?.id || s.base;
  }
  const t = get(ix, s, 'table');
  if (t?.includesChairs) delete s.chairs;
  else if (t && !s.chairs) s.chairs = cheapest(ix.bySlot.get('chairs'))?.id;
  if (s.curtains && !s.rods) s.rods = pickRod(ix, proj)?.id;
  if (!s.curtains) delete s.rods;
  return s;
}

// ---- colour families from hex, so they work for every language ----
export function family(hex?: string): 'light' | 'warm' | 'dark' | 'color' | '' {
  if (!hex || !/^#?[0-9a-f]{6}$/i.test(hex)) return '';
  const n = parseInt(hex.replace('#', ''), 16),
    r = (n >> 16) / 255,
    g = ((n >> 8) & 255) / 255,
    b = (n & 255) / 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    l = (mx + mn) / 2,
    d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) {
    h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  if (l < 0.33) return 'dark';
  if (l > 0.86) return 'light';
  if (s > 0.2 && h >= 80 && h <= 330) return 'color';
  if (s > 0.12 && h >= 10 && h < 70) return 'warm';
  return l > 0.55 ? 'light' : 'dark';
}

// ---- fit checks ----
export interface Issue {
  slot: SlotId;
  hard: boolean;
  code: string;
  v: Record<string, number | string>;
}
const cm = (m: number) => Math.round(m * 100);

export function fitIssues(proj: Project, sel: Selection, ix: Index, layout?: Layout): Issue[] {
  const D = (s: SlotId) => dimsOf(get(ix, sel, s), s);
  const L = layout || applyMoves(autoLayout(proj, D), proj.moves);
  const out: Issue[] = [];
  const pl = (s: SlotId) => L.placements.find(p => p.slot === s);
  const over = (slot: SlotId, need: number, have: number, code: string, extra: Record<string, number | string> = {}) => {
    if (need <= have + 0.005) return;
    const o = need - have;
    out.push({ slot, hard: o > 0.1, code, v: { need: cm(need), have: cm(have), over: cm(o), ...extra } });
  };
  const has = (s: SlotId) => !!get(ix, sel, s);
  if (has('kitchen') && pl('kitchen'))
    over('kitchen', D('kitchen').w + (has('fridge') ? D('fridge').w + 0.01 : 0), pl('kitchen')!.maxW, 'kitchenRun');
  if (has('sofa') && pl('sofa')) over('sofa', D('sofa').w, pl('sofa')!.maxW, 'wall');
  if (has('tvunit') && pl('tvunit')) over('tvunit', D('tvunit').w, pl('tvunit')!.maxW, 'wall');
  if (has('sideboard')) {
    const s = pl('sideboard');
    if (!s) out.push({ slot: 'sideboard', hard: true, code: 'noWall', v: {} });
    else over('sideboard', D('sideboard').w, s.maxW, 'wall');
  }
  if (has('wardrobe')) {
    const w = pl('wardrobe');
    if (!w) out.push({ slot: 'wardrobe', hard: true, code: 'noWall', v: {} });
    else {
      over('wardrobe', D('wardrobe').w, w.maxW, 'wall');
      if (w.gap !== undefined && w.gap < 0.6)
        out.push({ slot: 'wardrobe', hard: w.gap < 0.3, code: 'passage', v: { have: cm(Math.max(0, w.gap)) } });
    }
  }
  if (has('bed') && pl('bed')) {
    const b = pl('bed')!,
      group = D('bed').w + (has('night') ? 2 * D('night').w + 0.04 : 0);
    over('bed', group, b.maxW, 'bedGroup');
    over('bed', D('bed').d + 0.5, b.maxD, 'bedFoot');
  }
  if (has('sofa') && pl('sofa')) {
    const s = pl('sofa')!;
    over(
      'coffee',
      D('sofa').d + 0.3 + (has('coffee') ? D('coffee').d : 0) + 0.3 + (has('tvunit') ? D('tvunit').d : 0),
      s.maxD,
      'livingDepth',
    );
  }
  if (has('hall') && pl('hall')) over('hall', D('hall').w, pl('hall')!.maxW, 'wall');
  if (has('washer') && pl('washer')) over('washer', D('washer').w, pl('washer')!.maxW, 'wall');
  if (has('table') && pl('table')) {
    const t = pl('table')!;
    over('table', D('table').w, t.maxW, 'tableZone');
  }
  if (has('terrace') && pl('terrace')) {
    const t = pl('terrace')!;
    over('terrace', Math.min(D('terrace').w, D('terrace').d), Math.min(t.maxW, t.maxD), 'terrace');
  }
  const k = get(ix, sel, 'kitchen');
  if (k?.needsWorktop && !has('worktop')) out.push({ slot: 'worktop', hard: true, code: 'needsWorktop', v: {} });
  const b = get(ix, sel, 'bed');
  if (b?.needsBase && !has('base')) out.push({ slot: 'base', hard: true, code: 'needsBase', v: {} });
  const bs = get(ix, sel, 'base');
  if (b?.needsBase && bs?.w) {
    const mw = mattressCm(ix, sel),
      bf = baseFit(bs, mw);
    if (!bf.fits)
      out.push({ slot: 'base', hard: true, code: 'baseWidth', v: { n: bf.n, w: bs.w, sum: Math.round(bf.n * bs.w), mattress: mw } });
  }
  const t = get(ix, sel, 'table');
  if (t && !t.includesChairs && !has('chairs')) out.push({ slot: 'chairs', hard: true, code: 'needsChairs', v: {} });
  for (const mi of moveIssues(proj, L, D, has))
    out.push({ slot: mi.slot, hard: true, code: mi.code, v: { other: mi.other || '', over: mi.over || 0 } });
  const m = get(ix, sel, 'mattress');
  if (b && m && b.w && m.w && Math.abs(b.w - (b.w > m.w + 12 ? 10 : 0) - m.w) > 12)
    out.push({ slot: 'mattress', hard: false, code: 'mattressSize', v: { bed: b.w, mattress: m.w } });
  out.push(...useIssues(sel, ix, pl('wardrobe')?.maxW));
  return out;
}

/**
 * Pieces that fit the room but not the use (soft, "check this"): a TV wider than its bench, a mattress too thin
 * to sleep on every night, a one-person wardrobe next to a double bed where a wider one would fit. Each is a common
 * first-flat mistake that the cheapest piece makes.
 */
/** codes of these use warnings: fine to place, worth a second look */
export const USE = new Set(['tvWide', 'thinMattress', 'smallWardrobe']);
export const THIN_MATTRESS = 15;
export const WARDROBE_FOR_TWO = 100;
function useIssues(sel: Selection, ix: Index, wardrobeWall?: number): Issue[] {
  const out: Issue[] = [];
  const tv = get(ix, sel, 'tv'),
    bench = get(ix, sel, 'tvunit');
  if (tv?.w && bench?.w && tv.w > bench.w + 1)
    out.push({ slot: 'tvunit', hard: false, code: 'tvWide', v: { tv: Math.round(tv.w), unit: Math.round(bench.w) } });
  const m = get(ix, sel, 'mattress');
  if (m?.h && m.h < THIN_MATTRESS) out.push({ slot: 'mattress', hard: false, code: 'thinMattress', v: { have: m.h, need: THIN_MATTRESS } });
  const w = get(ix, sel, 'wardrobe');
  // for two: a double mattress (or a double bed when the mattress is not chosen yet)
  const double = (m?.w ?? get(ix, sel, 'bed')?.w ?? 0) >= 140;
  if (w?.w && double && w.w < WARDROBE_FOR_TWO && (wardrobeWall ?? 0) * 100 >= WARDROBE_FOR_TWO)
    out.push({ slot: 'wardrobe', hard: false, code: 'smallWardrobe', v: { have: Math.round(w.w), need: WARDROBE_FOR_TWO } });
  return out;
}

// ---- automatic proposals ----
/** How much more a piece without a fit warning may cost before the generator takes the one with the warning. */
export const SOFT = 2;
/**
 * The same for a use warning (thin mattress, small wardrobe): worth avoiding, but less than a tight walkway. On a
 * cheap piece a factor alone changes nothing (a 20 € TV bench that is too narrow stays cheaper than any wide one),
 * so the warning also costs half a typical piece of the catalogue.
 */
export const SOFT_USE = 1.5;
export const SOFT_USE_EXTRA = 0.5;
/** and a tight fit a whole one, so it always weighs more than a use warning */
export const SOFT_EXTRA = 1;

export function generate(style: Style, proj: Project, ix: Index, today: string): Selection {
  let sel: Selection = {};
  const want = style === 'cheap' ? null : style;
  const prices = [...ix.byId.values()]
    .map(p => p.price)
    .filter(v => v > 0)
    .sort((a, b) => a - b);
  const typical = prices[Math.floor(prices.length / 2)] || 0;
  // misfits by weight: hard ones ("does not fit") rule a piece out, soft ones ("measure first", a tight walkway)
  // make it the second choice, so a piece without a warning wins unless it costs over SOFT times as much
  const issueKeys = (sl: Selection) => {
    const hard = new Set<string>(),
      soft = new Set<string>(),
      use = new Set<string>();
    for (const i of fitIssues(proj, sl, ix))
      if (!/needs/.test(i.code)) (i.hard ? hard : USE.has(i.code) ? use : soft).add(i.slot + ':' + i.code);
    return { hard, soft, use };
  };
  const added = (now: Set<string>, before: Set<string>, slot: SlotId) => [...now].some(k => !before.has(k) || k.startsWith(slot + ':'));
  // the cheapest piece in the look for one slot, next to the pieces already in `base`
  const choose = (sd: SlotDef, base: Selection) => {
    const before = issueKeys(base);
    let best: Product | null = null,
      bs = Infinity;
    for (const p of (ix.bySlot.get(sd.id) || []).filter(p => p.price > 0)) {
      const trial = fixDeps({ ...base, [sd.id]: p.id }, ix, proj);
      const ls = lines(proj, trial, ix, today);
      let sc = total(ls.filter(l => l.slot === sd.id || slotDef(l.slot).dependent));
      // the colour of a mattress or a slatted base is under the sheets: the look does not choose it
      if (want && sd.id !== 'mattress' && sd.id !== 'base') {
        const f = family(p.hex);
        if (f !== want) sc *= f === '' ? 1.25 : (f === 'warm' && want === 'light') || (f === 'light' && want === 'warm') ? 1.2 : 1.6;
      }
      // a candidate is out if it causes a misfit that was not there before (the fridge can break the kitchen run)
      const now = issueKeys(trial);
      if (added(now.hard, before.hard, sd.id)) sc += 1e9;
      else {
        if (added(now.soft, before.soft, sd.id)) sc = sc * SOFT + SOFT_EXTRA * typical;
        if (added(now.use, before.use, sd.id)) sc = sc * SOFT_USE + SOFT_USE_EXTRA * typical;
      }
      if (sc < bs) {
        bs = sc;
        best = p;
      }
    }
    return best;
  };
  const slots = activeSlots(proj).filter(sd => !sd.dependent && !(sd.optional && style === 'cheap'));
  for (const sd of slots) {
    const best = choose(sd, sel);
    // an optional piece that would not fit anywhere is left out rather than squeezed in
    if (best && !(sd.optional && issueKeys({ ...sel, [sd.id]: best.id }).hard.size > issueKeys(sel).hard.size))
      sel = fixDeps({ ...sel, [sd.id]: best.id }, ix, proj);
  }
  // pieces are picked one after another, so a warning can come from a later piece (the fridge makes the kitchen
  // run too long): pick each piece a warning is about once more, now that the others are known
  const last = issueKeys(sel);
  const warned = new Set([...last.soft, ...last.use].map(k => k.split(':')[0]));
  for (const sd of slots.filter(sd => warned.has(sd.id))) {
    const base = { ...sel };
    delete base[sd.id];
    const best = choose(sd, fixDeps(base, ix, proj));
    if (best && best.id !== sel[sd.id]) sel = fixDeps({ ...sel, [sd.id]: best.id }, ix, proj);
  }
  return sel;
}

// ---- share links ----
export function encodeSelection(sel: Selection): string {
  return LZString.compressToEncodedURIComponent(JSON.stringify(sel));
}
export function decodeSelection(s: string, ix: Index): Selection {
  try {
    const raw = JSON.parse(LZString.decompressFromEncodedURIComponent(s) || '{}');
    const out: Selection = {};
    for (const [k, v] of Object.entries(raw)) {
      const p = typeof v === 'string' ? ix.byId.get(v) : undefined;
      if (p && p.slot === k) out[k as SlotId] = v as string;
    }
    return out;
  } catch {
    return {};
  }
}
