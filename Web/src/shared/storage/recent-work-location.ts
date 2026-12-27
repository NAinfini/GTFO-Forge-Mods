// Transient navigation state only. Documents and saved editor state stay in their existing stores.
const locations = new Map<string, string>();
export function rememberWorkLocation(href: string) {
    const url = new URL(href, 'https://forge.local');
    const routes: Record<string, [string, string]> = {
        '/map': ['rundown', 'rundown'],
        '/room-editor': ['room', 'document'],
        '/enemy-editor': ['enemy', 'project'],
        '/workshop': ['weapon', 'project'],
        '/logic': ['behavior', 'document'],
        '/model-workshop': ['model', 'model'],
        '/audio': ['audio', 'local']
    };
    const route = routes[url.pathname];
    if (!route) return;
    let id = url.searchParams.get(route[1]);
    if (!id) return;
    // Some editors accept a composite local-document key as well as its id.
    try {
        const key: unknown = JSON.parse(id);
        if (Array.isArray(key) && key.length === 2 && key[0] === null && typeof key[1] === 'string') id = key[1];
    } catch {
        /* 不是复合键：直接用原 id */
    }
    locations.set(route[0] + ':' + id, url.pathname + url.search + url.hash);
}
export function recentWorkLocation(kind: string, key: string, href: string) {
    return locations.get(kind === 'model' ? 'model:' + key : key) ?? href;
}
