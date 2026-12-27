import {readMechanismCatalog, readForgeMechanism, validateForgeMechanism, type MechanismCatalog} from '../../forge/mechanism-library.ts';
import {defineDataResource} from '../../forge/lib/data-resource.ts';
import {forgeTemplates} from '../logic/template-catalog.ts';
import {templateCopy} from '../../forge/template-library.ts';
import type {MapProject} from '../../forge/map/map-types.ts';

const mechanisms = defineDataResource('data/authoring/mechanisms.json', value => {
    const catalog = readMechanismCatalog(value);
    return catalog.mechanisms.map(row => readForgeMechanism(row, catalog.texts)).sort((a, b) => a.id.localeCompare(b.id, 'en'));
});
/** 官方机关：页面加载阶段读定义，第一次用时对照模板目录校验（两份资源都加载完才查得了）。官方和玩家定义走同一个校验器。 */
let checked = false;
export function mechanismCatalog(): MechanismCatalog {
    const templates = forgeTemplates(),
        rows = mechanisms.get();
    if (!checked) {
        const byId = new Map(templates.map(row => [row.id, row]));
        for (const row of rows) validateForgeMechanism(row, byId);
        checked = true;
    }
    return {mechanisms: rows, templates};
}
/** 机关内部消息名（`mech.<实例号>.<消息>`）给作者看的样子：「机关名 · 消息名」；不是机关的消息原样返回。 */
export function mechanismMessageName(project: Pick<MapProject, 'features'>, text: string): string {
    const [head, token, id] = text.split('.');
    const feature = head === 'mech' ? (project.features ?? []).find(row => row.token === token) : undefined,
        message =
            feature &&
            mechanismCatalog()
                .mechanisms.find(row => row.id === feature.mechanism)
                ?.messages.find(row => row.id === id);
    return feature ? feature.name + ' · ' + (message ? templateCopy(message.label) : id) : text;
}
