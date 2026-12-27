import {t} from '../../shared/i18n/i18n.ts';
import type Resources from '../../../locales/resources';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';

/** 复合模块的界面文案放在语言词典的 `behaviorModule.*` 里，和别的界面文案同一条路径。 */
type BehaviorModuleTextKey = keyof Resources['behaviorModule'] & string;
export function behaviorModuleText(key: BehaviorModuleTextKey, params: Record<string, unknown> = {}): string {
    return t('behaviorModule.' + key, params);
}
/** 没起名字的模块跟着文档名走；连文档名都是空的就用词典里的占位名。 */
export function behaviorModuleDefaultName(document: {id: string}): string {
    return behaviorDisplayName({name: '', nameSource: {kind: 'module', documentId: document.id}});
}
