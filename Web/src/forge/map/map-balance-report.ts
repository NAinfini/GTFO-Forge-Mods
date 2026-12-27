import {assertForgeJson, isFiniteNumber, isRecord} from '../json.ts';
import type {EnemyPreset} from '../enemy/enemy-presets.ts';
import {isRelative, isRelativeFile} from '../lib/posix-path.ts';

/** Authoring estimates use the same pinned anatomy as the enemy workshop.
 * Native values and their extraction provenance are recorded in the vanilla catalog.
 * Hit weights are author assumptions, not native probabilities. No runtime log change. */
export const balanceHitSource = {
    gameRevision: 34873,
    anatomy: 'Web/src/forge/enemy/enemy-defaults.ts',
    values: 'catalog/authoring/vanilla-values.json',
    provenance: 'Tools/Models/build-enemy-authoring-profiles.py'
} as const;
export function balanceHitParts(preset: EnemyPreset, shares: Record<string, number>) {
    if (
        Object.keys(shares).length !== preset.parts.length ||
        preset.parts.some(part => !Object.hasOwn(shares, part.id)) ||
        Object.values(shares).some(value => !Number.isFinite(value) || value < 0 || value > 1) ||
        Math.abs(Object.values(shares).reduce((sum, value) => sum + value, 0) - 1) > 1e-9
    )
        throw Error('Invalid body-part hit shares');
    return preset.parts.map(part => ({...part, share: shares[part.id]!}));
}
export interface BalanceRuntimeEvent {
    timestampUtc: string;
    category: string;
    stage: string;
    subject: string;
    elapsedMs: number;
    fields: Record<string, string>;
}
// CheckEntry as serialized by ForgeEngine DiagnosticsReport: top-level "checks".
export interface RuntimeNativeObject {
    kind: 'zone' | 'geomorph' | 'area';
    instanceId: number;
}
interface BalanceRuntimeCheck {
    timestampUtc: string;
    kind: string;
    subject: string;
    status: string;
    detail: string;
    nativeObject: RuntimeNativeObject | null;
}
// AggregateEntry: bounded aggregation for detailed generation/placement events.
interface BalanceRuntimeAggregate {
    category: string;
    stage: string;
    context: string;
    count: number;
    firstSeenUtc: string;
    lastSeenUtc: string;
    firstSubject: string;
    lastSubject: string;
    totalElapsedMs: number;
    maximumElapsedMs: number;
    firstFields: Record<string, string>;
    lastRandomBefore: string;
    lastRandomAfter: string;
}
/** 问题归谁：本包与运行它的 Forge 包（Forge 自己报的都算这里）、游戏与 Unity、其他模组。三者分开显示、分开计数，一条都不丢。 */
export type RuntimeIssueOrigin = 'forge' | 'game' | 'mod';
export const runtimeIssueOrigins: readonly RuntimeIssueOrigin[] = ['forge', 'game', 'mod'];
interface BalanceRuntimeIssue {
    type: string;
    severity: 'info' | 'warning' | 'error';
    origin: RuntimeIssueOrigin;
    source: string;
    message: string;
    representativeStack: string;
    count: number;
    firstSeenUtc: string;
    lastSeenUtc: string;
    nativeObject: RuntimeNativeObject | null;
}
/** 一个区域的原生三元定位：维度、层与层内序号。区域引用与房间引用说的是同一组数，所以只有这一种拼写。 */
export interface RuntimeZoneCoordinates {
    dimension: number;
    layer: number;
    localIndex: number;
}
interface RuntimeZoneLocator extends RuntimeZoneCoordinates {
    kind: 'zone';
    layoutId: number;
}
/** 一个房间的定位符：作者区域 id、原生三元定位、房间版本和来源。模块布局按作者实例找房间，原生布局按唯一来源
 *  找房间；两者的区域坐标都与区域引用一致，由 validateReferenceSet 核对。 */
export type RuntimeRoomLocator = RuntimeZoneCoordinates & {zoneAuthorId: string; room: {id: string; revision: string}; sourcePrefab: string} & (
        | {kind: 'unique-geomorph-in-zone'; instanceId?: never}
        | {kind: 'authored-geomorph-in-zone'; instanceId: string}
    );
export type RuntimeAuthorReference =
    | {expeditionId: string; kind: 'zone'; authorId: string; locator: RuntimeZoneLocator}
    | {expeditionId: string; kind: 'room'; authorId: string; locator: RuntimeRoomLocator};
type RuntimeCandidate =
    | {kind: 'zone'; instanceId: number; layoutId: number; dimension: number; layer: number; localIndex: number}
    | {kind: 'geomorph'; instanceId: number; zoneInstanceId: number; sourcePrefab: string; areas: {instanceId: number; uid: number}[]};
