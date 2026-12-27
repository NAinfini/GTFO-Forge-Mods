import {Plus, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {PropertyGroup} from '../../../shared/ui/property-row.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {nativeEnum, nativeField} from '../../../forge/map/native-schema.ts';
import {nativeNumber, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {isNativeFieldManaged} from '../../../forge/map/map-native-ownership.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {populationRoleDifficulties} from '../../../forge/map/map-blood-door.ts';
import {ChoiceField} from './map-fields.tsx';

/** 敌群枚举字段的选项。名字与「更多原版设置」同一份（`mapInspector.moreSettings.enum.<枚举>.<成员>`），全站只有这一套；
 *  `allowed` 给出时只列这些值，当前值总在列表里。 */
export function enemyGroupSettingChoices(type: string, field: string, value: number, allowed?: ReadonlySet<number>): {value: string; label: string}[] {
    const definition = nativeField(type, field);
    const enumeration = definition?.kind === 'enum' ? nativeEnum(definition.type) : null;
    if (!enumeration) throw Error(t('mapPackageUi.enemyGroupSettingsUnavailable'));
    const members = enumeration.members.filter(member => !allowed || allowed.has(member.value) || member.value === value);
    return [
        ...members.map(member => ({
            value: String(member.value),
            label: member.name ? t(`mapInspector.moreSettings.enum.${definition!.type}.${member.name}` as never) : String(member.value)
        })),
        ...(!members.some(member => member.value === value) ? [{value: String(value), label: t('mapPackageUi.enemyGroupOtherValue', {value})}] : [])
    ];
}

/** The selected native group remains the same resource. Its population and spatial requirements are separate. */
export function EnemyGroupSettings({
    game,
    data,
    group,
    label,
    edit
}: {
    game: NativeEditingDocument;
    data: NativeGameData;
    group: NativeDataBlock;
    label: string;
    edit: (update: (group: NativeDataBlock) => void) => boolean;
}) {
    const type = nativeNumber(group.Type)!,
        difficulty = nativeNumber(group.Difficulty)!,
        roles = nativeObjects(group.Roles);
    // 只给本关人口表里有敌人的「角色 × 难度」组合：组成解不出的组，导出会拒绝。
    const combos = [...populationRoleDifficulties(data, game)].map(key => key.split('/').map(Number) as [number, number]),
        usedRoles = roles.filter(role => (nativeNumber(role.Distribution) ?? 0) > 0).map(role => nativeNumber(role.Role)),
        difficulties = new Set(combos.map(([, level]) => level).filter(level => usedRoles.every(role => combos.some(([r, d]) => r === role && d === level)))),
        roleChoices = new Set(combos.filter(([, level]) => level === difficulty).map(([role]) => role));
    if (
        game.privateEnemyGroups?.includes(group.persistentID) ||
        Object.entries(game.bindings.blocks).some(
            ([id, binding]) => id.startsWith('generated:EnemyGroup:') && binding.type === 'EnemyGroup' && binding.id === group.persistentID
        ) ||
        ['Type', 'Difficulty', 'Roles'].some(field => isNativeFieldManaged(game, 'EnemyGroup', group.persistentID, [field]))
    )
        return null;
    return (
        <PropertyGroup title={label} data-enemy-group-settings={group.persistentID} aria-label={label}>
            <ChoiceField
                label={t('mapPackageUi.enemyGroupType')}
                help={t('mapPackageUi.enemyGroupTypeHelp')}
                value={String(type)}
                choices={enemyGroupSettingChoices('EnemyGroup', 'Type', type)}
                onCommit={value =>
                    edit(row => {
                        row.Type = Number(value);
                    })
                }
            />
            <ChoiceField
                label={t('mapPackageUi.enemyGroupDifficulty')}
                help={t('mapPackageUi.enemyGroupDifficultyHelp')}
                value={String(difficulty)}
                choices={enemyGroupSettingChoices('EnemyGroup', 'Difficulty', difficulty, difficulties)}
                onCommit={value =>
                    edit(row => {
                        row.Difficulty = Number(value);
                    })
                }
            />
            <div className="flex min-h-row items-center gap-1">
                <span className="text-ui text-fg-2">{t('mapPackageUi.enemyGroupRoles')}</span>
                <FieldHelp text={t('mapPackageUi.enemyGroupRolesHelp')} />
                <Button
                    className="ml-auto"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                        edit(row => {
                            row.Roles = [
                                ...nativeObjects(row.Roles),
                                {
                                    Role: roles[0]?.Role ?? nativeEnum(nativeField('EnemyGroupCompositionData', 'Role')!.type)!.members[0].value,
                                    Distribution:
                                        roles[0]?.Distribution ?? nativeEnum(nativeField('EnemyGroupCompositionData', 'Distribution')!.type)!.members[0].value
                                }
                            ];
                        })
                    }
                >
                    <Plus />
                    {t('mapPackageUi.enemyGroupAddRole')}
                </Button>
            </div>
            {roles.map((role, index) => {
                const roleChoiceList = enemyGroupSettingChoices('EnemyGroupCompositionData', 'Role', Number(role.Role), roleChoices);
                return (
                    <PropertyGroup
                        key={typeof role.authorId === 'string' ? role.authorId : index}
                        data-enemy-group-role={index}
                        title={t('mapPackageUi.enemyGroupMember', {n: index + 1})}
                        meta={roleChoiceList.find(choice => choice.value === String(role.Role))?.label}
                        actions={
                            <IconButton
                                variant="destructive-ghost"
                                size="icon-xs"
                                label={t('map.delete')}
                                icon={<Trash2 />}
                                onClick={() =>
                                    edit(row => {
                                        row.Roles = nativeObjects(row.Roles).filter((_, i) => i !== index);
                                    })
                                }
                            />
                        }
                    >
                        <ChoiceField
                            label={t('mapPackageUi.enemyGroupRole')}
                            value={String(role.Role)}
                            choices={roleChoiceList}
                            onCommit={value =>
                                edit(row => {
                                    nativeObjects(row.Roles)[index].Role = Number(value);
                                })
                            }
                        />
                        <ChoiceField
                            label={t('mapPackageUi.enemyGroupDistribution')}
                            value={String(role.Distribution)}
                            choices={enemyGroupSettingChoices('EnemyGroupCompositionData', 'Distribution', Number(role.Distribution))}
                            onCommit={value =>
                                edit(row => {
                                    nativeObjects(row.Roles)[index].Distribution = Number(value);
                                })
                            }
                        />
                    </PropertyGroup>
                );
            })}
        </PropertyGroup>
    );
}
