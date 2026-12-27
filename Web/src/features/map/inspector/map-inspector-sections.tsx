import {MapField} from './map-fields.tsx';
import {mapControlChoices} from '../../../forge/map/map-fields.ts';
/** Map inspector parts: a zone's random enemy rules and its doors. */
import {getLanguage, t, localized} from '../../../shared/i18n/i18n.ts';
import {Trash2} from 'lucide-react';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {PropertyGroup} from '../../../shared/ui/property-row.tsx';
import {nativeNumber, nativeObjects} from '../../../forge/map/map-native-values.ts';
import type {MapState} from '../state/map-state.ts';
import {
    authoredEnemyReference,
    budgetDisplayedRole,
    budgetEnemyTarget,
    budgetGroupType,
    budgetRuleType,
    budgetTypeId,
    familyEnemyTypes,
    familyPopulationType,
    typeHasPopulationRole,
    type EnemyTypeReference
} from '../../../forge/map/map-enemy-mounts.ts';
import {nativeEnum} from '../../../forge/map/native-schema.ts';
import {enemyGroupSettingChoices} from './map-enemy-group-settings.tsx';
import {ChoiceField, type Choice} from './map-fields.tsx';
import {enemyFamilyLabel} from '../map-wave-roster.tsx';
import type {MapEnemyCandidate} from '../../../forge/map/map-enemy-candidates.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import {zoneBoundaries} from '../../../forge/map/map-placement.ts';

import type {MapEnemyBudget, MapProject, MapZone} from '../../../forge/map/map-types.ts';
import {MyEnemyKindField} from './map-my-enemies.tsx';
import {fixedEnemyTypeLabel, placeFixedEnemy} from '../../../forge/map/map-fixed-placement.ts';

/** 区域随机范围的模型家族显示名：作者变体用它自己的名字，其余用预览目录里的模型名。 */
const enemyName = (candidate: MapEnemyCandidate) => localized(candidate.name);

/** 类型选项：`value` 是选择框里的键，`write` 是原样写进预算行的候选值。 */
interface BudgetTypeChoice {
    value: string;
    label: string;
    disabled?: boolean;
    group?: string;
    write: EnemyTypeReference;
}
/** 一个模型家族在原版里有多个 `EnemyDataBlock`（hibernate / wave / patrol …）。游戏能当敌人生成的类型都能选；
 *  原版人口表里没有角色的类型写明「要选角色」，选中后规则下方出现角色选择。游戏生成不了的类型（缺平衡或移动块）禁用。
 *  工程里这个家族的作者变体列在后面，带它自己的体型摘要；选中的候选值原样写进预算行（原版是编号，变体是 `$ref`）。 */
function budgetTypeChoices(family: string, candidates: readonly MapEnemyCandidate[]): BudgetTypeChoice[] {
    const choices: BudgetTypeChoice[] = [];
    for (const type of familyEnemyTypes(family)) {
        const label = fixedEnemyTypeLabel(type.enemyId);
        choices.push({
            value: type.enemyId,
            label: !type.spawnable
                ? label + ' · ' + t('enemy.mapPlacementUnavailable')
                : typeHasPopulationRole(type)
                  ? label
                  : label + ' · ' + t('mapInspector.enemyTypeFixedOnly'),
            disabled: !type.spawnable,
            write: type.enemyId
        });
    }
    const group = t('mapInspector.enemyVariants');
    for (const variant of candidates.filter(candidate => candidate.kind !== 'official' && candidate.family === family)) {
        const name = enemyName(variant);
        choices.push({
            value: typeof variant.value === 'string' ? variant.value : variant.id,
            label: variant.size ? t('mapInspector.enemyVariantOption', {name, size: variant.size.summary}) : name,
            group,
            write: variant.value
        });
    }
    return choices;
}
/** 预算行当前显示的类型：作者变体按它自己的块 id，其余按写下的类型编号，缺省回到家族默认刷的原版类型。 */
function budgetTypeValue(budget: MapEnemyBudget): string {
    const family = String(budget.enemyId);
    return (
        (authoredEnemyReference(budget.typeId)?.id ?? (typeof budget.typeId === 'string' ? budget.typeId : '')) ||
        familyPopulationType(family)?.enemyId ||
        familyEnemyTypes(family).find(type => type.primary)?.enemyId ||
        ''
    );
}
/** 类型字段：写回的值经 `budgetTypeId` 归一，家族默认刷的原版类型不写 `typeId`。 */
function BudgetTypeField({
    family,
    budget,
    candidates,
    commit
}: {
    family: string;
    budget: MapEnemyBudget;
    candidates: readonly MapEnemyCandidate[];
    commit: (value: EnemyTypeReference) => void;
}) {
    const choices = budgetTypeChoices(family, candidates);
    return (
        <MapField
            control="map-inspector-sections.enemyType"
            value={budgetTypeValue(budget)}
            choices={choices}
            onCommit={value => {
                const choice = choices.find(entry => entry.value === value);
                if (choice) commit(choice.write);
            }}
        />
    );
}

