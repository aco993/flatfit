import type { Lang, Moves, Product, Project, SlotId, View } from '../types';
import { LANGS, detectLang, getLang, t, tt, useLang, type Key } from '../i18n';
import { COUNTRIES, country, loadCatalog, money } from '../data/countries';
import { RS_PRESETS, RS_PRESET_BASE } from '../data/demo';
import { applyUpdates } from '../data/refresh';
import { feedUrl, loadHistory } from '../data/history';
import { priceStats, type Series } from '../domain/history';
import { activeSlots } from '../domain/slots';
import { autoLayout, autoViews, type Layout } from '../domain/layout';
import { MOVABLE, applyMoves, footprints, moveIssues, moveKey, snapPose, turnPose, type Pose } from '../domain/moves';
import { bounds, mainId, mainRooms, spaceArea } from '../domain/geometry';
import { withinBudget } from '../domain/budget';
import {
  decodeSelection,
  dimsOf,
  encodeSelection,
  fixDeps,
  generate,
  indexCatalog,
  lines,
  total,
  ownProducts,
  type Index,
  type Selection,
  type Style,
} from '../domain/selection';
import { deleteProject, loadOwn, loadPrefs, loadPriceUpdates, loadProjects, savePrefs, saveProject, type Prefs } from '../store';
import { validOwn, withOwn } from '../domain/own';
import type { Viewer } from '../three/viewer';
import type { Materials } from '../three/materials';
import type { Models } from '../three/models';
import type { WoodTone } from '../data/wood';
import { RenderDialog } from './render';
import { openEditor } from './editor';
import { $, esc, toast } from './dom';
import { softwareGL } from './gl';
import { fmtNum, localeOf, today } from './format';
import { makeLink, readLink } from './share';
import { History } from './history';
import { renderList } from './list';
import { renderCard } from './card';
import { onKey, onKeyUp, showHelp } from './keyboard';
import { exportCsv, manageProjects } from './projects';
import { PriceRefresh } from './prices';
import { openListing } from './listing';
import { openShopping } from './shopping';
import { openPayback } from './payback';
import { openFinish } from './finish';
import { openStylist } from './stylist';
import { openOwn, removeOwn } from './own';
import { refreshWalk, step, walkTo } from './walk';

export { fmtNum, fmtDate, dimTxt, localeOf } from './format';

const BASE = import.meta.env.BASE_URL;
const STYLES: Style[] = ['cheap', 'light', 'warm', 'dark', 'color'];

interface Snapshot {
  sel: Selection;
  preset: string;
  moves: Moves;
}

/**
 * The page's state and the glue between its parts: catalogue and choices, layout and moves, the 3D viewer,
 * and the list. Rendering of the list, the card, keyboard shortcuts, projects and price refresh live in their
 * own modules and call back into this class.
 */
export class App {
  prefs: Prefs = loadPrefs();
  projects: Project[] = loadProjects();
  project!: Project;
  ix: Index | null = null;
  sel: Selection = {};
  preset = 'custom';
  budget = 0;
  /** shopping-list ticks for this flat and country: slot:productId of what is already bought */
  bought: string[] = [];
  /** wall paint colour for this flat and country (#rrggbb), '' for the default off-white */
  wall = '';
  /** tone of the wood floors for this flat and country ('' = natural oak) */
  floor: WoodTone | '' = '';
  /** augmented reality on this device: WebXR (Android), Quick Look (iPhone) or none */
  ar: 'webxr' | 'quicklook' | null = null;
  layout: Layout | null = null;
  /** planner layout before the user's moves */
  baseLayout: Layout | null = null;
  /** undo / redo of product choices and moves, for the current flat and country */
  history = new History<Snapshot>();
  views: View[] = [];
  viewIdx = 0;
  /** where the camera stands inside a room, for the rings that lead to the next room */
  walkAt: [number, number] | null = null;
  selected: SlotId | null = null;
  viewer: Viewer | null = null;
  /** made with the 3D view, which loads after the list (see load3D) */
  M!: Materials;
  models!: Models;
  private kit: typeof import('../three/kit') | null = null;
  private kitLoading: Promise<boolean> | null = null;
  /** the 3D view is settled: drawn, or not coming (no WebGL), or waiting for the person to ask for it */
  private settled3D = false;
  render = new RenderDialog(this);
  prices = new PriceRefresh(this);
  /** price changes per product id, from the git history of the catalogue (data/history.ts) */
  priceHistory: Record<string, Series> = {};
  /** the last photoreal image made in this session, for the listing sheet */
  lastRender: { url: string; view: string } | null = null;
  private rebuildTimer = 0;
  private hashSel: string | null = null;
  private loadToken = 0;

