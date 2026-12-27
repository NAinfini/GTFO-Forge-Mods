/** 添加对话框的五组目录；点击与拖放只预填同一添加会话。 */
import {useEffect, useState, type DragEvent, type ReactNode} from 'react';
import {Blocks, Box, Terminal, SquareDashedMousePointer, DoorOpen, Type, Image as ImageIcon} from 'lucide-react';
import {getLanguage, t, localized} from '../../../shared/i18n/i18n.ts';
import {Input} from '../../../shared/ui/input.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {bulkheadKeyItemId, defaultFixedItemAmount, fixedItemName, fixedItemUsesText} from '../../../forge/map/map-fixed-placement.ts';
import {mapEnemyFamilies} from '../../../forge/map/map-enemy-candidates.ts';
import {authoringFields, useMapStore, type MapState} from '../state/map-state.ts';
import {MapEnemyIcon, MapItemIcon, MapPreviewIcon, keycardArtForLabel} from '../map-object-icons.tsx';
import {useWorkCaptureImages, useWorkCaptureFailures} from '../../../shared/ui/work-capture-images.ts';
import {documentKeyId} from '../../../shared/storage/document-store.ts';
import {workshopStateSchema} from '../../../forge/equipment/workshop-data.ts';
import {isMissionItem} from '../../../forge/map/map-spawn-lists.ts';
import {taskDeviceKinds, taskRoles} from '../../../forge/map/map-task-roles.ts';
import {PALETTE_DRAG, setPaletteDrag, paletteEntryModes, type PaletteEntry} from './map-place-actions.tsx';
import {startDragPreview} from '../canvas/map-drag-preview.ts';
import {useEnemyMapLibrary} from '../../enemy-editor/enemy-map-library.ts';
import {prototypeById} from '../../../forge/enemy/enemy-editor-model.ts';
import {officialEnemyType} from '../../../forge/map/map-enemy-mounts.ts';
import {loadSentryGear} from '../inspector/map-system-objects.tsx';
import {equipmentReferenceKey} from '../../../forge/rundown-equipment-reference.ts';
import type {PlaceCategory} from './map-place-category.ts';
import {placedModelPrototypes} from '../../../forge/map/map-placed-model.ts';
import {bulkheadDoorZone, zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {Tooltip, TooltipContent, TooltipTrigger} from '../../../shared/ui/tooltip.tsx';
import {mapCarryItemId} from '../../../forge/map/map-carry-items.ts';
import {templateCopy} from '../../../forge/template-library.ts';
import {mechanismCatalog} from '../mechanism-catalog.ts';
import {errorMessage} from '../../../forge/json.ts';
const tr = (key: string, params?: Record<string, unknown>) => t('mapPlacement.' + key, params as never);

const categoryTitle = (category: PlaceCategory) =>
    category === 'shuttleboxes'
        ? t('mapShell.systemObjects.kinds.shuttlebox')
        : category === 'devices'
          ? t('mapNativePlacementUi.devices')
          : tr('category.' + category);

interface TileGroup {
    id: 'vanilla' | 'mine';
    entries: Tile[];
}
interface Tile {
    entry: PaletteEntry;
    detail?: string;
    thumb: ReactNode;
    disabled?: string;
}
type SentryGear = Awaited<ReturnType<typeof loadSentryGear>>;
function tiles(
    store: MapState,
    category: PlaceCategory,
    library: ReturnType<typeof useEnemyMapLibrary>['library'],
    sentries: SentryGear | null,
    equipmentImages: ReadonlyMap<string, string>,
    equipmentFailures: ReadonlyMap<string, string>,
    enemyImages: ReadonlyMap<string, string>,
    enemyFailures: ReadonlyMap<string, string>
): TileGroup[] {
    const project = store.doc.project!,
        catalog = store.doc.itemCatalog ?? [];
    const mine = new Set(store.doc.consumables.map(row => row.entry.itemId));
    const item = (row: (typeof catalog)[number], work?: MapState['doc']['consumables'][number]): Tile => ({
        entry: {
            kind: 'item',
            id: work ? 'work:' + equipmentReferenceKey(work.item.reference) : 'item:' + row.itemId,
            itemId: row.itemId,
            amount: defaultFixedItemAmount(row.amount),
            title: fixedItemName(row),
            ...(work ? {mine: true, reference: work.item.reference} : {})
        },
        detail: fixedItemUsesText(row.amount),
        thumb: (
            <MapItemIcon
                itemId={work?.state.item ?? row.itemId}
                capture={work ? equipmentImages.get(documentKeyId(work.item.reference.documentKey)) : undefined}
                failure={work ? equipmentFailures.get(documentKeyId(work.item.reference.documentKey)) : undefined}
            />
        )
    });
    switch (category) {
        case 'models':
            return [
                {
                    id: 'vanilla',
                    entries: [
                        {entry: {kind: 'model-picker', id: 'model:source', title: t('mapInspector.placedModel.chooseSource')}, thumb: <Box />},
                        {entry: {kind: 'text-sign', id: 'media:text-sign', title: t('mapAdd.sign')}, thumb: <Type />},
                        {entry: {kind: 'image-board', id: 'media:image-board', title: t('mapAdd.image')}, thumb: <ImageIcon />},
                        ...placedModelPrototypes.map(
                            (row): Tile => ({
                                entry: {kind: 'model', id: 'model:' + row.id, prototypeId: row.id, title: t('mapInspector.placedModel.prototype.' + row.id)},
                                thumb: <MapItemIcon kind={row.id} />
                            })
                        )
                    ]
                }
            ];
        case 'containers':
            return [
                {
                    id: 'vanilla',
                    entries: (['box', 'locker'] as const).map(containerType => ({
                        entry: {kind: 'container', id: 'container:' + containerType, containerType, title: tr('container.' + containerType)},
                        thumb: <MapItemIcon kind={containerType} />
                    }))
                }
            ];
        case 'enemies': {
            const vanilla = mapEnemyFamilies(store.doc.catalog)
                .filter(row => row.fixed || row.random)
                .map(
                    (row): Tile => ({
                        entry: {kind: 'enemy', id: 'enemy:' + row.family, family: row.family, title: localized(row.name)},
                        detail: row.random ? undefined : t('mapAdd.fixedOnly'),
                        thumb: <MapEnemyIcon family={row.family} />
                    })
                );
            const works: Tile[] = [];
            for (const work of library?.works ?? []) {
                const prototype = prototypeById(library!.sources.profile, work.draft.prototypeId);
                const type = officialEnemyType(work.draft.sourceVariant?.enemyIdText ?? prototype?.native.primaryEnemyIdText);
                if (type?.spawnable && type.family)
                    works.push({
                        entry: {kind: 'enemy', id: 'work:' + work.draft.id, workId: work.draft.id, family: type.family, title: work.draft.name},
                        thumb: <MapEnemyIcon family={type.family} capture={enemyImages.get(work.draft.id)} failure={enemyFailures.get(work.draft.id)} />
                    });
            }
            return [
                {id: 'vanilla', entries: vanilla},
                {id: 'mine', entries: works}
            ];
        }
        case 'supplies':
            return [{id: 'vanilla', entries: catalog.filter(row => row.category === 'resource' && !mine.has(row.itemId)).map(row => item(row))}];
        case 'consumables':
            return [
                {
                    id: 'vanilla',
                    entries: catalog.filter(row => !isMissionItem(row) && row.category !== 'resource' && !mine.has(row.itemId)).map(row => item(row))
                },
                {id: 'mine', entries: store.doc.consumables.map(work => item(work.entry, work))}
            ];
        case 'mission': {
            const carry = new Set((store.doc.rundown?.carryItems ?? []).map(mapCarryItemId));
            const own: Tile[] = [
                ...catalog.filter(row => carry.has(row.itemId)).map(row => item(row)),
                {entry: {kind: 'carry-item-new', id: 'carry-item:new', title: t('mapAdd.newCarryItem')}, thumb: <Box />}
            ];
            return [
                {
                    id: 'vanilla',
                    entries: [
                        ...catalog
                            .filter(row => isMissionItem(row) && !mine.has(row.itemId) && !carry.has(row.itemId))
                            .map(row => (row.itemId === bulkheadKeyItemId ? {...item(row), detail: t('mapNativePlacementUi.bulkheadKeyHelp')} : item(row))),
                        ...project.doors
                            .filter(door => zoneForDoor(project, door.id) && !bulkheadDoorZone(project, door.id))
                            .map((door): Tile => {
                                const title = t('map.fixedDoorKeyLabel', {door: door.name});
                                return {
                                    entry: {kind: 'door-key-flow', id: 'key-flow:' + door.id, doorId: door.id, title},
                                    detail: t(door.keyRequired ? 'mapNativePlacementUi.doorKeyConfigured' : 'mapNativePlacementUi.doorKeyConfigure'),
                                    thumb: <MapItemIcon kind={keycardArtForLabel(title)} />
                                };
                            })
                    ]
                },
                {id: 'mine', entries: own}
            ];
        }
        case 'devices': {
            const task = taskDeviceKinds.map((device): Tile => {
                const roles = taskRoles(project, device).length;
                return {
                    entry: {kind: 'task', id: 'task:' + device, device, title: t('mapProject.fixed_object_label_' + device.replace('-', '_'))},
                    detail: roles
                        ? t('mapShell.place.deviceRoles', {count: roles})
                        : device === 'generator'
                          ? t('mapFlow.task.generatorPurpose')
                          : t('mapFlow.task.createTask', {device: t('mapProject.fixed_object_label_' + device.replace('-', '_'))}),
                    thumb: <MapItemIcon kind={device === 'generator' || device === 'generator-cluster' ? 'generator' : device === 'hsu' ? 'hsu' : 'terminal'} />
                };
            });
            const common: Tile[] = [
                {
                    entry: {kind: 'terminal', id: 'device:terminal', title: t('mapNativePlacementUi.ordinaryTerminal')},
                    detail: t('mapNativePlacementUi.ordinaryTerminalHelp'),
                    thumb: <Terminal />
                },
                {entry: {kind: 'trigger', id: 'device:trigger', title: t('mapAdd.trigger')}, thumb: <SquareDashedMousePointer />},
                {entry: {kind: 'controller', id: 'device:controller', title: t('mapAdd.controller')}, thumb: <DoorOpen />},
                {
                    entry: {kind: 'interaction', id: 'device:interaction-control', prototypeId: 'station-control', title: t('mapAdd.interaction')},
                    detail: t('mapNativePlacementUi.interactionControlHelp'),
                    thumb: <MapItemIcon kind="station-control" />
                }
            ];
            return [{id: 'vanilla', entries: [...common, ...task]}];
        }
        case 'mechanism':
            return [
                {
                    id: 'vanilla',
                    entries: mechanismCatalog().mechanisms.map(
                        (row): Tile => ({
                            entry: {kind: 'mechanism', id: 'mechanism:' + row.id, mechanismId: row.id, title: templateCopy(row.label)},
                            detail: templateCopy(row.description),
                            thumb: <Blocks />
                        })
                    )
                }
            ];
        case 'shuttleboxes':
            return [
                {
                    id: 'vanilla',
                    entries: [
                        {
                            entry: {kind: 'shuttlebox', id: 'shuttlebox', title: t('mapShell.systemObjects.kinds.shuttlebox')},
                            detail: tr('modeRandom'),
                            thumb: <MapItemIcon kind="shuttlebox" />
                        }
                    ]
                }
            ];
        case 'sentries': {
            const thumbnail = (id: number) => sentries?.catalog.templates.find(row => row.id === id)?.thumbnail ?? undefined;
            return [
                {
                    id: 'vanilla',
                    entries: (sentries?.gear ?? []).map(
                        (row): Tile => ({
                            entry: {kind: 'sentry', id: 'sentry:' + row.id, gearId: row.id, title: row.name},
                            thumb: <MapPreviewIcon thumbnail={thumbnail(row.id)} label={row.name} />
                        })
                    )
                },
                {
                    id: 'mine',
                    entries: (sentries?.tools ?? []).map(({item}): Tile => {
                        const state = workshopStateSchema.parse(item.state),
                            id = documentKeyId(item.reference.documentKey);
                        return {
                            entry: {
                                kind: 'sentry',
                                id: 'sentry-tool:' + equipmentReferenceKey(item.reference),
                                title: item.name,
                                tool: {item, catalog: sentries!.catalog}
                            },
                            thumb: (
                                <MapPreviewIcon
                                    thumbnail={thumbnail(state.templateId)}
                                    label={item.name}
                                    capture={id ? equipmentImages.get(id) : undefined}
                                    failure={id ? equipmentFailures.get(id) : undefined}
                                />
                            )
                        };
                    })
                }
            ];
        }
    }
}

const addGroups = ['supplies', 'enemies', 'devices', 'display', 'mechanism'] as const;
export type MapAddGroup = (typeof addGroups)[number];
const categoriesFor: Record<MapAddGroup, readonly PlaceCategory[]> = {
    supplies: ['supplies', 'consumables', 'mission', 'containers'],
    enemies: ['enemies'],
    devices: ['devices', 'sentries', 'shuttleboxes'],
    display: ['models'],
    mechanism: ['mechanism']
};
const groupFor = (category?: PlaceCategory): MapAddGroup => addGroups.find(group => categoriesFor[group].includes(category!)) ?? 'supplies';

export function MapAddCatalog({store, category, onChoose}: {store: MapState; category?: PlaceCategory; onChoose: (entry: PaletteEntry) => void}) {
    useMapStore(store, s => [...authoringFields(s), s.doc.itemCatalog, s.doc.catalog, s.doc.consumables] as const);
    const [group, setGroup] = useState<MapAddGroup>(() => groupFor(category)),
        [search, setSearch] = useState('');
    const library = useEnemyMapLibrary(),
        [sentries, setSentries] = useState<SentryGear | null>(null),
        [sentryError, setSentryError] = useState('');
    const query = search.trim().toLocaleLowerCase(),
        needsSentries = group === 'devices' || !!query;
    const equipmentImages = useWorkCaptureImages('weapon'),
        equipmentFailures = useWorkCaptureFailures('weapon'),
        enemyImages = useWorkCaptureImages('enemy'),
        enemyFailures = useWorkCaptureFailures('enemy');
    useEffect(() => {
        void store.doc.loadItemCatalog().catch(store.report);
    }, [store]);
    useEffect(() => {
        if (!needsSentries || sentries) return;
        let live = true;
        void loadSentryGear().then(
            rows => {
                if (live) setSentries(rows);
            },
            error => {
                if (live) setSentryError(errorMessage(error));
            }
        );
        return () => {
            live = false;
        };
    }, [needsSentries, sentries]);
    if (!store.doc.project) return null;
    const categories = query ? addGroups.flatMap(id => categoriesFor[id]) : categoriesFor[group];
    const sections = categories.flatMap(category =>
        tiles(store, category, library.library, sentries, equipmentImages, equipmentFailures, enemyImages, enemyFailures).map(section => ({
            ...section,
            category,
            entries: section.entries.filter(
                row =>
                    !query ||
                    [row.entry.title, row.detail, categoryTitle(category), t('mapAdd.aliases.' + category)].join(' ').toLocaleLowerCase().includes(query)
            )
        }))
    );
    const drag = (entry: PaletteEntry) => (event: DragEvent<HTMLButtonElement>) => {
        setPaletteDrag({entry, mode: paletteEntryModes(store, entry)[0] ?? 'fixed'});
        event.dataTransfer.setData(PALETTE_DRAG, entry.id);
        event.dataTransfer.effectAllowed = 'copy';
        startDragPreview(event);
    };
    // 结构：一行分类（分段）+ 搜索，下面按小类列条目，条目按宽度排多列；外观等弹窗统一规范到了再改。
    return (
        <div className="grid min-w-0 content-start gap-3 p-3" data-map-add-catalog="">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
                <ToggleGroup
                    variant="segmented"
                    aria-label={t('mapAdd.groups')}
                    value={[group]}
                    onValueChange={values => {
                        const next = values[0] as MapAddGroup | undefined;
                        if (next && addGroups.includes(next)) {
                            setGroup(next);
                            setSearch('');
                        }
                    }}
                >
                    {addGroups.map(id => (
                        <ToggleGroupItem key={id} value={id} data-add-group={id}>
                            {t('mapAdd.group.' + id)}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
                <Input
                    className="min-w-40 flex-1"
                    aria-label={t('mapAdd.search')}
                    placeholder={t('mapAdd.search')}
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    data-map-add-search=""
                />
            </div>
            {sections.map(section =>
                section.entries.length ? (
                    <section key={section.category + section.id} className="grid min-w-0 gap-1.5">
                        <h3 className="m-0 text-ui-sm font-medium text-fg-2">
                            {categoryTitle(section.category)}
                            {section.id === 'mine' ? ' · ' + tr('groupMine') : ''}
                        </h3>
                        <ul
                            className="m-0 grid min-w-0 list-none grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-1 p-0"
                            aria-label={categoryTitle(section.category)}
                        >
                            {section.entries.map(({entry, thumb, detail, disabled}) => (
                                <li key={entry.id} className="min-w-0">
                                    <Tooltip disabled={!disabled}>
                                        <TooltipTrigger render={<span className={disabled ? 'block cursor-not-allowed' : 'block'} />}>
                                            <button
                                                type="button"
                                                data-palette-entry={entry.id}
                                                disabled={!!disabled}
                                                draggable={
                                                    !disabled &&
                                                    entry.kind !== 'mechanism' &&
                                                    entry.kind !== 'door-key-flow' &&
                                                    entry.kind !== 'model-picker' &&
                                                    entry.kind !== 'carry-item-new'
                                                }
                                                onClick={() => onChoose(entry)}
                                                onDragStart={drag(entry)}
                                                onDragEnd={() => setPaletteDrag(null)}
                                                className="flex min-h-14 w-full min-w-0 items-center gap-2 rounded-control px-2 py-1.5 text-left text-inherit outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-55"
                                            >
                                                <span
                                                    data-drag-art=""
                                                    className="map-place-thumb flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-key bg-stage-3d"
                                                >
                                                    {thumb}
                                                </span>
                                                <span className="grid min-w-0 gap-0.5">
                                                    <span className="text-ui-sm text-fg-1 [overflow-wrap:anywhere]">{entry.title}</span>
                                                    {detail && !disabled ? (
                                                        <span className="text-ui-sm text-fg-3 [overflow-wrap:anywhere]">{detail}</span>
                                                    ) : null}
                                                </span>
                                            </button>
                                        </TooltipTrigger>
                                        <TooltipContent>{disabled}</TooltipContent>
                                    </Tooltip>
                                </li>
                            ))}
                        </ul>
                    </section>
                ) : null
            )}
            {!sections.some(section => section.entries.length) ? <p className="m-0 text-ui-sm text-fg-3">{t('mapAdd.empty')}</p> : null}
            {library.error && (group === 'enemies' || query) ? (
                <p role="alert" className="m-0 text-ui-sm text-danger">
                    {t('enemy.mapLibraryUnavailable')}
                </p>
            ) : null}
            {needsSentries && sentryError ? (
                <p role="alert" className="m-0 text-ui-sm text-danger">
                    {tr('sentryError', {detail: sentryError})}
                </p>
            ) : null}
        </div>
    );
}
