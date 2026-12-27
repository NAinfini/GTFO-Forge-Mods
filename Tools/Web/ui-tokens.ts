/** The --ui-* tokens `rules` reads (and the tokens those read), copied out of ui.css's dark root and light theme blocks. Pages that
 *  cannot load the site's bundle (the status pages, the local map workshop's settings window) inline only these, so they never carry a
 *  second set of values. */
export function extractUiTokens(uiCss: string, rules: string): string {
    const css = uiCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const block = (selector: string) => {
        const start = css.indexOf(selector + ' {');
        if (start < 0) throw new Error('ui.css has no ' + selector + ' block');
        const open = css.indexOf('{', start),
            close = css.indexOf('}', open);
        return new Map([...css.slice(open + 1, close).matchAll(/(--ui-[\w-]+)\s*:\s*([^;]+);/g)].map(match => [match[1]!, match[2]!.trim()]));
    };
    const dark = block(':root'),
        light = block(':root[data-theme="light"]'),
        used = new Set<string>();
    const visit = (text: string) => {
        for (const [, name] of text.matchAll(/var\((--ui-[\w-]+)/g)) {
            if (used.has(name!)) continue;
            if (!dark.has(name!)) throw new Error('The rules read ' + name + ', which ui.css does not define');
            used.add(name!);
            visit(dark.get(name!)!);
            visit(light.get(name!) ?? '');
        }
    };
    visit(rules);
    const pick = (tokens: Map<string, string>) =>
        [...used]
            .filter(name => tokens.has(name))
            .map(name => name + ':' + tokens.get(name))
            .join(';');
    return ':root{' + pick(dark) + '}:root[data-theme="light"]{' + pick(light) + '}';
}
