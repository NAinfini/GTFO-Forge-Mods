import {defineDataResource} from '../../forge/lib/data-resource.ts';
import {getLanguage, localized, t} from '../../shared/i18n/i18n.ts';

const numberFormatter = new Intl.NumberFormat('en-US', {maximumFractionDigits: 2, useGrouping: false});

/** 并列的几项：中文用顿号，英文用逗号。 */
export const nameList = (items: readonly string[]) => items.join(t('glance.listSeparator'));
/** 布局里的敌人种类是站内中文名：按当前语言换成官方名字，认不出的原样显示。 */
export const enemyName = (name: string) => {
    const entry = enemyNames.get().get(name);
    return entry ? localized(entry) : name;
};

export function formatNumber(value: number): string {
    return numberFormatter.format(value);
}

export const textWidth = (text: string, size: number) => Array.from(text).reduce((width, char) => width + (char.codePointAt(0)! > 255 ? 1 : 0.62) * size, 0);

const roman = (word: string) =>
    [...word].reduce((sum, letter, index, letters) => {
        const value = {I: 1, V: 5, X: 10}[letter as 'I' | 'V' | 'X'],
            next = {I: 1, V: 5, X: 10}[letters[index + 1] as 'I' | 'V' | 'X'] ?? 0;
        return sum + (value < next ? -value : value);
    }, 0);
/** 门上警报名里的等级，取自游戏显示的名字，罗马数字写成阿拉伯数字：「Class IV Cluster Alarm」→「4」，
 *  「Class S I Alarm」→「S1」。名字本身显示为错误占位的门（游戏里就是「://ERROR!」）记为「!」。 */
export function alarmTag(name: string): string {
    if (name.includes('ERROR')) return '!';
    const tokens = /(?:Class|Scan)\s+(.*?)\s*Alarm|Alarm Class\s+(.*)$/.exec(name.trim());
    const words = (tokens?.[1] ?? tokens?.[2] ?? '').split(/\s+/).filter(word => /^(?:[IVX]+|[SMT])$/.test(word));
    return words.map(word => (/^[IVX]+$/.test(word) ? String(roman(word)) : word)).join('');
}

const enemyNames = defineDataResource('data/catalogs/map-enemy-names.json', value => {
    const names = value as {families: Record<string, {zh: string; en: string}>};
    return new Map(
        Object.values(names.families).flatMap(
            name =>
                [
                    [name.zh, name],
                    [name.en, name]
                ] as const
        )
    );
});
