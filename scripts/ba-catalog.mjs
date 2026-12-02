#!/usr/bin/env node
// Builds src/data/catalogs/ba.json (Bosnia and Herzegovina, prices in KM).
// Usage: node scripts/ba-catalog.mjs
// IKEA does not sell online in Bosnia and Herzegovina, so the catalogue comes from local stores:
// - JYSK BiH for furniture, textiles and lamps: each category page lists its products as schema.org
//   ItemList and each product page carries a schema.org Offer (price and how long a sale lasts);
// - Technoshop for appliances, TVs and sinks: a fixed list of products, prices read from the page;
// - kitchen units, worktop and faucet: there is no online seller with sizes, so they are estimates from
//   IKEA Croatia converted to KM and labelled as such in the app.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { jyskSlot, num } from './lib/jysk.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(ROOT, 'src/data/catalogs/ba.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const EUR_KM = 1.95583; // fixed by law (currency board)
const today = new Date().toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'bs-BA,bs;q=0.9,hr;q=0.8' },
        signal: AbortSignal.timeout(30_000),
      });
      const body = await r.text();
      if (r.status === 403 && /Just a moment|cf-chl|challenge-platform/i.test(body)) throw new Error('bot challenge on ' + url); // never worked around
      if (r.ok) return body;
      last = new Error(`${r.status} ${url}`);
    } catch (e) {
      last = e;
      if (/bot challenge/.test(e.message)) throw e;
    }
    await sleep(1500 * (i + 1));
  }
  throw last;
}

// ---------- JYSK BiH ----------
const JYSK = {
  sofa: { cat: ['dnevna-soba/sofe'], must: /^Trosjed|^Kauč na razvlačenje/i, not: /\+/, keep: 6, wMax: 240 },
  armchair: { cat: ['dnevna-soba/fotelje'], must: /^Fotelja /i, not: /električn|tabure/i, keep: 4 },
  coffee: { cat: ['dnevna-soba/stolici-za-kafu-i-pomocni-stolici'], must: /^Stolić /i, keep: 5, wMin: 55 },
  tvunit: { cat: ['dnevna-soba/komode-za-tv'], must: /^TV-stalak/i, keep: 5, wMax: 200 },
  rug: { cat: ['tepisi'], must: /(1[2-9]\d|2\d\d)x(1[6-9]\d|2\d\d)/, keep: 4 },
  floorlamp: { cat: ['kucanstvo/osvjetljenje/lampe'], must: /^Podna lampa/i, keep: 3 },
  pendant: { cat: ['kucanstvo/osvjetljenje/lampe', 'kucanstvo/osvjetljenje'], must: /^(Luster|Visilica|Plafonjera)/i, keep: 3 },
  table: { cat: ['trpezarija/trpezarijski-stolovi'], must: /^Trpezarijski stol/i, keep: 5, wMax: 160 },
  chairs: { cat: ['trpezarija/trpezarijske-stolice'], must: /^Trpezarijska stolica/i, keep: 5 },
  bed: {
    cat: ['spavaca-soba/kreveti/podnice-i-okviri-kreveta/okviri-kreveta', 'spavaca-soba/kreveti'],
    must: /^Okvir kreveta.*160x200/i,
    keep: 5,
  },
  base: { cat: ['spavaca-soba/kreveti/podnice-i-okviri-kreveta/podnice'], must: /^Podnica (80|90|160)x200/i, keep: 2 },
  mattress: {
    cat: ['spavaca-soba/madraci', 'spavaca-soba/madraci/madraci-s-oprugama', 'spavaca-soba/madraci/madraci-od-pjene'],
    must: /^Madrac.*160x200/i,
    not: /nadmadrac|zaštit|dječ/i,
    keep: 5,
  },
  wardrobe: { cat: ['odlaganje/ormari'], must: /^Ormar /i, keep: 6, wMin: 75, wMax: 200 },
  night: { cat: ['spavaca-soba/nocni-ormarici'], must: /^Noćni ormarić/i, keep: 5 },
  lamps: { cat: ['kucanstvo/osvjetljenje/lampe'], must: /^Stolna lampa/i, keep: 3 },
  hall: { cat: ['odlaganje/skladistenje-cipela'], must: /^Cipelar/i, keep: 4 },
  hooks: { cat: ['hodnik/za-zid', 'hodnik/namjestaj-za-hodnik'], must: /vješalica|čiviluk|kuke/i, not: /^Vješalice /i, keep: 3 },
  terrace: { cat: ['basta/vrtni-namjestaj'], must: /^Bistro set/i, keep: 3 },
  curtains: { cat: ['zavjese/konfekcijske-zavjese'], must: /1x1[34]\dx(245|300)/, keep: 4 },
  rods: { cat: ['zavjese/karnisne-i-dodaci'], must: /^(Set )?karnišn.*(120-2[01]\d|200-340)/i, not: /dupl/i, keep: 3 },
};

