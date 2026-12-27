/** 关卡数据里一处雾引用（落地、撤离、发电机阶段、维度、「切换雾」效果）的选择与调整：
 *  画廊选原版雾；「以它为起点调整」把它复制成本关自有的一份（按来源编号绑定原版），下面列出全部可调字段，
 *  改过的行有标记、可单项或整体恢复；换选别的雾时清掉旧复制；改回与原版逐项相同时自动回收。 */
import {copyFromVanilla, ownedCopyOf, releaseCopy} from '../../../forge/map/map-block-copy.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {readNativeFog, writeNativeFog} from '../../../forge/map/map-native-fog.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {NativeMutate} from '../inspector/map-native-editor-model.ts';
import {FogFields, NativeFogPicker} from '../level/map-environment-panel.tsx';

/** `write` 把引用改成给定的块编号（在同一份草稿里）；`value` 是这一处现在引用的块编号。 */
export function OwnedFogField({
    label,
    none,
    game,
    data,
    value,
    mutate,
    write
}: {
    label: string;
    none?: {label: string};
    game: NativeEditingDocument;
    data: NativeGameData;
    value: number;
    mutate: NativeMutate;
    write: (draft: NativeEditingDocument, id: number) => void;
}) {
    const owned = ownedCopyOf(game, 'FogSettings', value),
        block = owned ? blockFor(game, data, 'FogSettings', value) : undefined;
    const source = owned ? data.FogSettings?.Blocks.find(row => row.persistentID === owned.sourceId) : undefined;
    const fog = block && source ? readNativeFog(block) : undefined,
        base = source ? readNativeFog(source) : undefined;
    return (
        <>
            <NativeFogPicker
                label={label}
                data={data}
                value={source?.persistentID ?? value}
                none={none}
                fog={fog}
                base={base}
                onPick={id =>
                    mutate(draft => {
                        releaseCopy(draft, 'FogSettings', value);
                        write(draft, id);
                    })
                }
                onTune={chosen => mutate(draft => write(draft, copyFromVanilla(draft, data, 'FogSettings', chosen.persistentID)))}
                onRevert={
                    source
                        ? () =>
                              mutate(draft => {
                                  releaseCopy(draft, 'FogSettings', value);
                                  write(draft, source.persistentID);
                              })
                        : undefined
                }
            />
            {fog && source ? (
                <FogFields
                    fog={fog}
                    base={base}
                    onCommit={next =>
                        mutate(draft => {
                            editNativeBlock(draft, data, 'FogSettings', value, row => writeNativeFog(row, next));
                        })
                    }
                />
            ) : null}
        </>
    );
}
