/** 「原版数据块」高级页：没有专门编辑器的原版数据块（远征平衡、消耗品分布、大拾取物分布、敌人组、任务目标、扫描）
 *  先选类型、再选哪一份，字段由原生结构生成，数值、选项、开关、列表逐项都能改，改动写进导出的原生表。
 *  字段表没有登记的成员不出现，原值随原件保留。 */
import {useMemo, useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {SummaryRow} from '../../../shared/ui/panel-section.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {getLanguage} from '../../../shared/i18n/i18n.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {boundId} from '../review/map-balance.ts';
import {nativeObject, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import type {NativeBlock} from '../../../forge/map/map-types.ts';
import {writePath} from '../../../forge/map/object-field-paths.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {MoreSettingsBrowser, useMoreSettingsRows} from '../inspector/map-more-settings.tsx';
import {nativeOptionLabel} from '../inspector/map-native-option-label.ts';
import type {NativeMutate} from '../inspector/map-native-editor-model.ts';
import {NativeAuthoring} from '../inspector/map-native-editor.tsx';
import type {MapState} from '../state/map-state.ts';

/** 这一页接的原版数据块类型；每个类型的玩家名在 `map.nativeBlocks.type.*`。 */
export const nativeBlockTypes = [
    'ExpeditionBalance',
    'ConsumableDistribution',
    'BigPickupDistribution',
    'Loot',
    'EnemyGroup',
    'WardenObjective',
    'ChainedPuzzle'
] as const;
type NativeBlockType = (typeof nativeBlockTypes)[number];

/** 区域上指向这类分布的字段：挂给本关就是让每个区域都用这一份。 */
const zoneDistributionFields: Partial<Record<NativeBlockType, string>> = {
    ConsumableDistribution: 'ConsumableDistributionInZone',
    BigPickupDistribution: 'BigPickupDistributionInZone'
};
/** 任务目标与链式扫描被目标、门、终端等许多位置引用，没有"本关用哪一份"的唯一位置，挂上去会换掉作者已搭的目标，所以只列本关已经带着的块。 */
const referencedOnly: readonly NativeBlockType[] = ['WardenObjective', 'ChainedPuzzle'];

/** 某类型能改的数据块：除"只列已引用"的类型外，都能从全部原版块里选一份挂给本关；
 *  没被本关带上的块写了不会进导出，所以第一次改动时由 {@link attachNativeBlock} 挂上。 */
export function nativeBlockChoices(type: string, view: NativeEditingDocument, data: NativeGameData) {
    const pool = referencedOnly.includes(type as NativeBlockType) ? (view.blocks[type] ?? []) : [...(data[type]?.Blocks ?? []), ...(view.blocks[type] ?? [])];
    return [...new Map(pool.map(block => [block.persistentID, block])).values()].map(block => ({
        value: String(block.persistentID),
        label: nativeOptionLabel(type, block.persistentID, view, data) ?? (nativeString(block.name) || String(block.persistentID))
    }));
}

/** 本关此刻用的那一份：远征平衡看远征，分布看区域；战利品和敌人组没有"本关用哪一份"，返回 undefined。 */
export function boundNativeBlock(type: NativeBlockType, view: NativeEditingDocument): number | undefined {
    if (type === 'ExpeditionBalance') return boundId(view, type, nativeObject(view.level.Expedition)?.ExpeditionBalance);
    const field = zoneDistributionFields[type];
    if (!field) return undefined;
    for (const layout of view.blocks.LevelLayout ?? [])
        for (const zone of nativeObjects(layout.Zones)) {
            const id = boundId(view, type, zone[field]);
            if (id) return id;
        }
    return undefined;
}

/** 把选中的块挂给本关：远征平衡写进远征，分布写进每个区域；战利品随本关一起导出，敌人组按类型与难度被区域的刷怪选中，
 *  都不需要引用。 */
export function attachNativeBlock(draft: NativeEditingDocument, type: NativeBlockType, id: number): void {
    if (type === 'ExpeditionBalance') {
        draft.level.Expedition = {...nativeObject(draft.level.Expedition), ExpeditionBalance: id};
        return;
    }
    const field = zoneDistributionFields[type];
    if (!field) return;
    for (const layout of draft.blocks.LevelLayout ?? []) for (const zone of nativeObjects(layout.Zones)) zone[field] = id;
}
function NativeBlockBrowser({
    type,
    id,
    view,
    data,
    mutate
}: {
    type: NativeBlockType;
    id: number;
    view: NativeEditingDocument;
    data: NativeGameData;
    mutate: NativeMutate;
}) {
    const {lookup, rows} = useMoreSettingsRows(type);
    const block = blockFor(view, data, type, id);
    if (!lookup || !block) return null;
    // 改哪一份就让本关用哪一份。
    const edit = (draft: NativeEditingDocument, run: (root: NativeBlock) => void) => {
        attachNativeBlock(draft, type, id);
        editNativeBlock(draft, data, type, id, run);
    };
    return (
        <MoreSettingsBrowser
            key={type + ':' + id}
            rootType={type}
            value={block}
            view={view}
            data={data}
            owner={{type, id}}
            basePath={[]}
            rows={rows}
            lookup={lookup}
            zh={getLanguage().startsWith('zh')}
            close={() => undefined}
            write={(path, next) =>
                mutate(draft =>
                    edit(draft, root => {
                        writePath(root, path, next);
                    })
                )
            }
            modify={(path, change) =>
                mutate(draft =>
                    edit(draft, root => {
                        writePath(
                            root,
                            path,
                            change(path.reduce<unknown>((current, key) => (current as Record<string, unknown> | undefined)?.[key], root) as never)
                        );
                    })
                )
            }
        />
    );
}

function NativeBlocksDialog({view, data, mutate, close}: {view: NativeEditingDocument; data: NativeGameData; mutate: NativeMutate; close: () => void}) {
    const kinds = nativeBlockTypes.filter(kind => nativeBlockChoices(kind, view, data).length > 0);
    const [type, setType] = useState<NativeBlockType>(nativeBlockTypes[0]);
    const choices = useMemo(() => nativeBlockChoices(type, view, data), [type, view, data]);
    const [picked, setPicked] = useState<Partial<Record<NativeBlockType, string>>>({});
    const id = Number(picked[type] ?? boundNativeBlock(type, view) ?? choices[0]?.value);
    return (
        <DialogShell
            open
            onOpenChange={open => {
                if (!open) close();
            }}
            size="xl"
            flush
            title={t('map.nativeBlocks.title')}
            className="map-more-settings-dialog"
        >
            <div className="grid min-w-0 gap-2 p-3 pb-0" data-native-blocks="">
                <SelectField
                    label={t('map.nativeBlocks.kind')}
                    value={type}
                    items={kinds.map(value => ({value, label: t('map.nativeBlocks.type.' + value)}))}
                    onValueChange={value => setType(value as NativeBlockType)}
                />
                <SelectField
                    searchable
                    label={t('map.nativeBlocks.which')}
                    value={String(id)}
                    items={choices}
                    popupClassName="map-spawn-select"
                    onValueChange={value => setPicked(current => ({...current, [type]: value}))}
                />
            </div>
            {choices.length ? <NativeBlockBrowser type={type} id={id} view={view} data={data} mutate={mutate} /> : null}
        </DialogShell>
    );
}

/** 整关面板里的入口：一行摘要，点开是上面的选择与字段浏览。 */
export function NativeBlocksSettings({store}: {store: MapState}) {
    const [open, setOpen] = useState(false);
    return (
        <NativeAuthoring store={store}>
            {({game, data, mutate}) => (
                <>
                    <SummaryRow
                        label={t('map.nativeBlocks.title')}
                        title={t('map.nativeBlocks.summary')}
                        data-native-blocks-open=""
                        onClick={() => setOpen(true)}
                    />
                    {open ? <NativeBlocksDialog view={game} data={data} mutate={mutate} close={() => setOpen(false)} /> : null}
                </>
            )}
        </NativeAuthoring>
    );
}
