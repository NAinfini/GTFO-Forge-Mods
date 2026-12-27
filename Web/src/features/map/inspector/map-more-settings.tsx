import {mapFieldSet, mapGroupProps, mapFields, mapControl, mapControlText, mapControlHelp} from '../../../forge/map/map-fields.ts';

/** 「更多原版设置」：可见投影中的原版字段，全部可改。检查器里只留一行摘要（共几项、填了几项），点开是字段浏览弹窗：
 *  搜索、只看已填写的、左边按结构分组（顶层字段分常用与高级，每个嵌套结构一组）。上面的任务式分组覆盖常用设置，
 *  隐藏字段只随原件保留，不在这里自动开放。名字与说明取已检查的地图字段投影；原生请求与摆放规则逐项编辑；已有专门编辑器的列表直接进入
 *  对应条目，保留所在区域与布局。改动与检查器里的分组走同一条原生写入路径。 */
import {useContext, useEffect, useMemo, useState} from 'react';
import {getLanguage, hasMessage, t} from '../../../shared/i18n/i18n.ts';
import {SummaryRow} from '../../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText} from '../../../shared/ui/property-row.tsx';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {FieldBrowser, type FieldBrowserField} from '../../../shared/editor/dialog-layouts.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {canvasZoneFields} from '../../../forge/map/map-native-authoring.ts';
import {canvasProgressionPuzzleFields} from '../../../forge/map/map-native-ownership.ts';
import {type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {loadNativeSchema, nativeEnum, nativeFieldsOf, nativeReferenceTarget} from '../../../forge/map/native-schema.ts';
import {objectFieldControl, objectFieldLookup, objectSchemaRows, readPath, writePath, type ObjectSchemaRow} from '../../../forge/map/object-field-paths.ts';
import type {PublishedMapField as ObjectField} from '../../../forge/map/map-field-projection.ts';

import {MapField} from './map-fields.tsx';
import type {NativeBlock} from '../../../forge/map/map-types.ts';
import {NumberInput, type Choice} from './map-fields.tsx';
import {MapNativeTextField} from './map-native-text-field.tsx';
import {scalarOptions, type NativeSelection} from './map-native-editor-model.ts';
import {useNativePanel} from '../state/map-panel-data.ts';
import type {MapState} from '../state/map-state.ts';
import {MapPlacementList} from '../place/map-placement-list.tsx';
import {isPlacementList} from '../../../forge/map/map-placement-list-model.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import {NativeZoneList} from './map-more-settings-lists.tsx';
import {NativeZoneListRoute} from './map-more-settings-list-routes.tsx';
import {NativeValueList} from './map-native-value-list.tsx';
import {isNativeZoneList, nativeZoneListDestination, nativeShuttleboxSource} from '../../../forge/map/map-native-zone-lists.ts';
import {MapDraftContext} from './map-fields.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {FogColorField} from '../level/map-environment-panel.tsx';
import {toHex} from '../../../forge/lib/color-value.ts';
import {addTerminalToZone} from '../state/map-terminal-actions.ts';
import {nativeOptionLabel} from './map-native-option-label.ts';

export interface MoreSettingsProps {
    /** 对象的原版类型：`ExpeditionZoneData`、`TerminalPlacementData`。 */
    rootType: string;
    /** Zone context is kept for navigation to the existing object editors. */
    zoneContext?: {store: MapState; zoneId: string};
    /** 对象当前的值（原生编辑视图里的那一份）。 */
    value: NativeBlock;
    view: NativeEditingDocument;
    data: NativeGameData;
    /** 选项解析用：对象所在的块与它在块里的路径。 */
    owner: NativeSelection;
    basePath: (string | number)[];
    /** 只列这些顶层字段（门只看门后区域里属于门的那几项）；不给就是全部。 */
    only?: readonly string[];
    /** 不列这些顶层字段：同一对象的别的页已经有它们的专门编辑器（终端的指令、日志），这里再报一遍就是重复区块。 */
    omit?: readonly string[];
    write: (path: readonly string[], value: unknown) => boolean;
    modify?: (path: readonly string[], edit: (current: JsonValue | undefined) => JsonValue) => boolean;
}

/** 字段投影与原生结构：投影随包，结构表第一次用到时读一次。 */
function useMoreSettingsCatalog(): readonly ObjectField[] | null {
    const [fields, setFields] = useState<readonly ObjectField[] | null>(null);
    useEffect(() => {
        let live = true;
        void loadNativeSchema().then(() => {
            if (live) setFields(mapFields());
        });
        return () => {
            live = false;
        };
    }, []);
    return fields;
}

/** 这一个值算不算「已填写」：非零、非空、打开的开关、有项的列表。 */
function filled(value: unknown): boolean {
    if (value == null || value === false || value === 0 || value === '') return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'object') return Object.values(value).some(filled);
    return true;
}