  async start() {
    const link = readLink(location.hash);
    await useLang(link.lang || this.prefs.lang || detectLang());
    if (link.country) this.prefs.country = link.country;
    if (link.plan) {
      if (!this.projects.some(x => x.id === link.plan!.id)) {
        this.projects.push(link.plan);
        saveProject(link.plan);
      }
      this.project = this.projects.find(x => x.id === link.plan!.id)!;
    } else if (link.projectId) this.project = this.projects.find(x => x.id === link.projectId)!;
    this.project ||= this.projects.find(p => p.id === this.prefs.project) || this.projects[0];
    // moved furniture applies to whichever flat the link resolves to (the demo when it names none)
    if (link.moves) this.project.moves = link.moves;
    this.hashSel = link.selection || null;
    this.prefs.country ||= this.project.country;

    this.bindChrome();
    this.applyLang();
    await this.loadCountry(this.prefs.country!, this.hashSel);
    // the list is on screen; three.js and the 3D view come next, when the browser has a moment
    const go = () => void this.ensure3D();
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 600 });
    else setTimeout(go, 50);
    window.addEventListener('keydown', e => onKey(this, e));
    window.addEventListener('keyup', e => onKeyUp(this, e));
    window.addEventListener('blur', () => onKeyUp(this, null));
  }

  /**
   * Loads three.js and makes the 3D view. Where the browser draws without a graphics card (software rendering:
   * some virtual machines, remote desktops, blocked drivers) the first frame compiles every shader on the CPU and
   * freezes the page for seconds, so there the view waits for the person to ask for it (`force`), and from then on
   * starts by itself. Returns whether the view is drawn.
   */
  ensure3D(force = false): Promise<boolean> {
    if (this.viewer && !$('#start-3d').hidden && force) return Promise.resolve(this.begin3D());
    // a CPU-drawn browser is recognised without three.js, so it does not even load three.js until asked
    if (!force && !this.kitLoading && this.prefs.gl3d !== 'always' && softwareGL()) {
      $('#start-3d').hidden = false;
      this.markSettled();
      return Promise.resolve(false);
    }
    this.kitLoading ||= import('../three/kit').then(
      kit => {
        this.kit = kit;
        this.M = new kit.Materials();
        this.models = new kit.Models();
        try {
          this.viewer = new kit.Viewer($('#viewer'), $('#labels'));
          this.viewer.onPick = s => this.select(s, false);
          this.viewer.onFloor = (x, z) => walkTo(this, x, z);
          this.viewer.onArrive = (x, z) => refreshWalk(this, [x, z], true);
          this.viewer.drag = this.dragHandler();
        } catch (e) {
          // no WebGL (old GPU, blocked, headless browser): the list and prices still work without the 3D view
          console.warn('3D view unavailable:', e);
          $('#nogl').hidden = false;
          $('#render-btn').hidden = true;
          this.markSettled();
          return false;
        }
        if (this.viewer.soft && !force && this.prefs.gl3d !== 'always') {
          $('#start-3d').hidden = false;
          this.markSettled();
          return false;
        }
        return this.begin3D();
      },
      e => {
        console.warn('3D view did not load:', e);
        this.kitLoading = null;
        return false;
      },
    );
    return this.kitLoading.then(ok => ok || (force && !!this.viewer && this.begin3D()));
  }
  private begin3D() {
    if (!this.viewer) return false;
    if (!$('#start-3d').hidden || this.viewer.soft) {
      $('#start-3d').hidden = true;
      this.prefs.gl3d = 'always';
      savePrefs(this.prefs);
    }
    if (this.ix) this.setView(this.viewIdx, true, true);
    this.loadModelsLater();
    // "see it in your room" needs three.js too, so it is checked once the 3D view is there
    import('../three/ar')
      .then(m => m.arSupport())
      .then(mode => {
        this.ar = mode;
        if (mode && this.selected) renderCard(this);
      })
      .catch(() => undefined);
    this.markSettled();
    return true;
  }
  private markSettled() {
    this.settled3D = true;
    if (this.ix) document.body.dataset.ready = '1';
  }

  /**
   * Furniture models and decoration (about 5 MB) are not needed to read the list or place furniture:
   * fetch them on the first interaction, or once the page has been quiet for a few seconds.
   */
  private loadModelsLater() {
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    const go = () => {
      for (const ev of events) window.removeEventListener(ev, go);
      clearTimeout(quiet);
      this.models.load(BASE).then(async () => {
        if (this.viewer) await this.viewer.warm(this.models.sample());
        const rebuild = () => this.rebuild();
        if ('requestIdleCallback' in window) requestIdleCallback(rebuild, { timeout: 2000 });
        else setTimeout(rebuild, 200);
      });
    };
    for (const ev of events) window.addEventListener(ev, go, { passive: true });
    const quiet = window.setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(go, { timeout: 3000 }) : go()), 6000);
  }

  shareUrl() {
    return makeLink(location.href, {
      country: this.prefs.country!,
      lang: getLang(),
      project: this.project,
      selection: encodeSelection(this.sel),
    });
  }

  // ---------- data ----------
  async loadCountry(id: string, fromHash?: string | null) {
    // a slower, older load (another flat, another country) must not finish over this one
    const token = ++this.loadToken;
    let ix: Index;
    try {
      ix = indexCatalog(withOwn(applyUpdates(await loadCatalog(id), loadPriceUpdates(id)), validOwn(loadOwn(id)), t('own.store')));
    } catch {
      if (token === this.loadToken) $('#summary').textContent = t('misc.catalogFail');
      return;
    }
    if (token !== this.loadToken) return;
    // the country changes together with its catalogue, so nothing in between saves one country's products under another
    this.prefs.country = id;
    savePrefs(this.prefs);
    this.ix = ix;
    const saved = this.project.choices?.[id];
    this.bought = saved?.bought || [];
    this.wall = saved?.wall || '';
    this.floor = (saved?.floor as WoodTone) || '';
    const fromLink = fromHash ? decodeSelection(fromHash, this.ix) : null;
    if (fromLink && Object.keys(fromLink).length) {
      this.sel = fixDeps(fromLink, this.ix, this.project);
      this.preset = 'custom';
    } else if (!fromHash && saved && ownProducts(saved.sel, this.ix)) {
      this.sel = fixDeps(saved.sel as Selection, this.ix, this.project);
      this.preset = saved.preset;
      this.budget = saved.budget || 0;
      if (this.preset === 'budget' && !this.budget) this.preset = 'custom';
    } else this.applyPreset(this.defaultPreset(), false);
    this.hashSel = null;
    this.history.clear();
    this.prices.reset();
    this.afterChange(true);
    this.introOffer();
    ($('#feed') as HTMLAnchorElement).href = feedUrl(id);
    this.priceHistory = {};
    loadHistory(id).then(h => {
      if (token !== this.loadToken) return;
      this.priceHistory = h;
      this.renderList();
    });
  }
  /** Lowest price in 30 days and the chart for a product, from the daily price commits (null without a history). */
  priceStats(p: Product) {
    return priceStats(this.priceHistory[p.id], today(), p.price);
  }
  /**
   * First visit: the introduction offers the cheapest setup that fits this flat, with its total. Working it out
   * tries every product in every slot, so it waits until the page is idle instead of delaying the first frame.
   */
  private introOffer() {
    const btn = $('#intro-cheap') as HTMLButtonElement;
    btn.hidden = true;
    if (this.prefs.intro || !this.ix) return;
    const ix = this.ix,
      token = this.loadToken;
    const run = () => {
      if (token !== this.loadToken || this.prefs.intro) return;
      const sum = total(lines(this.project, generate('cheap', this.project, ix, today()), ix, today()));
      btn.textContent = t('intro.cheap', { v: this.fmt(sum) });
      btn.hidden = false;
    };
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 4000 });
    else setTimeout(run, 1500);
  }
  closeIntro() {
    this.prefs.intro = true;
    savePrefs(this.prefs);
    document.documentElement.classList.add('intro-seen');
  }
  defaultPreset() {
    return this.prefs.country === 'rs' && this.project.demo ? 'scandi' : 'light';
  }
  presetKeys(): string[] {
    return [...(this.prefs.country === 'rs' ? Object.keys(RS_PRESETS) : []), ...STYLES];
  }
  isGenerated(key: string) {
    return STYLES.includes(key as Style);
  }
  presetName(key: string) {
    return key === 'budget' ? t('preset.budget', { v: this.fmt(this.budget) }) : tt('preset.' + key);
  }
  applyPreset(key: string, update = true) {
    if (!this.ix) return;
    if (update) this.remember();
    let sel: Selection;
    if (RS_PRESETS[key]) {
      const baseKey = RS_PRESET_BASE[key];
      sel = { ...(baseKey ? RS_PRESETS[baseKey] : {}), ...RS_PRESETS[key] };
      for (const k of Object.keys(sel) as SlotId[]) if (!sel[k] || !this.ix.byId.has(sel[k]!)) delete sel[k];
      // a hand-picked look may lack slots this flat needs: fill them with the cheapest fitting piece
      const gen = generate('light', this.project, this.ix, today());
      for (const sd of activeSlots(this.project))
        if (!(sd.id in sel) && !sd.optional && gen[sd.id] && !(sd.id in RS_PRESETS[key])) sel[sd.id] = gen[sd.id];
    } else sel = generate(key as Style, this.project, this.ix, today());
    this.sel = fixDeps(sel, this.ix, this.project);
    this.preset = key;
    if (update) this.afterChange();
  }
  /** Best setup that costs at most `amount` (see domain/budget.ts). */
  applyBudget(amount: number) {
    if (!this.ix || !(amount > 0)) return;
    this.remember();
    const r = withinBudget(amount, this.project, this.ix, today());
    this.sel = r.sel;
    this.preset = r.reached ? 'budget' : 'cheap';
    this.budget = amount;
    toast(r.reached ? t('budget.done', { v: this.fmt(r.total), b: this.fmt(amount) }) : t('budget.min', { v: this.fmt(r.minimum) }));
    this.afterChange();
  }
  /** A whole setup chosen elsewhere (the AI stylist): undoable like any other change. */
  applySelection(sel: Selection) {
    if (!this.ix) return;
    this.remember();
    this.sel = fixDeps(sel, this.ix, this.project);
    this.preset = 'custom';
    this.afterChange();
  }
  setSlot(slot: SlotId, id: string) {
    if (!this.ix) return;
    this.remember();
    const s = { ...this.sel };
    if (id) s[slot] = id;
    else delete s[slot];
    this.sel = fixDeps(s, this.ix, this.project);
    this.preset = 'custom';
    this.afterChange();
    this.select(slot, false);
  }
  /** After every change: save the choice, lay the flat out again, redraw the list and (soon) the 3D view. */
  afterChange(newViews = false) {
    if (!this.ix) return;
    this.saveChoice();
    this.baseLayout = autoLayout(this.project, this.D);
    this.layout = applyMoves(this.baseLayout, this.project.moves);
    if (newViews) {
      // the camera does not stand inside a wardrobe or a fridge
      const tall = this.layout.placements.filter(pl => this.D(pl.slot).h > 1.1).flatMap(pl => footprints(pl, this.D));
      this.views = autoViews(this.project, (x, z) => tall.some(r => x > r.x1 - 0.2 && x < r.x2 + 0.2 && z > r.z1 - 0.2 && z < r.z2 + 0.2));
      this.viewIdx = Math.min(this.viewIdx, this.views.length - 1);
      this.renderViews();
    }
    this.renderList();
    clearTimeout(this.rebuildTimer);
    this.rebuildTimer = window.setTimeout(() => {
      if (newViews) this.setView(this.viewIdx, true, true);
      else this.rebuild();
      if (this.settled3D) document.body.dataset.ready = '1';
    }, 20);
    this.renderHistory();
  }
  /** Store this country's choice for the flat: products, look, budget and shopping-list ticks. */
  saveChoice() {
    this.project.choices ??= {};
    this.project.choices[this.prefs.country!] = {
      preset: this.preset,
      sel: this.sel,
      ...(this.preset === 'budget' ? { budget: this.budget } : {}),
      ...(this.bought.length ? { bought: this.bought } : {}),
      ...(this.wall ? { wall: this.wall } : {}),
      ...(this.floor ? { floor: this.floor } : {}),
    };
    saveProject(this.project);
  }
  refreshPrices() {
    return this.prices.run();
  }
  product = (s: SlotId): Product | undefined => {
    const id = this.sel[s];
    return id ? this.ix?.byId.get(id) : undefined;
  };
  storeName(id: string) {
    if (id === 'own') return t('own.store');
    return this.ix?.cat.stores.find(s => s.id === id)?.name || id;
  }
  fmt(v: number) {
    return money(v, country(this.prefs.country!), localeOf());
  }

  // ---------- undo / redo ----------
  private snap(): Snapshot {
    return { sel: { ...this.sel }, preset: this.preset, moves: structuredClone(this.project.moves || {}) };
  }
  private restore(s: Snapshot) {
    this.sel = s.sel;
    this.preset = s.preset;
    this.project.moves = s.moves;
    this.afterChange();
    if (this.selected) this.select(this.selected, false);
  }
  /** Call before every change the user makes. */
  remember() {
    this.history.push(this.snap());
  }
  undo() {
    const s = this.history.undo(this.snap());
    if (!s) return;
    this.restore(s);
    toast(t('act.undone'));
  }
  redo() {
    const s = this.history.redo(this.snap());
    if (!s) return;
    this.restore(s);
    toast(t('act.redone'));
  }
  renderHistory() {
    ($('#undo') as HTMLButtonElement).disabled = !this.history.canUndo;
    ($('#redo') as HTMLButtonElement).disabled = !this.history.canRedo;
  }

  // ---------- moving furniture ----------
  D = (s: SlotId) => dimsOf(this.product(s), s);
  pose(key: SlotId): Pose | null {
    const p = this.layout?.placements.find(x => x.slot === key);
    return p ? { x: p.x, z: p.z, rot: p.rot } : null;
  }
  /** Where a piece may go and whether it fits there (used live while dragging). */
  tryPose(key: SlotId, x: number, z: number, rot: number) {
    const pose = snapPose(this.project, key, x, z, rot, this.D);
    const L = applyMoves(this.baseLayout!, { ...this.project.moves, [key]: pose });
    const ok = !moveIssues(this.project, L, this.D, s => !!this.product(s)).some(i => i.slot === key);
    return { pose, ok };
  }
  movePiece(key: SlotId, pose: Pose | null) {
    this.remember();
    const mv: Moves = { ...this.project.moves };
    if (pose) mv[key] = { x: round3(pose.x), z: round3(pose.z), rot: pose.rot };
    else delete mv[key];
    this.project.moves = mv;
    this.afterChange();
    if (this.selected) this.select(this.selected, false);
  }
  private dragHandler() {
    return {
      grab: (slot: SlotId) => {
        const key = moveKey(slot);
        if (!key || !this.selected || moveKey(this.selected) !== key || !this.product(key)) return null;
        const pose = this.pose(key);
        if (!pose) return null;
        return { key, group: [key, ...(MOVABLE[key] || [])], pose };
      },
      move: (key: SlotId, x: number, z: number, rot: number) => this.tryPose(key, x, z, rot),
      drop: (key: SlotId, pose: Pose) => this.movePiece(key, pose),
    };
  }
  /** Keyboard: T turns the selected piece, Shift+arrows nudge it 5 cm in the direction the camera sees as left/right/away/toward. */
  nudge(dx: number, dz: number, turn = false) {
    const key = this.selected && moveKey(this.selected);
    if (!key || !this.product(key)) return false;
    const p = this.pose(key);
    if (!p) return false;
    if (turn) {
      this.movePiece(key, turnPose(key, p, this.D));
      return true;
    }
    const [fx, fz] = this.viewer && this.kit ? this.kit.groundDir(this.viewer.camera) : [0, -1];
    // right of the camera times dx, minus forward times dz
    const vx = -fz * dx - fx * dz,
      vz = fx * dx - fz * dz,
      step = 0.05;
    // step along the world axis closest to that direction, so the piece stays on the grid
    const [sx, sz] = Math.abs(vx) >= Math.abs(vz) ? [Math.sign(vx) * step, 0] : [0, Math.sign(vz) * step];
    this.movePiece(key, { x: round3(p.x + sx), z: round3(p.z + sz), rot: p.rot });
    return true;
  }

  // ---------- 3D ----------
  wallH() {
    return this.views[this.viewIdx]?.interior ? this.project.wallHeight : 1.05;
  }
  buildRoot(lowPoly = false, wallH = this.wallH()) {
    const f = this.layout && this.ix ? { product: this.product, dims: this.D, layout: this.layout } : null;
    return this.kit!.buildApartment(
      this.project,
      f,
      { wallH, lowPoly: lowPoly || !!this.viewer?.soft, wallHex: this.wall || undefined, floor: this.floor || undefined },
      this.M,
      this.models,
    );
  }
  rebuild() {
    if (!this.viewer || !this.kit || !$('#start-3d').hidden) return;
    this.viewer.setRoot(this.buildRoot(), this.kit.flatBox(bounds(this.project.rooms)));
    const labels = this.views[this.viewIdx]?.interior
      ? []
      : mainRooms(this.project).map(r => ({
          text: `${this.roomName(r.id)} · ${t('misc.area', { a: fmtNum(spaceArea(this.project, r.id), 1) })}`,
          x: r.x + r.w / 2,
          z: r.z + r.d / 2,
        }));
    this.viewer.setLabels(labels);
    // furniture may have moved: the rings keep clear of it
    refreshWalk(this, null);
  }
  setView(i: number, instant = false, forceBuild = false) {
    if (!this.views[i]) return;
    const wasInterior = this.views[this.viewIdx]?.interior;
    this.markTab(i);
    if (wasInterior !== this.views[i].interior || forceBuild) this.rebuild();
    this.viewer?.setView(this.views[i], instant);
    $('#viewer').classList.toggle('interior', this.views[i].interior);
    refreshWalk(this, [this.views[i].pos[0], this.views[i].pos[2]]);
  }
  /**
   * Mark a view's tab as the current one, without moving the camera (after walking into another room). A room
   * seen from outside (the terrace) only gets its tab marked: the view, and with it the wall height, stays.
   */
  markTab(i: number, keepView = false) {
    if (!keepView) this.viewIdx = i;
    $('#views')
      .querySelectorAll('button')
      .forEach((b, k) => {
        b.setAttribute('aria-selected', String(k === i));
        b.tabIndex = k === i ? 0 : -1;
      });
  }
  roomName(id: string) {
    // an extension of an L- or U-shaped room has the name of the room it extends
    const r = this.project.rooms.find(x => x.id === mainId(this.project, id));
    if (!r) return id;
    if (r.name) return r.name;
    const same = mainRooms(this.project).filter(x => x.type === r.type);
    return t(('room.' + r.type) as Key) + (same.length > 1 ? ' ' + (same.indexOf(r) + 1) : '');
  }
  select(slot: SlotId | null, moveCam: boolean) {
    this.selected = slot;
    this.viewer?.highlight(slot);
    document.querySelectorAll('.slot').forEach(el => {
      el.classList.toggle('on', (el as HTMLElement).dataset.slot === slot);
    });
    if (slot && moveCam) {
      const pl = this.layout?.placements.find(p => p.slot === slot);
      const vi = pl ? this.views.findIndex(v => v.room === pl.room && v.interior) : -1;
      if (vi >= 0 && vi !== this.viewIdx) this.setView(vi);
      setTimeout(
        () => {
          const c = this.viewer?.slotCenter(slot);
          if (c) this.viewer?.lookAtPoint(c);
        },
        vi >= 0 ? 700 : 0,
      );
    }
    renderCard(this);
  }
  /** The selected piece at its real size in the user's room, through the phone's camera (three/ar.ts). */
  async showInRoom(slot: SlotId) {
    if (!this.ar) return;
    try {
      const m = await import('../three/ar');
      const piece = m.pieceObject(this.buildRoot(false, this.project.wallHeight), slot);
      if (!piece) return;
      await m.showInAR(this.ar, piece, { hint: t('ar.hint'), turn: t('ar.turn'), done: t('ar.done') });
    } catch {
      toast(t('ar.fail'));
    }
  }
  /** Lamp positions for the path tracer: one warm light under each room ceiling. */
  lamps(): [number, number, number][] {
    return this.project.rooms.filter(r => r.type !== 'terrace').map(r => [r.x + r.w / 2, this.project.wallHeight - 0.35, r.z + r.d / 2]);
  }

  // ---------- page chrome ----------
  applyLang() {
    const L = getLang();
    document.documentElement.lang = L === 'sr' ? 'sr-Latn' : L;
    document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(el => {
      el.textContent = tt(el.dataset.i18n!);
    });
    document.querySelectorAll<HTMLElement>('[data-i18n-label]').forEach(el => {
      const s = tt(el.dataset.i18nLabel!);
      el.setAttribute('aria-label', s);
      el.title = s;
    });
    $('#list').setAttribute('aria-label', t('list.label'));
    document.title = `FlatFit · ${t('app.tagline')}`;
    this.renderSelects();
    this.renderViews();
    this.renderList();
    this.rebuild();
    this.render.applyLang();
    this.introOffer();
  }
  renderList() {
    renderList(this);
  }
  renderSelects() {
    const opt = (v: string, label: string, on: boolean) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(label)}</option>`;
    ($('#project') as HTMLSelectElement).innerHTML =
      this.projects.map(p => opt(p.id, p.demo ? t('proj.demo') : p.name, p.id === this.project?.id)).join('') +
      opt('__new', t('nav.new'), false) +
      (this.projects.length > 1 ? opt('__manage', t('nav.projects') + '…', false) : '');
    ($('#country') as HTMLSelectElement).innerHTML = COUNTRIES.map(c =>
      opt(c.id, `${t(('country.' + c.id) as Key)} · ${c.currency}`, c.id === this.prefs.country),
    ).join('');
    ($('#lang') as HTMLSelectElement).innerHTML = LANGS.map(l => opt(l.id, l.label, l.id === getLang())).join('');
  }
  renderViews() {
    const host = $('#views');
    host.innerHTML = this.views
      .map(
        (v, i) =>
          `<button type="button" role="tab" id="view-${esc(v.id)}" aria-selected="${i === this.viewIdx}" tabindex="${i === this.viewIdx ? 0 : -1}"><kbd>${i}</kbd>${esc(v.room ? this.roomName(v.room) : t('view.overview'))}</button>`,
      )
      .join('');
    host.querySelectorAll('button').forEach((b, i) => {
      b.addEventListener('click', () => this.setView(i));
    });
    host.onkeydown = e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      const i = (this.viewIdx + d + this.views.length) % this.views.length;
      this.setView(i);
      (host.children[i] as HTMLElement).focus();
    };
  }
  bindChrome() {
    $('#presets').addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-k]');
      if (b) this.applyPreset(b.dataset.k!);
    });
    $('#slots').addEventListener('change', e => {
      const s = e.target as HTMLSelectElement;
      if (s.dataset.slot) this.setSlot(s.dataset.slot as SlotId, s.value);
    });
    $('#slots').addEventListener('click', e => {
      const el = e.target as HTMLElement;
      if (el.closest('a,select')) return;
      const sl = el.closest<HTMLElement>('.slot');
      if (sl) this.select(sl.dataset.slot as SlotId, true);
    });
    $('#summary').addEventListener('click', e => {
      const el = e.target as HTMLElement;
      if (el.closest('[data-refresh]')) {
        this.refreshPrices();
        return;
      }
      const a = el.closest<HTMLElement>('[data-goto]');
      if (!a) return;
      e.preventDefault();
      const s = a.dataset.goto as SlotId;
      document.getElementById('sel-' + s)?.focus();
      this.select(s, true);
    });
    $('#card').addEventListener('click', e => {
      const el = e.target as HTMLElement;
      if (el.closest('[data-close]')) this.select(null, false);
      const alt = el.closest<HTMLElement>('[data-alt]');
      if (alt && this.selected) this.setSlot(this.selected, alt.dataset.alt!);
      if (el.closest('[data-turn-piece]')) this.nudge(0, 0, true);
      if (el.closest('[data-own-add]') && this.selected) openOwn(this, this.selected);
      if (el.closest('[data-ar]') && this.selected) this.showInRoom(this.selected);
      const own = el.closest<HTMLElement>('[data-own-remove]');
      if (own) removeOwn(this, own.dataset.ownRemove!);
      const key = this.selected && moveKey(this.selected);
      if (el.closest('[data-reset-piece]') && key) this.movePiece(key, null);
    });
    $('#budget').addEventListener('submit', e => {
      e.preventDefault();
      this.applyBudget(Number(($('#budget-in') as HTMLInputElement).value));
    });
    $('#undo').addEventListener('click', () => this.undo());
    $('#redo').addEventListener('click', () => this.redo());
    $('#country').addEventListener('change', e => {
      this.loadCountry((e.target as HTMLSelectElement).value);
    });
    $('#lang').addEventListener('change', e => {
      this.setLanguage((e.target as HTMLSelectElement).value as Lang);
    });
    $('#project').addEventListener('change', e => {
      const v = (e.target as HTMLSelectElement).value;
      if (v === '__new') {
        this.renderSelects();
        openEditor(this, null);
        return;
      }
      if (v === '__manage') {
        this.renderSelects();
        manageProjects(this);
        return;
      }
      this.switchProject(v);
    });
    $('#edit-plan').addEventListener('click', () => openEditor(this, this.project));
    $('#intro-close').addEventListener('click', () => this.closeIntro());
    $('#intro-draw').addEventListener('click', () => {
      this.closeIntro();
      openEditor(this, null);
    });
    $('#intro-cheap').addEventListener('click', () => {
      this.closeIntro();
      this.applyPreset('cheap');
    });
    $('#theme').addEventListener('click', () => this.toggleTheme());
    $('#help').addEventListener('click', () => showHelp());
    $('#share').addEventListener('click', async () => {
      const url = this.shareUrl();
      try {
        await navigator.clipboard.writeText(url);
        toast(t('act.copied'));
      } catch {
        prompt(t('act.share'), url);
      }
    });
    $('#csv').addEventListener('click', () => exportCsv(this));
    $('#shop').addEventListener('click', () => openShopping(this));
    $('#payback').addEventListener('click', () => openPayback(this));
    $('#finish').addEventListener('click', () => openFinish(this));
    $('#stylist').addEventListener('click', () => openStylist(this));
    $('#listing').addEventListener('click', () => openListing(this));
    $('#render-btn').addEventListener('click', () => this.render.open());
    $('#start-3d').addEventListener('click', () => void this.ensure3D(true));
    document.querySelectorAll<HTMLElement>('[data-turn]').forEach(b => {
      b.addEventListener('click', () => this.viewer?.turn(b.dataset.turn === 'left' ? 0.35 : -0.35, 0));
    });
    document.querySelectorAll<HTMLElement>('[data-walk]').forEach(b => {
      b.addEventListener('click', () => step(this, Number(b.dataset.walk), 0));
    });
    for (const d of document.querySelectorAll('dialog')) {
      d.addEventListener('click', e => {
        if ((e.target as HTMLElement).closest('[data-close]')) d.close();
      });
    }
  }
  async setLanguage(l: Lang) {
    await useLang(l);
    this.prefs.lang = l;
    savePrefs(this.prefs);
    this.applyLang();
  }
  toggleTheme() {
    const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    this.prefs.theme = next;
    savePrefs(this.prefs);
  }

  // ---------- flats ----------
  switchProject(id: string) {
    const p = this.projects.find(x => x.id === id);
    if (!p) return;
    this.project = p;
    this.prefs.project = id;
    savePrefs(this.prefs);
    this.viewIdx = 0;
    this.selected = null;
    this.history.clear();
    this.renderSelects();
    this.loadCountry(this.prefs.country!);
  }
  /** Called by the editor after saving. */
  projectSaved(p: Project) {
    const i = this.projects.findIndex(x => x.id === p.id);
    // furniture moved by hand belongs to the old walls: start over from the planner when the plan changed
    const shape = (q: Project) => JSON.stringify([q.rooms, q.openings, q.open]);
    if (i >= 0 && shape(this.projects[i]) !== shape(p)) delete p.moves;
    if (i >= 0) this.projects[i] = p;
    else this.projects.push(p);
    saveProject(p);
    this.switchProject(p.id);
  }
  removeProject(id: string) {
    deleteProject(id);
    this.projects = this.projects.filter(p => p.id !== id);
    if (this.project.id === id) this.switchProject(this.projects[0].id);
    else this.renderSelects();
  }
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;
