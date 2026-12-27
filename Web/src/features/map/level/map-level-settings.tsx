import {mapGroupProps, mapControlProps, mapControlsIn} from '../../../forge/map/map-fields.ts';
import {CellNumber, MapField} from '../inspector/map-fields.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {entryNeedsShaft} from '../../../forge/map/map-placement.ts';
import {startLandingMode} from '../../../forge/map/map-entry-landing.ts';
/** 左栏的整关面板内容：任务简报（关卡名与玩家看到的简报文字）、开局（出生房间、初始雾、开局灯光、开局弹药与
 *  生命）和远征平衡。每一项是一组，改动即时写进工程；字段登记在编辑器的草稿里，输错的留在原处并就地提示。 */
import type {ComponentProps} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {SummaryRow} from '../../../shared/ui/panel-section.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '../../../shared/ui/table.tsx';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {nativeObject, nativeNumber} from '../../../forge/map/map-native-values.ts';
import {nativeTextResource} from '../../../forge/map/map-native-text.ts';
import {mapAuthoringLanguage} from '../../../forge/map/map-authoring-language.ts';
import {nameTextOf} from '../../../forge/text-resource.ts';
import {type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {entryRoomPickerStatus} from '../canvas/map-room-picker-model.ts';

import {NativeAuthoring} from '../inspector/map-native-editor.tsx';
import {openLevelTeleportTemplate} from '../inspector/map-behavior-picker.tsx';
import {mainObjective} from '../../../forge/map/map-starting-waves.ts';
import {StartupLightField} from './map-startup-panel.tsx';
import type {MapState} from '../state/map-state.ts';
import {vanillaPlayerValue} from '../../../forge/map/rundown-player.ts';
import {useVanillaPlayer} from '../library/rundown-player.tsx';
import {MapNativeTextField} from '../inspector/map-native-text-field.tsx';
import {MoreSettings} from '../inspector/map-more-settings.tsx';
import {rundownDecidedUnlockFields} from '../../../forge/map/rundown-unlock.ts';
import {NativeBlocksSettings} from './map-native-blocks.tsx';
import {writePath} from '../../../forge/map/object-field-paths.ts';

// ---------------------------------------------------------------------------
// 任务简报
// ---------------------------------------------------------------------------

/** 简报写了几段：关卡名加原版简报的每一段，非空才算写了。 */
export function briefingProgress(project: MapProject, game: NativeEditingDocument, data: NativeGameData): {filled: number; total: number} {
    const filled = mapControlsIn('level.briefing').filter(control => {
        // Invalid references are reported beside their editor and cannot count as completed copy.
        try {
            return Object.values(nativeTextResource(game, data, nativeObject(game.level.Descriptive)?.[control.path!])?.texts ?? {}).some(text => text?.trim());
        } catch {
            return false;
        }
    }).length;
    return {filled: filled + (project.name.trim() ? 1 : 0), total: mapControlsIn('level.briefing').length + 1};
}

/** 这一关的全部原版设置（预计时长之外的选关显示、单人与大厅、环境、结算画面）：写进关卡层，基本项在上面各页，其余在这里。 */
export function LevelMoreSettings({store}: {store: MapState}) {
    return (
        <NativeAuthoring store={store}>
            {({game, data, mutate}) => (
                <MoreSettings
                    rootType="ExpeditionInTierData"
                    omit={rundownDecidedUnlockFields}
                    value={game.level}
                    view={game}
                    data={data}
                    owner={{type: 'Rundown', id: 0}}
                    basePath={[]}
                    write={(path, next) =>
                        mutate(draft => {
                            writePath(draft.level, path, next);
                        })
                    }
                />
            )}
        </NativeAuthoring>
    );
}

/** 任务简报：关卡名在最上面，其余是原版简报的每一段文字。名称一行写下，长文字整行。 */
export function BriefingPanel({store}: {store: MapState}) {
    const project = store.doc.project;
    if (!project) return null;
    return (
        <NativeAuthoring store={store}>
            {({game, data, mutate}) => (
                <>
                    <div className="contents" data-briefing-field="name">
                        <MapNativeTextField
                            control="map-level-settings.name"
                            view={game}
                            data={data}
                            value={nameTextOf(project, mapAuthoringLanguage())}
                            onCommit={value => void store.command('level.rename', {name: value})}
                        />
                    </div>
                    {[...mapControlsIn('level.briefing'), ...mapControlsIn('level.select')].map(control => (
                        <div key={control.path} className="contents" data-briefing-field={control.path}>
                            <MapNativeTextField
                                control={control.key}
                                colors
                                view={game}
                                data={data}
                                project={project}
                                value={nativeObject(game.level.Descriptive)?.[control.path!]}
                                onCommit={next =>
                                    mutate(draft => {
                                        const descriptive = nativeObject(draft.level.Descriptive) ?? {};
                                        descriptive[control.path!] = next;
                                        draft.level.Descriptive = descriptive;
                                    })
                                }
                            />
                        </div>
                    ))}
                    <LevelMoreSettings store={store} />
                    <NativeBlocksSettings store={store} />
                </>
            )}
        </NativeAuthoring>
    );
}

// ---------------------------------------------------------------------------
// 开局
// ---------------------------------------------------------------------------

const overrideValue = (game: NativeEditingDocument, field: string, fallback: number) =>
    nativeNumber(nativeObject(game.level.SpecialOverrideData)?.[field]) ?? fallback;
const ammoValue = (game: NativeEditingDocument, field: string) => overrideValue(game, field, 1);
const entryName = (store: MapState) => {
    const project = store.doc.project!,
        room = project.rooms.find(row => row.id === project.entryRoomId);
    return room ? roomTitle(project, room, store.doc.nativeTemplates) : t('map.entryUnavailable');
};

/** 开局全局灯光：改完要马上在 3D 里看，所以留在不选中对象时的检查器「设置」里，不进弹窗。 */
export function StartupLightPanel({store}: {store: MapState}) {
    if (!store.doc.project) return null;
    return (
        <NativeAuthoring store={store}>
            {({game, data, mutate}) => {
                const main = mainObjective(game, data);
                return main ? (
                    <div className="grid min-w-0 gap-0.5" data-startup-detail="lights">
                        <StartupLightField objective={main.objective} objectiveId={main.objectiveId} data={data} mutate={mutate} />
                    </div>
                ) : null;
            }}
        </NativeAuthoring>
    );
}

/** 出生：起始房间（任意房间；不是电梯井时导出补一口接在它门口的井）、全队降落在哪（任意房间，进那间房的侧栏改点和朝向）、落地后再传送到别处。 */
export function StartupEntryFields({store}: {store: MapState}) {
    const project = store.doc.project;
    if (!project) return null;
    const blocked = entryRoomPickerStatus(project, store.doc.entryTemplates());
    const landing = project.entryLanding,
        landingRoom = landing ? project.rooms.find(row => row.id === landing.roomId) : undefined;
    const landingTarget = landingRoom?.id ?? project.entryRoomId,
        entryRoom = project.rooms.find(row => row.id === project.entryRoomId);
    return (
        <div className="grid min-w-0 gap-2" data-level-section="startup" data-startup-detail="entry">
            <SimpleTooltip label={blocked || t('map.replacement.action')}>
                <span className="block" tabIndex={blocked ? 0 : undefined}>
                    <SummaryRow
                        id="native-start"
                        label={mapGroupProps('map.entryRoom').title}
                        value={entryName(store)}
                        disabled={!!blocked}
                        onClick={() => store.replaceEntry()}
                    />
                </span>
            </SimpleTooltip>
            <SummaryRow
                id="native-landing"
                data-startup-detail="landing"
                label={t('mapExtraction.landingTitle')}
                disabled={!landingTarget}
                value={
                    landingRoom
                        ? roomTitle(project, landingRoom, store.doc.nativeTemplates)
                        : startLandingMode(project) === 'players'
                          ? t('mapExtraction.landingStylePlayers')
                          : t(entryRoom && entryNeedsShaft(entryRoom, store.doc.nativeTemplates) ? 'mapExtraction.landingShaft' : 'mapExtraction.landingNative')
                }
                onClick={() => {
                    if (landingTarget) void store.setSelection({type: 'room', id: landingTarget, roomId: landingTarget});
                }}
            />
            <div className="flex min-w-0 items-center gap-1" data-startup-detail="start-elsewhere">
                <SummaryRow
                    id="native-start-elsewhere"
                    className="min-w-0 flex-1"
                    label={t('mapLevel.startElsewhere')}
                    value={t('mapLevel.startElsewhereAction')}
                    onClick={() => openLevelTeleportTemplate(store)}
                />
                <FieldHelp text={t('mapLevel.startElsewhereHelp')} />
            </div>
        </div>
    );
}

/** 开局生命与感染：每位玩家进关那一刻的值，都是这一关自己的原版开局字段。原版 109 关都是满血，108 关不带感染；
 *  两项都按 0–1 的比例存，界面上写百分比。三种开局弹药在 `StartAmmoTable`。 */
export function StartupVitalsFields({store}: {store: MapState}) {
    if (!store.doc.project) return null;
    return (
        <NativeAuthoring store={store}>
            {({game, mutate}) => (
                <div className="grid min-w-0 gap-0.5" data-startup-detail="vitals">
                    {mapControlsIn('startup.vitals').map(control => {
                        const field = control.path!,
                            fallback = control.default!;
                        return (
                            <MapField
                                key={field}
                                control={control.key}
                                value={Math.round(overrideValue(game, field, fallback) * 100)}
                                onCommit={value =>
                                    mutate(draft => {
                                        const overrides = nativeObject(draft.level.SpecialOverrideData) ?? {};
                                        overrides[field] = value / 100;
                                        draft.level.SpecialOverrideData = overrides;
                                    })
                                }
                            />
                        );
                    })}
                </div>
            )}
        </NativeAuthoring>
    );
}

/** 开局弹药：每种弹药一行，倍率可改，旁边是按 Rundown 基础值算出的实际开局数。 */
export function StartAmmoTable({store}: {store: MapState}) {
    const vanilla = useVanillaPlayer(store.signal);
    if (!store.doc.project) return null;
    const ammoBases = ['AmmoStandardInitial', 'AmmoSpecialInitial', 'AmmoClassInitial'];
    const player = store.doc.rundown?.player;
    return (
        <NativeAuthoring store={store}>
            {({game, mutate}) => (
                <div className="min-w-0" data-startup-detail="ammo">
                    <Table
                        aria-label={mapGroupProps('mapGameUi.startingAmmoForEachPlayer').title}
                        className="table-fixed"
                        containerProps={{className: 'min-w-0'} as ComponentProps<'div'>}
                    >
                        <TableHeader>
                            <TableRow className="hover:bg-transparent">
                                <TableHead className="text-ui-sm font-medium" />
                                <TableHead className="w-[5.5rem] text-right text-ui-sm font-medium">{t('mapLevel.ammoMultiplier')}</TableHead>
                                <TableHead className="w-[5.5rem] text-right text-ui-sm font-medium">{t('mapLevel.ammoActual')}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {mapControlsIn('startup.ammo').map((control, index) => {
                                const field = control.path!,
                                    props = mapControlProps(control.key),
                                    value = ammoValue(game, field);
                                const rawBase = player?.[ammoBases[index]] ?? vanillaPlayerValue(vanilla, ammoBases[index]),
                                    base = typeof rawBase === 'number' ? rawBase : undefined;
                                return (
                                    <TableRow
                                        key={field}
                                        className="h-auto hover:bg-transparent"
                                        data-editor-field={control.key}
                                        data-map-control={control.key}
                                    >
                                        <TableCell className="truncate py-0.5 pr-2 text-fg-2">{props.label}</TableCell>
                                        <TableCell className="py-0.5">
                                            <CellNumber
                                                label={props.label}
                                                value={value}
                                                min={props.min}
                                                max={props.max}
                                                warnMin={props.warnMin}
                                                warnMax={props.warnMax}
                                                step={props.step}
                                                integer={props.integer}
                                                className="h-field"
                                                onCommit={next =>
                                                    mutate(draft => {
                                                        const overrides = nativeObject(draft.level.SpecialOverrideData) ?? {};
                                                        overrides[field] = next;
                                                        draft.level.SpecialOverrideData = overrides;
                                                    })
                                                }
                                            />
                                        </TableCell>
                                        <SimpleTooltip
                                            label={
                                                base === undefined
                                                    ? t('mapLevel.ammoBaseUnavailable')
                                                    : t('mapLevel.ammoEffective', {
                                                          actual: Number((base * value).toFixed(1)),
                                                          unit: t(index === 2 ? 'mapLevel.ammoUnitTool' : 'mapLevel.ammoUnitRounds'),
                                                          base,
                                                          multiplier: value
                                                      })
                                            }
                                        >
                                            <TableCell className="py-0.5 text-right tabular-nums text-fg-1">
                                                {base === undefined ? '—' : Number((base * value).toFixed(1))}
                                            </TableCell>
                                        </SimpleTooltip>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </div>
            )}
        </NativeAuthoring>
    );
}
