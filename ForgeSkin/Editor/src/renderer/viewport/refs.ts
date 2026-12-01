// Mutable handles shared by the viewport components (not React state: they change every frame or hold three objects).
import type CameraControls from 'camera-controls';
import type { RootState } from '@react-three/fiber';
import { useEffect, useSyncExternalStore } from 'react';
import { Box3, Matrix4, Quaternion, Raycaster, Vector2, Vector3, type Camera, type Group, type Intersection, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import type { PlayMode, Trigger } from '../protocol';
import type { ThreeTRS } from '../space';

/** Pixels along the top and the bottom of a 3D view taken by the controls floating there (12 margin, 32 pill, 20 clear): the camera
 *  frames a gun or a character inside what is left. */
export const CONTROL_SPACE = 64;

export const viewRefs = {
  root: null as Object3D | null,
  partNodes: new Map<string, Object3D[]>(),
  /** Part transforms by `part|path` (preview.weapon's keys, root path empty), and the reverse. */
  transforms: new Map<string, Object3D>(),
  transformKey: new Map<Object3D, { part: string; path: string | null }>(),
  nodeToPart: new Map<Object3D, string>(),
  attachments: new Map<string, Group>(),
  /** The 3D view's material per game material name, with what it shows now (livery, layers); code effects paint over them. */
  materials: null as Map<string, MeshStandardMaterial> | null,
  /** Vanilla local pose of every node of the weapon model, captured at load. */
  vanilla: new WeakMap<Object3D, ThreeTRS>(),
  /** Pose the preview starts from: vanilla plus the preview-only ammo display offset (a translation in parent space). */
  display: new WeakMap<Object3D, ThreeTRS>(),
  camera: null as Camera | null,
  /** The 3D view's canvas state (react-three-fiber), for a render at another size. */
  three: null as (() => RootState) | null,
  controls: null as CameraControls | null,
  /** The transform gizmo: a handle under the pointer (`axis`) or being dragged keeps clicks from selecting. */
  gizmo: null as { axis: string | null; dragging: boolean } | null,
  modalActive: false,
  /** Clicks right after a modal confirm must not change the selection. */
  quietUntil: 0,
  /** Counts the mappings of the weapon's part nodes (sceneMapped). */
  sceneVersion: 0,
};

/** Preview of game events: when each last happened (performance.now ms), and the kill count for kill screens. */
export const previewEvents = {
  at: {} as Partial<Record<Trigger, number>>,
  kills: 0,
  /** The charm preview motion last asked for (晃一下, 跑动, 转身) and when (performance.now ms). */
  charm: { motion: 'shake' as CharmMotion, at: -Infinity },
  /** The motion trigger last previewed (a held state or an event, Motion.hold) and when (performance.now ms). */
  motion: { trigger: 'always' as Trigger, hold: false, at: -Infinity },
};

export type CharmMotion = 'shake' | 'run' | 'turn';

/** What the view is still loading (models, pictures, fonts, a charm's rest pose); the card window draws once nothing is left. */
export const loading = { count: 0 };

/** Counts `p` in `loading` until it settles, and returns it. */
export function track<T>(p: Promise<T>): Promise<T> {
  loading.count++;
  p.then(
    () => loading.count--,
    () => loading.count--,
  );
  return p;
}

/** A Suspense fallback that counts as loading while it shows (a model still on its way). */
export function Loading() {
  useEffect(() => {
    loading.count++;
    return () => void loading.count--;
  }, []);
  return null;
}

/** Plays an event in the 3D view exactly as the game would trigger it. */
export function simulate(t: Trigger) {
  previewEvents.at[t] = performance.now();
  if (t === 'kill') previewEvents.kills++;
  // The skin's colour rows (and attachment motions) hear the event too: the whole effect shows at once.
  previewEvents.motion = { trigger: t, hold: false, at: performance.now() };
}

/**
 * Playback time in seconds of something started by `trigger`, or null while it should not show.
 * `always` runs from `since`; an event-started clip shows the base until its event and restarts on a repeat event.
 * Play: loop forever, once (an `always` clip then holds its last frame), or loop for `seconds`.
 */
export function playTime(trigger: Trigger | null | undefined, play: PlayMode | null | undefined, seconds: number | null | undefined, duration: number, since: number): number | null {
  const always = !trigger || trigger === 'always';
  const start = always ? since : previewEvents.at[trigger];
  if (start === undefined) return null;
  const t = (performance.now() - start) / 1000;
  const d = Math.max(duration, 1e-3);
  if (play === 'once') return t < d ? t : always ? d - 1e-3 : null;
  if (play === 'loopFor') return t < (seconds ?? 3) ? t % d : null;
  return t % d;
}

export const quiet = () => viewRefs.modalActive || performance.now() < viewRefs.quietUntil;

/** Fired when the weapon's part nodes are mapped (anchors become available). */
export const SCENE_EVENT = 'sf:scene';

const key = (part: string, path?: string | null) => `${part}|${path ?? ''}`;

/** Fired when an attachment's 3D object is registered in `viewRefs.attachments` (after its model has loaded). */
export const ATTACHMENT_EVENT = 'sf:attachment';

/** Marks the weapon's part nodes as mapped: bumps the scene version and fires SCENE_EVENT. */
export function sceneMapped() {
  viewRefs.sceneVersion++;
  window.dispatchEvent(new Event(SCENE_EVENT));
}

const onScene = (f: () => void) => (window.addEventListener(SCENE_EVENT, f), () => window.removeEventListener(SCENE_EVENT, f));
/** Re-renders when the weapon's part nodes are mapped; the value changes with each mapping. It reads the version, so a
 * component that mounts in the same commit as the model (after its mapping) still sees it. */
export const useSceneVersion = (): number => useSyncExternalStore(onScene, () => viewRefs.sceneVersion);

/** Whether `o` starts another part than `part`: one of its nodes or its root transform. */
function otherPart(part: string, o: Object3D): boolean {
  const p = viewRefs.nodeToPart.get(o);
  const k = viewRefs.transformKey.get(o);
  return (!!p && p !== part) || (!!k && k.part !== part && k.path === null);
}

/**
 * Meshes that hiding `obj` (a transform of `part`) hides, as the plugin does: the game's meshes under it, down to another
 * part's root (a sight on the receiver's mount belongs to the sight and hides only from its own row). The skin's attachments
 * have their own visibility (a whole-gun model hangs on a hidden part).
 */
export function hiddenMeshes(part: string, obj: Object3D): Mesh[] {
  const out: Mesh[] = [];
  const walk = (o: Object3D) => {
    if (o !== obj && (otherPart(part, o) || o.name.startsWith('attachment:'))) return;
    if ((o as Mesh).isMesh && !o.userData.sfUnmapped && !o.userData.sfExtraAmmo) out.push(o as Mesh);
    o.children.forEach(walk);
  };
  walk(obj);
  return out;
}

/** A node's own model (what a replacement swaps): the node itself when it is a mesh, else the meshes glTF split its
 * mesh into (direct children that are not nodes of their own). Children that are transforms keep their models. */
export function ownMeshes(obj: Object3D): Mesh[] {
  if ((obj as Mesh).isMesh) return [obj as Mesh];
  return obj.children.filter((c): c is Mesh => (c as Mesh).isMesh && !viewRefs.transformKey.has(c) && !viewRefs.nodeToPart.has(c));
}

/** Whether `o` is drawn: it and every parent are visible (a hologram's flicker drop-out still counts as drawn). */
export function shown(o: Object3D): boolean {
  for (let x: Object3D | null = o; x; x = x.parent) if (!x.visible && !x.userData.sfFlicker) return false;
  return true;
}

/** The meshes of the gear and its attachments the 3D view draws now. */
export function drawnMeshes(): Mesh[] {
  const out: Mesh[] = [];
  viewRefs.root?.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && shown(m) && (m.material as Material).visible !== false) out.push(m);
  });
  return out;
}

