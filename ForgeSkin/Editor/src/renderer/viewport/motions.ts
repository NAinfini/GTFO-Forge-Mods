// Attachment motions and colour changes (Motion, PLAN §4.16) in the 3D view. The plugin's own table plays them in the backend
// (motion.sample) and the view only plays its frames back: the idle loop on its own clock, and a previewed trigger
// (previewEvents.motion) from the moment of that clock it was asked at, then the idle loop again.
import { detail } from '../errors';
import { t } from '../i18n';
import { call, type Methods, type Motion } from '../protocol';
import { useStore } from '../store';
import { previewEvents, track } from './refs';

type Table = Methods['motion.sample'][1]['tables'][number];
const FPS = 60;

/** The moment of the idle loop `t` seconds after the start shows (Backend MotionPreview.Idle). */
const idle = (t: number, warm: number, period: number) => (t <= warm + period ? t : period > 0 ? warm + ((t - warm) % period) : warm);

export class MotionFrames {
  readonly key: string;
  private readonly motions: Motion[];
  private readonly born = performance.now();
  private loop: Table[] | null = null;
  private shot: { at: number; tables: Table[] } | null = null;
  private asked: number;
  private disposed = false;

  constructor(key: string, motions: Motion[]) {
    this.key = key;
    this.motions = motions;
    this.asked = previewEvents.motion.at;
    // Rows the table cannot play (bad-motion) show nothing until they can; the log names why (the pack refuses them too).
    void track(call('motion.sample', { motions })).then(
      (r) => void (this.loop = r.tables),
      (e) => {
        this.loop = [];
        useStore.getState().log(t('motion.skipped', { v0: detail(e) }));
      },
    );
  }

  dispose() {
    this.disposed = true;
  }

  /** Each table's frame now (Methods['motion.sample'] frame), with what it changes; empty until the backend answered. */
  frames(now = performance.now()): { of: Table['of']; target: string; frame: number[] }[] {
    if (!this.loop) return [];
    const ask = previewEvents.motion;
    if (ask.at !== this.asked) {
      this.asked = ask.at;
      const from = (now - this.born) / 1000;
      void call('motion.sample', { motions: this.motions, from, preview: { trigger: ask.trigger, hold: ask.hold } }).then(
        (r) => void (!this.disposed && (this.shot = { at: performance.now(), tables: r.tables })),
        () => undefined,
      );
    }
    if (this.shot) {
      const i = Math.floor(((now - this.shot.at) / 1000) * FPS);
      if (i < (this.shot.tables[0]?.frames.length ?? 0)) return this.shot.tables.map((t) => ({ of: t.of, target: t.target, frame: t.frames[i] }));
      this.shot = null;
    }
    const t = (now - this.born) / 1000;
    return this.loop.map((x) => ({ of: x.of, target: x.target, frame: x.frames[Math.min(x.frames.length - 1, Math.floor(idle(t, x.warm, x.period) * FPS))] }));
  }
}
