// Set the saved theme before styles paint; the 3D inspection stage stays neutral.
// This script is inlined before the application loads and must have no imports.
(() => {
    // The local map workshop keeps these settings in its own file (setting-storage.ts is the same choice for the application).
    const storage = () => (globalThis as {forgeHost?: {settings: Pick<Storage, 'getItem' | 'setItem'>}}).forgeHost?.settings ?? localStorage;
    try {
        const saved: unknown = JSON.parse(storage().getItem('gtfo-forge-preferences') || 'null'),
            scale = saved && typeof saved === 'object' && 'textScale' in saved ? saved.textScale : undefined;
        document.documentElement.style.setProperty('--ui-text-scale', String(scale === 1 || scale === 1.125 || scale === 1.25 ? scale : 1));
    } catch {
        /* 浏览器存储不可用：用默认字号 */
    }
    const key = 'infini-gtfo-theme',
        choices: ReadonlySet<string> = new Set(['dark', 'light', 'system']),
        system = matchMedia('(prefers-color-scheme: dark)');
    type ThemePreference = 'dark' | 'light' | 'system';
    const isThemePreference = (value: unknown): value is ThemePreference => typeof value === 'string' && choices.has(value);
    let preference: ThemePreference = 'dark';
    function read() {
        try {
            return storage().getItem(key);
        } catch {
            return null;
        }
    }
    function apply(value: unknown) {
        preference = isThemePreference(value) ? value : 'dark';
        document.documentElement.dataset.themePreference = preference;
        document.documentElement.dataset.theme = preference === 'system' ? (system.matches ? 'dark' : 'light') : preference;
        window.dispatchEvent(new Event('forge-theme-changed'));
    }
    apply(read());
    document.addEventListener('DOMContentLoaded', () => apply(preference), {once: true});
    window.addEventListener('forge-theme-request', event => {
        const value = event instanceof CustomEvent ? event.detail : undefined;
        if (!isThemePreference(value)) return;
        try {
            storage().setItem(key, value);
        } catch {
            /* 浏览器存储不可用：偏好只对本次访问有效 */
        }
        apply(value);
    });
    system.addEventListener('change', () => {
        if (preference === 'system') apply(preference);
    });
    window.addEventListener('pageshow', () => apply(read()));
    window.addEventListener('storage', event => {
        if (event.key === key || event.key === null) apply(read());
    });
})();
