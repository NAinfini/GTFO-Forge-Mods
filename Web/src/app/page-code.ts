import {isMapEditorAddress} from '../forge/lib/data-resource-paths.ts';

/** Lazy modules a page address opens at once, besides its route chunk: the map editor's screens when the address names a
 *  Rundown. The build indexes their chunks (vite.config.ts); listing one that no chunk starts from fails the build. */
export const pageCodeModules = ['features/map/map-editor-screens.tsx', 'features/map/state/map-editor-dependencies.ts'] as const;
const modulesForPage = (pathname: string, search: string): readonly string[] => (pathname === '/map' && isMapEditorAddress(search) ? pageCodeModules : []);

interface PageCodeTable {
    files: string[];
    routes: Record<string, number[]>;
    modules: Record<string, number[]>;
}
let table: PageCodeTable | null | undefined;
const announced = new Set<string>();

/** The root route waits for a page's data and copy before the router fetches the page's code, so the code is announced
 *  first: modulepreload downloads and compiles without evaluating, and page modules read their data when they evaluate.
 *  The production shell carries the route-to-chunk table (vite.config.ts); the dev server has none and loads on demand. */
export function preloadPageCode(routeId: string | undefined, pathname: string, search: string): void {
    if (table === undefined) {
        const node = document.getElementById('forge-page-code');
        table = node?.textContent ? (JSON.parse(node.textContent) as PageCodeTable) : null;
    }
    if (!table) return;
    const indexes = [...((routeId && table.routes[routeId]) || []), ...modulesForPage(pathname, search).flatMap(id => table!.modules[id] ?? [])];
    for (const index of indexes) {
        const href = '/app/' + table.files[index];
        if (announced.has(href)) continue;
        announced.add(href);
        const link = document.createElement('link');
        link.rel = 'modulepreload';
        link.href = href;
        document.head.append(link);
    }
}