/** 一个原版类型里玩家可改的字段行：已投影成控件的原版字段，随 `only` / `omit` 收窄；字段表还没读完时 `lookup` 为空。 */
export function useMoreSettingsRows(rootType: string, only?: readonly string[], omit?: readonly string[]) {
    const fields = useMoreSettingsCatalog();
    const lookup = useMemo(() => (fields ? objectFieldLookup(fields, rootType) : null), [fields, rootType]);
    const rows = useMemo(
        () =>
            lookup
                ? objectSchemaRows(rootType).filter(
                      row =>
                          objectFieldControl(rootType, row, lookup(row)) !== null &&
                          (!only || only.includes(row.path[0])) &&
                          !omit?.includes(row.path[0]) &&
                          !omit?.includes(row.path.join('.'))
                  )
                : [],
        [lookup, rootType, only, omit]
    );
    return {lookup, rows};
}

export function MoreSettings(props: MoreSettingsProps) {
    const drafts = useContext(MapDraftContext),
        [open, setOpen] = useState(false);
    const changeOpen = (next: boolean) => {
        if (next || !drafts || drafts.commitAll().ok) setOpen(next);
    };
    const zh = getLanguage().startsWith('zh');
    const {lookup, rows} = useMoreSettingsRows(props.rootType, props.only, props.omit);
    const title = mapGroupProps('mapInspector.moreSettings.title').title;
    const filledCount = rows.filter(row => filled(readPath(props.value, row.path))).length;
    return (
        <>
            <SummaryRow
                label={title}
                data-more-settings={props.rootType}
                disabled={!lookup}
                value={lookup ? t('map.moreSettings.summary', {count: rows.length, filled: filledCount}) : t('mapInspector.moreSettings.loading')}
                onClick={() => setOpen(true)}
            />
            {lookup && open ? (
                <DialogShell open onOpenChange={changeOpen} size="xl" flush title={title} className="map-more-settings-dialog">
                    <MoreSettingsBrowser {...props} rows={rows} lookup={lookup} zh={zh} close={() => changeOpen(false)} />
                </DialogShell>
            ) : null}
        </>
    );
}

