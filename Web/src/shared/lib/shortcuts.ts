// The site's keyboard layer. A chord is written the way it is read — "Ctrl+K", "Shift+Delete", "?" —
// and the same spelling drives both the match and the keycaps in the `?` sheet, so a shortcut cannot
// be listed as one thing and bound as another.
//
// "Ctrl" means the platform's command key: on macOS the same chord is Cmd, because a tool that
// demanded the physical Control key there would be the only application on the machine that did.

const MODIFIER_NAMES = ['ctrl', 'shift', 'alt'] as const;
type Modifier = (typeof MODIFIER_NAMES)[number];

function isModifier(part: string): part is Modifier {
    return (MODIFIER_NAMES as readonly string[]).includes(part.toLowerCase());
}

/** The parts of a chord in the order they are written, e.g. `['Ctrl','Shift','K']`. */
export function chordParts(chord: string): string[] {
    return chord
        .split('+')
        .map(part => part.trim())
        .filter(Boolean);
}

/**
 * Does this keydown run that chord?
 *
 * Shift is compared only when the chord asks for it or the key is one whose unshifted and shifted
 * spellings differ in name alone (a letter or a digit). `?` is already the shifted spelling of its
 * key, so writing `Shift+?` would demand the modifier twice.
 */
export function matchesChord(event: KeyboardEvent, chord: string): boolean {
    const parts = chordParts(chord);
    const keys = parts.filter(part => !isModifier(part));
    if (keys.length !== 1) return false;
    const wants = (modifier: Modifier) => parts.some(part => part.toLowerCase() === modifier);
    if ((event.ctrlKey || event.metaKey) !== wants('ctrl')) return false;
    if (event.altKey !== wants('alt')) return false;
    const key = keys[0];
    const named = key.length > 1 || /^[a-z0-9]$/i.test(key);
    if ((wants('shift') || named) && event.shiftKey !== wants('shift')) return false;
    // macOS 上 Option+数字打出的是别的字符（event.key 不是数字），数字键按物理位置认。
    return event.key.toLowerCase() === key.toLowerCase() || (wants('alt') && /^[0-9]$/.test(key) && event.code === 'Digit' + key);
}
