import {createContext, useContext, useEffect, useMemo, useState} from 'react';
import {mapObjectReferenceKey, parseMapObjectReference, type MapObjectCategory} from '../../forge/map-object-address.ts';
import type {GraphParameter, JsonValue} from '../../forge/contracts.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {MenuAction} from '../../shared/ui/menu.tsx';
import {PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {logicErrorMessage} from './logic-errors.ts';
import {FieldRow} from './logic-structured-fields.tsx';
import {mapObjectSelectionCategories} from './logic-address-placement.ts';

const text = (key: string, params?: Record<string, unknown>) => t('logic.addressPicker.' + key, params);

/** Which kinds of map object a card can name. A door event names a door, a terminal event a terminal;
 *  the "pick a map object" selector can name any of them. */
const cardCategories: Readonly<Record<string, readonly MapObjectCategory[]>> = {
    'forge.trigger.interaction.door_state': ['door'],
    'forge.trigger.interaction.hold_completed': ['interaction_point'],
    'forge.trigger.interaction.terminal_command': ['terminal', 'uplink'],
    'forge.trigger.interaction.terminal_log_read': ['terminal', 'uplink'],
    'forge.trigger.map.item_pickup': ['item']
};
const allCategories: readonly MapObjectCategory[] = mapObjectSelectionCategories;
/** What a trigger's source option can list. */
export const sourceCategories = (capabilityId: string) => cardCategories[capabilityId] ?? allCategories;
/** A stop-sound card can name the door whose alarm it silences. */
export const alarmSoundCategories: readonly MapObjectCategory[] = ['door'];
/** The kinds of map object a field of a card names, null when it does not name one. A zone resource is picked as the level zone it names. */
export function mapObjectField(
    capabilityId: string,
    field: Pick<GraphParameter, 'id' | 'type' | 'resourceKind'>
): {categories: readonly MapObjectCategory[]; scanDoorsOnly?: boolean} | null {
    if (capabilityId === 'forge.action.presentation.audio_stop' && field.id === 'filter') return {categories: alarmSoundCategories, scanDoorsOnly: true};
    if (field.type === 'resource' && field.resourceKind === 'zone') return {categories: ['zone']};
    return field.type === 'object-address' ? {categories: sourceCategories(capabilityId)} : null;
}

/** One level a behaviour can take its objects from. */
interface LevelSource {
    key: string;
    rundown: string;
    expedition: string;
    name: string;
    project: MapProject;
}
interface Choice {
    value: string;
    label: string;
    category: MapObjectCategory;
}

/** 行为在地图的覆盖层里编辑时，宿主那一关（编辑中的样子）：选择器直接从它挑对象，不再让读者先选关。 */
export const HostLevelContext = createContext<MapProject | null>(null);

/** Every level stored on this device, read once for the picker and closed again. */
async function loadLevels(): Promise<LevelSource[]> {
    const {readSavedRundowns} = await import('../../shared/storage/document-library.ts');
    const {saved, unreadable} = await readSavedRundowns();
    for (const row of unreadable) if (row.error !== undefined) notify(logicErrorMessage(row.error), {id: 'logic-address-levels'});
    return saved.flatMap(({key, rundown}) =>
        rundown.expeditions.map(expedition => ({
            key: key + '\n' + expedition.id,
            rundown: key,
            expedition: expedition.id,
            name: `${rundown.name} · ${expedition.project.name}`,
            project: expedition.project
        }))
    );
}

export function mapObjectChoiceLabel(
    choice: {
        category: MapObjectCategory;
        zone: string;
        layer?: 0 | 1 | 2;
        dimension?: string;
        terminal?: number;
        name?: string;
        serial?: number;
        doorKind?: 'weak' | 'security';
        item?: {itemId: number} | {door: string};
    },
    itemName: (itemId: number) => string
): string {
    const layers = ['mapOutline.objectiveLayerMain', 'mapOutline.objectiveLayerSecondary', 'mapOutline.objectiveLayerOverload'] as const;
    const zone = [choice.dimension, choice.layer === undefined ? undefined : t(layers[choice.layer]), choice.zone].filter(Boolean).join(' · ');
    if (choice.category === 'door') return [choice.name, text(choice.doorKind === 'weak' ? 'weakDoor' : 'door', {zone})].filter(Boolean).join(' · ');
    if (choice.category === 'item')
        return choice.item && 'door' in choice.item
            ? text('itemKey', {door: choice.item.door, room: choice.name ?? '', zone})
            : text('itemNamed', {item: choice.item && 'itemId' in choice.item ? itemName(choice.item.itemId) : '', room: choice.name ?? '', zone});
    if (choice.category === 'terminal') return [text('terminal', {zone, number: choice.terminal ?? 1}), choice.name].filter(Boolean).join(' · ');
    if (choice.category === 'shuttlebox') return text('shuttlebox', {name: choice.name ?? '', zone});
    if (choice.category === 'enemy') return [zone, choice.name || t('map.fixedEnemy')].join(' · ');
    if (choice.category === 'zone') return text('zone', {zone});
    if (choice.category === 'fog_repeller') return [zone, t('mapPackageUi.mapObjectCategoryFogRepeller'), choice.name].filter(Boolean).join(' · ');
    if (choice.category === 'extraction') return [zone, t('mapPackageUi.mapObjectCategoryExtraction'), choice.name].filter(Boolean).join(' · ');
    if (choice.category === 'interaction_point') return text(choice.name ? 'interactionPointNamed' : 'interactionPoint', {name: choice.name ?? '', zone});
    if (choice.category === 'trigger_zone') return choice.name ? text('triggerZoneNamed', {name: choice.name, zone}) : text('triggerZone', {zone});
    return [zone, choice.name || t(`mapLevelObjects.category.${choice.category}`)].join(' · ');
}

/** Card summaries use the same object labels as the picker, never the stored address text. */
export function useMapObjectChoiceLabels(project: MapProject | null): ReadonlyMap<string, string> {
    const language = getLanguage(),
        [loaded, setLoaded] = useState<{project: MapProject; language: string; labels: ReadonlyMap<string, string>} | null>(null);
    useEffect(() => {
        if (!project) return;
        let live = true;
        void Promise.all([import('../../forge/map/map-object-choices.ts'), import('../../forge/map/map-fixed-placement.ts')])
            .then(async ([{mapObjectChoices}, {fixedItemName}]) => {
                const choices = mapObjectChoices(project);
                const names = choices.some(choice => choice.category === 'item')
                    ? await import('../../shared/api/native-item-names.ts')
                          .then(module => module.loadItemNames())
                          .catch(error => {
                              notify(logicErrorMessage(error), {id: 'logic-address-labels'});
                              return new Map<number, string>();
                          })
                    : new Map<number, string>();
                const labels = new Map(
                    choices.map(choice => [choice.address, mapObjectChoiceLabel(choice, itemId => fixedItemName({itemId, publicName: names.get(itemId)}))])
                );
                const current = new Map(choices.map(choice => [mapObjectReferenceKey(choice.address), labels.get(choice.address)!]));
                const visit = (value: unknown): void => {
                    if (typeof value === 'string') {
                        const label = current.get(mapObjectReferenceKey(value));
                        if (label) labels.set(value, label);
                    } else if (value && typeof value === 'object') for (const child of Object.values(value)) visit(child);
                };
                visit(project.behaviors);
                visit(project.mounts);
                if (live) setLoaded({project, language, labels});
            })
            .catch(error => {
                if (live) notify(logicErrorMessage(error), {id: 'logic-address-labels'});
            });
        return () => {
            live = false;
        };
    }, [project, language]);
    return loaded?.project === project && loaded.language === language ? loaded.labels : new Map();
}

/** A map object named by picking it, never by typing its address. The objects come from the level the
 *  behaviour is edited in (HostLevelContext, the map's behaviour overlay); a behaviour on its own picks the level first.
 *  A generator is one of the devices the author placed. The stored value is the one canonical address the plan carries. */
export function MapObjectAddressField({
    capabilityId,
    value,
    label,
    help,
    menu,
    disabled,
    onChange,
    onError,
    allowedCategories,
    scanDoorsOnly = false
}: {
    scanDoorsOnly?: boolean;
    allowedCategories?: readonly MapObjectCategory[];
    capabilityId: string;
    value: JsonValue | undefined;
    label: string;
    help?: string;
    menu?: readonly MenuAction[];
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
    onError: (error: unknown) => void;
}) {
    const categories = allowedCategories ?? cardCategories[capabilityId] ?? allCategories;
    const reference = parseMapObjectReference(value);
    const hosted = useContext(HostLevelContext),
        language = getLanguage();
    const [levels, setLevels] = useState<LevelSource[] | null>(null),
        [chosenLevel, setChosenLevel] = useState<string>('');
    const [attempt, setAttempt] = useState(0);
    const [loaded, setLoaded] = useState<{
        project: MapProject;
        categories: readonly MapObjectCategory[];
        language: string;
        itemNames: ReadonlyMap<number, string>;
        attempt: number;
        choices: Choice[] | null;
    } | null>(null);
    // 物品名先读站内名表（`fixedItemName`，同名物品带颜色或外观后缀）；名表外的物品读原版物品表里的名字，读不到时提示一次、选择器照常可用。
    const [itemNames, setItemNames] = useState<ReadonlyMap<number, string>>(new Map());
    useEffect(() => {
        if (!categories.includes('item')) return;
        let live = true;
        void import('../../shared/api/native-item-names.ts')
            .then(module => module.loadItemNames())
            .then(
                value => {
                    if (live) setItemNames(value);
                },
                error => {
                    if (live) notify(logicErrorMessage(error), {id: 'logic-address-labels'});
                }
            );
        return () => {
            live = false;
        };
    }, [categories]);
    useEffect(() => {
        if (hosted) return;
        let live = true;
        void loadLevels().then(
            rows => {
                if (live) setLevels(rows);
            },
            error => {
                if (live) {
                    setLevels([]);
                    onError(error);
                }
            }
        );
        return () => {
            live = false;
        };
    }, [hosted]);
    const level = useMemo(() => {
        if (hosted) return {project: hosted};
        if (!levels) return null;
        return chosenLevel ? (levels.find(row => row.key === chosenLevel) ?? null) : (levels.find(row => row.project.id === reference?.levelId) ?? null);
    }, [levels, chosenLevel, hosted, reference?.levelId]);
    useEffect(() => {
        if (!level) {
            setLoaded(null);
            return;
        }
        let live = true;
        const source = {project: level.project, categories, language, itemNames, attempt};
        void Promise.all([import('../../forge/map/map-fixed-placement.ts'), import('../../forge/map/map-object-choices.ts')])
            .then(([{fixedItemName}, {mapObjectChoices}]) => {
                if (!live) return;
                setLoaded({
                    ...source,
                    choices: mapObjectChoices(level.project)
                        .filter(choice => categories.includes(choice.category) && (!scanDoorsOnly || choice.hasScan))
                        .map(choice => ({
                            value: choice.address,
                            label: mapObjectChoiceLabel(choice, itemId => fixedItemName({itemId, publicName: itemNames.get(itemId)})),
                            category: choice.category
                        }))
                });
            })
            .catch(error => {
                if (live) {
                    setLoaded({...source, choices: null});
                    onError(error);
                }
            });
        return () => {
            live = false;
        };
    }, [level, categories, itemNames, language, attempt, scanDoorsOnly]);
    const currentSource =
        !!level &&
        loaded?.project === level.project &&
        loaded.categories === categories &&
        loaded.language === language &&
        loaded.itemNames === itemNames &&
        loaded.attempt === attempt;
    const ready = currentSource && loaded.choices !== null,
        choices = ready ? (loaded.choices ?? []) : [],
        failed = currentSource && loaded.choices === null,
        loading = !!level && !ready && !failed;
    const stored = typeof value === 'string' ? value : '',
        key = mapObjectReferenceKey(stored);
    const current = choices.find(choice => mapObjectReferenceKey(choice.value) === key)?.value ?? stored;
    const known = choices.some(choice => choice.value === current);
    const items = [
        {value: '', label: t('logic.unset')},
        ...choices.map(({value, label}) => ({value, label})),
        ...(current && !known
            ? [
                  {
                      value: current,
                      label: ready
                          ? t('mapPackageUi.mapObjectReferenceMissing', {name: reference?.name ?? label})
                          : loading
                            ? t('logic.resourceLoading')
                            : t('logic.resourceChosen')
                  }
              ]
            : [])
    ];
    return (
        <div className="grid min-w-0" data-address-field="">
            {!hosted && (
                <PropertyRow label={text('level')}>
                    <SelectField
                        inline
                        searchable
                        label={text('level')}
                        disabled={disabled || !levels}
                        value={chosenLevel || levels?.find(row => row.project.id === reference?.levelId)?.key || ''}
                        onValueChange={setChosenLevel}
                        items={[{value: '', label: text('chooseLevel')}, ...(levels ?? []).map(row => ({value: row.key, label: row.name}))]}
                    />
                </PropertyRow>
            )}
            <FieldRow label={label} help={help} menu={menu}>
                {level ? (
                    <SelectField
                        inline
                        searchable
                        label={label}
                        disabled={disabled || !ready}
                        value={current}
                        onValueChange={next => onChange(next === '' ? undefined : next)}
                        items={items}
                    />
                ) : (
                    <PropertyText className="text-fg-3">{text('chooseLevelFirst')}</PropertyText>
                )}
            </FieldRow>
            {loading && <PropertyText className="text-fg-3">{t('logic.resourceLoading')}</PropertyText>}
            {failed && (
                <PanelWarning action={{label: t('logic.resourceRetry'), onClick: () => setAttempt(value => value + 1)}}>
                    {t('logic.failure.unknown')}
                </PanelWarning>
            )}
            {ready && !choices.length && <PanelWarning>{text(categories.length ? 'none' : 'typeMismatch')}</PanelWarning>}
        </div>
    );
}
