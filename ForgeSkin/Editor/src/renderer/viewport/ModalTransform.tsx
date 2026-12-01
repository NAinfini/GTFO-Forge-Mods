// Blender-style modal transform for the selected attachment: G move, R rotate, S scale; X/Y/Z lock to the anchor
// part's local axes; left click / Enter confirms, right click / Esc cancels. Also places an attachment flush on a surface.
import { useHotkeys } from '@mantine/hooks';
import { useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Box3, Matrix3, Matrix4, Quaternion, Vector2, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import { overridesFor, threeToUnity, unityDirToThree, unityToThree, type UnityPose, type Vec3 } from '../space';
import type { Attachment } from '../protocol';
import { useStore } from '../store';
import { anchorObject, displayOffset, layoutTarget, outlinedMeshes, viewRefs } from './refs';
import { surfaceFrame } from './liveryGpu';
import { lensTarget } from '../sight';

type Tool = 'move' | 'rotate' | 'scale';
type Axis = 'x' | 'y' | 'z' | null;

const AXES: Record<'x' | 'y' | 'z', Vec3> = {
  x: [1, 0, 0],
  y: [0, 1, 0],
  z: [0, 0, 1],
};

export const modalState = {
  tool: null as Tool | null,
  axis: null as Axis,
  listeners: new Set<() => void>(),
};
const notify = () => modalState.listeners.forEach((f) => f());

export interface Target {
  obj: Object3D;
  /** Writes the object's current pose into the document (attachment pose, or part layout delta). */
  commit(key?: string): void;
}

/** What the gizmo and the G/R/S keys act on: the selected attachment, part or sub-part. */
export function selectedTarget(): Target | null {
  const sel = useStore.getState().selection;
  if (sel?.kind === 'lens') return lensTarget();
  if (sel?.kind === 'attachment') {
    const g = viewRefs.attachments.get(sel.id);
    if (!g) return null;
    return {
      obj: g,
      commit: (key) => {
        const p = threeToUnity(g.position, g.quaternion, g.scale);
        useStore.getState().updateAttachment(
          sel.id,
          (a) => {
            a.position = p.position;
            a.rotation = p.rotation;
            a.scale = p.scale;
          },
          key,
        );
      },
    };
  }
  if (sel?.kind === 'part') {
    const target = layoutTarget(sel.id, sel.sub);
    const obj = target?.obj;
    const vanilla = obj && viewRefs.vanilla.get(obj);
    if (!target || !obj || !vanilla) return null;
    return {
      obj,
      commit: (key) => {
        const pose = threeToUnity(obj.position.clone().sub(displayOffset(obj)), obj.quaternion, obj.scale);
        useStore.getState().setPartTransform(target.part, target.path, (t) => void Object.assign(t, overridesFor(vanilla, pose)), key);
      },
    };
  }
  return null;
}

const HALF_TURN_X = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI);

/** Where an attachment is mounted: a part and one of its transforms (null: the part's root). */
export interface Mount {
  part: string;
  path: string | null;
}

/**
 * Puts attachment `id` flush on the surface at world `point` with world `normal` (贴到表面): its face (three +Z) along the
 * normal, its right `right` laid onto the surface (`fallback` when that is along the normal), its back on the surface plus
 * the gap (a screen's own, else 0.5 mm). `mount`: the piece that surface belongs to (refs.mountAt), which the attachment is
 * then mounted on so it moves with it; without one it stays in the frame it is mounted in. One undo step; null when it is
 * not in the view.
 */
