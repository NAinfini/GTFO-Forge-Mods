import {officialZhName} from './native-official-name.ts';
import gearTypeText from './native-gear-type-text.generated.json' with {type: 'json'};
import type {WorkshopTemplate} from './workshop-data.ts';

export interface GearTypeName {
    en: string;
    zh: string;
}

/** 一件装备在游戏里的类型名（连发步枪、大锤、生物追踪器），不是型号名。取游戏自己的公开名：原型或类别里先用是文本编号的那个
 *  （枪看原型，近战看类别），都不是编号时用类别、原型里写的英文。中文取中文名表：游戏文本表的中文，游戏没有中文的（结沫发射器、
 *  绊雷部署器）是 catalog/authoring/item-player-names.json 里定的名字。自制装备的原型和类别抄自它的模板，类型名就是模板的。 */
export function gearTypeName(template: Pick<WorkshopTemplate, 'archetype' | 'category'>): GearTypeName | undefined {
    const names = [template.archetype?.PublicName, template.category.PublicName];
    const id = names.find(name => typeof name === 'number' && name > 0);
    const en = id !== undefined ? (gearTypeText as Record<string, string>)[String(id)] : names.find(name => typeof name === 'string' && name.trim());
    return typeof en === 'string' ? {en, zh: officialZhName(en) ?? en} : undefined;
}