export function MoreSettingsBrowser({
    rootType,
    value,
    view,
    data,
    owner,
    basePath,
    write,
    modify,
    rows,
    lookup,
    zh,
    zoneContext,
    close
}: MoreSettingsProps & {close: () => void; rows: readonly ObjectSchemaRow[]; lookup: (row: ObjectSchemaRow) => ObjectField | undefined; zh: boolean}) {
    const control = (row: ObjectSchemaRow) => objectFieldControl(rootType, row, lookup(row))!;
    const ownLabel = (row: ObjectSchemaRow) => {
        const field = lookup(row);
        return field ? (zh ? field.nameZh : field.nameEn) : mapControlText(control(row));
    };
    // 同名的两项（例如顶层与嵌套结构里都叫「密码数据」）各自带上所在结构的名字，列表里不出现两个一样的名字。
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(ownLabel(row), (counts.get(ownLabel(row)) ?? 0) + 1);
    const label = (row: ObjectSchemaRow) => {
        const own = ownLabel(row);
        if ((counts.get(own) ?? 0) < 2 || row.path.length < 2) return own;
        const parent = nativeGroupLabel(rootType, String(row.path[0]), lookup);
        // 没有可用的结构名时按出现顺序编号，不把字段路径给玩家看。
        return parent && parent !== own ? parent + ' · ' + own : own + ' ' + (rows.filter(other => ownLabel(other) === own).indexOf(row) + 1);
    };
    const help = (row: ObjectSchemaRow) => {
        const field = lookup(row);
        return field ? (zh ? field.helpZh : field.helpEn) : mapControlHelp(control(row));
    };
    // 分组：顶层字段按常用与高级各一组，每个嵌套结构一组（组名取那个结构字段自己的名字）。
    const groupOf = (row: ObjectSchemaRow) => (row.path.length > 1 ? 'struct:' + row.path[0] : 'root:' + mapControl(control(row)).tier);
    const seen = [...new Set(rows.map(groupOf))],
        groupIds = [...['root:basic', 'root:advanced'].filter(id => seen.includes(id)), ...seen.filter(id => id.startsWith('struct:'))];
    const groups = groupIds.map(id => ({
        id,
        label:
            id === 'root:basic'
                ? t('map.moreSettings.basic')
                : id === 'root:advanced'
                  ? t('map.moreSettings.advanced')
                  : (nativeGroupLabel(rootType, id.slice(7), lookup) ?? t('map.moreSettings.other'))
    }));
    const browserFields: FieldBrowserField[] = rows.map(row => {
        const current = readPath(value, row.path);
        return {
            id: row.path.join('.'),
            group: groupOf(row),
            label: label(row),
            keywords: row.path.join('.'),
            flagged: filled(current),
            render: () => (
                <FieldEditor
                    row={row}
                    control={control(row)}
                    label={label(row)}
                    help={help(row)}
                    value={current}
                    view={view}
                    data={data}
                    owner={owner}
                    basePath={basePath}
                    zoneContext={zoneContext}
                    close={close}
                    modify={modify ? edit => modify(row.path, edit) : undefined}
                    write={next => write(row.path, next)}
                />
            )
        };
    });
    return <FieldBrowser groups={groups} fields={browserFields} flaggedLabel={t('map.moreSettings.filledOnly')} />;
}

function nativeGroupLabel(rootType: string, group: string, lookup: (row: ObjectSchemaRow) => ObjectField | undefined): string | null {
    const field = nativeFieldsOf(rootType).find(row => row.name === group);
    const named = field ? lookup({path: [group], declaringType: rootType, field}) : undefined;
    if (named) return getLanguage().startsWith('zh') ? named.nameZh : named.nameEn;
    // Parent structures need their own heading; a projected child does not imply
    // that the parent has a native.label entry in the field projection.
    const key = `map.moreSettings.group.${group}`;
    return hasMessage(key) ? t(key) : null;
}