/**
 * Editor aids (the charm's hanging point) are drawn on this layer alone, and only the editing camera shows it (CameraRig).
 * Every view an author judges the look by leaves them out: the aim preview's camera, the render command (aiControl) and the card
 * pictures' camera do not enable it. Clicks in the 3D view still hit them (screenRay).
 */
export const AID_LAYER = 30;

const screenRay = new Raycaster();
screenRay.layers.enable(AID_LAYER);
/** Hits on `objects` (not their children) under a client-space point of the 3D view's canvas, nearest first. */
export function hitsAt(canvas: HTMLElement, x: number, y: number, objects: Object3D[], ray = screenRay): Intersection[] {
  const cam = viewRefs.camera;
  if (!cam) return [];
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), cam);
  return ray.intersectObjects(objects, false);
}

/** The gear's surface (attachments left out) under a client point of the canvas: the point and the part, with the world
 * normal turned to the camera (a face seen from behind counts from the side it is seen from). */
export function gearSurfaceAt(canvas: HTMLElement, x: number, y: number): { point: Vector3; normal: Vector3; part: string; path: string | null } | null {
  const hit = hitsAt(
    canvas,
    x,
    y,
    drawnMeshes().filter((m) => pickOf(m)?.kind === 'part'),
  )[0];
  if (!hit?.face || !viewRefs.camera) return null;
  const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
  if (normal.dot(viewRefs.camera.getWorldPosition(new Vector3()).sub(hit.point)) < 0) normal.negate();
  const part = pickOf(hit.object)!.id;
  return { point: hit.point.clone(), normal, part, path: mountAt(part, hit.object) };
}

