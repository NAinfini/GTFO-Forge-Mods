/** 原版数据块与预制体只有英文的内部名（「Single x1 R8B2」「Hunter Easy Infront」「mining dig site HA 04」）。
 *  这里把内部名拆成词，每个词按当前语言的词表翻成玩家的叫法；显示名只在界面上换，块名和编号不变。
 *  词表在各自的文案文件里（`prefix + 词`）：同一类名字共用同一个前缀，换语言不用改代码。 */
import {hasMessage, t} from '../../shared/i18n/i18n.ts';

interface NativeNameStyle {
    /** 词表的文案键前缀；词按原样、全小写、首字母大写三种写法依次找。 */
    prefix: string;
    /** 拆词的分隔符。 */
    split: RegExp;
    /** 词表里没有意义的内部标记（区编号、版本记号等），直接略去。 */
    drop?: RegExp;
    /** 两个中文词之间不加空格；挨着字母或数字时才隔一个空格。房间名按原词序空格分开。 */
    compact?: boolean;
    /** 不连写时，哪两个相邻的原词（小写）在中文里连读、不留空格。 */
    joins?: (word: string, next: string) => boolean;
}

/** 关卡编号（R8B2、R5A1）：原版里玩家就这样称呼关卡，专用于那一关的变体保留它。 */
const levelCode = /^R\d+(?:[A-E]\d)?$/i;
const latin = /[A-Za-z0-9]/;

function wordLabel(word: string, prefix: string): string | undefined {
    for (const key of [word, word.toLowerCase(), word[0]!.toUpperCase() + word.slice(1).toLowerCase()]) if (hasMessage(prefix + key)) return t(prefix + key);
    return undefined;
}

/** 内部名的显示名；整个名字拆不出任何词时原样返回。 */
export function nativeNameLabel(name: string, style: NativeNameStyle): string {
    const words = name.split(style.split).filter(Boolean);
    // 每个显示词和它来自的原词（小写）；`joins` 按原词判断，换语言不用改。
    const labels: string[] = [],
        sources: string[] = [];
    const push = (label: string, source: string) => {
        labels.push(label);
        sources.push(source.toLowerCase());
    };
    for (let index = 0; index < words.length; index++) {
        const word = words[index]!;
        if (style.drop?.test(word)) continue;
        // 词表也可以收两三个词的短语（小写、空格隔开，如「monochrome red true」），整体换一种语序更顺的叫法；最长的先认。
        const phrase = [3, 2]
            .map(length =>
                words
                    .slice(index, index + length)
                    .join(' ')
                    .toLowerCase()
            )
            .find(run => run.includes(' ') && hasMessage(style.prefix + run));
        if (phrase) {
            push(t(style.prefix + phrase), phrase);
            index += phrase.split(' ').length - 1;
            continue;
        }
        const known = wordLabel(word, style.prefix);
        if (known !== undefined) push(known, word);
        else if (/^x\d+$/i.test(word) && labels.length) labels[labels.length - 1] += '×' + word.slice(1);
        else if (/^v\d+$/i.test(word)) push(t('mapNativeLibrary.nameVersion', {n: word.slice(1)}), word);
        else if (levelCode.test(word)) push(t('mapNativeLibrary.nameLevel', {code: word.toUpperCase()}), word);
        else push(word, word);
    }
    // 不连写时词与词之间留空格；两个中文词连读的，由 `joins` 按原词定，没给时单字的修饰词（无、需、全）跟着后面的词读（「无警报」）。
    const cjk = /^[㐀-鿿]/;
    const joined = (index: number) =>
        cjk.test(labels[index]!) &&
        /[㐀-鿿]$/.test(labels[index - 1]!) &&
        (style.joins ? style.joins(sources[index - 1]!, sources[index]!) : /^[㐀-鿿]$/.test(labels[index - 1]!));
    if (!style.compact) return labels.reduce((text, word, index) => (!text ? word : text + (joined(index) ? '' : ' ') + word), '') || name;
    return labels.reduce((text, word) => (!text ? word : text + (latin.test(text.at(-1)!) || latin.test(word[0]!) ? ' ' : '') + word), '') || name;
}

/** 一组块的显示名，键是块编号；`blocks` 按原版顺序给。翻出来重名的按原版顺序编号（`numbered` 写出第 n 个），每一项都能区分。 */
export function distinctNativeLabels(
    blocks: readonly {persistentID: number; name?: unknown}[],
    label: (name: string) => string,
    numbered: (label: string, n: number) => string
): Map<number, string> {
    const labels = blocks.map(block => label(String(block.name ?? block.persistentID)));
    const total = new Map<string, number>(),
        seen = new Map<string, number>();
    for (const text of labels) total.set(text, (total.get(text) ?? 0) + 1);
    return new Map(
        blocks.map((block, index) => {
            const text = labels[index]!;
            if (total.get(text) === 1) return [block.persistentID, text];
            const n = (seen.get(text) ?? 0) + 1;
            seen.set(text, n);
            return [block.persistentID, numbered(text, n)];
        })
    );
}
