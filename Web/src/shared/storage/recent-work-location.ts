import {mapLocation, mapLocationUrl} from '../../forge/page-routes.ts';
import {isRecord} from '../../forge/json.ts';

// Transient navigation state only. Documents and saved editor state stay in their existing stores.
// 地图另记每份 Rundown 上次编辑的那一关（只记两个 id），存在这台浏览器里：重开程序后「继续」仍直接进那一关。
const levelsKey = 'forge.map.lastLevel';
function lastLevels(): Record<string, unknown> {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(levelsKey) ?? '{}');
        return isRecord(value) ? value : {};
    } catch {
        return {};
    }
}
function rememberLevel(rundown: string, level: string) {
    const {[rundown]: _previous, ...others} = lastLevels();
    try {
        localStorage.setItem(levelsKey, JSON.stringify({...others, [rundown]: level}));
    } catch {
        /* 存不下：下次从作品概况进 */
    }
}
/** 一份 Rundown 上次编辑的那一关。 */
export function lastLevel(id: string): string | undefined {
    const level = lastLevels()[id];
    return typeof level === 'string' ? level : undefined;
}
/** 「继续」一份 Rundown 打开的地址：上次编辑的那一关，没有时是概况。 */
export function continueRundownLocation(id: string): string {
    const level = lastLevel(id);
    return level ? mapLocationUrl('editor', id, level) : mapLocationUrl('rundown', id);
}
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
    if (route[0] === 'rundown') {
        const {expeditionId} = mapLocation(url.search);
        if (expeditionId) rememberLevel(id, expeditionId);
        return;
    }
    locations.set(route[0] + ':' + id, url.pathname + url.search + url.hash);
}
export function recentWorkLocation(kind: string, key: string, href: string) {
    return locations.get(kind === 'model' ? 'model:' + key : key) ?? href;
}
