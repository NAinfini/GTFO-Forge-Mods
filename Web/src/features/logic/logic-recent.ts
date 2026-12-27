/** The capabilities this browser placed most recently, across every behaviour. A per-viewer
 *  convenience for the library's first group: when storage is blocked the group is simply empty. */
const recentCapabilityKey = 'gtfo-forge-logic-recent-capabilities';
const limit = 8;
function read(): readonly string[] {
    try {
        const value = JSON.parse(globalThis.localStorage?.getItem(recentCapabilityKey) || '[]');
        return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string').slice(0, limit) : [];
    } catch {
        return [];
    }
}
let current = read();
export function recordRecentCapability(id: string) {
    current = [id, ...current.filter(row => row !== id)].slice(0, limit);
    try {
        localStorage.setItem(recentCapabilityKey, JSON.stringify(current));
    } catch {
        /* 浏览器存储不可用：最近使用只对本次访问有效 */
    }
}
if (typeof window !== 'undefined')
    window.addEventListener('storage', event => {
        if (event.key === recentCapabilityKey || event.key === null) current = read();
    });