const SCALE_TOLERANCE = 1e-3;

/**
 * Where something laid on `obj` (a mesh of `part`) is mounted: the deepest transform of the part above it whose size is the
 * part's own, so it moves with that piece when the game moves it (a revolver's barrel tipping down, a slide) and keeps its
 * own size (a piece's model node often carries a scale). Null: the part's root.
 */
export function mountAt(part: string, obj: Object3D): string | null {
  const root = partTarget(part, null);
  if (!root) return null;
  root.updateWorldMatrix(true, false);
  const rootInv = root.matrixWorld.clone().invert();
  const scale = new Vector3();
  const chain = pathChain(part, obj);
  for (let i = chain.length - 1; i >= 0; i--) {
    const path = chain[i];
    const t = path === null ? null : partTarget(part, path);
    if (!t) continue;
    t.updateWorldMatrix(true, false);
    new Matrix4().multiplyMatrices(rootInv, t.matrixWorld).decompose(new Vector3(), new Quaternion(), scale);
    if (Math.abs(scale.x - 1) < SCALE_TOLERANCE && Math.abs(scale.y - 1) < SCALE_TOLERANCE && Math.abs(scale.z - 1) < SCALE_TOLERANCE) return path;
  }
  return null;
}

/** The transform a part layout entry or an attachment anchor names: (part, path) exactly as preview.weapon lists it. */
export function partTarget(part: string, path?: string | null): Object3D | null {
  return viewRefs.transforms.get(key(part, path)) ?? null;
}

/**
 * Layout address of a selection: the part's own transform, or for a part with no transforms of its own (bullets inside a
 * mag) the nearest transform above its first mesh, which belongs to another part.
 */
export function layoutTarget(part: string, path?: string | null): { part: string; path: string | null; obj: Object3D } | null {
  const own = partTarget(part, path);
  if (own) return { part, path: path ?? null, obj: own };
  if (path) return null;
  for (let o = viewRefs.partNodes.get(part)?.[0] ?? null; o; o = o.parent) {
    const k = viewRefs.transformKey.get(o);
    if (k) return { ...k, obj: o };
  }
  return null;
}

/** Anchor transform of an attachment: the transform at (part, path), else the part's layout target. The "part" of an
 * attachment's model (store attachmentMaterial) is the model's own frame, which its paint is placed in. */
export function anchorObject(part: string, path?: string | null): Object3D | null {
  if (part.startsWith('attachment:')) return viewRefs.attachments.get(part.slice('attachment:'.length))?.children[0] ?? null;
  return partTarget(part, path) ?? layoutTarget(part)?.obj ?? null;
}

/** What a part selection highlights: its transform, or its own meshes when it has no transform (bullets in a mag). */
export function selectedObjects(part: string, path?: string | null): Object3D[] {
  const own = partTarget(part, path);
  return own ? [own] : path ? [] : (viewRefs.partNodes.get(part) ?? []);
}

/** Registers the part transforms of a loaded model. */
export function registerTransforms(part: string, list: { path: string | null; obj: Object3D }[]) {
  for (const t of list) {
    // A part can list a second root (the stock's Default_GripAlign); the game lays out the first, its prefab root.
    if (viewRefs.transforms.has(key(part, t.path))) continue;
    viewRefs.transforms.set(key(part, t.path), t.obj);
    viewRefs.transformKey.set(t.obj, { part, path: t.path });
  }
}

/** Preview-only translation (parent space) that moves ammo out of the gun; zero for every other node. */
export function displayOffset(o: Object3D): Vector3 {
  const d = viewRefs.display.get(o);
  const v = viewRefs.vanilla.get(o);
  return d && v ? d.position.clone().sub(v.position) : new Vector3();
}

/** Visits `o` and everything under it except attachments (mounted inside the gear's nodes, but not the game's model). */
export function walkGear(o: Object3D, fn: (o: Object3D) => void) {
  if (o.name.startsWith('attachment:')) return;
  fn(o);
  o.children.forEach((c) => walkGear(c, fn));
}

/** The box in `frame`'s local space around `part`'s models, leaving out other parts' nodes, attachments and models the
 * game does not show; empty when the part has no model. With `keep`, only the vertices it keeps (in `frame`'s space) count:
 * the box of a slice of the part. */
