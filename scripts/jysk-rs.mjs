#!/usr/bin/env node
// Adds JYSK Serbia's furniture to src/data/catalogs/rs.json.
// Usage: node scripts/jysk-rs.mjs [slots]   (e.g. node scripts/jysk-rs.mjs bed,mattress)
// The Serbian catalogue has other stores and hand-picked JYSK pieces (rugs, curtains, lamps) too, so like
// scripts/ikea-catalog.mjs rs this merges: a piece already in it (same address) is brought up to date and keeps
// its id, new ones are added (ids jysk-rs-…), pieces this script added go once the daily price check finds them no longer sold, and the
// hand-picked ones always stay. Beds and mattresses are listed in 140x200 and 80x200 on jysk.rs: the 160x200
// variant in the same colour is read from its own page.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { jyskSlot } from './lib/jysk.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(ROOT, 'src/data/catalogs/rs.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const today = new Date().toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ID = 'jysk-rs-';

async function get(url) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'sr-RS,sr;q=0.9' },
        signal: AbortSignal.timeout(30_000),
      });
      const body = await r.text();
      if (r.status === 403 && /Just a moment|cf-chl|challenge-platform/i.test(body)) throw new Error(`bot challenge on ${url}`); // never worked around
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

// category pages on jysk.rs and what a product's name must start with
const SLOTS = {
  sofa: {
    cat: ['dnevna-soba/garniture', 'dnevna-soba/sofe-na-razvlacenje'],
    must: /^(Trosed|Sofa na razvlačenje|Kauč) /i,
    not: /\+/,
    keep: 8,
    wMax: 240,
  },
  armchair: { cat: ['dnevna-soba/fotelje'], must: /^Fotelja /i, not: /električn|masažn|tabure/i, keep: 4 },
  coffee: { cat: ['dnevna-soba/stocici-za-dnevnu-sobu'], must: /^Stočić /i, not: /poslužavnik/i, keep: 6, wMin: 55 },
  tvunit: { cat: ['dnevna-soba/tv-komode'], must: /^TV[- ](komoda|sto) /i, keep: 6, wMax: 200 },
  table: { cat: ['trpezarija/trpezarijski-stolovi'], must: /^(Trpezarijski sto|Trp\. sto) /i, keep: 6, wMax: 160 },
  chairs: { cat: ['trpezarija/trpez-stolice'], must: /^Trpezarijska stolica /i, keep: 6 },
  bed: { cat: ['spavaca-soba/kreveti/podnice-i-ramovi-kreveta/ramovi-kreveta'], must: /^Ram kreveta /i, keep: 8, size: '160x200' },
  base: { cat: ['spavaca-soba/kreveti/podnice-i-ramovi-kreveta/podnice'], must: /^Podnica (80|90|160)x200/i, keep: 2 },
  mattress: {
    cat: ['spavaca-soba/duseci/duseci-sa-oprugama', 'spavaca-soba/duseci/duseci-od-pene'],
    must: /^Dušek (sa oprugama|od pene) /i,
    not: /nadduš|zaštit|deč|složiv/i,
    keep: 8,
    size: '160x200',
  },
  wardrobe: { cat: ['odlaganje/ormari'], must: /^Ormar /i, keep: 8, wMin: 75, wMax: 200 },
  night: { cat: ['spavaca-soba/nocni-ormarici'], must: /^Noćni orma/i, keep: 6 },
  hall: { cat: ['odlaganje/cipelari'], must: /^Cipelarnik /i, keep: 4 },
};

const only = process.argv[2] ? new Set(process.argv[2].split(',')) : null;
const shop = { host: 'jysk.rs', id: ID, get, today };
const found = [];
for (const [slot, cfg] of Object.entries(SLOTS)) {
  if (only && !only.has(slot)) continue;
  process.stdout.write(`\n${slot} `);
  try {
    found.push(...(await jyskSlot(shop, slot, cfg)));
  } catch (e) {
    console.warn(' skipped', e.message);
  }
}

const cat = JSON.parse(await readFile(FILE, 'utf8'));
const byUrl = new Map(cat.products.filter(p => p.store === 'jysk').map(p => [p.url, p]));
const ids = new Set(cat.products.map(p => p.id));
let added = 0,
  updated = 0;
for (const p of found) {
  const old = byUrl.get(p.url);
  if (old) {
    // a hand-picked piece keeps its name and colour; one this script added takes what the shop says now
    const keys = old.id.startsWith(ID)
      ? ['name', 'color', 'hex', 'price', 'regular', 'until', 'w', 'd', 'h']
      : ['price', 'regular', 'until', 'w', 'd', 'h'];
    for (const k of keys) if (p[k] !== undefined) old[k] = p[k];
    if (p.regular === undefined) delete old.regular;
    if (p.until === undefined) delete old.until;
    old.checked = today;
    updated++;
    continue;
  }
  if (ids.has(p.id)) continue;
  ids.add(p.id);
  cat.products.push(p);
  added++;
}
// a piece this script added earlier and did not find again has mostly just moved off the category's first pages:
// it stays until the daily price check finds it no longer sold (unavailable)
const urls = new Set(found.map(p => p.url));
const before = cat.products.length;
cat.products = cat.products.filter(p => !(p.id.startsWith(ID) && (!only || only.has(p.slot)) && !urls.has(p.url) && p.unavailable));
cat.checked = today;
await writeFile(FILE, `${JSON.stringify(cat, null, 1)}\n`);
console.log(
  `\n${updated} JYSK pieces brought up to date, ${added} new ones added, ${before - cat.products.length} taken out (${path.relative(ROOT, FILE)})`,
);
