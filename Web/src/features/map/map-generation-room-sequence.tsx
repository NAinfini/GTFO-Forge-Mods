import {t} from '../../shared/i18n/i18n.ts';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {templateLabel} from '../../forge/map/map-room-labels.ts';
import type {MapProject, MapRoom, NativeRoomTemplate} from '../../forge/map/map-types.ts';
import type {MapGenerationRoomSequenceAddress, MapGenerationZoneOptions} from '../../forge/map/map-generation-options.ts';
import {isRecord} from '../../forge/json.ts';

const key = 'mapEditor.generation.';
const label = (name: string, values: Record<string, unknown> = {}) => t(key + name, values);
type RoomSequence = NonNullable<MapGenerationZoneOptions['rooms']>;
type AddressKind = 'areas' | 'exits';
type AddressRule = {source: string; target: string};
type RecordValue = Record<string, unknown>;

interface AddressItem {
    id: string;
    name: string;
    match: string;
}
interface TemplateAddresses {
    available: boolean;
    areas: AddressItem[];
    exits: AddressItem[];
}
export interface RoomSequenceAddressPair {
    sourcePrefab: string;
    prefab: string;
    sourceName: string;
    targetName: string;
    source: TemplateAddresses;
    target: TemplateAddresses;
    address: MapGenerationRoomSequenceAddress;
}

const record = (value: unknown): RecordValue | undefined => (isRecord(value) ? (value as RecordValue) : undefined);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const same = (left: string | undefined, right: string | undefined) => !!left && !!right && left.toLowerCase() === right.toLowerCase();
const tail = (value: string) => value.split('/').filter(Boolean).at(-1)?.toLowerCase() ?? value.toLowerCase();

function templateFor(templates: readonly NativeRoomTemplate[], prefab: string): NativeRoomTemplate | undefined {
    return templates.find(row => same(row.sourcePrefab, prefab));
}

function playerName(value: unknown, id: string): string | undefined {
    const name = text(value);
    return name && !same(name, id) && !name.includes('/') ? name : undefined;
}

function templateAddresses(template: NativeRoomTemplate | undefined): TemplateAddresses {
    const descriptor = record(record(template)?.descriptor);
    if (!descriptor) return {available: false, areas: [], exits: []};
    const rawAreas = Array.isArray(descriptor.areas) ? descriptor.areas.map(record).filter((row): row is RecordValue => !!row && !!text(row.id)) : [];
    const rawExits = Array.isArray(descriptor.connectors)
        ? descriptor.connectors.map(record).filter((row): row is RecordValue => !!row && row.expanderType === 'plug' && !!text(row.id))
        : [];
    const areas = rawAreas.map((row, index) => {
        const id = text(row.id)!;
        const view = template?.areas?.map(record).find(area => same(text(area?.path) ?? text(area?.id), id));
        return {id, name: playerName(view?.name, id) ?? label('areaName', {letter: String.fromCharCode(65 + index)}), match: tail(id)};
    });
    const exits = rawExits.map((row, index) => {
        const id = text(row.id)!,
            source = record(template?.portalSources?.[id]),
            path = text(source?.path),
            gameObject = record(source?.gameObject);
        const relative = path?.split('/').slice(1).join('/').toLowerCase();
        return {
            id,
            name: playerName(gameObject?.name, id) ?? playerName(path?.split('/').at(-1), id) ?? label('exitName', {n: index + 1}),
            match: relative || id.toLowerCase()
        };
    });
    return {available: true, areas, exits};
}

/** The compiler consumes rooms parent before child. The entry is the already-created root, not a sequence choice. */
function orderedSequenceRooms(project: MapProject, zoneId: string): MapRoom[] {
    const remaining = project.rooms.filter(room => room.zoneId === zoneId && room.id !== project.entryRoomId),
        ordered: MapRoom[] = [];
    while (remaining.length) {
        const next = remaining.findIndex(room => !room.connection || !remaining.some(parent => parent.id === room.connection!.fromRoomId));
        if (next < 0) {
            ordered.push(...remaining);
            break;
        }
        ordered.push(remaining.splice(next, 1)[0]);
    }
    return ordered;
}

function candidate(sequence: RoomSequence, ordinal: number): string | undefined {
    if (!sequence.prefabs.length || (!sequence.cycle && ordinal >= sequence.prefabs.length)) return undefined;
    return sequence.prefabs[sequence.cycle ? ordinal % sequence.prefabs.length : ordinal];
}

