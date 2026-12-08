import type * as THREE from 'three';
import type { Product } from '../../types';
import type { Builder } from '../build';
import { type Materials, isWood } from '../materials';

/**
 * The build of a dining chair, so the 3D chair looks like the one the store sells:
 * frame: a metal frame with a seat pad and a backrest board (GRÖTÅN, SANDSBERG);
 * padded: seat and back upholstered, on thin legs (KRYLBO, JONSTRUP);
 * shell: one moulded seat and back on legs (TEODORES);
 * spindle: a wooden chair with spindles or slats in the back (PINNTORP).
 */
export type ChairShape = 'frame' | 'padded' | 'shell' | 'spindle';

const SHAPES: [RegExp, ChairShape][] = [
  [/PINNTORP|SKOGSTA|LISABO|HÄGERNÄS|INGOLF|NORRARYD|STEFAN/i, 'spindle'],
  [/GRÖTÅN|SANDSBERG|TOSSBERG|SKÅLSTA|NORDMANSSKÄR|ADDE|metal|Metall/i, 'frame'],
  [/TEODORES|ROSENTORP|GRÖNSTA|HTC-118|plasti|Kunststoff/i, 'shell'],
];

export function chairShape(name: string): ChairShape {
  for (const [re, s] of SHAPES) if (re.test(name)) return s;
  return 'padded';
}

/** fabric words in chair names (IKEA's cover names, "fabric", velvet, leather) */
const FABRIC = /Tibbleby|Gunnared|Remmarn|Tonerud|Idekulla|Bomstad|Kuddarna|tkanin|Stoff|baršun|barsun|teddy|koža|koza|Leder|samt/i;
const WOOD_LEGS = /hrast|oak|Eiche|natur|bukv|Buche|borovin|Kiefer|akacij|Esche|jasen/i;
const OAK = '#c49a6c',
  BLACK = '#1d1e20';

const kindOf = (hex: string, fallback: 'lacquer' | 'metal' | 'fabric') => (isWood(hex) ? 'wood' : fallback);

/**
 * Draws one dining chair of product p (or of the set named by `name`) with its front facing +z
 * and its back towards -z, sized to w × h × d metres.
 */
export function diningChair(
  b: Builder,
  M: Materials,
  g: THREE.Object3D,
  p: Pick<Product, 'name' | 'hex' | 'hex2' | 'hex3'>,
  w: number,
  h: number,
  d: number,
) {
  const shape = chairShape(p.name),
    hex = p.hex || '#d9d6d0',
    fabric = FABRIC.test(p.name),
    woodLegs = WOOD_LEGS.test(p.name);
  const SH = Math.min(0.47, h * 0.58),
    bz = -(d / 2 - 0.03);
  const legs = (m: THREE.Material, r: number, top: number, inset = 0.035, taper = 0) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.C(g, r - taper, r, top, sx * (w / 2 - inset), 0, sz * (d / 2 - inset), m, 10);
  };

  if (shape === 'frame') {
    const fm = M.get(p.hex2 || BLACK, 'metal'),
      seatHex = hex,
      backHex = p.hex3 || hex;
    const seat = M.get(seatHex, fabric ? 'fabric' : kindOf(seatHex, 'lacquer')),
      back = M.get(backHex, kindOf(backHex, fabric && !p.hex3 ? 'fabric' : 'lacquer'));
    const t = 0.022,
      ix = w / 2 - 0.03;
    // front legs up to the seat, back legs carry on up to hold the backrest
    for (const sx of [-1, 1]) {
      b.B(g, t, SH - 0.05, t, sx * ix, 0, d / 2 - 0.04, fm);
      b.B(g, t, h - 0.02, t, sx * ix, 0, bz, fm, { rx: -0.05 });
      b.B(g, 0.016, 0.025, d - 0.08, sx * ix, SH - 0.08, 0.005, fm);
      b.B(g, 0.014, 0.014, d - 0.08, sx * ix, 0.16, 0.005, fm);
    }
    b.B(g, 2 * ix, 0.025, 0.016, 0, SH - 0.08, d / 2 - 0.04, fm);
    b.B(g, 2 * ix, 0.025, 0.016, 0, SH - 0.08, bz, fm);
    if (fabric) b.P(g, w - 0.03, 0.06, d - 0.07, 0, SH - 0.065, 0.01, seat, { puff: 0.015 });
    else b.B(g, w - 0.03, 0.025, d - 0.07, 0, SH - 0.03, 0.01, seat);
    const bh = Math.min(0.16, (h - SH) * 0.5);
    b.B(g, w - 0.01, bh, 0.022, 0, h - bh - 0.03, bz - 0.012, back, { rx: -0.05 });
    return;
  }

  if (shape === 'spindle') {
    const frameM = M.get(hex, kindOf(hex, 'lacquer')),
      seatHex = p.hex2 || hex,
      seatM = M.get(seatHex, kindOf(seatHex, 'lacquer'));
    legs(frameM, 0.019, SH - 0.035, 0.045, 0.004);
    b.B(g, w, 0.035, d - 0.02, 0, SH - 0.035, 0.005, seatM);
    for (const sx of [-1, 1]) {
      b.C(g, 0.016, 0.019, h - SH + 0.01, sx * (w / 2 - 0.045), SH - 0.01, bz, frameM, 10);
      b.B(g, 0.02, 0.02, d - 0.1, sx * (w / 2 - 0.045), 0.18, 0, frameM);
    }
    b.B(g, w - 0.02, 0.06, 0.03, 0, h - 0.07, bz, frameM);
    const n = 4;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.045 + ((i + 1) * (w - 0.09)) / (n + 1);
      b.C(g, 0.008, 0.009, h - SH - 0.07, x, SH, bz, frameM, 8);
    }
    return;
  }

  const legHex = p.hex2 || (woodLegs ? OAK : shape === 'shell' ? hex : BLACK);
  const legM = M.get(legHex, isWood(legHex) ? 'wood' : shape === 'shell' && legHex === hex ? 'lacquer' : 'metal');
  const wooden = isWood(legHex);

  if (shape === 'shell') {
    const sm = M.get(hex, kindOf(hex, 'lacquer'));
    legs(legM, wooden ? 0.017 : 0.012, SH - 0.03, 0.05, wooden ? 0.005 : 0);
    b.B(g, w - 0.02, 0.03, d - 0.06, 0, SH - 0.03, 0.02, sm);
    b.B(g, w - 0.03, h - SH, 0.025, 0, SH - 0.02, bz + 0.02, sm, { rx: -0.12 });
    for (const sx of [-1, 1]) b.B(g, 0.025, 0.12, d * 0.45, sx * (w / 2 - 0.025), SH - 0.02, -d * 0.18, sm);
    return;
  }

  // padded
  const um = M.get(hex, 'fabric');
  legs(legM, wooden ? 0.018 : 0.011, SH - 0.08, 0.05, wooden ? 0.006 : 0);
  b.P(g, w, 0.1, d - 0.05, 0, SH - 0.1, 0.02, um, { puff: 0.02 });
  b.P(g, w - 0.01, h - SH + 0.02, 0.07, 0, SH - 0.04, bz + 0.03, um, { rx: -0.1, puff: 0.02 });
}