export function placeOnSurface(id: string, point: Vector3, normal: Vector3, right: Vector3, fallback: Vector3, mount?: Mount): UnityPose | null {
  const g = viewRefs.attachments.get(id);
  const anchor = mount ? anchorObject(mount.part, mount.path) : g?.parent;
  if (!g || !anchor) return null;
  const f = surfaceFrame(anchor, point, normal, right, fallback);
  const q = f.quaternion.multiply(HALF_TURN_X);
  // How far the model reaches behind its origin, in its own frame (unscaled), times its depth scale.
  g.updateWorldMatrix(true, true);
  const inv = new Matrix4().copy(g.matrixWorld).invert();
  const box = new Box3();
  for (const m of outlinedMeshes({ kind: 'attachment', id })) {
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox!.clone().applyMatrix4(new Matrix4().multiplyMatrices(inv, m.matrixWorld)));
  }
  const a = useStore.getState().doc.attachments?.find((x) => x?.id === id);
  const back = box.isEmpty() ? 0 : Math.max(0, -box.min.z) * Math.abs(g.scale.z);
  f.position.addScaledVector(new Vector3(0, 0, 1).applyQuaternion(q), back + (a?.screen?.surfaceGap ?? 0.0005));
  const pose = threeToUnity(f.position, q, g.scale);
  useStore.getState().updateAttachment(id, (x) => {
    if (mount) Object.assign(x, { part: mount.part, transform: mount.path });
    x.position = pose.position;
    x.rotation = pose.rotation;
  });
  return pose;
}

/** Attachment `a`'s rest pose when mounted on `to` instead, where it stays in place; null when either mount is not in the view. */
export function poseOnMount(a: Attachment, to: Mount): UnityPose | null {
  const from = anchorObject(a.part ?? '', a.transform);
  const target = anchorObject(to.part, to.path);
  if (!from || !target) return null;
  from.updateWorldMatrix(true, false);
  target.updateWorldMatrix(true, false);
  const p = unityToThree({ position: (a.position ?? [0, 0, 0]) as Vec3, rotation: (a.rotation ?? [0, 0, 0]) as Vec3, scale: (a.scale ?? [1, 1, 1]) as Vec3 });
  const m = new Matrix4().compose(p.position, p.quaternion, p.scale).premultiply(from.matrixWorld).premultiply(target.matrixWorld.clone().invert());
  const [position, quaternion, scale] = [new Vector3(), new Quaternion(), new Vector3()];
  m.decompose(position, quaternion, scale);
  return threeToUnity(position, quaternion, scale);
}

export const newGesture = () => `gesture:${Math.random().toString(36).slice(2)}`;

