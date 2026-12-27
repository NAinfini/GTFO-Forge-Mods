/** 游戏文字里的颜色：只用原版 TextMeshPro 的 `<color=…>…</color>`（原版文字块里用的就是这一种，名字或 #十六进制）。
 *  着色按行拆开：中文一行、英文一行各自带自己的标签，互不牵连。 */

/** 原版文字里常见的几种颜色：名字写进标签，游戏按名字认；青色原版用的是十六进制。 */
export const gameTextColors = [
    {name: 'orange', css: '#ffa500'},
    {name: 'red', css: '#ff0000'},
    {name: 'yellow', css: '#ffff00'},
    {name: 'green', css: '#008000'},
    {name: '#3299a8', css: '#3299a8'}
] as const;

const colorToken = /^(?:#[0-9a-f]{3,8}|black|blue|green|orange|purple|red|white|yellow)$/i;
const namedCss: Record<string, string> = {
    black: '#000000',
    blue: '#0000ff',
    green: '#008000',
    orange: '#ffa500',
    purple: '#800080',
    red: '#ff0000',
    white: '#ffffff',
    yellow: '#ffff00'
};
const colorTag = /<\/?color(?:=[^>]*)?>/gi;

const isGameColor = (value: string) => colorToken.test(value);
export const hasGameColor = (text: string) => /<color=/i.test(text);

interface TextSelection {
    text: string;
    start: number;
    end: number;
}

/** 选区不切开标签：起点落在 `<…>` 中间就退到 `<`，终点落在中间就进到 `>`。 */
function snapToTags(text: string, start: number, end: number): [number, number] {
    const inside = (at: number) => {
        const open = text.lastIndexOf('<', at - 1);
        return open >= 0 && !text.slice(open, at).includes('>') ? open : -1;
    };
    const opening = inside(start),
        closing = inside(end);
    return [opening >= 0 ? opening : start, closing >= 0 && text.indexOf('>', end) >= 0 ? text.indexOf('>', end) + 1 : end];
}

/** 给 [start,end) 着色：先去掉选区里已有的颜色标签，再按行包上新标签；`color` 为 null 只清除。
 *  选区为空、颜色不是 TextMeshPro 认得的写法，都原样返回。 */
export function applyGameColor(text: string, start: number, end: number, color: string | null): TextSelection {
    if (end < start) [start, end] = [end, start];
    if (start === end || (color !== null && !isGameColor(color))) return {text, start, end};
    [start, end] = snapToTags(text, start, end);
    const body = text.slice(start, end).replace(colorTag, '');
    const wrapped =
        color === null
            ? body
            : body
                  .split('\n')
                  .map(line => {
                      const lead = /^\s*/.exec(line)![0],
                          tail = /\s*$/.exec(line.slice(lead.length))![0],
                          core = line.slice(lead.length, line.length - tail.length);
                      return core ? `${lead}<color=${color}>${core}</color>${tail}` : line;
                  })
                  .join('\n');
    return {text: text.slice(0, start) + wrapped + text.slice(end), start, end: start + wrapped.length};
}

interface GameTextSpan {
    text: string;
    color?: string;
}

/** 预览用：`<color>` 按颜色画出来，其余标签去掉（预览不画字号）。不认识的颜色写法按无色处理。 */
export function gameTextSpans(text: string): GameTextSpan[] {
    const spans: GameTextSpan[] = [],
        colors: (string | undefined)[] = [];
    for (const token of text.split(/(<\/?[a-z]+(?:=[^>]*)?>)/i)) {
        const open = /^<color="?([#\w]+)"?>$/i.exec(token);
        if (open) {
            colors.push(isGameColor(open[1]) ? (namedCss[open[1].toLowerCase()] ?? open[1]) : undefined);
            continue;
        }
        if (/^<\/color>$/i.test(token)) {
            colors.pop();
            continue;
        }
        if (!token || /^<\/?[a-z]+(=[^>]*)?>$/i.test(token)) continue;
        spans.push({text: token, color: colors.at(-1)});
    }
    return spans;
}
