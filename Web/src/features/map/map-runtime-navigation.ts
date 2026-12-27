// Navigation / room-connection view over the single Runtime report parser.
//
// This module has no DOM effects, so a focused test
// can exercise it together with forge/map/map-balance-report.ts without a compiled
// bundle or a DOM. The page (features/map/map-balance-panel.tsx) feeds it the already
// parsed report and renders every returned string as React text.
//
// Boundaries from the real ForgeEngine sources
// (DiagnosticsReport.CheckEntry and WorldInspection.cs):
//  - sample_failed / path_not_observed are suspicious clues, not confirmed
//    breaks and never a cause for "no spawn" or a whole-expedition verdict.
//  - complete_path_observed is a local connector pass only.
//  - missing records are not checked; unknown statuses keep their raw text.
import {
    runtimeAuthorKey,
    runtimeReportAssociation,
    type BalanceRuntimeReport,
    type RuntimeNativeObject,
    type RuntimeObjectGroup,
    type RuntimeProjectManifest,
    type RuntimeReferenceReason
} from '../../forge/map/map-balance-report.ts';
import {t} from '../../shared/i18n/i18n.ts';

export type NavigationStatusClass = 'confirmed_error' | 'suspicious' | 'not_checked' | 'passed' | 'passed_local' | 'unknown';
export type ReportAssociation = 'matched' | 'mismatch' | 'unverified';
// Every string below is stored in Web/locales/<code>/mapNavigation.json. These
// records carry both resolved texts because the page (features/map/map-balance-panel.tsx)
// and the focused test read `zh`/`en` per entry; the text itself stays in the
// locale files.
const localized = (key: string | null | undefined, params = {}) => ({zh: t(key, params, 'zh'), en: t(key, params, 'en')});
interface NavigationSuggestion {
    zh: string;
    en: string;
}
export interface NavigationStatusLabel {
    zh: string;
    en: string;
}
export interface NavigationCheckView {
    timestampUtc: string;
    kind: string;
    subject: string;
    status: string;
    detail: string;
    nativeObject: RuntimeNativeObject | null;
    classification: NavigationStatusClass;
    navigation: boolean;
    suggestions: NavigationSuggestion[];
}
export interface NavigationSummary {
    total: number;
    navigation: number;
    counts: Record<NavigationStatusClass, number>;
    droppedChecks: number;
    truncatedStrings: number;
    incomplete: boolean;
}
export interface NavigationNotice {
    level: 'error' | 'warn' | 'info';
    zh: string;
    en: string;
}

// Display order: confirmed problems first, then gaps, then passes.
const NAVIGATION_STATUS_CLASSES: readonly NavigationStatusClass[] = ['confirmed_error', 'suspicious', 'unknown', 'not_checked', 'passed_local', 'passed'];

export const NAVIGATION_STATUS_LABELS: Record<NavigationStatusClass, NavigationStatusLabel> = {
    confirmed_error: localized('mapNavigation.statusConfirmedError'),
    suspicious: localized('mapNavigation.statusSuspicious'),
    not_checked: localized('mapNavigation.statusNotChecked'),
    passed: localized('mapNavigation.statusPassed'),
    passed_local: localized('mapNavigation.statusPassedLocal'),
    unknown: localized('mapNavigation.statusUnknown')
};