function activePairs(project: MapProject, zoneId: string, sequence: RoomSequence): {sourcePrefab: string; prefab: string}[] {
    const pairs = new Map<string, {sourcePrefab: string; prefab: string}>();
    for (const [ordinal, room] of orderedSequenceRooms(project, zoneId).entries()) {
        const sourcePrefab = room.sourcePrefab,
            prefab = candidate(sequence, ordinal);
        if (!sourcePrefab || !prefab || same(sourcePrefab, prefab)) continue;
        const id = sourcePrefab.toLowerCase() + '\0' + prefab.toLowerCase();
        if (!pairs.has(id)) pairs.set(id, {sourcePrefab, prefab});
    }
    return [...pairs.values()];
}

function reconcileRules(previous: readonly AddressRule[] | undefined, source: readonly AddressItem[], target: readonly AddressItem[]): AddressRule[] {
    const sourceIds = new Map<string, number>(),
        targetIds = new Map<string, number>();
    for (const row of source) sourceIds.set(row.id, (sourceIds.get(row.id) ?? 0) + 1);
    for (const row of target) targetIds.set(row.id, (targetIds.get(row.id) ?? 0) + 1);
    const chosen = new Map<string, string>(),
        used = new Set<string>();
    for (const rule of previous ?? []) {
        if (sourceIds.get(rule.source) !== 1 || targetIds.get(rule.target) !== 1 || chosen.has(rule.source) || used.has(rule.target)) continue;
        chosen.set(rule.source, rule.target);
        used.add(rule.target);
    }
    const sourceMatches = new Map<string, number>(),
        targetMatches = new Map<string, number>();
    for (const row of source) sourceMatches.set(row.match, (sourceMatches.get(row.match) ?? 0) + 1);
    for (const row of target) targetMatches.set(row.match, (targetMatches.get(row.match) ?? 0) + 1);
    for (const row of source) {
        if (chosen.has(row.id) || sourceMatches.get(row.match) !== 1 || targetMatches.get(row.match) !== 1) continue;
        const match = target.find(candidate => candidate.match === row.match);
        if (match && !used.has(match.id)) {
            chosen.set(row.id, match.id);
            used.add(match.id);
        }
    }
    return source.flatMap(row => (chosen.has(row.id) ? [{source: row.id, target: chosen.get(row.id)!}] : []));
}

/** Retain only mappings that still belong to an active source/candidate pair and to both current descriptors. */
export function reconcileRoomSequenceAddresses(
    project: MapProject,
    zoneId: string,
    templates: readonly NativeRoomTemplate[],
    sequence: RoomSequence
): RoomSequence {
    const addresses = activePairs(project, zoneId, sequence).map(pair => {
        const previous = sequence.addresses?.find(row => same(row.sourcePrefab, pair.sourcePrefab) && same(row.prefab, pair.prefab));
        const source = templateAddresses(templateFor(templates, pair.sourcePrefab)),
            target = templateAddresses(templateFor(templates, pair.prefab));
        if (!source.available || !target.available)
            return previous ? {...previous, prefab: pair.prefab, sourcePrefab: pair.sourcePrefab} : {prefab: pair.prefab, sourcePrefab: pair.sourcePrefab};
        const areas = reconcileRules(previous?.areas, source.areas, target.areas),
            exits = reconcileRules(previous?.exits, source.exits, target.exits);
        return {prefab: pair.prefab, sourcePrefab: pair.sourcePrefab, ...(areas.length ? {areas} : {}), ...(exits.length ? {exits} : {})};
    });
    return {...sequence, addresses: addresses.length ? addresses : undefined};
}

function roomSequenceAddressPairs(
    project: MapProject,
    zoneId: string,
    templates: readonly NativeRoomTemplate[],
    sequence: RoomSequence
): RoomSequenceAddressPair[] {
    const normalized = reconcileRoomSequenceAddresses(project, zoneId, templates, sequence);
    return activePairs(project, zoneId, normalized).map((pair, index) => {
        const sourceTemplate = templateFor(templates, pair.sourcePrefab),
            targetTemplate = templateFor(templates, pair.prefab);
        return {
            sourcePrefab: pair.sourcePrefab,
            prefab: pair.prefab,
            sourceName: sourceTemplate ? templateLabel(sourceTemplate) : label('roomDetailsUnavailable'),
            targetName: targetTemplate ? templateLabel(targetTemplate) : label('roomDetailsUnavailable'),
            source: templateAddresses(sourceTemplate),
            target: templateAddresses(targetTemplate),
            address: normalized.addresses!.find(row => same(row.sourcePrefab, pair.sourcePrefab) && same(row.prefab, pair.prefab))!
        };
    });
}

