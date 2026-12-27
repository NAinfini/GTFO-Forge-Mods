/** 原版数据块的「以此为起点」：雾、灯光、扫描、波次、敌人组共用。
 *  起点是原版块：复制成本关自有的一份，在 `bindings.blocks` 里按 `sourceId` 记下它来自哪个原版块；
 *  改动只落在这份复制上。换选别的块时清掉旧复制，自有复制与来源逐字段相同时自动回收成对原版块的直接引用，
 *  导出不留冗余复制。 */
import {copyNativeAuthoredValue, decodeNativeFields, stripNativeAuthorIds} from './map-native-codec.ts';
import {nativeDataBlock} from './map-native-lookup.ts';
import {walkReferences} from './map-native-references.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import type {MapProject} from './map-types.ts';

const firstOwnedId = 3_000_000;

/** 这个编号是不是由某个原版块复制出来的自有块；是则给出它的作者键与来源原版编号。 */
export function ownedCopyOf(game: Pick<NativeEditingDocument, 'bindings'>, type: string, id: number): {key: string; sourceId: number} | undefined {
    for (const [key, binding] of Object.entries(game.bindings.blocks))
        if (binding.type === type && binding.id === id && binding.sourceId !== undefined) return {key, sourceId: binding.sourceId};
    return undefined;
}

/** 把原版块复制成本关自有的一份，返回新块编号；名字沿用来源名，方便对照原版。 */
export function copyFromVanilla(game: NativeEditingDocument, data: NativeGameData, type: string, sourceId: number): number {
    const source = nativeDataBlock(data, type, sourceId);
    if (!source) throw Error('Missing vanilla block ' + type + ':' + sourceId);
    let id = firstOwnedId;
    while ((game.blocks[type] ?? []).some(block => block.persistentID === id) || nativeDataBlock(data, type, id)) id++;
    const copy = {
        ...copyNativeAuthoredValue(decodeNativeFields(source, type, game.bindings)),
        persistentID: id,
        ...(source.name !== undefined ? {name: source.name} : {})
    } as NativeDataBlock;
    (game.blocks[type] ??= []).push(copy);
    game.bindings.blocks[`block:${crypto.randomUUID()}`] = {type, id, sourceId};
    return id;
}

/** 清掉一份「以此为起点」的自有复制；不是复制（原版块、别的自有块）就什么都不做。 */
export function releaseCopy(game: NativeEditingDocument, type: string, id: number): void {
    const owned = ownedCopyOf(game, type, id);
    if (!owned) return;
    delete game.bindings.blocks[owned.key];
    game.blocks[type] = (game.blocks[type] ?? []).filter(block => block.persistentID !== id);
}

const comparable = (block: NativeDataBlock) => {
    const {persistentID: _id, name: _name, ...rest} = stripNativeAuthorIds(block) as NativeDataBlock;
    return JSON.stringify(rest);
};

/** 自有复制与来源相比有几个顶层字段不同（名字与编号不算）：「改了 N 项」。 */
export function changedFieldCount(block: NativeDataBlock, source: NativeDataBlock): number {
    const mine = stripNativeAuthorIds(block) as Record<string, unknown>,
        theirs = stripNativeAuthorIds(source) as Record<string, unknown>;
    return [...new Set([...Object.keys(mine), ...Object.keys(theirs)])].filter(
        key => key !== 'persistentID' && key !== 'name' && JSON.stringify(mine[key]) !== JSON.stringify(theirs[key])
    ).length;
}

/** 这一笔编辑把自有复制改得与来源逐字段相同：把引用改回原版块并删掉复制。返回回收了几份。
 *  project 给出时，挂着扫描覆盖或波次清单的复制保留（它们记在作者键上，回收会丢掉）。 */
export function reclaimUnchangedCopies(
    game: NativeEditingDocument,
    data: NativeGameData,
    before: Pick<NativeEditingDocument, 'blocks'>,
    project?: Pick<MapProject, 'scanCoverage' | 'waveHosts'>
): number {
    let reclaimed = 0;
    for (const [type, blocks] of Object.entries(game.blocks))
        for (const block of [...blocks]) {
            const owned = ownedCopyOf(game, type, block.persistentID),
                source = owned && nativeDataBlock(data, type, owned.sourceId);
            if (!owned || !source || comparable(block) !== comparable(source)) continue;
            // 只回收这一笔编辑刚改回原版的复制；刚建好的复制（还没改）留着让作者调整。
            const earlier = before.blocks[type]?.find(row => row.persistentID === block.persistentID);
            if (!earlier || comparable(earlier) === comparable(source)) continue;
            if (project?.scanCoverage?.some(entry => entry.puzzle === owned.key) || project?.waveHosts?.some(row => row.host.owner === owned.key)) continue;
            const retarget = (value: NativeDataBlock | NativeEditingDocument['level'], owner: string) =>
                walkReferences(value, owner, (target, id, parent, key) => {
                    if (target === type && id === block.persistentID) (parent as Record<string | number, unknown>)[key] = owned.sourceId;
                });
            retarget(game.level, 'Rundown');
            for (const [otherType, others] of Object.entries(game.blocks)) for (const other of others) if (other !== block) retarget(other, otherType);
            releaseCopy(game, type, block.persistentID);
            reclaimed++;
        }
    return reclaimed;
}