export function partBox(part: string, frame: Object3D, keep?: (p: Vector3) => boolean): Box3 {
  frame.updateWorldMatrix(true, true);
  const inv = new Matrix4().copy(frame.matrixWorld).invert();
  const m = new Matrix4(),
    p = new Vector3(),
    box = new Box3();
  const walk = (o: Object3D) => {
    if (o.name.startsWith('attachment:') || (viewRefs.nodeToPart.get(o) ?? part) !== part || o.userData.sfUnmapped || o.userData.sfExtraAmmo) return;
    const mesh = o as Mesh;
    if (mesh.isMesh && mesh.geometry) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const b = mesh.geometry.boundingBox!;
      m.multiplyMatrices(inv, mesh.matrixWorld);
      if (keep) {
        const pos = mesh.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) if (keep(p.fromBufferAttribute(pos, i).applyMatrix4(m))) box.expandByPoint(p);
      } else for (let i = 0; i < 8; i++) box.expandByPoint(p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m));
    }
    o.children.forEach(walk);
  };
  viewRefs.partNodes.get(part)?.forEach(walk);
  return box;
}

/** Where a new attachment on (part, path) starts, as a Unity position in its anchor's frame: centred over the part's model
 * and `gap` metres above its top (so it is not buried inside the gun), or on the middle of its underside for a charm. */
export function startPoint(part: string, path: string | null, under: boolean, gap = 0.015): [number, number, number] | null {
  const anchor = anchorObject(part, path);
  const box = anchor ? partBox(part, anchor) : null;
  if (!box || box.isEmpty()) return null;
  const c = box.getCenter(new Vector3());
  return [c.x, under ? box.min.y : box.max.y + gap, -c.z];
}

/** Paths of `part`'s transforms from its root down to `obj` (root first, as null). */
export function pathChain(part: string, obj: Object3D): (string | null)[] {
  const chain: (string | null)[] = [];
  for (let o: Object3D | null = obj; o; o = o.parent) {
    const k = viewRefs.transformKey.get(o);
    if (k?.part === part) chain.unshift(k.path);
  }
  return chain;
}

export function partOf(obj: Object3D | null): string | null {
  for (let o = obj; o; o = o.parent) {
    const p = viewRefs.nodeToPart.get(o);
    if (p) return p;
  }
  return null;
}

export type Pick = { kind: 'attachment'; id: string } | { kind: 'part'; id: string };

/** What a hit stands for: the attachment it belongs to (its model, screen, charm chain or hanging point), else the part. */
export function pickOf(obj: Object3D): Pick | null {
  for (let o: Object3D | null = obj; o; o = o.parent) if (o.name.startsWith('attachment:')) return { kind: 'attachment', id: o.name.slice('attachment:'.length) };
  const part = partOf(obj);
  return part ? { kind: 'part', id: part } : null;
}

const PICK_RADII = [4, 8]; // px

/**
 * What a click or hover at a client point of the canvas picks: the nearest drawn surface. Thin attachments (wire shapes,
 * rings, a charm's chain) are hard to hit exactly, so one within a few pixels wins when nothing is in front of it there.
 */
export function pickAt(canvas: HTMLElement, x: number, y: number): { hit: Intersection; pick: Pick } | null {
  const meshes = drawnMeshes();
  const at = (px: number, py: number, list: Object3D[]) => {
    const hit = hitsAt(canvas, px, py, list)[0];
    const pick = hit && pickOf(hit.object);
    return pick ? { hit, pick } : null;
  };
  const direct = at(x, y, meshes);
  if (direct?.pick.kind === 'attachment') return direct;
  const attached = meshes.filter((m) => pickOf(m)?.kind === 'attachment');
  for (const r of PICK_RADII)
    for (let i = 0; i < 8; i++) {
      const px = x + r * Math.cos((i * Math.PI) / 4),
        py = y + r * Math.sin((i * Math.PI) / 4);
      if (!at(px, py, attached)) continue;
      const near = at(px, py, meshes);
      if (near?.pick.kind === 'attachment') return near;
    }
  return direct;
}

/** The meshes a selection or hover outlines: a part's own (not the attachments mounted on it), or an attachment's. */
export function outlinedMeshes(s: { kind: 'part'; id: string; sub?: string | null } | { kind: 'attachment'; id: string } | null): Mesh[] {
  const out: Mesh[] = [];
  const add = (o: Object3D) => void ((o as Mesh).isMesh && shown(o) && !o.userData.sfFxShell && out.push(o as Mesh));
  if (s?.kind === 'part') selectedObjects(s.id, s.sub).forEach((n) => walkGear(n, add));
  if (s?.kind === 'attachment') viewRefs.attachments.get(s.id)?.traverse(add);
  return out;
}
