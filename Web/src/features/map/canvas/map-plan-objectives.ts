import {t as englishErrorText} from '../../../shared/i18n/i18n.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {nativeObject, nativeString} from '../../../forge/map/map-native-values.ts';
import {objectiveReference, type ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import {objectiveType, type ChainedObjectiveType, type ObjectiveZoneRole} from '../../../forge/map/map-objective-zones.ts';
import {gatherNumberFields, parameterObjectiveForms} from '../map-native-objective-model.ts';

/**
 * 图标上就地改的只有目标类型和数量类字段；其余（物品、事件、雾步骤…）仍在目标编辑器里改。
 * 字段表复用目标编辑器的同一份（`gatherNumberFields`、`parameterObjectiveForms`），不另起一套。
 * 位置投影与目标类型判定在 `forge/map/map-objective-zones.ts`，页面只读它。
 */

export const objectiveZoneRoleLabelKey = (role: ObjectiveZoneRole): string => 'mapOutline.objectiveZoneRole.' + role;
interface ObjectiveCountField {
    native: string;
    labelKey: string;
    kind: 'integer' | 'seconds';
}

const integer = (native: string, labelKey: string): ObjectiveCountField => ({native, labelKey, kind: 'integer'});
const fromForm = (type: number, count: number): ObjectiveCountField[] =>
    (parameterObjectiveForms[type]?.fields ?? [])
        .filter(field => field.kind === undefined || field.kind === 'integer' || field.kind === 'seconds')
        .filter(field => !field.options)
        .slice(0, count)
        .map(field => ({native: field.native, labelKey: field.labelKey, kind: field.kind === 'seconds' ? 'seconds' : 'integer'}));
/** 每种目标类型在图标上能改的数量字段。 */
const objectiveCountFields: Readonly<Partial<Record<ChainedObjectiveType, readonly ObjectiveCountField[]>>> = {
    3: gatherNumberFields.map(([, native, labelKey]) => integer(native, labelKey)),
    7: fromForm(7, 1),
    8: fromForm(8, 2),
    13: fromForm(13, 2),
    9: [
        integer('CentralPowerGenClustser_NumberOfGenerators', 'mapNativeGeneratorObjectiveUi.requiredGenerators'),
        integer('CentralPowerGenClustser_NumberOfPowerCells', 'mapNativeGeneratorObjectiveUi.powerCells')
    ],
    11: fromForm(11, 2),
    12: fromForm(12, 2),
    15: fromForm(15, 4)
};

/** 只拦原生数据写不进去的值：整数字段（Int32）要是范围内的整数，秒数字段要是有限数。负数和零照写。 */
function objectiveCountValid(field: ObjectiveCountField, value: number): boolean {
    return Number.isFinite(value) && (field.kind === 'seconds' || (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647));
}
/** 写一个数量字段（在 store 的一次可撤销修改里调用）。块不是作者块、字段不属于这种目标或值不合法都拒绝。 */
export function setObjectiveCount(project: MapProject, context: ObjectiveContext, nativeField: string, value: number): void {
    const native = project.native;
    if (!native) throw Error(englishErrorText('authoringMessages.englisherrors.mapDataMissing'));
    const reference = objectiveReference(native.levelFields, context),
        ref = nativeObject(reference?.DataBlockId);
    const blockId = nativeString(ref?.$ref) === 'block' ? nativeString(ref?.id) : undefined;
    const block = blockId ? native.blocks.find(row => row.id === blockId && row.type === 'WardenObjective') : undefined;
    if (!block) throw Error(englishErrorText('authoringMessages.englisherrors.objectiveMissing'));
    const type = objectiveType(block.fields),
        field = type === null ? undefined : objectiveCountFields[type]?.find(row => row.native === nativeField);
    if (!field) throw Error(englishErrorText('authoringMessages.englisherrors.objectiveCountUnsupported'));
    if (!objectiveCountValid(field, value)) throw Error(englishErrorText('authoringMessages.englisherrors.objectiveCount'));
    block.fields[nativeField] = value;
}
