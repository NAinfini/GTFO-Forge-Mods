import {readShippedTemplate, templateCopy, type ForgeTemplate} from '../../forge/template-library.ts';
import {readTemplateCatalog} from '../../forge/template-text.ts';
import {defineDataResource} from '../../forge/lib/data-resource.ts';
import type {BehaviorInputDefinition} from '../../forge/graph-document.ts';
import {getLanguage} from '../../shared/i18n/i18n.ts';

/** 官方模板在页面加载阶段校验后读取；每一份仍经过同一个模板读取器，文字从随目录发布的各语言文案读入。 */
const templates = defineDataResource('data/authoring/templates.json', value => {
    const catalog = readTemplateCatalog(value);
    return catalog.templates.map(row => readShippedTemplate(row, catalog.texts)).sort((a, b) => a.id.localeCompare(b.id, 'en'));
});

export const forgeTemplates = (): readonly ForgeTemplate[] => templates.get();
/** 作者能选的模板：机关的部件（`part`）只由机关放下，不进选择列表。按 id 查模板仍读 `forgeTemplates`。 */
export const pickableTemplates = (): readonly ForgeTemplate[] => templates.get().filter(row => !row.part);
/** 行为一个「要填的空」显示的名字：作者起的照原样；来自模板的读那份模板里同 id 参数的名字，跟着读者的界面语言。 */
export function behaviorInputLabel(input: BehaviorInputDefinition, language = getLanguage()): string {
    if (input.label !== undefined) return input.label;
    const parameter = templates
        .get()
        .find(row => row.id === input.template)
        ?.parameters.find(row => row.id === input.id);
    return parameter ? templateCopy(parameter.label, language) : input.id;
}