// Every refusal reason the Runtime report can carry, in the vocabulary the parser accepts. The record is total, so
// a reason the parser accepts always has a text in both languages and a code without one cannot be added here
// without the compiler saying so.
export const REFERENCE_REASON_LABELS: Record<RuntimeReferenceReason, NavigationStatusLabel> = {
    unique: localized('mapNavigation.referenceReason.unique'),
    multiple_candidates: localized('mapNavigation.referenceReason.multiple_candidates'),
    no_candidate: localized('mapNavigation.referenceReason.no_candidate'),
    layout_inactive: localized('mapNavigation.referenceReason.layout_inactive'),
    scan_partial: localized('mapNavigation.referenceReason.scan_partial'),
    scan_cancelled: localized('mapNavigation.referenceReason.scan_cancelled'),
    source_mismatch: localized('mapNavigation.referenceReason.source_mismatch'),
    source_unavailable: localized('mapNavigation.referenceReason.source_unavailable'),
    source_pending: localized('mapNavigation.referenceReason.source_pending'),
    unsupported_dimension: localized('mapNavigation.referenceReason.unsupported_dimension'),
    zone_unresolved: localized('mapNavigation.referenceReason.zone_unresolved'),
    creation_context_unverified: localized('mapNavigation.referenceReason.creation_context_unverified'),
    area_mapping_incomplete: localized('mapNavigation.referenceReason.area_mapping_incomplete'),
    observation_budget_exceeded: localized('mapNavigation.referenceReason.observation_budget_exceeded'),
    world_epoch_unavailable: localized('mapNavigation.referenceReason.world_epoch_unavailable')
};

// Statuses emitted by the current ForgeEngine sources. Anything else is
// classified as unknown and surfaced with its original text.
const PASS_STATUSES = new Set(['observed', 'observed_sample', 'observed_measurement']);
const LOCAL_PASS_STATUSES = new Set(['complete_path_observed']);
const SUSPICIOUS_STATUSES = new Set(['sample_failed', 'path_not_observed']);
const NOT_CHECKED_STATUSES = new Set(['not_checked', 'missing', 'missing_data']);
const ERROR_STATUSES = new Set(['mismatch', 'invalid']);

// Kinds the WorldInspection pass writes for world structure, areas, course
// nodes and plug/room connections. Other kinds still render, unmarked.
const NAVIGATION_KINDS = new Set([
    'world',
    'zone',
    'zone_areas',
    'zone_course_nodes',
    'area',
    'area_zone',
    'area_course_node',
    'area_navigation_data',
    'area_navmesh_sample',
    'plug',
    'plug_owner',
    'plug_pair',
    'plug_alignment',
    'plug_navmesh_path',
    'world_inspection'
]);

function classifyNavigationStatus(status: string): NavigationStatusClass {
    const normalized = typeof status === 'string' ? status.trim() : '';
    if (!normalized) return 'not_checked';
    const key = normalized.toLowerCase();
    if (LOCAL_PASS_STATUSES.has(key)) return 'passed_local';
    if (PASS_STATUSES.has(key)) return 'passed';
    if (SUSPICIOUS_STATUSES.has(key)) return 'suspicious';
    if (NOT_CHECKED_STATUSES.has(key)) return 'not_checked';
    if (ERROR_STATUSES.has(key)) return 'confirmed_error';
    return 'unknown';
}
function isNavigationCheckKind(kind: string): boolean {
    return NAVIGATION_KINDS.has(kind);
}

