import type { SlotId } from '../types';
import { mainId } from '../domain/geometry';
import { footprints } from '../domain/moves';
import { mayWalk, nearestStandable, roomAt, slide, standable, walkSpots } from '../domain/walk';
import type { App } from './app';

/**
 * Walking through the flat: rings on the floor lead into the next room, a click on the floor or W A S D walks
 * inside a room. The rules (doorways, walls, furniture) are in domain/walk.ts; this wires them to the 3D view.
 */

// things one walks over or that hang on the walls
const OVER = new Set<SlotId>(['rug', 'curtains', 'rods', 'pendant', 'lamps', 'hooks', 'tv', 'mattress', 'base']);
// the camera is the eye; a person passes a 50 cm gap between a bed and a wardrobe
const BODY = 0.12;

/** Where a person cannot stand: furniture, with room for the body. */
export function walkBlocked(app: App) {
  const layout = app.layout;
  if (!layout) return () => false;
  const rects = layout.placements.filter(pl => !OVER.has(pl.slot) && app.product(pl.slot)).flatMap(pl => footprints(pl, app.D));
  return (x: number, z: number) => rects.some(r => x > r.x1 - BODY && x < r.x2 + BODY && z > r.z1 - BODY && z < r.z2 + BODY);
}

/**
 * The room a camera stands in. A view's camera can stand exactly on the line between two open-plan rooms, or
 * outside the front door looking in (a hall seen from the stairwell): then it counts as in the nearest room.
 */
function nearRoom(app: App, x: number, z: number) {
  const here = roomAt(app.project, x, z);
  if (here) return here;
  let best: string | null = null,
    bd = 1.0;
  for (const r of app.project.rooms) {
    const d = Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.z - z, 0, z - r.z - r.d));
    if (d < bd) {
      bd = d;
      best = roomAt(app.project, r.x + r.w / 2, r.z + r.d / 2);
    }
  }
  return best;
}

/** Whether one may walk on from one floor point to the next (the rules are mayWalk's). */
export function walkCheck(app: App) {
  const p = app.project,
    blocked = walkBlocked(app);
  return (x0: number, z0: number, x: number, z: number) => mayWalk(p, blocked, x0, z0, x, z);
}

/**
 * Before walking on from where a view put the camera: if one could not stand there (by a wall, above a low
 * piece of furniture), first to the nearest spot one can, the way one wants to go. True when it set off there.
 */
export function stepOut(app: App, dx: number, dz: number) {
  const v = app.viewer;
  if (!v?.interior) return false;
  const { x, z } = v.standing,
    p = app.project,
    blocked = walkBlocked(app);
  if (!roomAt(p, x, z) || standable(p, x, z, blocked)) return false;
  const to = nearestStandable(p, blocked, x, z, dx, dz);
  if (!to) return false;
  v.walkTo(...to);
  return true;
}

/** Walk to a floor point, if one can get there in a straight line and stand there. */
export function walkTo(app: App, x: number, z: number) {
  const v = app.viewer;
  if (!v?.interior) return false;
  const s = v.standing;
  if (!walkCheck(app)(s.x, s.z, x, z)) return false;
  v.walkTo(x, z);
  return true;
}

/**
 * A step forward (1), back (-1) or to the side, from where the camera stands and the way it faces. Close to a
 * wall or a piece of furniture the step gets shorter, or slides along it, rather than not going at all.
 */
export function step(app: App, forward: number, side: number) {
  const v = app.viewer;
  if (!v?.interior) return false;
  const { x, z, yaw } = v.standing,
    fx = Math.sin(yaw),
    fz = Math.cos(yaw),
    ok = walkCheck(app);
  // right of the way the camera faces is (-fz, fx)
  if (stepOut(app, fx * forward - fz * side, fz * forward + fx * side)) return true;
  for (const d of [0.5, 0.35, 0.2]) {
    const to = slide((u, w) => ok(x, z, u, w), x, z, (fx * forward - fz * side) * d, (fz * forward + fx * side) * d);
    if (to) {
      v.walkTo(...to);
      return true;
    }
  }
  return false;
}

/**
 * Rings for the room at a point (where a view puts the camera, or where a walk ended). After a walk the tab of
 * the room one has walked into is marked, without moving the camera.
 */
export function refreshWalk(app: App, at: [number, number] | null, markTab = false) {
  const v = app.viewer;
  if (!v) return;
  if (at) app.walkAt = at;
  const room = app.walkAt && v.interior ? nearRoom(app, ...app.walkAt) : null;
  if (!room) {
    v.setWalk([]);
    return;
  }
  const blocked = walkBlocked(app);
  v.setWalk(
    walkSpots(app.project, room, blocked).map(s => ({
      x: s.x,
      z: s.z,
      lx: s.door[0],
      lz: s.door[1],
      label: app.roomName(s.room),
      // first to the ring in front of the doorway, then straight through it
      go: () => v.walkTo(s.x, s.z, true, s.path.slice(), s.look),
    })),
  );
  if (!markTab) return;
  const cur = app.views[app.viewIdx];
  // the tab of the room one is in; back from the terrace, the living room's tab is marked again
  const i =
    cur?.room && mainId(app.project, cur.room) === room
      ? app.viewIdx
      : app.views.findIndex(w => w.room && mainId(app.project, w.room) === room);
  if (i >= 0) app.markTab(i, !app.views[i].interior);
}