export type RuntimeObjectGroup = RuntimeAuthorReference & {
    status: 'matched' | 'ambiguous' | 'missing' | 'inactive' | 'unverified';
    reasonCode: RuntimeReferenceReason;
    observedCandidateCount: number;
    candidatesTruncated: boolean;
    candidates: RuntimeCandidate[];
};
interface RuntimeObjectReferences {
    worldEpoch: number;
    simulationTick: number | null;
    scope: 'generated-floor';
    scanStatus: 'not_requested' | 'pending' | 'complete' | 'partial' | 'cancelled' | 'rejected';
    sourceVerification: 'not_provided' | 'pending' | 'matched' | 'mismatch' | 'unavailable' | 'cancelled';
    groups: RuntimeObjectGroup[];
    overflow: {droppedNativeObjects: number; droppedCandidates: number; droppedAreas: number};
}
export interface RuntimeProjectManifest {
    format: 'gtfo-forge-project';
    projectId: string;
    experiment: {packageVersion: string; authoringSha256: string; dependencies: string};
    requiredPlugins: {guid: string; version: string}[];
    sources: {path: string; sha256: string; kind: 'DataBlock' | 'ModConfig'}[];
    objectReferences: RuntimeAuthorReference[];
}
export interface BalanceRuntimeReport {
    format: 'gtfo-forge-diagnostics-report';
    runId: string;
    startedAtUtc: string;
    exportedAtUtc: string;
    outcome: string;
    playability: string;
    metadata: Record<string, string>;
    events: BalanceRuntimeEvent[];
    eventAggregates: BalanceRuntimeAggregate[];
    checks: BalanceRuntimeCheck[];
    issues: BalanceRuntimeIssue[];
    overflow: Record<string, number>;
    objectReferences: RuntimeObjectReferences;
    sampledDamage: number;
    hostSamples: number;
    clientSamples: number;
    /** 报告里本网站不认识的字段（新版模组多写的），按 `<位置>.<字段>` 列出；页面明确提示，不当作没有。 */
    unknownFields: string[];
    complete: false;
}
const finite = (v: unknown): v is number => isFiniteNumber(v) && v >= 0;
const text = (v: unknown, max = 4096): v is string => typeof v === 'string' && v.length <= max;
const identifier = (v: unknown): v is string => text(v, 128) && !!v.trim();
const authorId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(v);
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const boundedIdentity = (v: unknown, max: number, bytes: number): v is string =>
    text(v, max) &&
    !!v &&
    !/[\u0000-\u001f\u007f-\u009f]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(v) &&
    new TextEncoder().encode(v).byteLength <= bytes;
const sourcePrefab = (v: unknown): v is string => boundedIdentity(v, 1024, 4096) && v.startsWith('Assets/') && isRelative(v);
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const int = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= -2147483648 && v <= 2147483647;
const instance = (v: unknown): v is number => int(v) && v !== 0;
/** 读运行报告时收集报告里本网站不认识的字段（`<位置>.<字段>`）；为 null 时（项目清单这类网站自己写的格式）多出的字段照旧拒读。 */
let unknownFieldSink: Set<string> | null = null;
/** 必需字段缺一个就明确报错并点名；多出的字段按 `unknownFieldSink` 记下或拒读，从不悄悄丢掉。 */
function shape(value: unknown, keys: readonly string[], label: string): asserts value is Record<string, unknown> {
    if (!isRecord(value)) throw Error('Invalid Runtime ' + label + ' fields');
    const missing = keys.filter(key => !Object.hasOwn(value, key));
    if (missing.length) throw Error('Runtime ' + label + ' is missing required fields: ' + missing.join(', '));
    const extra = Object.keys(value).filter(key => !keys.includes(key));
    if (extra.length && !unknownFieldSink) throw Error('Invalid Runtime ' + label + ' fields: ' + extra.join(', '));
    for (const key of extra) unknownFieldSink?.add(label + '.' + key);
}
function collection(value: unknown, max: number, label: string): asserts value is unknown[] {
    if (!Array.isArray(value) || value.length > max) throw Error('Invalid Runtime ' + label + ' collection');
}
export function parseRuntimeJson(raw: string, maxMiB: number, label: string): unknown {
    if (typeof raw !== 'string' || new TextEncoder().encode(raw).byteLength > maxMiB * 1024 * 1024)
        throw Error('Runtime ' + label + ' exceeds ' + maxMiB + ' MiB');
    const value: unknown = JSON.parse(raw),
        objects: (Set<string> | null)[] = [];
    assertForgeJson(value, 'Runtime ' + label);
    // JSON.parse validates grammar; this bounded token pass only rejects duplicate
    // keys (which JSON.parse otherwise overwrites) and the Runtime depth overflow.
    for (const token of raw.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\]]/g)) {
        const current = token[0];
        if (current === '{' || current === '[') {
            objects.push(current === '{' ? new Set() : null);
            if (objects.length > 64) throw Error('Runtime JSON exceeds depth 64');
        } else if (current === '}' || current === ']') objects.pop();
        else {
            let next = token.index + current.length;
            while (next < raw.length && /[\t\n\r ]/.test(raw[next])) next++;
            if (raw[next] !== ':') continue;
            const keys = objects.at(-1),
                key: unknown = JSON.parse(current);
            if (typeof key !== 'string') throw Error('Invalid Runtime JSON field');
            if (keys?.has(key)) throw Error('Duplicate Runtime JSON field: ' + key);
            keys?.add(key);
        }
    }
    return value;
}
const REPORT_OVERFLOW = [
    'droppedMetadata',
    'droppedEvents',
    'sampledDetailEvents',
    'droppedAggregateEvents',
    'droppedChecks',
    'droppedIssues',
    'droppedEventFields',
    'truncatedStrings'
] as const;
const oneOf = <T extends string>(value: unknown, options: readonly T[]): value is T => typeof value === 'string' && options.some(option => option === value);
/** 运行时对象引用的拒绝原因：模组两侧按同一份拼写给出，网站只接受这一份。房间那三种拒绝各有自己的码——
 *  找不到房间、有多个同名房间、区域解析不了——它们说的是三件不同的事，所以不合并成一条。 */