export function ModalTransform() {
  const { camera, gl, size } = useThree();
  const mouse = useRef(new Vector2());
  const keys = useRef<{
    begin(t: Tool): void;
    axis(a: 'x' | 'y' | 'z'): void;
    confirm(): void;
    cancel(): void;
  } | null>(null);
  const k = (fn: () => void) => () => fn();
  useHotkeys([
    ['g', k(() => keys.current?.begin('move'))],
    ['r', k(() => keys.current?.begin('rotate'))],
    ['s', k(() => keys.current?.begin('scale'))],
    ['x', k(() => keys.current?.axis('x'))],
    ['y', k(() => keys.current?.axis('y'))],
    ['z', k(() => keys.current?.axis('z'))],
    ['Enter', k(() => keys.current?.confirm())],
    ['Escape', k(() => keys.current?.cancel())],
  ]);
  const session = useRef<{
    target: Target;
    group: Object3D;
    tool: Tool;
    start: { p: Vector3; q: Quaternion; s: Vector3 };
    mouse0: Vector2;
    center: Vector2;
  } | null>(null);

  useEffect(() => {
    const el = gl.domElement;
    const toScreen = (g: Object3D) => {
      const w = g.getWorldPosition(new Vector3()).project(camera);
      return new Vector2(((w.x + 1) / 2) * size.width, ((1 - w.y) / 2) * size.height);
    };

    const apply = () => {
      const s = session.current;
      if (!s) return;
      const { group: g, start } = s;
      g.position.copy(start.p);
      g.quaternion.copy(start.q);
      g.scale.copy(start.s);
      const axis = modalState.axis;
      const axisLocal = axis ? unityDirToThree(AXES[axis]) : null; // in the anchor's (parent) space
      const parent = g.parent!;
      const d = mouse.current.clone().sub(s.mouse0);

      if (s.tool === 'move') {
        // Screen delta -> world delta on the plane through the object facing the camera.
        const world = g.getWorldPosition(new Vector3());
        const dist = world.distanceTo(camera.position);
        const persp = (camera as PerspectiveCamera).isPerspectiveCamera;
        const unitsPerPx = persp
          ? (2 * dist * Math.tan(((camera as PerspectiveCamera).fov * Math.PI) / 360)) / size.height
          : ((camera as unknown as { top: number; bottom: number; zoom: number }).top - (camera as unknown as { bottom: number }).bottom) / (camera as unknown as { zoom: number }).zoom / size.height;
        const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        const dWorld = right.multiplyScalar(d.x * unitsPerPx).add(up.multiplyScalar(-d.y * unitsPerPx));
        const toLocal = new Matrix3().setFromMatrix4(parent.matrixWorld).invert();
        let dLocal = dWorld.applyMatrix3(toLocal);
        if (axisLocal) dLocal = axisLocal.clone().multiplyScalar(dLocal.dot(axisLocal) / axisLocal.lengthSq());
        g.position.add(dLocal);
      } else if (s.tool === 'rotate') {
        const a0 = Math.atan2(s.mouse0.y - s.center.y, s.mouse0.x - s.center.x);
        const a1 = Math.atan2(mouse.current.y - s.center.y, mouse.current.x - s.center.x);
        let angle = a0 - a1;
        const viewDir = camera.getWorldDirection(new Vector3());
        let axisWorld: Vector3;
        if (axisLocal) {
          axisWorld = axisLocal.clone().transformDirection(parent.matrixWorld);
          if (axisWorld.dot(viewDir) > 0) angle = -angle;
        } else axisWorld = viewDir.negate();
        const pq = parent.getWorldQuaternion(new Quaternion());
        const axisParent = axisWorld.applyQuaternion(pq.clone().invert()).normalize();
        g.quaternion.premultiply(new Quaternion().setFromAxisAngle(axisParent, angle));
      } else {
        const r0 = Math.max(4, s.mouse0.distanceTo(s.center));
        const k = Math.max(0.01, mouse.current.distanceTo(s.center) / r0);
        if (!axis) g.scale.multiplyScalar(k);
        else g.scale[axis] *= k;
      }
    };

    const begin = (tool: Tool) => {
      const target = selectedTarget();
      if (!target) return;
      const g = target.obj;
      if (session.current) cancel();
      session.current = {
        target,
        group: g,
        tool,
        start: {
          p: g.position.clone(),
          q: g.quaternion.clone(),
          s: g.scale.clone(),
        },
        mouse0: mouse.current.clone(),
        center: toScreen(g),
      };
      viewRefs.modalActive = true;
      if (viewRefs.controls) viewRefs.controls.enabled = false;
      modalState.tool = tool;
      modalState.axis = null;
      notify();
    };
    const end = () => {
      session.current = null;
      viewRefs.modalActive = false;
      if (viewRefs.controls) viewRefs.controls.enabled = true;
      modalState.tool = null;
      modalState.axis = null;
      notify();
    };
    const confirm = () => {
      const s = session.current;
      if (!s) return;
      s.target.commit();
      viewRefs.quietUntil = performance.now() + 400;
      end();
    };
    const cancel = () => {
      const s = session.current;
      if (!s) return;
      s.group.position.copy(s.start.p);
      s.group.quaternion.copy(s.start.q);
      s.group.scale.copy(s.start.s);
      viewRefs.quietUntil = performance.now() + 400;
      end();
    };

    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      mouse.current.set(e.clientX - r.left, e.clientY - r.top);
      apply();
    };
    const onDown = (e: PointerEvent) => {
      if (!session.current) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.button === 0) confirm();
      else if (e.button === 2) cancel();
    };
    keys.current = {
      begin,
      confirm,
      cancel,
      axis(a) {
        if (!session.current) return;
        modalState.axis = modalState.axis === a ? null : a;
        notify();
        apply();
      },
    };
    const onContext = (e: MouseEvent) => session.current && e.preventDefault();

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerdown', onDown, { capture: true });
    el.addEventListener('contextmenu', onContext);
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerdown', onDown, { capture: true });
      el.removeEventListener('contextmenu', onContext);
    };
  }, [camera, gl, size]);

  return null;
}