function enumLabel(type: string, value: number, name: string | null): string {
    if (type === 'eLocalZoneIndex') return t('mapInspector.moreSettings.zoneNumber', {number: value});
    if (name) {
        const key = `mapInspector.moreSettings.enum.${type}.${name}`;
        if (hasMessage(key)) return t(key);
    }
    return name ?? t('mapInspector.moreSettings.unknownValue');
}
function optionLabel(id: number, name: string, enumType?: string): string {
    if (enumType) {
        const member = nativeEnum(enumType)?.members.find(row => row.value === id);
        if (member) return enumLabel(enumType, id, member.name);
    }
    const label = name.replace(new RegExp(`^${id}\\s*·\\s*`), '').replace(new RegExp(`\\s*·\\s*${id}$`), '');
    return label === 'None' ? t('mapInspector.moreSettings.noneRef') : label;
}
function FieldEditor({
    row,
    control,
    label,
    help,
    value,
    view,
    data,
    owner,
    basePath,
    write,
    modify,
    zoneContext,
    close
}: {
    modify?: (edit: (current: JsonValue | undefined) => JsonValue) => boolean;
    zoneContext?: MoreSettingsProps['zoneContext'];
    close: () => void;
    row: ObjectSchemaRow;
    control: string;
    label: string;
    help?: string;
    value: unknown;
    view: NativeEditingDocument;
    data: NativeGameData;
    owner: NativeSelection;
    basePath: (string | number)[];
    write: (value: unknown) => boolean;
}) {
    const {field} = row,
        path = [...basePath, ...row.path];
    const options = field.kind === 'enum' || field.kind === 'ref' ? scalarOptions({selected: owner, path, value, view, data}) : null;
    if (field.kind === 'list') {
        const sourceZone = zoneContext?.store.doc.project?.zones.find(zone => zone.id === zoneContext.zoneId);
        // Imported native shuttlebox overrides are their own rows; authored system objects only own the absent-override case.
        if (
            isPlacementList(field) ||
            (field.name === 'DumbwaiterPlacements' &&
                field.item?.type === 'DumbwaiterPlacementData' &&
                sourceZone &&
                nativeShuttleboxSource(sourceZone) === 'native')
        )
            return <MapPlacementList field={field.name} label={label} value={value as JsonValue | undefined} write={write} modify={modify} />;
        if (isNativeZoneList(field))
            return (
                <NativeZoneList
                    field={field.name}
                    title={label}
                    value={value as JsonValue | undefined}
                    view={view}
                    data={data}
                    write={write}
                    modify={modify}
                    zoneContext={zoneContext}
                    close={close}
                />
            );
        if (field.name === 'TerminalPlacements' && zoneContext)
            return <TerminalListEntry {...zoneContext} label={label} value={value as JsonValue | undefined} data={data} close={close} />;
        if (zoneContext && nativeZoneListDestination(row.path))
            return (
                <NativeZoneListRoute
                    {...zoneContext}
                    path={row.path}
                    owner={owner}
                    basePath={basePath}
                    label={label}
                    value={value as JsonValue | undefined}
                    write={write}
                    close={close}
                />
            );
        return (
            <NativeValueList
                title={label}
                help={help || undefined}
                field={field}
                value={value as JsonValue | undefined}
                view={view}
                data={data}
                write={write}
                labelOf={(itemType, member) => {
                    const known = mapFields().find(
                        entry =>
                            entry.host === 'map' &&
                            ((entry.block === itemType && entry.path === member) ||
                                (entry.block === owner.type && entry.path === [...row.path, member].join('.')))
                    );
                    return known ? (getLanguage().startsWith('zh') ? known.nameZh : known.nameEn) : undefined;
                }}
            />
        );
    }
    const metadata = mapControl(control);
    if (options)
        return (
            <MapField
                control={control}
                value={String(value ?? 0)}
                popupClassName="map-spawn-select"
                choices={withCurrent(
                    options.map(([id, name]): Choice => [String(id), optionLabel(id, name, field.kind === 'enum' ? field.type : undefined)]),
                    value
                )}
                onCommit={next => write(Number(next))}
            />
        );
    if (field.kind === 'enum') {
        return <MapField control={control} value={String(value ?? 0)} onCommit={next => write(Number(next))} />;
    }
    if (field.kind === 'ref') {
        const target = nativeReferenceTarget(owner.type, path.map(String));
        const blocks = target ? [...(data[target]?.Blocks ?? []), ...(view.blocks[target] ?? [])] : [];
        const choices: Choice[] = [
            ['0', t('mapInspector.moreSettings.noneRef')],
            ...new Map(
                blocks.map(block => [
                    block.persistentID,
                    [
                        String(block.persistentID),
                        target
                            ? (nativeOptionLabel(target, block.persistentID, view, data) ??
                              nativeString(block.name) ??
                              t('mapInspector.moreSettings.unnamedBlock'))
                            : t('mapInspector.moreSettings.unnamedBlock')
                    ] as Choice
                ])
            ).values()
        ];
        const selected = target ? blockFor(view, data, target, Number(value)) : undefined;
        return (
            <div className="contents">
                <MapField
                    control={control}
                    value={String(value ?? 0)}
                    choices={withCurrent(choices, value)}
                    popupClassName="map-spawn-select"
                    onCommit={next => write(Number(next))}
                />
                {target && selected && nativeOptionLabel(target, selected.persistentID, view, data) !== undefined ? (
                    <details className="col-span-full text-ui-sm text-fg-3" data-native-choice-details="">
                        <summary>{t('mapInspector.nativeChoiceDetails')}</summary>
                        <p className="m-0">
                            {target} · {selected.persistentID} · {nativeString(selected.name)}
                        </p>
                    </details>
                ) : null}
            </div>
        );
    }
    if (
        field.kind === 'localizedText' ||
        (row.declaringType === 'ChainedPuzzle' && field.name === 'PublicAlarmName') ||
        (row.declaringType === 'TerminalStartStateData' && field.name === 'PasswordHintText') ||
        (row.declaringType === 'LevelEventWardenIntelData' && field.name === 'IntelMessage')
    ) {
        return (
            <MapNativeTextField
                control={control}
                label={label}
                help={help}
                value={value}
                view={view}
                data={data}
                project={zoneContext?.store.doc.project ?? undefined}
                onCommit={write}
            />
        );
    }
    if (metadata.type === 'boolean') return <MapField control={control} value={value === true} onCommit={write} />;
    if (metadata.type === 'text') return <MapField control={control} value={typeof value === 'string' ? value : ''} onCommit={write} />;
    if (metadata.type === 'number') return <MapField control={control} value={typeof value === 'number' ? value : 0} onCommit={write} />;
    if (field.kind === 'builtin' && field.type === 'Color') return <NativeColorField label={label} value={value} write={write} />;
    if (field.kind === 'builtin' && typeof value === 'object' && value) {
        const vector = value as Record<string, unknown>;
        return (
            <div className="contents" data-more-field={row.path.join('.')}>
                {['x', 'y', 'z', 'w']
                    .filter(axis => axis in vector)
                    .map(axis => (
                        <NumberInput
                            key={axis}
                            label={`${label} ${axis}`}
                            value={typeof vector[axis] === 'number' ? (vector[axis] as number) : 0}
                            onCommit={next => write({...vector, [axis]: next})}
                        />
                    ))}
            </div>
        );
    }
    return (
        <PropertyRow label={label} data-more-field={row.path.join('.')}>
            <PropertyText>{JSON.stringify(value) ?? '—'}</PropertyText>
        </PropertyRow>
    );
}