// ---------- Technoshop (appliances, TV, sink) ----------
const TS = 'https://technoshop.ba/proizvodi/';
const TECHNOSHOP = {
  hob: [
    'bijela-tehnika/kuhanje-i-pecenje/ugradbene-ploce/electrolux-ug.-ploca-ehf6140fok-471',
    'bijela-tehnika/kuhanje-i-pecenje/ugradbene-ploce/electrolux-ugradbena-ploca-ehf6240xxk-518',
    'bijela-tehnika/kuhanje-i-pecenje/ugradbene-ploce/hisense-ugradbena-ploca-hi6433bcwf-57461',
  ],
  oven: [
    'bijela-tehnika/kuhanje-i-pecenje/ugradbene-pecnice/electrolux-pecnica-eoh3h00bx-32476',
    'bijela-tehnika/kuhanje-i-pecenje/ugradbene-pecnice/electrolux-pecnica-eof3h50bk-32481',
    'bijela-tehnika/kuhanje-i-pecenje/ugradbene-pecnice/lg-pecnica-ws5d7210s-54668',
  ],
  hood: [
    'bijela-tehnika/kuhanje-i-pecenje/kuhinjske-nape/teleskopske-nape/electrolux-napa-lfg235s-50355',
    'bijela-tehnika/kuhanje-i-pecenje/kuhinjske-nape/teleskopske-nape/electrolux-napa-lfp326fb-37071',
    'bijela-tehnika/kuhanje-i-pecenje/kuhinjske-nape/zidne-nape/electrolux-napa-lfc316x-657',
  ],
  fridge: [
    'bijela-tehnika/frizideri-i-zamrzivaci/kombinovani-frizideri/lg-frizider-gbv3100dpy-1-86m-35183',
    'bijela-tehnika/frizideri-i-zamrzivaci/kombinovani-frizideri/lg-frizider-gbbsj10epy-1-86m-51073',
  ],
  washer: [
    'bijela-tehnika/ves-masine-i-susilice/ves-masine/lg-ves-masina-f2j3wsbwe-6-5kg-slim-37491',
    'bijela-tehnika/ves-masine-i-susilice/ves-masine/lg-ves-masina-f2x10s7nwh-7kg-52461',
  ],
  tv: ['tv-i-audio/tv/led/lg-tv-led-43ua73003la-44422', 'tv-i-audio/tv/led/lg-tv-led-50ua73003la-44423'],
  sink: [
    'bijela-tehnika/pranje-posuda/sudoperi/franke-sudoper-ran-610-38-1-1-2-31715',
    'bijela-tehnika/pranje-posuda/sudoperi/franke-sudoper-ron-610-41-31716',
  ],
};
const kmNum = s => +String(s).replace(/[^\d]/g, '');
async function technoshop(slot, rel) {
  const url = TS + rel,
    html = await get(url);
  const block = html.slice(html.indexOf('product__short-price'), html.indexOf('product__short-price') + 900);
  const now = (block.match(/cp__np">\s*([\d.]+),-/) || [])[1],
    old = (block.match(/cp__op-price">\s*([\d.]+),-/) || [])[1];
  if (!now) throw new Error('no price on ' + url);
  const title =
    ((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim() || rel.split('/').pop();
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
  const dim = k => {
    const m = new RegExp(k + '\\s*(?:\\(cm\\))?\\s*:?\\s*([\\d.,]+)\\s*(cm|mm)', 'i').exec(text);
    return m ? Math.round((num(m[1]) / (m[2] === 'mm' ? 10 : 1)) * 10) / 10 : undefined;
  };
  const p = {
    id: 'ba-ts-' + rel.split('-').pop(),
    slot,
    store: 'ts',
    name: title.replace(/^Lg\b/, 'LG'),
    url,
    price: kmNum(now),
    color: /crn|black|bk\b|fb\b/i.test(title + rel) ? 'crna' : /inox|x\b|bx\b|nerđ/i.test(title + rel) ? 'inox' : 'bijela',
    checked: today,
  };
  p.hex = p.color === 'crna' ? '#1d1e20' : p.color === 'inox' ? '#b9bcbe' : '#f2f1ec';
  if (old && kmNum(old) > p.price) p.regular = kmNum(old);
  const w = dim('Širina'),
    d = dim('Dubina'),
    h = dim('Visina');
  if (w) p.w = w;
  if (d) p.d = d;
  if (h) p.h = h;
  if (slot === 'tv') {
    const inch = +(/(\d{2})(?:u|lq|lr|ut|ua)/i.exec(rel) || [])[1];
    if (inch) {
      p.w = p.w || Math.round(inch * 2.21);
      p.h = p.h || Math.round(inch * 1.25);
      p.d = 8;
    }
    p.color = 'crna';
    p.hex = '#1d1e20';
  }
  if (slot === 'fridge' && !p.h) p.h = 186;
  if (slot === 'hob') {
    p.color = 'crna';
    p.hex = '#1d1e20';
  } // glass-ceramic tops are black whatever the frame
  if (slot === 'oven' && p.color === 'bijela') {
    p.color = 'inox';
    p.hex = '#b9bcbe';
  }
  return p;
}

// ---------- estimates: kitchen units, worktop, faucet ----------
async function ikeaHr(q, type, n) {
  const d = JSON.parse(
    await get(`https://sik.search.blue.cdtapps.com/hr/hr/search-result-page?q=${encodeURIComponent(q)}&size=24&types=PRODUCT`),
  );
  return (d.searchResultPage?.products?.main?.items || [])
    .map(i => i.product)
    .filter(p => p && type.test(p.typeName || '') && p.salesPrice?.numeral)
    .slice(0, n);
}
async function estimates() {
  const out = [];
  const note = 'IKEA nema online prodaju u BiH: cijena IKEA Hrvatska preračunata u KM, bez dostave';
  for (const p of await ikeaHr('KNOXHULT blok kuhinja', /^Blok kuhinja$/i, 6)) {
    const m = /(\d+)x(\d+)x(\d+)/.exec(p.itemMeasureReferenceText || '');
    if (!m || out.some(o => o.w === +m[1] && Math.abs(o.price - Math.round(p.salesPrice.numeral * EUR_KM)) < 40)) continue;
    out.push({
      id: 'ba-est-' + p.id,
      slot: 'kitchen',
      store: 'est',
      name: `${p.name} ${p.typeName}, ${p.validDesignText || ''} ${p.itemMeasureReferenceText}`.replace(/\s+/g, ' ').trim(),
      url: p.pipUrl,
      price: Math.round(p.salesPrice.numeral * EUR_KM),
      color: p.validDesignText || 'bijela',
      hex: '#f2f1ec',
      w: +m[1],
      d: +m[2],
      h: +m[3],
      estimate: true,
      note,
      checked: today,
    });
    if (out.length >= 3) break;
  }
  for (const p of await ikeaHr('kuhinjska miješalica', /^Kuhinj.{0,8} miješ/i, 2))
    out.push({
      id: 'ba-est-' + p.id,
      slot: 'faucet',
      store: 'est',
      name: `${p.name} ${p.typeName}, ${p.validDesignText || ''}`.trim(),
      url: p.pipUrl,
      price: Math.round(p.salesPrice.numeral * EUR_KM),
      color: /crn/i.test(p.validDesignText) ? 'crna' : 'inox',
      hex: /crn/i.test(p.validDesignText) ? '#1d1e20' : '#b9bcbe',
      estimate: true,
      note,
      checked: today,
    });
  return out;
}

const products = [];
for (const [slot, cfg] of Object.entries(JYSK)) {
  process.stdout.write(`\n${slot} `);
  try {
    products.push(...(await jyskSlot({ host: 'jysk.ba', id: 'ba-jysk-', get, today }, slot, cfg)));
  } catch (e) {
    console.warn(' skipped', e.message);
  }
}
for (const [slot, list] of Object.entries(TECHNOSHOP)) {
  process.stdout.write(`\n${slot} `);
  for (const rel of list) {
    try {
      products.push(await technoshop(slot, rel));
      process.stdout.write('.');
    } catch (e) {
      console.warn(' ?', e.message);
    }
    await sleep(700);
  }
}
process.stdout.write('\nestimates ');
products.push(...(await estimates()));
const cat = {
  country: 'ba',
  currency: 'BAM',
  checked: today,
  stores: [
    { id: 'jysk', name: 'JYSK', web: 'https://jysk.ba' },
    { id: 'ts', name: 'Technoshop', web: 'https://technoshop.ba' },
    { id: 'est', name: 'IKEA HR (procjena)', web: 'https://www.ikea.com/hr/hr/' },
  ],
  products,
};
await writeFile(FILE, JSON.stringify(cat, null, 1) + '\n');
console.log(`\nwrote ${products.length} products to ${path.relative(ROOT, FILE)}`);