// Evidence-scoped, next-step suggestions. Each one stays inside what the
// recorded check actually measured; none of them prescribes a blind rebuild or
// an unverified root cause.
function navigationSuggestions(check: {kind: string; status: string; detail: string}): NavigationSuggestion[] {
    const classification = classifyNavigationStatus(check.status),
        status = (check.status ?? '').trim().toLowerCase();
    const steps: NavigationSuggestion[] = [];
    const add = (key: string) => {
        steps.push(localized(key));
    };
    switch (check.kind) {
        case 'plug_pair':
            if (classification === 'confirmed_error') add('mapNavigation.plugPairConfirmedError');
            else if (classification === 'not_checked') add('mapNavigation.plugPairNotChecked');
            break;
        case 'plug_owner':
            if (classification === 'not_checked') add('mapNavigation.plugOwnerNotChecked');
            break;
        case 'plug_alignment':
            if (classification === 'not_checked') add('mapNavigation.plugAlignmentNotChecked');
            else add('mapNavigation.plugAlignmentOther');
            break;
        case 'plug_navmesh_path':
            if (classification === 'suspicious' && status === 'sample_failed') add('mapNavigation.plugPathSampleFailed');
            else if (classification === 'suspicious') add('mapNavigation.plugPathSuspicious');
            else if (classification === 'passed_local') add('mapNavigation.plugPathPassedLocal');
            else if (classification === 'not_checked') add('mapNavigation.plugPathNotChecked');
            break;
        case 'area_navmesh_sample':
            if (classification === 'suspicious') add('mapNavigation.areaSampleSuspicious');
            else if (classification === 'passed') add('mapNavigation.areaSamplePassed');
            break;
        case 'area_navigation_data':
        case 'zone_course_nodes':
            if (classification === 'not_checked') add('mapNavigation.navigationDataNotChecked');
            break;
        case 'area_course_node':
        case 'area_zone':
            if (classification === 'confirmed_error') add('mapNavigation.courseNodeConfirmedError');
            break;
        case 'world':
        case 'zone':
        case 'zone_areas':
        case 'area':
            if (classification === 'not_checked') add('mapNavigation.worldStructureNotChecked');
            break;
    }
    if (steps.length) return steps;
    if (classification === 'unknown') add('mapNavigation.fallbackUnknown');
    else if (classification === 'not_checked') add('mapNavigation.fallbackNotChecked');
    else if (classification === 'suspicious') add('mapNavigation.fallbackSuspicious');
    else if (classification === 'passed') add('mapNavigation.fallbackPassed');
    else if (classification === 'passed_local') add('mapNavigation.fallbackPassedLocal');
    else if (classification === 'confirmed_error') add('mapNavigation.fallbackConfirmedError');
    return steps;
}

export function navigationCheckViews(report: Pick<BalanceRuntimeReport, 'checks'>): NavigationCheckView[] {
    const order: Record<NavigationStatusClass, number> = {confirmed_error: 0, suspicious: 1, unknown: 2, not_checked: 3, passed_local: 4, passed: 5};
    return report.checks
        .map((check): NavigationCheckView => {
            const classification = classifyNavigationStatus(check.status);
            return {
                timestampUtc: check.timestampUtc,
                kind: check.kind,
                subject: check.subject,
                status: check.status,
                detail: check.detail,
                nativeObject: check.nativeObject,
                classification,
                navigation: isNavigationCheckKind(check.kind),
                suggestions: navigationSuggestions(check)
            };
        })
        .sort((a, b) => {
            if (a.navigation !== b.navigation) return a.navigation ? -1 : 1;
            if (order[a.classification] !== order[b.classification]) return order[a.classification] - order[b.classification];
            if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
            if (a.subject !== b.subject) return a.subject < b.subject ? -1 : 1;
            return a.timestampUtc < b.timestampUtc ? -1 : a.timestampUtc > b.timestampUtc ? 1 : 0;
        });
}

const safeCount = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0);
// Losses only. sampledDetailEvents is intentional sampling and is not counted.
const LOSS_KEYS = ['droppedMetadata', 'droppedEvents', 'droppedAggregateEvents', 'droppedChecks', 'droppedIssues', 'droppedEventFields', 'truncatedStrings'];

export function navigationSummary(report: Pick<BalanceRuntimeReport, 'checks' | 'overflow'>): NavigationSummary {
    const views = navigationCheckViews(report);
    const counts = Object.fromEntries(NAVIGATION_STATUS_CLASSES.map(key => [key, 0])) as Record<NavigationStatusClass, number>;
    for (const view of views) counts[view.classification]++;
    const overflow = report.overflow;
    return {
        total: views.length,
        navigation: views.filter(view => view.navigation).length,
        counts,
        droppedChecks: safeCount(overflow.droppedChecks),
        truncatedStrings: safeCount(overflow.truncatedStrings),
        incomplete: LOSS_KEYS.some(key => safeCount(overflow[key]) > 0)
    };
}