function setRoomSequenceAddress(
    project: MapProject,
    zoneId: string,
    templates: readonly NativeRoomTemplate[],
    sequence: RoomSequence,
    sourcePrefab: string,
    prefab: string,
    kind: AddressKind,
    sourceId: string,
    targetId: string
): RoomSequence {
    const normalized = reconcileRoomSequenceAddresses(project, zoneId, templates, sequence),
        addresses = structuredClone(normalized.addresses ?? []);
    const index = addresses.findIndex(row => same(row.sourcePrefab, sourcePrefab) && same(row.prefab, prefab));
    if (index < 0) return normalized;
    const facts = templateAddresses(templateFor(templates, prefab)),
        validTarget = facts[kind].some(row => row.id === targetId);
    const rules = (addresses[index][kind] ?? []).filter(row => row.source !== sourceId && (targetId === '' || row.target !== targetId));
    if (targetId && validTarget) rules.push({source: sourceId, target: targetId});
    if (rules.length) addresses[index][kind] = rules;
    else delete addresses[index][kind];
    return {...normalized, addresses};
}

function MappingRows({
    pair,
    kind,
    sequence,
    project,
    zoneId,
    templates,
    onChange
}: {
    pair: RoomSequenceAddressPair;
    kind: AddressKind;
    sequence: RoomSequence;
    project: MapProject;
    zoneId: string;
    templates: readonly NativeRoomTemplate[];
    onChange: (value: RoomSequence) => void;
}) {
    const rules = pair.address[kind] ?? [],
        used = new Set(rules.map(row => row.target));
    const title = label(kind === 'areas' ? 'areaMappings' : 'exitMappings'),
        choose = label(kind === 'areas' ? 'chooseAreaTarget' : 'chooseExitTarget');
    if (!pair.source[kind].length && !pair.target[kind].length) return null;
    return (
        <section className="grid min-w-0 gap-1" aria-label={title}>
            <h5 className="m-0 text-label font-medium text-fg-2">{title}</h5>
            {pair.source[kind].map(item => {
                const selected = rules.find(row => row.source === item.id)?.target ?? '';
                const choices = [
                    {value: '', label: choose},
                    ...pair.target[kind].map(target => ({
                        value: target.id,
                        label: target.name,
                        disabled: used.has(target.id) && target.id !== selected,
                        hint: used.has(target.id) && target.id !== selected ? label('addressTargetUsed') : undefined
                    }))
                ];
                return (
                    <PropertyRow key={item.id} label={item.name}>
                        <SelectField
                            inline
                            label={item.name}
                            value={selected}
                            items={choices}
                            onValueChange={target =>
                                onChange(setRoomSequenceAddress(project, zoneId, templates, sequence, pair.sourcePrefab, pair.prefab, kind, item.id, target))
                            }
                        />
                    </PropertyRow>
                );
            })}
        </section>
    );
}

export function RoomSequenceAddressFields({
    project,
    zoneId,
    templates,
    sequence,
    onChange
}: {
    project: MapProject;
    zoneId: string;
    templates: readonly NativeRoomTemplate[];
    sequence: RoomSequence;
    onChange: (value: RoomSequence) => void;
}) {
    const pairs = roomSequenceAddressPairs(project, zoneId, templates, sequence);
    if (!pairs.length) return null;
    return (
        <section className="grid min-w-0 gap-3 border-t border-line pt-3" aria-label={label('addressMappings')} data-generation-room-addresses="">
            <h3 className="m-0 text-ui font-medium text-fg-1">{label('addressMappings')}</h3>
            {pairs.map((pair, index) => {
                const available = pair.source.available && pair.target.available;
                const complete =
                    available &&
                    (['areas', 'exits'] as const).every(
                        kind => pair.source[kind].length === pair.target[kind].length && (pair.address[kind]?.length ?? 0) === pair.source[kind].length
                    );
                return (
                    <section
                        key={pair.sourcePrefab + '\0' + pair.prefab}
                        className="grid min-w-0 gap-2 rounded-control border border-line p-2"
                        data-generation-room-address-pair={index}
                    >
                        <h4 className="m-0 text-ui font-medium text-fg-1">{label('addressPair', {source: pair.sourceName, target: pair.targetName})}</h4>
                        {available ? (
                            <>
                                <MappingRows
                                    pair={pair}
                                    kind="areas"
                                    sequence={sequence}
                                    project={project}
                                    zoneId={zoneId}
                                    templates={templates}
                                    onChange={onChange}
                                />
                                <MappingRows
                                    pair={pair}
                                    kind="exits"
                                    sequence={sequence}
                                    project={project}
                                    zoneId={zoneId}
                                    templates={templates}
                                    onChange={onChange}
                                />
                                {!complete ? (
                                    <p role="status" className="m-0 text-ui-sm text-warning">
                                        {label('addressIncomplete')}
                                    </p>
                                ) : null}
                            </>
                        ) : (
                            <p role="status" className="m-0 text-ui-sm text-warning">
                                {label('addressFactsUnavailable')}
                            </p>
                        )}
                    </section>
                );
            })}
        </section>
    );
}