const runtimeReferenceReasons = [
    'unique',
    'multiple_candidates',
    'no_candidate',
    'layout_inactive',
    'scan_partial',
    'scan_cancelled',
    'source_mismatch',
    'source_unavailable',
    'source_pending',
    'unsupported_dimension',
    'zone_unresolved',
    'creation_context_unverified',
    'area_mapping_incomplete',
    'observation_budget_exceeded',
    'world_epoch_unavailable'
] as const;
export type RuntimeReferenceReason = (typeof runtimeReferenceReasons)[number];
const NATIVE_KINDS = ['zone', 'geomorph', 'area'] as const;
const PROJECT_SOURCE_KINDS = ['DataBlock', 'ModConfig'] as const;
const SCAN_STATUSES = ['not_requested', 'pending', 'complete', 'partial', 'cancelled', 'rejected'] as const;
const SOURCE_VERIFICATIONS = ['not_provided', 'pending', 'matched', 'mismatch', 'unavailable', 'cancelled'] as const;
const GROUP_STATUSES = ['matched', 'ambiguous', 'missing', 'inactive', 'unverified'] as const;
const nativeObject = (value: unknown): RuntimeNativeObject | null => {
    if (value === null) return null;
    shape(value, ['kind', 'instanceId'], 'native object');
    if (!oneOf(value.kind, NATIVE_KINDS) || !instance(value.instanceId)) throw Error('Invalid Runtime native object');
    return {kind: value.kind, instanceId: value.instanceId};
};
/** 原生区域三元定位的取值规则：区域引用与房间引用读的是同一组数，所以只有这一处判定。 */
export function runtimeZoneCoordinates(value: unknown): value is RuntimeZoneCoordinates {
    return (
        isRecord(value) &&
        int(value.dimension) &&
        value.dimension >= 0 &&
        int(value.layer) &&
        value.layer >= 0 &&
        value.layer <= 2 &&
        int(value.localIndex) &&
        value.localIndex >= 0
    );
}
function zoneFields(value: Record<string, unknown>): asserts value is Record<string, unknown> & RuntimeZoneCoordinates & {layoutId: number} {
    if (!count(value.layoutId) || value.layoutId < 1 || value.layoutId > 4294967295 || !runtimeZoneCoordinates(value))
        throw Error('Invalid Runtime zone locator');
}
function authorReference(value: Record<string, unknown>): RuntimeAuthorReference {
    if (!authorId(value.expeditionId) || !authorId(value.authorId)) throw Error('Invalid Runtime author identity');
    const locator = value.locator;
    if (value.kind === 'zone') {
        shape(locator, ['kind', 'layoutId', 'dimension', 'layer', 'localIndex'], 'zone locator');
        zoneFields(locator);
        if (locator.kind !== 'zone') throw Error('Invalid Runtime zone locator kind');
        return {
            expeditionId: value.expeditionId,
            kind: 'zone',
            authorId: value.authorId,
            locator: {kind: 'zone', layoutId: locator.layoutId, dimension: locator.dimension, layer: locator.layer, localIndex: locator.localIndex}
        };
    }
    if (value.kind !== 'room') throw Error('Invalid Runtime author object kind');
    shape(
        locator,
        [
            'kind',
            'zoneAuthorId',
            'dimension',
            'layer',
            'localIndex',
            'room',
            'sourcePrefab',
            ...(isRecord(locator) && locator.kind === 'authored-geomorph-in-zone' ? ['instanceId'] : [])
        ],
        'room locator'
    );
    shape(locator.room, ['id', 'revision'], 'room reference');
    // The locator's own fields are read through locals, because the coordinate predicate below narrows `locator` to
    // the three numbers: what this reads beside them must not be narrowed away.
    const definition = locator.room,
        prefab = locator.sourcePrefab,
        zoneAuthorId = locator.zoneAuthorId,
        kind = locator.kind,
        instanceId = locator.instanceId;
    if (
        (kind !== 'unique-geomorph-in-zone' && kind !== 'authored-geomorph-in-zone') ||
        !authorId(zoneAuthorId) ||
        !boundedIdentity(definition.id, 512, 2048) ||
        /[\s/\\]/.test(definition.id) ||
        !hash(definition.revision) ||
        !sourcePrefab(prefab) ||
        !runtimeZoneCoordinates(locator)
    )
        throw Error('Invalid Runtime room locator');
    const fields = {
        zoneAuthorId,
        dimension: locator.dimension,
        layer: locator.layer,
        localIndex: locator.localIndex,
        room: {id: definition.id, revision: definition.revision},
        sourcePrefab: prefab
    };
    if (kind === 'authored-geomorph-in-zone') {
        if (!authorId(instanceId) || instanceId !== value.authorId) throw Error('Invalid Runtime room instance identity');
        return {expeditionId: value.expeditionId, kind: 'room', authorId: value.authorId, locator: {kind, ...fields, instanceId}};
    }
    return {expeditionId: value.expeditionId, kind: 'room', authorId: value.authorId, locator: {kind, ...fields}};
}
export const runtimeAuthorKey = (value: Pick<RuntimeAuthorReference, 'expeditionId' | 'kind' | 'authorId'>) =>
    JSON.stringify([value.expeditionId, value.kind, value.authorId]);
