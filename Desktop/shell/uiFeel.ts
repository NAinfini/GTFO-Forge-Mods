// Shared tactile UI sound playback and global control delegation for desktop apps.
import tuning from './ui-sound-tuning.json';

export type UiSound = 'hover' | 'focus' | 'press' | 'release' | 'back' | 'toggle' | 'key' | 'scrub' | 'refused';

export interface UiSoundBridge {
  uiSound: () => Promise<boolean>;
  uiSoundSync?: () => boolean;
  setUiSound: (enabled: boolean) => Promise<boolean>;
  onUiSoundChanged: (cb: (enabled: boolean) => void) => () => void;
}

type ToneSpec = { freq: number; endFreq: number; ms: number; gain: number; type: OscillatorType; delay?: number };

const SOUND_TUNING = tuning as { throttleMs: Partial<Record<UiSound, number>>; tones: Record<UiSound, ToneSpec[]> };

let uiSoundEnabled = true;
let ctx: AudioContext | null = null;
const lastAt = new Map<UiSound, number>();

export function isUiSoundEnabled(): boolean {
  return uiSoundEnabled;
}

export function setUiSoundEnabled(enabled: boolean): void {
  uiSoundEnabled = Boolean(enabled);
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx.state === 'running' ? ctx : null;
}

function tone(c: AudioContext, s: ToneSpec) {
  const now = c.currentTime + (s.delay ?? 0);
  const osc = c.createOscillator();
  const amp = c.createGain();
  osc.type = s.type;
  osc.frequency.setValueAtTime(s.freq, now);
  if (s.endFreq !== s.freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, s.endFreq), now + s.ms / 1000);
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(s.gain, now + 0.003);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + s.ms / 1000);
  osc.connect(amp).connect(c.destination);
  osc.start(now);
  osc.stop(now + s.ms / 1000 + 0.005);
}

export function uiSound(kind: UiSound) {
  if (!uiSoundEnabled) return;
  const now = performance.now();
  const gap = SOUND_TUNING.throttleMs[kind] ?? 0;
  if (gap && now - (lastAt.get(kind) ?? -Infinity) < gap) return;
  lastAt.set(kind, now);
  const c = audio();
  if (!c) return;
  for (const s of SOUND_TUNING.tones[kind]) tone(c, s);
}

export function feelProps(pressSound: UiSound = 'press', releaseSound: UiSound = 'release') {
  return {
    onPointerEnter: () => uiSound('hover'),
    onPointerDown: () => uiSound(pressSound),
    onPointerUp: () => uiSound(releaseSound),
  };
}

const INTERACTIVE =
  'button, select, input[type="checkbox"], input[type="radio"], input[type="range"], [role="button"], [role="option"], [role="menuitem"], [role="tab"], [role="slider"], [role="checkbox"], [role="switch"], .mantine-SegmentedControl-label, .mantine-Switch-root, .mantine-Checkbox-root, .mantine-Chip-label, .mantine-NavLink-root, .mantine-Slider-root, .mantine-RangeSlider-root';
const TOGGLE_LIKE =
  'input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="switch"], [role="tab"], .mantine-SegmentedControl-label, .mantine-Switch-root, .mantine-Checkbox-root, .mantine-Chip-label';
const SLIDER_LIKE = 'input[type="range"], [role="slider"], .mantine-Slider-root, .mantine-RangeSlider-root';

const isDisabled = (el: HTMLElement) =>
  el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('data-disabled') || !!el.closest('[disabled], [aria-disabled="true"], [data-disabled]');

const findControl = (target: EventTarget | null): HTMLElement | null => (target instanceof Element ? (target.closest(INTERACTIVE) as HTMLElement | null) : null);

let installed = false;
let unbindBridge: (() => void) | null = null;

/** Installs global UI sound delegation and syncs the mute switch with `bridge` when provided. */
export function installUiFeel(bridge?: UiSoundBridge) {
  if (bridge) {
    unbindBridge?.();
    if (bridge.uiSoundSync) setUiSoundEnabled(bridge.uiSoundSync());
    else void bridge.uiSound().then(setUiSoundEnabled);
    unbindBridge = bridge.onUiSoundChanged(setUiSoundEnabled);
  }
  if (installed || typeof document === 'undefined') return;
  installed = true;
  let hovered: HTMLElement | null = null;
  let pressed: HTMLElement | null = null;

  document.addEventListener(
    'pointerover',
    (e) => {
      const el = findControl(e.target);
      if (el === hovered) return;
      hovered = el;
      if (el && !isDisabled(el)) uiSound('hover');
    },
    true,
  );

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return;
      const el = findControl(e.target);
      if (!el) return;
      if (isDisabled(el)) return uiSound('refused');
      pressed = el;
      if (el.matches(TOGGLE_LIKE)) uiSound('toggle');
      else if (el.matches(SLIDER_LIKE)) uiSound('scrub');
      else uiSound('press');
    },
    true,
  );

  document.addEventListener(
    'pointerup',
    () => {
      if (!pressed) return;
      const el = pressed;
      pressed = null;
      if (!el.matches(TOGGLE_LIKE)) uiSound('release');
    },
    true,
  );

  document.addEventListener(
    'input',
    (e) => {
      const el = e.target instanceof Element ? (e.target as HTMLElement) : null;
      if (el?.matches('input[type="range"]') && !isDisabled(el)) uiSound('scrub');
    },
    true,
  );

  document.addEventListener(
    'focusin',
    (e) => {
      const el = findControl(e.target);
      if (el && !isDisabled(el) && el.matches(':focus-visible')) uiSound('focus');
    },
    true,
  );

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') uiSound('back');
    },
    true,
  );
}