export function navigationNotices(report: Pick<BalanceRuntimeReport, 'checks' | 'overflow'>, association: ReportAssociation): NavigationNotice[] {
    const notices: NavigationNotice[] = [],
        overflow = report.overflow;
    const dropped = safeCount(overflow.droppedChecks),
        truncated = safeCount(overflow.truncatedStrings);
    const notice = (level: 'error' | 'warn' | 'info', key: string, params = {}): NavigationNotice => ({level, ...localized(key, params)});
    if (dropped > 0 || truncated > 0) notices.push(notice('warn', 'mapNavigation.droppedNotice', {dropped, truncated}));
    if (association === 'mismatch') notices.push(notice('error', 'mapNavigation.associationMismatch'));
    else if (association === 'unverified') notices.push(notice('warn', 'mapNavigation.associationUnverified'));
    else notices.push(notice('info', 'mapNavigation.associationMatched'));
    return notices;
}

export interface RuntimeAuthorTarget {
    expeditionId: string;
    kind: 'zone' | 'room';
    authorId: string;
    group: RuntimeObjectGroup;
}
// The manifest's exact bytes bind the report to its declared locators. Display
// labels, native paths and author IDs in other text fields are never join keys.
export function runtimeAuthorTargets(
    report: BalanceRuntimeReport,
    manifest: RuntimeProjectManifest | null,
    expected: {authoringSha256: string; projectManifestHash: string; expeditionId: string},
    project: {zones: {id: string}[]; rooms: {id: string; reference?: {id: string; revision: string}}[]}
): RuntimeAuthorTarget[] {
    if (
        !manifest ||
        runtimeReportAssociation(report, {
            projectId: manifest.projectId,
            packageVersion: manifest.experiment.packageVersion,
            authoringSha256: expected.authoringSha256
        }) !== 'matched' ||
        manifest.experiment.authoringSha256 !== expected.authoringSha256
    )
        return [];
    if (
        !/^[a-f0-9]{64}$/i.test(expected.projectManifestHash) ||
        report.metadata.projectManifestHash?.toLowerCase() !== expected.projectManifestHash.toLowerCase()
    )
        return [];
    const refs = report.objectReferences;
    if (
        refs.sourceVerification !== 'matched' ||
        refs.scanStatus !== 'complete' ||
        refs.worldEpoch === 0 ||
        Object.values(refs.overflow).some(count => count > 0)
    )
        return [];
    const declared = new Map(manifest.objectReferences.map(reference => [runtimeAuthorKey(reference), reference]));
    if (
        declared.size !== refs.groups.length ||
        refs.groups.some(group => {
            const reference = declared.get(runtimeAuthorKey(group));
            return !reference || JSON.stringify(reference.locator) !== JSON.stringify(group.locator);
        })
    )
        return [];
    const owners = new Map<number, string>(),
        conflicts = new Set<number>();
    for (const group of refs.groups)
        for (const candidate of group.candidates) {
            const owner = runtimeAuthorKey(group),
                observe = (kind: string, id: number) => {
                    const identity = owner + ':' + kind,
                        previous = owners.get(id);
                    if (previous !== undefined && previous !== identity) conflicts.add(id);
                    else owners.set(id, identity);
                };
            observe(candidate.kind, candidate.instanceId);
            if (candidate.kind === 'geomorph') for (const area of candidate.areas) observe('area', area.instanceId);
        }
    const matched = (group: RuntimeObjectGroup) =>
        group.status === 'matched' &&
        group.reasonCode === 'unique' &&
        !group.candidatesTruncated &&
        group.observedCandidateCount === 1 &&
        group.candidates.length === 1;
    const zones = new Map<string, RuntimeObjectGroup>();
    for (const group of refs.groups)
        if (group.kind === 'zone' && group.expeditionId === expected.expeditionId && matched(group) && project.zones.some(zone => zone.id === group.authorId)) {
            const candidate = group.candidates[0],
                locator = group.locator;
            if (
                candidate.kind === 'zone' &&
                !conflicts.has(candidate.instanceId) &&
                candidate.layoutId === locator.layoutId &&
                candidate.dimension === locator.dimension &&
                candidate.layer === locator.layer &&
                candidate.localIndex === locator.localIndex
            )
                zones.set(group.authorId, group);
        }
    const targets: RuntimeAuthorTarget[] = [...zones.values()].map(group => ({
        expeditionId: group.expeditionId,
        kind: 'zone',
        authorId: group.authorId,
        group
    }));
    for (const group of refs.groups)
        if (group.kind === 'room' && group.expeditionId === expected.expeditionId && matched(group)) {
            const candidate = group.candidates[0],
                zone = zones.get(group.locator.zoneAuthorId),
                room = project.rooms.find(room => room.id === group.authorId);
            if (
                candidate.kind === 'geomorph' &&
                !conflicts.has(candidate.instanceId) &&
                candidate.areas.length &&
                candidate.areas.every(area => !conflicts.has(area.instanceId)) &&
                candidate.sourcePrefab === group.locator.sourcePrefab &&
                zone?.candidates[0].instanceId === candidate.zoneInstanceId &&
                room?.reference?.id === group.locator.room.id &&
                room.reference.revision === group.locator.room.revision
            )
                targets.push({expeditionId: group.expeditionId, kind: 'room', authorId: group.authorId, group});
        }
    return targets;
}
export function runtimeNativeTarget(targets: RuntimeAuthorTarget[], native: RuntimeNativeObject | null): RuntimeAuthorTarget | null {
    if (!native) return null;
    const matches = targets.filter(target => {
        const candidate = target.group.candidates[0];
        return (
            (candidate.kind === native.kind && candidate.instanceId === native.instanceId) ||
            (native.kind === 'area' && candidate.kind === 'geomorph' && candidate.areas.some(area => area.instanceId === native.instanceId))
        );
    });
    return matches.length === 1 ? matches[0] : null;
}