/** 原版颜色（0 到 1 的 r g b a）：界面是十六进制颜色，透明度原样保留。 */
const channelValue = (channel: unknown) => (typeof channel === 'number' ? channel : 0);
export function NativeColorField({label, value, write}: {label: string; value: unknown; write: (value: unknown) => boolean}) {
    const color = (typeof value === 'object' && value ? value : {}) as Record<string, unknown>,
        alpha = typeof color.a === 'number' ? color.a : 1;
    return (
        <FogColorField
            label={label}
            value={toHex([channelValue(color.r), channelValue(color.g), channelValue(color.b)])}
            onCommit={hex =>
                write({a: alpha, r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255})
            }
        />
    );
}

/** 当前值不在选项里时补一条，数据里的取值不能被下拉吞掉。 */
function withCurrent(choices: Choice[], value: unknown): Choice[] {
    const current = String(value ?? 0);
    return choices.some(choice => (Array.isArray(choice) ? choice[0] : (choice as {value: string}).value) === current)
        ? choices
        : [...choices, [current, t('mapInspector.moreSettings.unknownValue')]];
}

/** 门后区域里属于这扇门的字段：门的类型、进入条件与扫描、检查点、血门、错误警报的关警报终端、门上各时机。 */
export const doorZoneFields = mapFieldSet('doorZoneFields');

