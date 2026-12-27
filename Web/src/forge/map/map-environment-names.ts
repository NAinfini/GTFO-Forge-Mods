/** 原版灯光与雾块的可读名字：块名是设计师的英文内部名（「BlueToPink_1」「Fog_light_green_low_INFECTION_R7_B3」），
 *  按词翻成玩家的叫法，词表在文案的 `mapEnvironment.nameWord.*`。名字只在界面上换，块编号与原版名不变，搜索两种名字都认；
 *  翻出来重名的，按原版顺序加编号。 */
import {t} from '../../shared/i18n/i18n.ts';
import {distinctNativeLabels, nativeNameLabel} from './map-native-names.ts';

// 分隔符之外，驼峰处与词尾字母后接数字处也断词（BlueToPink、low4、5To）；关卡编号（R7B1、R7d2）不被拆开。
const split = /[\s_.\-]+|(?<=[a-z])(?=[A-Z])|(?<=[a-z]{2})(?=\d)|(?<=\d)(?=[A-Za-z][a-z])/;
// 区与关卡内部的单字母编号（b2、z0、l1、fg1），玩家用不上。
const code = '(?!r\\d)(?:[a-z]\\d{0,2}|fg\\d?)';
// 雾名里只有「浓淡 + 颜色」连读（很淡白、淡绿、极淡白），「很」跟着高低读（很低），高低跟着「层」读（低层）；其余词之间留空格，免得挤成一串。
const shades = new Set(['very', 'light', 'lightest', 'medium', 'heavy']),
    colors = new Set(['white', 'green', 'blue', 'cyan', 'red', 'yellow', 'orange', 'pink', 'purple', 'grey', 'brown', 'black']);
const fogJoins = (word: string, next: string) =>
    (shades.has(word) && (shades.has(next) || colors.has(next))) ||
    (word === 'very' && /^(low|high|higher|lowest)$/.test(next)) ||
    (/^(low|high)$/.test(word) && next === 'layer');
const styles = {
    /** 灯名是「色 转 色」：连写读起来最顺。 */
    light: {prefix: 'mapEnvironment.nameWord.', split, drop: new RegExp(`^${code}$`, 'i'), compact: true},
    /** 雾名词多，保留词间空格；每个名字都带 Fog，不译。 */
    fog: {prefix: 'mapEnvironment.nameWord.', split, drop: new RegExp(`^(?:${code}|fog)$`, 'i'), joins: fogJoins}
};

/** 每个块的显示名，键是块编号；`blocks` 按原版顺序给。 */
export function nativeEnvironmentLabels(blocks: readonly {persistentID: number; name?: unknown}[], kind: keyof typeof styles): Map<number, string> {
    return distinctNativeLabels(
        blocks,
        name => nativeNameLabel(name, styles[kind]),
        (name, n) => t('mapEnvironment.nameDuplicate', {name, n})
    );
}