/** 原版人口表里没有角色的敌人在规则里按哪种角色生成（`eEnemyRole` 的全部成员）；原版有角色时不显示。 */
function RuleRoleField({
    project,
    family,
    typeId,
    role,
    commit
}: {
    project: MapProject | null;
    family: string;
    typeId: JsonValue | undefined;
    role: JsonValue | undefined;
    commit: (role: number) => void;
}) {
    const target = budgetEnemyTarget(project, budgetRuleType(family, typeId), family).target;
    const roles = nativeEnum('eEnemyRole');
    if (!target || typeHasPopulationRole(target.source) || !roles) return null;
    return (
        <div className="grid min-w-0 gap-1" data-enemy-rule-role="">
            <p className="text-ui-sm text-fg-3">{t('mapInspector.enemyTypeNoPopulation')}</p>
            <ChoiceField
                label={t('mapInspector.enemyRuleRole')}
                help={t('mapInspector.enemyRuleRoleHelp')}
                value={String(budgetDisplayedRole(target.source, role))}
                choices={roles.members.map(member => ({
                    value: String(member.value),
                    label: t(`mapInspector.moreSettings.enum.eEnemyRole.${member.name}` as never)
                }))}
                onCommit={value => commit(Number(value))}
            />
        </div>
    );
}

/** 一条区域随机敌人规则：`count` 只数这条规则自己的随机生成量；同类型的定点敌人不计入、也不扣减。
 *  原版区域刷怪是一组固定点数的敌人组（`EnemyGroup.MaxScore`），没有「最少 / 最多」字段，所以数量只有单值。 */