function validateReferenceSet(references: RuntimeAuthorReference[]) {
    const authors = new Set<string>(),
        zones = new Map<string, RuntimeAuthorReference>(),
        locators = new Set<string>(),
        rooms = new Set<string>(),
        counts = new Map<string, {zone: number; room: number}>();
    for (const reference of references) {
        const key = runtimeAuthorKey(reference);
        if (authors.has(key)) throw Error('Duplicate Runtime author identity');
        authors.add(key);
        const total = counts.get(reference.expeditionId) ?? {zone: 0, room: 0};
        total[reference.kind]++;
        counts.set(reference.expeditionId, total);
        if (counts.size > 256 || total.zone > 128 || total.room > 512) throw Error('Runtime expedition object reference budget exceeded');
        if (reference.kind === 'zone') {
            const locator = JSON.stringify(reference.locator);
            if (locators.has(locator)) throw Error('Duplicate Runtime zone locator');
            locators.add(locator);
            zones.set(JSON.stringify([reference.expeditionId, reference.authorId]), reference);
        }
    }
    for (const reference of references)
        if (reference.kind === 'room') {
            const zoneKey = JSON.stringify([reference.expeditionId, reference.locator.zoneAuthorId]),
                zone = zones.get(zoneKey);
            if (zone?.kind !== 'zone') throw Error('Missing Runtime room zone reference');
            // 房间所在区域的原生定位就是那条区域引用自己的定位：两处说的是同一件事，格式里出现第二个来源就是第二份真相。
            if (
                zone.locator.dimension !== reference.locator.dimension ||
                zone.locator.layer !== reference.locator.layer ||
                zone.locator.localIndex !== reference.locator.localIndex
            )
                throw Error('Runtime room zone location mismatch');
            const roomKey = JSON.stringify([
                reference.expeditionId,
                reference.locator.zoneAuthorId,
                reference.locator.kind,
                reference.locator.instanceId ?? reference.locator.sourcePrefab
            ]);
            if (rooms.has(roomKey)) throw Error('Duplicate Runtime room locator');
            rooms.add(roomKey);
        }
}
export function readRuntimeProjectManifest(raw: string): RuntimeProjectManifest {
    const value = parseRuntimeJson(raw, 4, 'project manifest');
    shape(value, ['format', 'projectId', 'experiment', 'requiredPlugins', 'sources', 'objectReferences'], 'project manifest');
    if (value.format !== 'gtfo-forge-project' || !identifier(value.projectId)) throw Error('Unsupported Runtime project manifest');
    shape(value.experiment, ['packageVersion', 'authoringSha256', 'dependencies'], 'experiment');
    if (
        !text(value.experiment.packageVersion, 128) ||
        !/^\d+\.\d+\.\d+$/.test(value.experiment.packageVersion) ||
        !hash(value.experiment.authoringSha256) ||
        !text(value.experiment.dependencies)
    )
        throw Error('Invalid Runtime experiment');
    collection(value.requiredPlugins, 128, 'required plugins');
    const plugins = new Set<string>();
    const requiredPlugins = value.requiredPlugins.map(plugin => {
        shape(plugin, ['guid', 'version'], 'required plugin');
        if (!identifier(plugin.guid) || !text(plugin.version, 128) || !/^\d+\.\d+\.\d+$/.test(plugin.version) || plugins.has(plugin.guid))
            throw Error('Invalid Runtime required plugin');
        plugins.add(plugin.guid);
        return {guid: plugin.guid, version: plugin.version};
    });
    if (!Array.isArray(value.sources)) throw Error('Invalid Runtime sources collection');
    const paths = new Set<string>();
    const sources = value.sources.map(source => {
        shape(source, ['path', 'sha256', 'kind'], 'source');
        if (
            !text(source.path, 1024) ||
            !isRelativeFile(source.path) ||
            !hash(source.sha256) ||
            !oneOf(source.kind, PROJECT_SOURCE_KINDS) ||
            paths.has(source.path.toLowerCase())
        )
            throw Error('Invalid Runtime project source');
        paths.add(source.path.toLowerCase());
        return {path: source.path, sha256: source.sha256, kind: source.kind};
    });
    collection(value.objectReferences, 4096, 'author references');
    const references = value.objectReferences.map(entry => {
        shape(entry, ['expeditionId', 'kind', 'authorId', 'locator'], 'author reference');
        return authorReference(entry);
    });
    validateReferenceSet(references);
    return {
        format: 'gtfo-forge-project',
        projectId: value.projectId,
        experiment: {
            packageVersion: value.experiment.packageVersion,
            authoringSha256: value.experiment.authoringSha256,
            dependencies: value.experiment.dependencies
        },
        requiredPlugins,
        sources,
        objectReferences: references
    };
}
function objectReferences(value: unknown): RuntimeObjectReferences {
    shape(value, ['worldEpoch', 'simulationTick', 'scope', 'scanStatus', 'sourceVerification', 'groups', 'overflow'], 'object references');
    const worldEpoch = value.worldEpoch,
        simulationTick = value.simulationTick,
        scanStatus = value.scanStatus,
        sourceVerification = value.sourceVerification;
    if (!count(worldEpoch)) throw Error('Invalid Runtime object reference state');
    let parsedSimulationTick: number | null;
    if (simulationTick === null) parsedSimulationTick = null;
    else if (count(simulationTick)) parsedSimulationTick = simulationTick;
    else throw Error('Invalid Runtime object reference state');
    if (value.scope !== 'generated-floor' || !oneOf(scanStatus, SCAN_STATUSES) || !oneOf(sourceVerification, SOURCE_VERIFICATIONS))
        throw Error('Invalid Runtime object reference state');
    shape(value.overflow, ['droppedNativeObjects', 'droppedCandidates', 'droppedAreas'], 'object reference overflow');
    const droppedNativeObjects = value.overflow.droppedNativeObjects,
        droppedCandidates = value.overflow.droppedCandidates,
        droppedAreas = value.overflow.droppedAreas;
    if (!count(droppedNativeObjects) || !count(droppedCandidates) || !count(droppedAreas)) throw Error('Invalid Runtime object reference overflow');
    collection(value.groups, 4096, 'object reference groups');
    let areaCount = 0,
        candidateCount = 0;
    const groups = value.groups.map((entry): RuntimeObjectGroup => {
        shape(
            entry,
            ['expeditionId', 'kind', 'authorId', 'locator', 'status', 'reasonCode', 'observedCandidateCount', 'candidatesTruncated', 'candidates'],
            'object reference group'
        );
        const reference = authorReference(entry),
            status = entry.status,
            reasonCode = entry.reasonCode,
            observedCandidateCount = entry.observedCandidateCount,
            candidatesTruncated = entry.candidatesTruncated;
        if (
            !oneOf(status, GROUP_STATUSES) ||
            !oneOf(reasonCode, runtimeReferenceReasons) ||
            !count(observedCandidateCount) ||
            typeof candidatesTruncated !== 'boolean'
        )
            throw Error('Invalid Runtime object reference group');
        collection(entry.candidates, 2, 'object candidates');
        candidateCount += entry.candidates.length;
        const instanceIds = new Set<number>();
        const candidates = entry.candidates.map((candidate): RuntimeCandidate => {
            if (!isRecord(candidate) || !instance(candidate.instanceId) || instanceIds.has(candidate.instanceId))
                throw Error('Invalid Runtime object candidate');
            instanceIds.add(candidate.instanceId);
            if (reference.kind === 'zone') {
                shape(candidate, ['kind', 'instanceId', 'layoutId', 'dimension', 'layer', 'localIndex'], 'zone candidate');
                zoneFields(candidate);
                if (candidate.kind !== 'zone') throw Error('Invalid Runtime zone candidate');
                return {
                    kind: 'zone',
                    instanceId: candidate.instanceId,
                    layoutId: candidate.layoutId,
                    dimension: candidate.dimension,
                    layer: candidate.layer,
                    localIndex: candidate.localIndex
                };
            }
            shape(candidate, ['kind', 'instanceId', 'zoneInstanceId', 'sourcePrefab', 'areas'], 'geomorph candidate');
            if (candidate.kind !== 'geomorph' || !instance(candidate.zoneInstanceId) || !sourcePrefab(candidate.sourcePrefab))
                throw Error('Invalid Runtime geomorph candidate');
            collection(candidate.areas, 16384, 'geomorph areas');
            areaCount += candidate.areas.length;
            const areas = new Set<number>();
            const parsedAreas = candidate.areas.map(area => {
                shape(area, ['instanceId', 'uid'], 'area');
                if (!instance(area.instanceId) || !int(area.uid) || areas.has(area.instanceId)) throw Error('Invalid Runtime area');
                areas.add(area.instanceId);
                return {instanceId: area.instanceId, uid: area.uid};
            });
            return {
                kind: 'geomorph',
                instanceId: candidate.instanceId,
                zoneInstanceId: candidate.zoneInstanceId,
                sourcePrefab: candidate.sourcePrefab,
                areas: parsedAreas
            };
        });
        if (observedCandidateCount < candidates.length || candidatesTruncated !== observedCandidateCount > candidates.length)
            throw Error('Invalid Runtime candidate coverage');
        if (
            status === 'matched' &&
            (reasonCode !== 'unique' ||
                observedCandidateCount !== 1 ||
                candidates.length !== 1 ||
                candidatesTruncated ||
                scanStatus !== 'complete' ||
                sourceVerification !== 'matched' ||
                worldEpoch === 0)
        )
            throw Error('Invalid Runtime unique match evidence');
        const matchedCandidate = candidates[0];
        if (status === 'matched' && matchedCandidate?.kind === 'geomorph' && !matchedCandidate.areas.length) throw Error('Invalid Runtime area mapping');
        if ((status === 'ambiguous' && observedCandidateCount < 2) || (['missing', 'inactive'].includes(status) && observedCandidateCount !== 0))
            throw Error('Invalid Runtime match cardinality');
        return {...reference, status, reasonCode, observedCandidateCount, candidatesTruncated, candidates};
    });
    if (candidateCount > 8192 || areaCount > 16384) throw Error('Runtime object reference budget exceeded');
    validateReferenceSet(groups);
    return {
        worldEpoch,
        simulationTick: parsedSimulationTick,
        scope: 'generated-floor',
        scanStatus,
        sourceVerification,
        groups,
        overflow: {droppedNativeObjects, droppedCandidates, droppedAreas}
    };
}
// DiagnosticsReport limits: MaxChecks=2048, MaxAggregates=1024, MaxIssues=1024, MaxEvents=4096, MaxMetadata=128.
const MAX_EVENTS = 4096,
    MAX_ISSUES = 1024,
    MAX_CHECKS = 2048,
    MAX_AGGREGATES = 1024,
    MAX_FIELDS = 32;