/** 由房间、连接和门决定的区域字段：画布按作者摆的房间写，对话框里不出现（写了也会被画布覆盖）。显示编号在区域页自己的输入里改。 */
const canvasDecidedZoneFields: readonly string[] = [
    ...canvasZoneFields,
    'StartPosition_IndexWeight',
    'LightSettings',
    'AliasOverride',
    ...canvasProgressionPuzzleFields.map(field => 'ProgressionPuzzleToEnter.' + field)
];

/** 区域（或门后区域）的“更多原版设置”：写进这个区域在布局块里的那一行。 */
export function ZoneMoreSettings({store, zoneId, only, omit}: {store: MapState; zoneId: string; only?: readonly string[]; omit?: readonly string[]}) {
    const {view, data, mutate} = useNativePanel(store);
    if (!view || !data) return null;
    const binding = view.bindings.zones[zoneId];
    if (!binding) return null;
    const layoutId = view.bindings.layouts[binding.layoutId].id,
        layout = blockFor(view, data, 'LevelLayout', layoutId);
    const rows = nativeObjects(layout?.Zones),
        index = rows.findIndex(row => row.authorId === zoneId);
    if (index < 0) return null;
    return (
        <MoreSettings
            rootType="ExpeditionZoneData"
            zoneContext={{store, zoneId}}
            value={rows[index]}
            view={view}
            data={data}
            owner={{type: 'LevelLayout', id: layoutId}}
            basePath={['Zones', index]}
            only={only}
            omit={[...canvasDecidedZoneFields, ...(omit ?? [])]}
            write={(path, next) =>
                mutate(draft =>
                    editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
                        const zone = nativeObjects(root.Zones).find(row => row.authorId === zoneId);
                        if (!zone) throw Error(t('map.changedProject'));
                        writePath(zone, path, next);
                    })
                )
            }
            modify={(path, edit) =>
                mutate(draft =>
                    editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
                        const zone = nativeObjects(root.Zones).find(row => row.authorId === zoneId);
                        if (!zone) throw Error(t('map.changedProject'));
                        writePath(zone, path, edit(readPath(zone, path) as JsonValue | undefined));
                    })
                )
            }
        />
    );
}

/** Ordinary terminals keep their one canonical editor, selection and creation action. */
function TerminalListEntry({
    store,
    zoneId,
    label,
    value,
    data,
    close
}: {
    store: MapState;
    zoneId: string;
    label: string;
    value: JsonValue | undefined;
    data: NativeGameData;
    close: () => void;
}) {
    const drafts = useContext(MapDraftContext),
        rows = nativeObjects(value);
    return (
        <section className="col-span-full grid min-w-0 gap-2" aria-label={label} data-native-terminal-list={zoneId}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 text-ui font-semibold">
                    {label} <span className="font-mono font-normal text-fg-3">{rows.length}</span>
                </h3>
                <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                        if (drafts && !drafts.commitAll().ok) return;
                        void addTerminalToZone(store, zoneId).then(added => {
                            if (added) close();
                        });
                    }}
                >
                    {t('mapOutline.addCategory')}
                </Button>
            </div>
            {rows.map((row, index) => (
                <SummaryRow
                    key={typeof row.authorId === 'string' ? row.authorId : index}
                    label={t('map.terminalLabel', {n: index + 1})}
                    value={t('map.moreSettings.list.openEditor')}
                    onClick={() =>
                        void store.setSelection({type: 'terminal', id: String(index), roomId: zoneId}).then(ok => {
                            if (ok) close();
                        })
                    }
                />
            ))}
        </section>
    );
}
