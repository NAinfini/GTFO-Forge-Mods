/** 血门门口与区域里那一组敌人的选择：画廊按「追猎 / 其他」分组，名字按组内敌人与点数生成，原版组名作小字。
 *  「以它为起点调整」把这个组复制成本关自有的一份（按来源编号绑定原版），Type、Difficulty、Roles 只改这份复制，
 *  不动原版组；改回与原版相同时自动回收。 */
import {useMemo} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {changedFieldCount, copyFromVanilla, ownedCopyOf, releaseCopy} from '../../../forge/map/map-block-copy.ts';
import type {enemyGroupChoices} from '../../../forge/map/map-blood-door.ts';
import {nativeEnemyGroupLabel} from '../../../forge/map/map-enemy-group-names.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {BlockPicker, type BlockCard} from '../environment/map-block-picker.tsx';

type Choice = ReturnType<typeof enemyGroupChoices>[number];
/** 原版 `eEnemyGroupType.Hunter`。 */
const hunterGroupType = 6;
const tile = (group: Choice) => (
    <span className="map-scan-tile" aria-hidden="true">
        {group.enemies.slice(0, 6).map(row => (
            <span key={row.enemyId} data-family={group.type === hunterGroupType ? 'moving' : undefined} />
        ))}
    </span>
);

/** `apply(draft,id)` 在同一份草稿里把这一处引用改成给定的组编号（0 为没有）。 */
export function EnemyGroupPicker({
    label,
    none,
    view,
    data,
    groups,
    labels,
    value,
    mutate,
    apply
}: {
    label: string;
    none: string;
    view: NativeEditingDocument;
    data: NativeGameData;
    groups: readonly Choice[];
    labels: ReadonlyMap<number, string>;
    value: number;
    mutate: (edit: (draft: NativeEditingDocument) => void) => boolean;
    apply: (draft: NativeEditingDocument, id: number) => void;
}) {
    const owned = ownedCopyOf(view, 'EnemyGroup', value),
        source = owned ? data.EnemyGroup?.Blocks.find(row => row.persistentID === owned.sourceId) : undefined,
        copy = owned ? blockFor(view, data, 'EnemyGroup', value) : undefined;
    // 血门只列追猎组（原版血门门前 91/93、门后 78/83 处用的都是它）；已选的别种组照样显示，不替作者换掉。
    const current = source?.persistentID ?? value;
    const vanilla = useMemo(
        () => groups.filter(group => !ownedCopyOf(view, 'EnemyGroup', group.id) && (group.type === hunterGroupType || group.id === current)),
        [groups, view, current]
    );
    const cards = useMemo<BlockCard[]>(
        () =>
            vanilla.map(group => ({
                id: group.id,
                name: nativeEnemyGroupLabel(group.name),
                alias: group.name,
                title: labels.get(group.id) ?? nativeEnemyGroupLabel(group.name),
                group: group.type === hunterGroupType ? 'hunter' : 'other',
                tile: tile(group)
            })),
        [vanilla, labels]
    );
    const choices = [
        {id: 'hunter', label: t('mapDoorInspector.bloodDoorHunterGroups')},
        ...(cards.some(card => card.group === 'other') ? [{id: 'other', label: t('mapDoorInspector.bloodDoorOtherGroups')}] : [])
    ];
    const origin = source && vanilla.find(group => group.id === source.persistentID);
    return (
        <BlockPicker
            label={label}
            cards={cards}
            groups={choices}
            value={source?.persistentID ?? value}
            none={{label: none}}
            searchLabel={t('mapEnvironment.groupLook.search')}
            customized={
                origin && copy && source
                    ? {changes: changedFieldCount(copy, source), title: labels.get(origin.id) ?? nativeEnemyGroupLabel(origin.name), tile: tile(origin)}
                    : undefined
            }
            onPick={id =>
                mutate(draft => {
                    releaseCopy(draft, 'EnemyGroup', value);
                    apply(draft, id);
                })
            }
            onTune={() => mutate(draft => apply(draft, copyFromVanilla(draft, data, 'EnemyGroup', value)))}
            onRevert={
                source
                    ? () =>
                          mutate(draft => {
                              releaseCopy(draft, 'EnemyGroup', value);
                              apply(draft, source.persistentID);
                          })
                    : undefined
            }
        />
    );
}
