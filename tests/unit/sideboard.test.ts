import { describe, expect, it } from 'vitest';
import rs from '../../src/data/catalogs/rs.json';
import type { Catalog, Project, SlotId } from '../../src/types';
import { DEMO } from '../../src/data/demo';
import { fromTemplate } from '../../src/data/templates';
import { autoLayout } from '../../src/domain/layout';
import { footprints } from '../../src/domain/moves';
import { dimsOf, fitIssues, generate, indexCatalog } from '../../src/domain/selection';

const ix = indexCatalog(rs as Catalog);
const today = (rs as Catalog).checked;

/** The sideboard's floor and every other piece's that stands in the living room. */
function clash(p: Project, sel: Record<string, string>) {
  const D = (s: SlotId) => dimsOf(sel[s] ? ix.byId.get(sel[s]) : undefined, s);
  const L = autoLayout(p, D);
  const sb = L.placements.find(x => x.slot === 'sideboard')!;
  const [a] = footprints(sb, D);
  const others = L.placements.filter(x => x.room === sb.room && x.slot !== 'sideboard').flatMap(x => footprints(x, D));
  return { sb, hit: others.some(b => Math.min(a.x2, b.x2) > Math.max(a.x1, b.x1) && Math.min(a.z2, b.z2) > Math.max(a.z1, b.z1)) };
}

describe('a sideboard (komoda) in the living room', () => {
  it('stands against a wall, clear of the sofa, the TV bench, the armchair and the coffee table', () => {
    for (const p of [DEMO, fromTemplate('tworoom', 'T', 'rs'), fromTemplate('studio', 'S', 'rs')]) {
      if (!p.rooms.some(r => r.type === 'living')) continue;
      const { sb, hit } = clash(p, { sideboard: 'ik-79388003' });
      expect(sb, p.id).toBeTruthy();
      expect(hit, p.id).toBe(false);
    }
  });

  it('says when it is too wide for any free stretch of wall, and a narrower one fits', () => {
    const wide = fitIssues(DEMO, { sideboard: 'ik-80275887' }, ix).filter(i => i.slot === 'sideboard');
    expect(wide.map(i => i.code)).toEqual(['wall']);
    expect(fitIssues(DEMO, { sideboard: 'ik-79388003' }, ix).filter(i => i.slot === 'sideboard')).toEqual([]);
  });

  it('is offered by the looks only where it fits, and never by the cheapest setup', () => {
    for (const style of ['light', 'warm', 'dark', 'color'] as const) {
      const sel = generate(style, DEMO, ix, today);
      if (sel.sideboard) expect(fitIssues(DEMO, sel, ix).filter(i => i.slot === 'sideboard' && i.hard)).toEqual([]);
    }
    expect(generate('cheap', DEMO, ix, today).sideboard).toBeUndefined();
  });
});