export interface RoomNavigationCoverage {
    roomId: string;
    status: 'unverified' | 'incomplete' | 'issues' | 'local-evidence';
    totalAreas: number;
    sampledAreas: number;
    missingChecks: number;
    confirmedErrors: number;
    suspicious: number;
    incomplete: boolean;
    /** Area samples and even complete connector paths never prove whole-room reachability. */
    reachability: 'not-verified';
}
export function roomNavigationCoverage(report: BalanceRuntimeReport, targets: RuntimeAuthorTarget[], rooms: readonly {id: string}[]): RoomNavigationCoverage[] {
    const required = ['area_course_node', 'area_navigation_data', 'area_navmesh_sample'];
    const checks = new Map<number, NavigationCheckView[]>();
    for (const view of navigationCheckViews(report))
        if (view.navigation && view.nativeObject?.kind === 'area') {
            const id = view.nativeObject.instanceId;
            checks.set(id, [...(checks.get(id) ?? []), view]);
        }
    const lost = navigationSummary(report).incomplete;
    return rooms.map(room => {
        const row: RoomNavigationCoverage = {
            roomId: room.id,
            status: 'unverified',
            totalAreas: 0,
            sampledAreas: 0,
            missingChecks: 0,
            confirmedErrors: 0,
            suspicious: 0,
            incomplete: true,
            reachability: 'not-verified'
        };
        const target = targets.find(target => target.kind === 'room' && target.authorId === room.id),
            native = target?.group.candidates[0];
        if (native?.kind !== 'geomorph') return row;
        row.totalAreas = native.areas.length;
        for (const area of native.areas) {
            const views = checks.get(area.instanceId) ?? [];
            row.confirmedErrors += views.filter(view => view.classification === 'confirmed_error').length;
            row.suspicious += views.filter(view => view.classification === 'suspicious').length;
            if (views.some(view => view.kind === 'area_navmesh_sample' && view.classification === 'passed')) row.sampledAreas++;
            row.missingChecks += required.filter(
                kind => !views.some(view => view.kind === kind && !['unknown', 'not_checked'].includes(view.classification))
            ).length;
        }
        row.incomplete = lost || row.missingChecks > 0;
        row.status = row.confirmedErrors || row.suspicious ? 'issues' : row.incomplete ? 'incomplete' : 'local-evidence';
        return row;
    });
}
