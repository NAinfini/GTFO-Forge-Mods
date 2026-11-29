// The skin's colour changes (SkinDocument.motions, PLAN §4.16) in the 3D view, from the backend's frames of the plugin's table
// (motions.ts). What the plugin changes the view changes: a game material's glow, an attachment's glow, and the emissive slots of a
// player colour; the plugin has no per-frame path for the other slots, so neither does the view. A colour is the glow without the
// motion (sRGB) x keep + add.
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Color, SRGBColorSpace, type MeshStandardMaterial } from 'three';
import { useStore } from '../store';
import { MotionFrames } from './motions';
import { viewRefs } from './refs';

/** Attachment id -> this frame's colour frame while a colour table on it shows; its node applies it after its own flashes. */
export const attachmentColours = new Map<string, number[]>();

const own = new Color();
const srgb = { r: 0, g: 0, b: 0 };

/** `m`'s glow as base (its colour x intensity) x keep + add, per frame `f` (keep f[10], add f[11..13]). */
export function glowFrame(m: MeshStandardMaterial, color: Color, intensity: number, f: number[]) {
  own.copy(color).multiplyScalar(intensity).getRGB(srgb, SRGBColorSpace);
  m.emissive.setRGB(srgb.r * f[10] + f[11], srgb.g * f[10] + f[12], srgb.b * f[10] + f[13], SRGBColorSpace);
  m.emissiveIntensity = 1;
}

export function ColourMotions() {
  const doc = useStore((s) => s.doc);
  const frames = useRef<MotionFrames | null>(null);
  // Game materials this view changes now, with the glow each had before.
  const held = useRef(new Map<MeshStandardMaterial, { color: Color; k: number }>());
  useEffect(() => () => frames.current?.dispose(), []);
  // An edit paints the materials again: what they show then is their own glow.
  useEffect(() => held.current.clear(), [doc]);
  useFrame(() => {
    const rows = (doc.motions ?? []).filter((m) => !!m);
    const key = rows.length ? JSON.stringify(rows) : '';
    if (frames.current?.key !== key) {
      frames.current?.dispose();
      frames.current = key ? new MotionFrames(key, rows) : null;
    }
    attachmentColours.clear();
    const shown = new Set<MeshStandardMaterial>();
    for (const { of, target, frame } of frames.current?.frames() ?? []) {
      if (!(frame[10] < 1)) continue; // no row shows
      if (of === 'attachment') {
        attachmentColours.set(target, frame);
        continue;
      }
      const names = of === 'emissive' ? [target] : (doc.playerColors?.find((c) => c?.id === target)?.slots ?? []).flatMap((s) => (s?.kind === 'emissive' && s.target ? [s.target] : []));
      for (const name of names) {
        const m = viewRefs.materials?.get(name);
        if (!m) continue;
        let base = held.current.get(m);
        if (!base) held.current.set(m, (base = { color: m.emissive.clone(), k: m.emissiveIntensity }));
        glowFrame(m, base.color, base.k, frame);
        shown.add(m);
      }
    }
    for (const [m, base] of held.current)
      if (!shown.has(m)) {
        m.emissive.copy(base.color);
        m.emissiveIntensity = base.k;
        held.current.delete(m);
      }
  });
  return null;
}
