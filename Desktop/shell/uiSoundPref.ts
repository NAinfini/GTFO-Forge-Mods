import type { createShellPrefs } from './shellPrefs';

/** The interface sounds switch, on unless switched off. */
export function createUiSoundPref(prefs: ReturnType<typeof createShellPrefs>) {
  let cached: boolean | null = null;

  function get(): boolean {
    if (cached === null) cached = prefs.read().uiSound !== false;
    return cached;
  }

  function set(enabled: boolean): boolean {
    const next = Boolean(enabled);
    prefs.write({ uiSound: next });
    cached = next;
    return next;
  }

  function forget(): void {
    cached = null;
  }

  return { get, set, forget };
}