export function ZoneBudgetRow({
    store,
    zone,
    budget,
    candidates
}: {
    store: MapState;
    zone: MapZone;
    budget: MapEnemyBudget;
    candidates: readonly MapEnemyCandidate[];
}) {
    const types = familyEnemyTypes(budget.enemyId);
    const groupType = budgetGroupType(store.doc.project, String(budget.enemyId), budget.typeId, budget.role);
    const edit = (update: (enemy: MapEnemyBudget) => void) =>
        store.change(project => {
            const enemy = project.zones.find(row => row.id === zone.id)?.enemies.find(row => row.id === budget.id);
            if (enemy) update(enemy);
        });
    const choices: Choice[] = [
        ...(!store.doc.catalog.some(model => model.familyId === budget.enemyId)
            ? [{value: String(budget.enemyId), label: t('mapInspector.missingEnemy', {id: String(budget.enemyId)})}]
            : []),
        ...store.doc.catalog
            .filter(model => model.group === 'enemies')
            .map(model => ({value: model.familyId, label: enemyFamilyLabel(model.familyId, model.name)}))
    ];
    return (
        <div className="grid min-w-0 gap-1 border-b border-line px-3 pb-3 last:border-b-0 last:pb-0">
            <MyEnemyKindField
                store={store}
                zone={zone}
                budget={budget}
                choices={choices}
                onOfficial={value =>
                    edit(enemy => {
                        enemy.enemyId = value;
                        delete enemy.typeId;
                    })
                }
            />
            {(types.length > 1 || candidates.some(candidate => candidate.kind !== 'official' && candidate.family === budget.enemyId)) && (
                <BudgetTypeField
                    family={budget.enemyId}
                    budget={budget}
                    candidates={candidates}
                    commit={value =>
                        edit(enemy => {
                            const typeId = budgetTypeId(budget.enemyId, value);
                            if (typeId === undefined) delete enemy.typeId;
                            else enemy.typeId = typeof typeId === 'string' ? typeId : {$ref: 'block', id: typeId.id};
                        })
                    }
                />
            )}
            <RuleRoleField
                project={store.doc.project}
                family={String(budget.enemyId)}
                typeId={budget.typeId}
                role={budget.role}
                commit={role =>
                    edit(enemy => {
                        enemy.role = role;
                    })
                }
            />
            <MapField
                control="map-inspector-sections.enemyPlacement"
                value={String(budget.placement ?? 0)}
                choices={mapControlChoices('map-inspector-sections.enemyPlacement')}
                onCommit={value =>
                    edit(enemy => {
                        if (Number(value) === 0) delete enemy.placement;
                        else enemy.placement = Number(value);
                    })
                }
            />
            {nativeObjects(budget.companions).map((row, index) => (
                <PropertyGroup
                    key={index}
                    data-budget-companion={index}
                    title={t('mapInspector.companionTitle', {n: index + 1})}
                    meta={choices.flatMap(choice => ('value' in choice && choice.value === String(row.enemyId ?? '') ? [choice.label] : []))[0]}
                    actions={
                        <IconButton
                            variant="destructive-ghost"
                            size="icon-xs"
                            label={t('map.delete')}
                            icon={<Trash2 />}
                            onClick={() =>
                                edit(enemy => {
                                    enemy.companions = nativeObjects(enemy.companions).filter((_, at) => at !== index);
                                    if (!nativeObjects(enemy.companions).length) delete enemy.companions;
                                })
                            }
                        />
                    }
                >
                    <MapField
                        control="map-inspector-sections.companionEnemy"
                        value={String(row.enemyId ?? '')}
                        choices={choices}
                        onCommit={value =>
                            edit(enemy => {
                                enemy.companions = nativeObjects(enemy.companions).map((entry, at) => (at === index ? {...entry, enemyId: value} : entry));
                            })
                        }
                    />
                    <RuleRoleField
                        project={store.doc.project}
                        family={String(row.enemyId ?? '')}
                        typeId={row.typeId}
                        role={row.role}
                        commit={role =>
                            edit(enemy => {
                                enemy.companions = nativeObjects(enemy.companions).map((entry, at) => (at === index ? {...entry, role} : entry));
                            })
                        }
                    />
                    <MapField
                        control="map-inspector-sections.companionCount"
                        value={nativeNumber(row.count) ?? 1}
                        onCommit={value =>
                            edit(enemy => {
                                enemy.companions = nativeObjects(enemy.companions).map((entry, at) => (at === index ? {...entry, count: value} : entry));
                            })
                        }
                    />
                </PropertyGroup>
            ))}
            <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                    edit(enemy => {
                        const first = store.doc.catalog.find(model => model.group === 'enemies');
                        enemy.companions = [...nativeObjects(enemy.companions), {enemyId: first?.familyId ?? String(budget.enemyId), count: 1}];
                    })
                }
            >
                {t('mapInspector.addCompanion')}
            </Button>
            <MapField
                control="map-inspector-sections.enemyBudgetTotal"
                value={budget.count}
                onCommit={value =>
                    edit(enemy => {
                        enemy.count = value;
                    })
                }
            />
            {groupType !== null && (
                <MapField
                    control="map-inspector-sections.enemyGroupType"
                    value={String(groupType)}
                    disabled
                    choices={enemyGroupSettingChoices('EnemyGroup', 'Type', groupType)}
                    onCommit={() => undefined}
                />
            )}
            <div className="flex flex-wrap gap-1">
                <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                        const project = store.doc.project,
                            room =
                                project?.rooms.find(row => row.id === store.sel.roomId && row.zoneId === zone.id && row.id !== project.entryRoomId) ??
                                project?.rooms.find(row => row.zoneId === zone.id && row.id !== project.entryRoomId);
                        if (!room) return;
                        // 先放进房间，随后直接进 3D 在真实地面上选点；「取消新增」会把它删掉。
                        const select = {type: 'enemy' as const, id: '', roomId: room.id};
                        if (
                            store.change(
                                next => {
                                    select.id = placeFixedEnemy(
                                        next,
                                        room.id,
                                        budget.enemyId,
                                        undefined,
                                        authoredEnemyReference(budget.typeId) ?? budgetTypeValue(budget)
                                    );
                                },
                                {select}
                            )
                        )
                            store.beginPointPlacement({created: true});
                    }}
                >
                    {t('mapInspector.placeInRoom')}
                </Button>
                <Button type="button" size="sm" variant="destructive" onClick={() => store.deleteSelection()}>
                    {t('map.delete')}
                </Button>
            </div>
        </div>
    );
}

/** 一个区域的门：进入它的那扇，和通往它子区域的那些，按区域树次序给出「父区域 → 区域」。 */
export const zoneDoorBoundaries = (project: MapProject, zoneId: string) =>
    zoneBoundaries(project).filter(boundary => boundary.door && (boundary.id === zoneId || boundary.parentZoneId === zoneId));