function strings(value: unknown, max: number): Record<string, string> {
    if (!isRecord(value) || Object.keys(value).length > max) throw Error('Invalid Runtime string fields');
    const result: Record<string, string> = {};
    for (const [key, entry] of Object.entries(value)) {
        if (!text(key, 128) || !text(entry)) throw Error('Invalid Runtime string fields');
        result[key] = entry;
    }
    return result;
}
function timestamp(value: unknown): string {
    if (!text(value, 80) || !Number.isFinite(Date.parse(value))) throw Error('Invalid Runtime timestamp');
    return value;
}
// Parses the current ForgeDevelopment DiagnosticsReport schema. The report is
// bounded telemetry, never a declaration that all combat has been observed.
// Checks live in the serialized top-level "checks" collection; they are not
// reconstructed from events. A missing required field rejects the document and
// names the field; a field this site does not know is listed in `unknownFields`
// instead of rejecting the report. An explicitly empty collection is not a successful check.
export function readBalanceRuntimeReport(raw: string): BalanceRuntimeReport {
    const unknown = new Set<string>();
    unknownFieldSink = unknown;
    try {
        return {...readReport(raw), unknownFields: [...unknown].sort()};
    } finally {
        unknownFieldSink = null;
    }
}
function readReport(raw: string): Omit<BalanceRuntimeReport, 'unknownFields'> {
    const value = parseRuntimeJson(raw, 16, 'report');
    shape(
        value,
        [
            'format',
            'runId',
            'startedAtUtc',
            'exportedAtUtc',
            'outcome',
            'playability',
            'metadata',
            'events',
            'eventAggregates',
            'checks',
            'issues',
            'overflow',
            'objectReferences'
        ],
        'report'
    );
    if (value.format !== 'gtfo-forge-diagnostics-report' || !text(value.runId) || !value.runId) throw Error('Unsupported Runtime report format');
    const runId = value.runId,
        metadata = strings(value.metadata, 128);
    if (Object.hasOwn(metadata, 'sourceHashStatus')) throw Error('Unsupported Runtime metadata field: sourceHashStatus');
    const startedAtUtc = timestamp(value.startedAtUtc),
        exportedAtUtc = timestamp(value.exportedAtUtc);
    const outcome = value.outcome,
        playability = value.playability;
    if (!text(outcome) || !text(playability, 128)) throw Error('Invalid Runtime report outcome');
    if (
        !Array.isArray(value.events) ||
        value.events.length > MAX_EVENTS ||
        !Array.isArray(value.issues) ||
        value.issues.length > MAX_ISSUES ||
        !isRecord(value.overflow)
    )
        throw Error('Invalid Runtime report collections');
    const events = value.events.map((event): BalanceRuntimeEvent => {
        shape(event, ['timestampUtc', 'category', 'stage', 'subject', 'elapsedMs', 'fields'], 'event');
        const timestampUtc = timestamp(event.timestampUtc),
            category = event.category,
            stage = event.stage,
            subject = event.subject,
            elapsedMs = event.elapsedMs;
        if (!text(category) || !text(stage) || !text(subject) || !finite(elapsedMs)) throw Error('Invalid Runtime event');
        return {timestampUtc, category, stage, subject, elapsedMs, fields: strings(event.fields, MAX_FIELDS)};
    });
    const checksRaw = value.checks;
    if (!Array.isArray(checksRaw) || checksRaw.length > MAX_CHECKS) throw Error('Invalid Runtime checks collection');
    const checks = checksRaw.map((entry): BalanceRuntimeCheck => {
        shape(entry, ['timestampUtc', 'kind', 'subject', 'status', 'detail', 'nativeObject'], 'check');
        const kind = entry.kind,
            subject = entry.subject,
            status = entry.status,
            detail = entry.detail;
        if (!text(kind, 128) || !kind.trim() || !text(subject, 4096) || !subject.trim() || !text(status, 128) || !text(detail, 4096))
            throw Error('Invalid Runtime check');
        return {timestampUtc: timestamp(entry.timestampUtc), kind, subject, status, detail, nativeObject: nativeObject(entry.nativeObject)};
    });
    const aggregatesRaw = value.eventAggregates;
    if (!Array.isArray(aggregatesRaw) || aggregatesRaw.length > MAX_AGGREGATES) throw Error('Invalid Runtime aggregate collection');
    const eventAggregates = aggregatesRaw.map((entry): BalanceRuntimeAggregate => {
        shape(
            entry,
            [
                'category',
                'stage',
                'context',
                'count',
                'firstSeenUtc',
                'lastSeenUtc',
                'firstSubject',
                'lastSubject',
                'totalElapsedMs',
                'maximumElapsedMs',
                'firstFields',
                'lastRandomBefore',
                'lastRandomAfter'
            ],
            'aggregate'
        );
        const category = entry.category,
            stage = entry.stage,
            context = entry.context,
            firstSubject = entry.firstSubject,
            lastSubject = entry.lastSubject;
        const totalElapsedMs = entry.totalElapsedMs,
            maximumElapsedMs = entry.maximumElapsedMs,
            lastRandomBefore = entry.lastRandomBefore,
            lastRandomAfter = entry.lastRandomAfter;
        if (!text(category) || !text(stage) || !text(context) || !text(firstSubject) || !text(lastSubject) || !count(entry.count) || entry.count < 1)
            throw Error('Invalid Runtime aggregate');
        if (!finite(totalElapsedMs) || !finite(maximumElapsedMs) || !text(lastRandomBefore) || !text(lastRandomAfter)) throw Error('Invalid Runtime aggregate');
        return {
            category,
            stage,
            context,
            count: entry.count,
            firstSeenUtc: timestamp(entry.firstSeenUtc),
            lastSeenUtc: timestamp(entry.lastSeenUtc),
            firstSubject,
            lastSubject,
            totalElapsedMs,
            maximumElapsedMs,
            firstFields: strings(entry.firstFields, MAX_FIELDS),
            lastRandomBefore,
            lastRandomAfter
        };
    });
    const issues = value.issues.map((entry): BalanceRuntimeIssue => {
        shape(
            entry,
            ['type', 'severity', 'origin', 'source', 'message', 'representativeStack', 'count', 'firstSeenUtc', 'lastSeenUtc', 'nativeObject'],
            'issue'
        );
        const type = entry.type,
            severity = entry.severity,
            origin = entry.origin,
            source = entry.source,
            message = entry.message,
            representativeStack = entry.representativeStack;
        if (
            !text(type, 16384) ||
            (severity !== 'info' && severity !== 'warning' && severity !== 'error') ||
            !runtimeIssueOrigins.includes(origin as RuntimeIssueOrigin) ||
            !text(source, 16384) ||
            !text(message, 16384) ||
            !count(entry.count) ||
            entry.count < 1 ||
            !text(representativeStack, 16384)
        )
            throw Error('Invalid Runtime issue');
        return {
            type,
            severity,
            origin: origin as RuntimeIssueOrigin,
            source,
            message,
            representativeStack,
            count: entry.count,
            firstSeenUtc: timestamp(entry.firstSeenUtc),
            lastSeenUtc: timestamp(entry.lastSeenUtc),
            nativeObject: nativeObject(entry.nativeObject)
        };
    });
    shape(value.overflow, REPORT_OVERFLOW, 'overflow');
    const overflow: Record<string, number> = {};
    for (const key of REPORT_OVERFLOW) {
        const entry = value.overflow[key];
        if (!count(entry)) throw Error('Invalid Runtime overflow');
        overflow[key] = entry;
    }
    const references = objectReferences(value.objectReferences);
    let sampledDamage = 0,
        hostSamples = 0,
        clientSamples = 0;
    for (const event of events)
        if (event.category === 'damage_sample' && event.stage === 'received_damage') {
            // Only host observations contribute. Combining all clients double counts hits.
            if (event.fields.authority === 'host') {
                const rawDamage = event.fields.effectiveDamage;
                if (rawDamage === undefined || !rawDamage.trim() || !finite(Number(rawDamage))) throw Error('Invalid sampled damage');
                sampledDamage += Number(rawDamage);
                if (!finite(sampledDamage)) throw Error('Sampled damage exceeds numeric limits');
                hostSamples++;
            } else clientSamples++;
        }
    return {
        format: 'gtfo-forge-diagnostics-report',
        runId,
        startedAtUtc,
        exportedAtUtc,
        outcome,
        playability,
        metadata,
        events,
        eventAggregates,
        checks,
        issues,
        overflow,
        objectReferences: references,
        sampledDamage,
        hostSamples,
        clientSamples,
        complete: false
    };
}
export function runtimeReportAssociation(
    report: BalanceRuntimeReport,
    expected: {projectId: string; authoringSha256?: string; packageVersion?: string}
): 'matched' | 'mismatch' | 'unverified' {
    if (report.metadata.projectId !== expected.projectId) return report.metadata.projectId ? 'mismatch' : 'unverified';
    if (expected.packageVersion && report.metadata['experiment:packageVersion'] !== expected.packageVersion)
        return report.metadata['experiment:packageVersion'] ? 'mismatch' : 'unverified';
    const hash = report.metadata['experiment:authoringSha256'];
    if (!expected.authoringSha256 || !hash) return 'unverified';
    return /^[a-f0-9]{64}$/i.test(hash) && hash.toLowerCase() === expected.authoringSha256.toLowerCase() ? 'matched' : 'mismatch';
}

