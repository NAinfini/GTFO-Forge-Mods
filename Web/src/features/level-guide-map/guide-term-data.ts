import {defineDataResource} from '../../forge/lib/data-resource.ts';
import {localText, type LocalText} from '../../shared/i18n/local-text.ts';

type Text = LocalText;
export type GuideTerm = {
    id: string;
    category: 'scan' | 'device' | 'command' | 'item' | 'tool' | 'enemy';
    name: Text;
    aliases: Text[];
    what: Text;
    operate: Text;
    enemy?: string;
};
/** catalog/level-guides/guide-terms.json：攻略已核对的扫描、隔离门、任务与终端语义；不把某关的轮数或验证码写成通用规则。
 *  每个词的名字也是它的第一个别名；敌人词条由官方怪名表生成，说明按家族取外观描述。 */
type GuideTermData = {
    terms: Omit<GuideTerm, 'enemy'>[];
    enemy: {what: Text; operate: Text; appearances: Record<string, Text>};
};
const termData = defineDataResource('data/level-guides/reference/guide-terms.json', value => value as GuideTermData);
const enemyNames = defineDataResource('data/catalogs/map-enemy-names.json', value => value as {families: Record<string, Record<string, string>>});

/** 最长名称优先；每步的每个词只链接首次出现，避免「隔离门钥匙」拆成「隔离门」和「钥匙」。 */
export function termParts(value: string, language: string, seen = new Set<string>()): {text: string; term?: GuideTerm}[] {
    const candidates = termCandidates(language);
    const parts: {text: string; term?: GuideTerm}[] = [];
    let cursor = 0,
        plain = 0;
    while (cursor < value.length) {
        const found = candidates.find(
            ({alias}) =>
                value.slice(cursor, cursor + alias.length).toLowerCase() === alias.toLowerCase() &&
                (!/^[a-z]/i.test(alias) || (!/[a-z]/i.test(value[cursor - 1] ?? '') && !/[a-z]/i.test(value[cursor + alias.length] ?? '')))
        );
        if (!found) {
            cursor++;
            continue;
        }
        if (cursor > plain) parts.push({text: value.slice(plain, cursor)});
        parts.push({text: value.slice(cursor, cursor + found.alias.length), ...(!seen.has(found.term.id) ? {term: found.term} : {})});
        seen.add(found.term.id);
        cursor += found.alias.length;
        plain = cursor;
    }
    if (plain < value.length) parts.push({text: value.slice(plain)});
    return parts;
}

function guideTerms(): GuideTerm[] {
    const {terms, enemy} = termData.get();
    return [
        ...terms,
        ...Object.entries(enemyNames.get().families).map(([id, name]): GuideTerm => {
            const family = id.replace(/^(?:big-|mega-|immortal-|nightmare-|shadow-|charger-|zoomer-)/, '');
            return {
                id: 'enemy-' + id,
                category: 'enemy',
                name: {data: name},
                aliases: [],
                what: enemy.appearances[id] ?? enemy.appearances[family] ?? enemy.what,
                operate: enemy.operate,
                enemy: id
            };
        })
    ].map(term => ({...term, aliases: [term.name, ...term.aliases]}));
}

/** Longest alias first, in one language; built once per language from the loaded locale copy. */
const candidatesByLanguage = new Map<string, {term: GuideTerm; alias: string}[]>();
function termCandidates(language: string) {
    let rows = candidatesByLanguage.get(language);
    if (!rows) {
        rows = guideTerms()
            .flatMap(term => term.aliases.map(alias => ({term, alias: localText(alias, language)})))
            .sort((a, b) => b.alias.length - a.alias.length);
        candidatesByLanguage.set(language, rows);
    }
    return rows;
}
