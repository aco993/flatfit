// JYSK's shops (jysk.ba, jysk.rs) share one platform: each category page lists its products as schema.org
// ItemList, each product page carries a schema.org ProductGroup with an Offer per size and colour, and the
// specification table gives the size after assembly. Used by scripts/ba-catalog.mjs and scripts/jysk-rs.mjs.
// shop = { host, id (prefix of product ids), get (fetch with the shop's language), today }
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const ld = html =>
  [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => {
      try {
        return JSON.parse(m[1]);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
export const num = s => parseFloat(String(s).replace(',', '.'));

// colour words in product names → a swatch for the 3D view
const HEX = [
  [/prlj\.? ?(bijel|bel)|teddy/i, '#ece6da'],
  [/svijetlo ?siv|svjetlo ?siv|svetlo ?siv/i, '#c6c6c3'],
  [/tamno ?siv|antracit|asfalt/i, '#4d4e50'],
  [/siv/i, '#9a9a97'],
  [/bijel|\bbel[aeoi]\b/i, '#f2f1ec'],
  [/crn/i, '#1f1f20'],
  [/krem/i, '#ede4d0'],
  [/bež|pijes|pesak|pijesak/i, '#d3c3a6'],
  [/travertin/i, '#d8ccb6'],
  [/tamn.{0,12}hrast/i, '#6d4f36'],
  [/hrast|natur|drvo|bambus|jasen/i, '#bf9767'],
  [/smeđ|braon|konjak|kafe/i, '#6b4a33'],
  [/zelen|maslin/i, '#5f7356'],
  [/plav/i, '#3f5a7a'],
  [/patlidžan|bordo/i, '#5a3046'],
  [/hrom|čelik|inox|srebr/i, '#b9bcbe'],
  [/žut|senf/i, '#d6a93a'],
];
export const hexOf = t => (HEX.find(([re]) => re.test(t)) || [0, '#cfcac2'])[1];

async function listCategory(shop, cat) {
  const out = [];
  for (let page = 0; page < 4; page++) {
    let html;
    try {
      html = await shop.get(`https://${shop.host}/${cat}${page ? `?page=${page}` : ''}`);
    } catch {
      break;
    }
    const col = ld(html).find(d => d['@type'] === 'CollectionPage');
    const items = col?.mainEntity?.itemListElement || [];
    const fresh = items.filter(i => !out.some(o => o.url === i.url));
    if (!fresh.length) break;
    out.push(...fresh.map(i => ({ name: i.name, url: i.url })));
    await sleep(500);
  }
  return out;
}

/** size after assembly from the product's spec table, else from the name ("90x160", "Ø105", "V154cm") */
function jyskSize(html, name) {
  // the size after assembly; a mattress (nothing to assemble) has its plain size in the same form
  const spec =
    (html.match(/Veli(?:č|\\u010d)ina nakon monta(?:ž|\\u017e)e(?:&quot;|")?,(?:&quot;|")?([^&"]+)/) || [])[1] ||
    (html.match(/Veli(?:č|\\u010d)ina(?:&quot;|")?,(?:&quot;|")?((?:Š|\\u0160)irina:[^&"]+)/) || [])[1] ||
    '';
  const get1 = k => {
    const m = new RegExp(k + ':\\s*([\\d.,]+)\\s*(cm|mm)', 'i').exec(spec.replace(/\\u0160/g, 'Š').replace(/\\u017e/g, 'ž'));
    return m ? num(m[1]) / (m[2] === 'mm' ? 10 : 1) : undefined;
  };
  let w = get1('Širina') ?? get1('Dužina'),
    d = get1('Dubina') ?? (get1('Širina') !== undefined ? get1('Dužina') : undefined),
    h = get1('Visina');
  const dia = /Ø\s?(\d+)/.exec(name),
    wx = /(\d+)x(\d+)(?:\/\d+)?(?:x(\d+))?/.exec(name);
  if (!w && dia) {
    w = d = +dia[1];
  }
  if (!w && wx) {
    w = Math.max(+wx[1], +wx[2]);
    d = Math.min(+wx[1], +wx[2]);
  }
  const sd = /Š(\d+)xD(\d+)/.exec(name);
  if (sd && !w) {
    w = +sd[1];
    d = d || +sd[2];
  }
  if (w && !d && dia === null && /stol/i.test(name)) d = w;
  if (!h) {
    const v = /V\s?(\d+)\s?cm/i.exec(name);
    if (v) h = +v[1];
  }
  return { w, d, h, round: !!dia };
}

function jyskOffer(html, url) {
  for (const d of ld(html)) {
    const variants = d['@type'] === 'ProductGroup' ? d.hasVariant || [] : d['@type'] === 'Product' ? [d] : [];
    const v = variants.find(x => x.offers?.url === url) || variants[0];
    if (v?.offers?.price) return { price: num(v.offers.price), until: v.offers.priceValidUntil?.slice(0, 10), color: v.color };
  }
  return null;
}

const variants = html => ld(html).flatMap(d => (d['@type'] === 'ProductGroup' ? d.hasVariant || [] : d['@type'] === 'Product' ? [d] : []));
async function sizeVariant(shop, html, it, size) {
  const vs = variants(html),
    cur = vs.find(v => v.offers?.url === it.url);
  if (cur?.size === size || (!cur && it.name.includes(size))) return { html, it };
  const want = vs.find(v => v.size === size && (!cur || v.color === cur.color));
  if (!want?.offers?.url) return null;
  await sleep(500);
  let page;
  try {
    page = await shop.get(want.offers.url);
  } catch {
    return null;
  }
  // on its own page the variant's offer carries its proper address
  const me = variants(page).find(v => v.sku === want.sku);
  const url = me?.offers?.url;
  if (!url || /articlelookup/.test(url)) return null;
  // the variant's own name: the firmness of a mattress can differ from the one listed ("STRIA tvrd" → "veoma tvrd")
  const title = (/<title>([^<|]+)/.exec(page) || [])[1]?.trim();
  if (title) return { html: page, it: { url, name: title } };
  return { html: page, it: { url, name: it.name.replace(/\d+x\d+(cm)?/, m => size + (m.endsWith('cm') ? 'cm' : '')) } };
}

export async function jyskSlot(shop, slot, cfg) {
  const seen = new Map();
  for (const c of cfg.cat) for (const it of await listCategory(shop, c)) if (!seen.has(it.url)) seen.set(it.url, it);
  const out = [];
  for (let it of seen.values()) {
    if (out.length >= cfg.keep) break;
    if (!cfg.must.test(it.name) || cfg.not?.test(it.name)) continue;
    await sleep(500);
    let html;
    try {
      html = await shop.get(it.url);
    } catch {
      continue;
    }
    // a bed or mattress listed in another size (jysk.rs lists 140x200 and 80x200): its variant in the size the
    // planner wants, in the same colour, from that variant's own page
    if (cfg.size) {
      const v = await sizeVariant(shop, html, it, cfg.size);
      if (!v) continue;
      ({ html, it } = v);
    }
    const o = jyskOffer(html, it.url);
    if (!o) continue;
    let { w, d, h, round } = jyskSize(html, it.name);
    if ((slot === 'base' || slot === 'mattress') && w && d) [w, d] = [Math.min(w, d), Math.max(w, d)]; // width x length, like the bed
    if ((cfg.wMax && w > cfg.wMax) || (cfg.wMin && (!w || w < cfg.wMin))) continue;
    if (['sofa', 'bed', 'wardrobe', 'tvunit', 'table', 'coffee', 'night', 'hall'].includes(slot) && !w) continue;
    const regular = num((html.match(/"priceAmount":"([\d.]+)"/) || [])[1]);
    const colour = ((it.name.match(/[A-ZČĆŠŽĐ]{3,}(?:\s[A-ZČĆŠŽĐ]{2,})*\s(.+)$/) || [])[1] || o.color || '')
      .replace(
        /(^|\s)(Ø|V|Š)\S*|\d+x\d+\S*|\b\d+ ?(vrata|ladic\w*|fiok\w*|polic\w*|odjeljk\w*|odeljk\w*)\b|\b\d+ ?pol\.|\bcm\b|\bsa prost[^ ]* za odlag\S*|\bs odlaganjem\b/gi,
        ' ',
      )
      .replace(/\s+/g, ' ')
      .trim();
    const p = {
      id: shop.id + it.url.split('/').pop().slice(0, 60),
      slot,
      store: 'jysk',
      name: it.name.replace(/\s+/g, ' ').trim(),
      url: it.url,
      price: o.price,
      color: colour.replace(/\b\d+x\d+\S*/g, '').trim(),
      hex: hexOf(it.name),
      checked: shop.today,
    };
    // a sale ends on priceValidUntil; a date a year away is the shop's default, not the end of a promotion
    if (regular > o.price) {
      p.regular = regular;
      if (o.until && (new Date(o.until) - Date.now()) / 864e5 < 120) p.until = o.until;
    }
    if (w) p.w = w;
    if (d) p.d = d;
    if (h) p.h = h;
    if (round && (slot === 'table' || slot === 'coffee')) p.round = true;
    if (slot === 'chairs') p.qty = 1;
    if (slot === 'curtains') {
      p.pack = 1;
      p.h = (/x(\d+)\b/.exec(it.name.replace(/^.*1x\d+/, '')) || [])[1] ? +/1x\d+x(\d+)/.exec(it.name)[1] : 245;
      p.w = +/1x(\d+)/.exec(it.name)[1];
      p.d = 2;
    }
    if (slot === 'rods') {
      const m = /(\d+)-(\d+)\s?cm/.exec(it.name);
      if (m) {
        p.w = +m[2];
        delete p.d;
        delete p.h;
      }
    }
    if (slot === 'rug') {
      p.h = 1;
    }
    if (slot === 'bed') p.needsBase = !/podnic[a-z]* (je )?uklju|sa podnicom|s podnicom|letvice uklju/i.test(html.slice(0, 400000));
    if (slot === 'bed' && !p.needsBase) p.includesBase = true;
    out.push(p);
    process.stdout.write('.');
  }
  return out;
}
