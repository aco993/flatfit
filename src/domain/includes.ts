import type { Product, SlotId } from '../types';
import type { Key } from '../i18n';

/** One line saying what a price buys: a text key with its values, or the catalogue's own note (in its language). */
export type Included = { key: Key; v?: Record<string, string | number> } | { note: string };

/** notes that only repeat what the lines say ("cijena je bez podnice i dušeka", "podnica LURÖY uključena") */
const SAID = /^(cijena je bez (podnice( i dušeka)?|radne ploče)|podnica( \S+)? uključena)$/i;

/**
 * What the price of a product does and does not include, said plainly next to it: a bed frame sold without its
 * slatted base or mattress, a kitchen without a worktop, a table without chairs, a pack of two. A price that looks
 * low only because a needed part is missing should never surprise anyone at the checkout.
 */
export function includes(p: Product, slot: SlotId): Included[] {
  const out: Included[] = [];
  if (slot === 'bed') out.push({ key: p.needsBase ? 'inc.frameOnly' : p.includesBase ? 'inc.withBase' : 'inc.checkBase' });
  if (slot === 'kitchen' && p.needsWorktop) out.push({ key: 'inc.noWorktop' });
  if (slot === 'table') out.push(p.includesChairs ? { key: 'inc.chairs', v: { color: p.includesChairs } } : { key: 'inc.noChairs' });
  if ((p.pack || 1) > 1) out.push({ key: 'inc.pack', v: { n: p.pack! } });
  // the catalogue's note, unless it only says again what the lines above say
  if (p.note && !SAID.test(p.note.trim())) out.push({ note: p.note });
  return out;
}

/** A short word for the product picker, where only one line fits: what is missing from the price, if anything. */
export function missingShort(p: Product, slot: SlotId): Key | null {
  if (slot === 'bed') return p.needsBase ? 'inc.short.frameOnly' : null;
  if (slot === 'kitchen' && p.needsWorktop) return 'inc.short.noWorktop';
  return null;
}
