// 一个字段 id 现在在哪里改：先切到它所在的模式、选中它所属的对象，再滚到字段并聚焦。表格里的字段（攻击列表、脉冲）
// 打开底部栏的表格页。问题与「改动」点一行时都走这里。
import {ENEMY_ABILITY_GROUP_PREFABS, enemyForgeFields, type EnemyAbilityParameterGroup} from '../../forge/enemy/enemy-forge-fields.ts';
import {ABILITIES_ID, DETECTION_ABILITY} from '../../forge/enemy/enemy-authoring-fields.ts';
import {abilitySelectionIds, abilitySpecificField, attachmentSelection, ENEMY_PAGE, type EnemyEdit} from './enemy-editing.ts';
import {draftAbilities} from './enemy-abilities.tsx';
import {detectionField, fieldMode} from './enemy-modes.ts';
import {TABLE_TAB} from './enemy-library-pages.tsx';
import type {ProblemField} from '../../shared/editor/problems.tsx';

function forgeGroupOf(id: string) {
    const [block, path] = id.slice(6).split(':');
    return enemyForgeFields().find(field => field.block === block && field.path === path)?.group;
}

/** 攻击列表里第一条满足条件的攻击的选中 id。 */
function abilityObject(work: EnemyEdit, match: (row: ReturnType<typeof draftAbilities>[number]) => boolean): string | null {
    const rows = draftAbilities(work.draft, work.currentPrototype()),
        index = rows.findIndex(match);
    return index < 0 ? null : (abilitySelectionIds(rows)[index] ?? null);
}
const prefabGroup = (group: EnemyAbilityParameterGroup) => (row: {AbilityPrefab: string}) =>
    row.AbilityPrefab.split('/').pop()!.startsWith(ENEMY_ABILITY_GROUP_PREFABS()[group]);

/** 字段所属的对象：认不出时用 `fallback`（问题自己记下的对象），都没有就是整只（null）。 */
function fieldObject(work: EnemyEdit, id: string, fallback: string | null): string | null {
    if (id.startsWith('part:')) return id.slice(5);
    if (id.startsWith('part.')) return id.split('.')[1] ?? null;
    if (id.startsWith('native-limb.')) return 'limb:' + id.split('.')[1];
    if (id.startsWith('appearance:attachment:')) return attachmentSelection(id.slice('appearance:attachment:'.length));
    if (id.startsWith('forge:') && abilitySpecificField(id)) return abilityObject(work, prefabGroup(forgeGroupOf(id) as EnemyAbilityParameterGroup));
    if (detectionField(id)) return abilityObject(work, row => row.AbilityType === DETECTION_ABILITY);
    if (id === 'behaviors') return null;
    return fallback;
}

/** 问题与「改动」里一行的定位。 */
export function locateEnemyProblem(work: EnemyEdit, field: ProblemField) {
    const id = field.field;
    work.ui.openDialog(null);
    if (field.page === 'triggers' || id === 'behaviors') {
        work.context.showLibrary('stats');
        work.context.locate({object: null, page: ENEMY_PAGE, field: id});
        return;
    }
    const mode = fieldMode(id);
    work.context.showLibrary(mode);
    // 攻击列表与脉冲都是底部栏的表。
    if (id === 'parameter:' + ABILITIES_ID || id === 'appearance:pulses') {
        work.ui.setDock({open: true, tab: TABLE_TAB});
        return;
    }
    work.context.locate({object: fieldObject(work, id, field.object ?? null), page: ENEMY_PAGE, field: id});
}
