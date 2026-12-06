import { describe, expect, it } from 'vitest';
import rs from '../../src/data/catalogs/rs.json';
import de from '../../src/data/catalogs/de.json';
import type { Catalog, Product } from '../../src/types';
import { includes, missingShort } from '../../src/domain/includes';

const cats = { rs, de } as unknown as Record<string, Catalog>;
const keys = (p: Product, slot = p.slot) => includes(p, slot).map(i => ('key' in i ? i.key : 'note'));

describe('what a price includes', () => {
  it('says of every bed whether its slatted base is in the price, and that the mattress is not', () => {
    for (const cat of Object.values(cats))
      for (const p of cat.products.filter(x => x.slot === 'bed')) {
        const k = keys(p);
        expect(
          k.filter(x => /^inc\.(frameOnly|withBase|checkBase)$/.test(x)),
          p.id,
        ).toHaveLength(1);
        if (p.needsBase) expect(k, p.id).toContain('inc.frameOnly');
      }
  });
  it('marks a frame sold without its base, and a kitchen without a worktop, in the picker too', () => {
    const frame = rs.products.find(p => p.slot === 'bed' && p.needsBase) as Product;
    const withBase = rs.products.find(p => p.id === 'ik-slattum') as Product;
    expect(missingShort(frame, 'bed')).toBe('inc.short.frameOnly');
    expect(missingShort(withBase, 'bed')).toBeNull();
    expect(keys(withBase)).toContain('inc.withBase');
    const kitchen = rs.products.find(p => p.slot === 'kitchen' && p.needsWorktop) as Product;
    expect(missingShort(kitchen, 'kitchen')).toBe('inc.short.noWorktop');
    expect(keys(kitchen)).toContain('inc.noWorktop');
  });
  it('says whether a table comes with chairs, and that a pack price is for the pack', () => {
    const tables = rs.products.filter(p => p.slot === 'table') as Product[];
    expect(keys(tables.find(p => p.includesChairs)!)).toContain('inc.chairs');
    expect(keys(tables.find(p => !p.includesChairs)!)).toContain('inc.noChairs');
    const pack = rs.products.find(p => (p.pack || 1) > 1) as Product;
    expect(includes(pack, pack.slot)).toContainEqual({ key: 'inc.pack', v: { n: pack.pack } });
  });
  it('shows the catalogue note where it adds something, not where it repeats the lines', () => {
    const varadero = rs.products.find(p => p.id === 'fi-varadero') as Product,
      madrid = rs.products.find(p => p.id === 'moe-madrid') as Product;
    expect(includes(varadero, 'bed')).not.toContainEqual({ note: varadero.note });
    expect(includes(madrid, 'bed')).toContainEqual({ note: madrid.note });
  });
});