/** 运行报告的问题按归属分组并对照基线：基线是同一套游戏与模组不装本包时跑出的报告，同一问题（归属、类型、来源都相同）在基线里也有的
 *  标成「基线也有」，照样列出、照样计数，不按名单删掉任何一条；报告自己因上限丢弃的条数原样给出。 */
export function runtimeIssueSummary(report: BalanceRuntimeReport, baseline?: BalanceRuntimeReport | null) {
    const key = (issue: BalanceRuntimeIssue) => issue.origin + '\0' + issue.type + '\0' + issue.source;
    const known = new Set(baseline?.issues.map(key));
    const counts = Object.fromEntries(runtimeIssueOrigins.map(origin => [origin, {issues: 0, inBaseline: 0}])) as Record<
        RuntimeIssueOrigin,
        {issues: number; inBaseline: number}
    >;
    const rows = report.issues.map(issue => {
        const inBaseline = known.has(key(issue));
        counts[issue.origin].issues++;
        if (inBaseline) counts[issue.origin].inBaseline++;
        return {issue, inBaseline};
    });
    return {rows, counts, dropped: report.overflow.droppedIssues ?? 0, baseline: !!baseline};
}

// Latest host observation per runtime instance. Resource values are in native
// units; a scene traversal is neither an atomic inventory nor consumption data.
export function runtimeItemObservations(report: BalanceRuntimeReport) {
    const latest = new Map<string, BalanceRuntimeEvent>();
    let clientSamples = 0,
        unidentified = 0;
    for (const event of report.events) {
        if (event.category !== 'world_inspection' || event.stage !== 'item') continue;
        if (event.fields.authority !== 'host') {
            clientSamples++;
            continue;
        }
        const id = event.fields.itemInstanceId;
        if (!id || !/^[-]?\d+$/.test(id)) {
            unidentified++;
            continue;
        }
        const previous = latest.get(id);
        if (!previous || Date.parse(previous.timestampUtc) <= Date.parse(event.timestampUtc)) latest.set(id, event);
    }
    const rows = [...latest].map(([instanceId, event]) => {
        const raw = event.fields.nativeAmmo,
            value = raw?.trim() ? Number(raw) : NaN;
        const amount = Number.isFinite(value) && value >= 0 ? value : null;
        return {
            instanceId,
            subject: event.subject,
            zone: event.fields.zone ?? null,
            itemDataId: event.fields.itemDataId ?? null,
            inventorySlot: event.fields.inventorySlot ?? null,
            resourcePackType: event.fields.resourcePackType ?? null,
            nativeAmmo: amount,
            timestampUtc: event.timestampUtc
        };
    });
    return {
        rows,
        clientSamples,
        unidentified,
        inspectionFinished: report.events.some(e => e.category === 'world_inspection' && e.stage === 'complete'),
        eventLoss: Object.values(report.overflow).some(n => n > 0),
        atomic: false as const
    };
}
