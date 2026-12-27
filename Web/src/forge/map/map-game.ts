import {formatVersion} from '../forge-version.ts';
import {GenerationRefusal} from './map-generation-plan.ts';
import {compiledGenerationIssues, generationRefusalIssue} from './map-generation-checks.ts';
import {remapGenerationForExport, mergeGenerationForExport, generationExportFiles} from './map-generation-package.ts';
import type {CompiledMapGeneration} from './map-generation-compile.ts';
import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {behaviorDisplayName} from '../behavior-name.ts';
import type {NativeDataBlock, NativeDataFile, NativeGameData, NativeGameCatalog, NativeGameDocument, NativeOwnedBlock} from './map-native-types.ts';
import {nativeObject, nativeObjects, nativeNumber} from './map-native-values.ts';
import {gameTypes, walkReferences, nativeDependencies, nativeMissingReferenceText} from './map-native-references.ts';
import {nativeZoneName} from './map-zone-alias.ts';
import {nativeTypeLabel} from './map-native-labels.ts';
import {validateGameDocument} from './map-native-document.ts';
import {nativeDesignSignature, rundownGenerationSignature} from './map-design-signature.ts';
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';

import {selectRundownExport} from './map-export-selection.ts';
import {assertFixedPlacementPackageExport} from './map-fixed-export.ts';
import {assertZoneEventPackageExport} from './map-zone-events.ts';
import {rundownLevelSlots, targetRundownId} from './map-rundown.ts';
import {mtfoRecordedLevels, nativeLevelUnlock, nativeTierUnlock} from './rundown-unlock.ts';
import {resolveExportDependencies} from './package-dependencies.ts';
import {waveBlockIdLimit, waveBlockTypes} from './map-native-ids.ts';
import type {MapProject, NativeBlock, NativeRoomTemplate} from './map-types.ts';
import type {MapRundown} from './map-document.ts';
import {sameResourceContent} from '../resource-schema.ts';
import type {JsonValue} from '../contracts.ts';
import {nativeBlockIdentity, nativeBlockName} from './map-native-identity.ts';
import {authoredTextBlocks, isTextResourceLiteral, nameLiteral} from '../text-resource.ts';
import {createNativePopulationPlan, type NativePopulationPlan} from './map-native-population-plan.ts';
import {MapExportCompiler} from './map-export-compiler.ts';
import type {MapExportProgressStep} from './map-export-progress.ts';
import {exportRundownPlayerFile} from './rundown-player.ts';
interface NativeExportOptions {
    source?: NativeBlock | null;
    catalog?: NativeGameCatalog | null;
    templates?: NativeRoomTemplate[];
    runtimeFeaturesPrepared?: boolean;
    populationPlan?: NativePopulationPlan;
    compiler?: MapExportCompiler;
    progress?: MapExportProgressStep;
    /** The author ID works' names start with (`<author>_<work>_<number>`): the package team; `local` outside a package. */
    authorId?: string;
}
export interface NativeExportReport {
    format: 'infini-gtfo-export-report';
    version: string;
    gameTested: false;
    source: NativeBlock | null;
    targetRundownId: number;
    levels: NativeBlock[];
    supplies: NativeBlock[];
    warnings: string[];
    generationChecks?: {projectId: string; issue: import('./map-generation-checks.ts').MapGenerationIssue}[];
    weapons?: NativeBlock;
    package?: NativeBlock;
}
// Native DataBlock authoring. References are typed by their native field and owner;
// arbitrary numbers (seeds, sound IDs, enum values) must never be rewritten as IDs.
import {inspectNativeContent, type NativeIssue} from './map-native-checks.ts';
import {gtfoBlockingCodes, inspectGtfoProject, persistentIdIssues, unknownEnumIssues, type GtfoCheckIssue} from './map-gtfo-checks.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {mountDefinition, unmountedBehaviors} from './map-mounts.ts';
import {nativeExportBaseDependencies} from '../forge-release.ts';
import {stripNativeAuthorIds} from './map-native-codec.ts';
import {persistMapProject} from './map-room-references.ts';
import {validateNativeMapFieldValues} from './map-native-field-validation.ts';
import {mapPackageId, mapPluginFolder} from './map-plugin-folder.ts';
import {errorMessage} from '../json.ts';
const clone = <T>(value: T): T => structuredClone(value);
const layerKeys = ['mapNativeChecks.main', 'mapNativeChecks.secondary', 'mapNativeChecks.overload'] as const;
/** 校验文案按作者看到的东西指认：目标层与 ZONE 编号，不写布局编号、区域索引或字段名。 */
export function validateNativeExpedition(game: unknown, data: NativeGameData): string[] {
    if (game === null || game === undefined) return [t('mapNativeChecks.validation.noLevel')];
    validateGameDocument(game);
    const {blocks, missing} = nativeDependencies(game, data);
    const errors = missing.map(row => nativeMissingReferenceText(row));
    const layerLayouts = [game.level.LevelLayoutData, game.level.SecondaryLayout, game.level.ThirdLayout].map(value => nativeNumber(value));
    const layerText = (layoutId: JsonValue | undefined): string => {
        const index = layerLayouts.findIndex(value => value !== undefined && value === nativeNumber(layoutId));
        return index < 0 ? t('mapNativeChecks.validation.dimensionLayer') : t(layerKeys[index]);
    };
    const layoutId = nativeNumber(game.level.LevelLayoutData);
    if (layoutId === undefined || !Number.isInteger(layoutId) || layoutId <= 0) errors.push(t('mapNativeChecks.validation.mainLayoutMissing'));
    const mainLayer = nativeObject(game.level.MainLayerData);
    const objectiveReference = nativeObject(mainLayer?.ObjectiveData);
    const objectiveId = nativeNumber(objectiveReference?.DataBlockId);
    if (objectiveId === undefined || !Number.isInteger(objectiveId) || objectiveId <= 0) errors.push(t('mapNativeChecks.validation.mainObjectiveMissing'));
    for (const {type, block} of blocks) {
        try {
            validateNativeMapFieldValues(block, type);
        } catch (error) {
            errors.push(errorMessage(error));
        }
        if (type !== 'LevelLayout') continue;
        const layer = layerText(block.persistentID);
        const zones = nativeObjects(block.Zones);
        if (!zones.length) {
            errors.push(t('mapNativeChecks.validation.layoutNoZones', {layer}));
            continue;
        }
        const zoneText = (zone: NativeBlock): string => nativeZoneName(block, zone);
        const zoneIndexes = zones.map(zone => nativeNumber(zone.LocalIndex));
        const ids = new Set(zoneIndexes.filter((value): value is number => value !== undefined));
        if (ids.size !== zones.length || !ids.has(0)) errors.push(t('mapNativeChecks.validation.zoneIndexDuplicate', {layer}));
        for (const zone of zones) {
            if (zone.TurnOffAlarmOnTerminal !== true) continue;
            const terminalPuzzle = nativeObject(zone.TerminalPuzzleZone);
            const targetIndex = nativeNumber(terminalPuzzle?.LocalIndex);
            const target = targetIndex === undefined ? undefined : zones.find(candidate => nativeNumber(candidate.LocalIndex) === targetIndex);
            if (!target) errors.push(t('mapNativeChecks.validation.alarmTerminalZoneMissing', {zone: zoneText(zone)}));
            else if (target.ForbidTerminalsInZone === true || !nativeObjects(target.TerminalPlacements).length)
                errors.push(t('mapNativeChecks.validation.alarmTerminalZoneUnavailable', {zone: zoneText(zone), target: zoneText(target)}));
        }
        // 游戏按区域列表的顺序生成，来源必须是列表里更早的区域（R5C1 的 4 区从排在它前面的 8 区长出）。
        // 原版 R8C1、R8D2 的第二层有区域把来源写成自己，照原样接受。
        const built = new Set<number>();
        for (const zone of zones) {
            const localIndex = nativeNumber(zone.LocalIndex),
                buildFrom = nativeNumber(zone.BuildFromLocalIndex);
            if (localIndex === undefined || buildFrom === undefined) {
                errors.push(t('mapNativeChecks.validation.zoneIndexInvalid', {layer}));
                continue;
            }
            if (localIndex !== 0 && !ids.has(buildFrom)) errors.push(t('mapNativeChecks.validation.sourceZoneMissing', {zone: zoneText(zone)}));
            else if (localIndex !== 0 && buildFrom !== localIndex && !built.has(buildFrom))
                errors.push(t('mapNativeChecks.validation.sourceZoneOrder', {zone: zoneText(zone)}));
            built.add(localIndex);
        }
    }
    const optionalLayers = [
        ['SecondaryLayerEnabled', 'SecondaryLayout', 1],
        ['ThirdLayerEnabled', 'ThirdLayout', 2]
    ] as const;
    for (const [enabled, layout, layer] of optionalLayers)
        if (game.level[enabled] === true && !nativeNumber(game.level[layout]))
            errors.push(t('mapNativeChecks.validation.layerLayoutMissing', {layer: t(layerKeys[layer])}));
    return [...new Set(errors)];
}
export function nativeContentIssues(game: unknown, data: NativeGameData) {
    if (game === null || game === undefined) return [];
    validateGameDocument(game);
    return inspectNativeContent(game, data, nativeDependencies(game, data).blocks, (type: string, id: number) => blockFor(game, data, type, id));
}

export interface NativeExportDiagnostic {
    code: string;
    severity: 'error' | 'warning';
    message: string;
    source: 'validation' | 'native' | 'gtfo' | 'behavior' | 'rules';
    native?: NativeIssue;
    gtfo?: GtfoCheckIssue;
    objectId?: string;
    rule?: import('./map-rule-diagnostics.ts').NativeRuleDiagnostic;
}
/** The package and its pre-download checklist inspect the same compiled snapshot. Preserve the
 * writer's existing guard/severity rules and raw warning text; provenance is for UI location only. */
export function nativeExportDiagnostics(
    entry: Pick<MapRundown['expeditions'][number], 'id' | 'project'>,
    game: NativeGameDocument,
    data: NativeGameData,
    {templates = [], language = getLanguage()}: {templates?: NativeRoomTemplate[]; language?: string} = {}
) {
    const issues: NativeExportDiagnostic[] = validateNativeExpedition(game, data).map(message => ({
        code: 'native-invalid',
        severity: 'error',
        message,
        source: 'validation'
    }));
    const warnings: string[] = [];
    const add = (row: NativeExportDiagnostic, prefix = true) => {
        issues.push(row);
        if (row.severity === 'warning') warnings.push(prefix ? `${entry.project.name}: ${row.message}` : row.message);
    };
    const generationIssues = compiledGenerationIssues(entry.project, game, templates, language);
    for (const issue of generationIssues)
        add({
            code: issue.code,
            severity: issue.severity ?? 'error',
            message: issue.message,
            source: 'rules',
            objectId: issue.roomId ?? issue.zoneId ?? undefined,
            rule: {code: issue.code, severity: issue.severity ?? 'error', message: issue.message, objectId: issue.roomId ?? issue.zoneId, fieldPath: issue.path}
        });
    for (const native of nativeContentIssues(game, data))
        add({code: native.code, severity: native.severity, message: native.message, source: 'native', native});
    const gtfo = [
        ...inspectGtfoProject(entry.project, {templates, language}),
        ...persistentIdIssues([{id: entry.id, name: entry.project.name, project: entry.project}], data, {language}),
        ...unknownEnumIssues(game, {language})
    ];
    for (const finding of gtfo)
        add({
            code: finding.code,
            severity: finding.severity === 'error' && gtfoBlockingCodes.includes(finding.code) ? 'error' : 'warning',
            message: finding.message,
            source: 'gtfo',
            gtfo: finding
        });
    const errors = issues.filter(issue => issue.severity === 'error').map(issue => issue.message);
    for (const id of unmountedBehaviors(entry.project)) {
        const document = mountDefinition(entry.project, id)?.document;
        add({
            code: 'behavior-unmounted',
            severity: 'warning',
            message: t('mapProject.behavior_unmounted', {behavior: document ? behaviorDisplayName(document, language) : id}, language),
            source: 'behavior',
            objectId: id
        });
    }
    const describedWarnings = new Map<string, number>();
    for (const rule of game.rules?.diagnostics ?? [])
        if (rule.severity === 'warning') {
            add(
                {code: rule.code, severity: rule.severity, message: rule.message, source: 'rules', rule, ...(rule.objectId ? {objectId: rule.objectId} : {})},
                false
            );
            describedWarnings.set(rule.message, (describedWarnings.get(rule.message) ?? 0) + 1);
        }
    // A rule document may carry warnings without provenance. Match occurrences, not just
    // text, so an additional equally worded warning is still visible.
    for (const message of game.rules?.warnings ?? []) {
        const described = describedWarnings.get(message) ?? 0;
        if (described) describedWarnings.set(message, described - 1);
        else add({code: 'native-generation', severity: 'warning', message, source: 'rules'}, false);
    }
    return {issues, errors, warnings};
}

/** 包级导出编号：写进包里的每个被改动块拿到的 persistentID，键是 `<块类型>:<编译期编号>`
 *  （`nativeDependencies` 的记号）。分配是包级的——按关卡顺序、按类型单调递增、跨关卡共用一个序列——
 *  所以整份 Rundown 只建一次、逐关按同一顺序取号：`exportNativeRundown` 用它写原生表，行为计划的
 *  `enemy-type` 挂载读同一份结果（`map-forge-plans.ts` 的 `enemyVariantExports`），两处不会各算一个号。
 *  `forLevel` 顺带交出这一关的依赖闭包，调用方写表与算编号读的是同一次遍历。 */
export function nativeExportNumbering(data: NativeGameData) {
    const originals = new Map(gameTypes.map(type => [type, new Map((data[type]?.Blocks ?? []).map(block => [block.persistentID, block]))]));
    // Reserve an unused ID for each copied block. Distinct expeditions never share mutable blocks.
    // Survival spawning serializes the settings and population reference as UInt16: the wave object
    // stores `ushort settingsID`/`ushort populationDataID` and the position overload truncates the
    // uint argument to a word. Both wave tables therefore take their numbers from the same 1–65535
    // window the game can address; a 32-bit DataBlock id such as 1000000 would become 16960 and load
    // a different block than the one the author named.
    const next = new Map(gameTypes.map(type => [type, waveBlockTypes.includes(type) ? 1 : 1000000]));
    const assigned = new Map<string, Set<number>>();
    const authoredTexts = new Map<number, NativeDataBlock>();
    const allocate = (type: string, authoredText?: NativeDataBlock): number => {
        const used = assigned.get(type) ?? new Set<number>();
        assigned.set(type, used);
        const original = originals.get(type) ?? new Map<number, NativeDataBlock>();
        // New Text resources already have stable author identities. Presentation literals retain that id;
        // modified vanilla Text blocks still get a copied id, exactly like other copied native dependencies.
        if (authoredText !== undefined) {
            const id = authoredText.persistentID,
                previous = authoredTexts.get(id);
            if (original.has(id) || (used.has(id) && (!previous || !sameResourceContent(previous, authoredText))))
                throw Error(t('authoringMessages.mapNativeIdentity.generated_identity_collision_908736', {value1: type, value2: String(id)}));
            // Identical immutable text is package-owned; every expedition keeps the same reference.
            if (!previous) authoredTexts.set(id, clone(authoredText));
            used.add(id);
            return id;
        }
        let id = next.get(type) ?? 1000000;
        while (original.has(id) || used.has(id)) id++;
        if (waveBlockTypes.includes(type) && id > waveBlockIdLimit)
            throw Error(
                t('mapNativeChecks.validation.idsExhausted', {kind: nativeTypeLabel(type) ?? t('mapNativeChecks.validation.gameData'), max: waveBlockIdLimit})
            );
        used.add(id);
        next.set(type, id + 1);
        return id;
    };
    return {
        forLevel(game: NativeGameDocument) {
            const dependencies = nativeDependencies(game, data).blocks;
            // Native immutable dependencies keep their IDs and name-based lookups.
            // Copy changed blocks and their referencing parents, not every enemy/text
            // once per expedition (which also instantiates redundant enemy prefabs).
            const changed = new Set(
                dependencies
                    .filter(
                        dependency =>
                            dependency.type === 'LevelLayout' ||
                            JSON.stringify(dependency.block) !== JSON.stringify(originals.get(dependency.type)?.get(dependency.id))
                    )
                    .map(dependency => `${dependency.type}:${dependency.id}`)
            );
            let grew = true;
            while (grew) {
                grew = false;
                for (const b of dependencies) {
                    const token = `${b.type}:${b.id}`;
                    if (changed.has(token)) continue;
                    walkReferences(b.block, b.type, (type, id) => {
                        if (changed.has(`${type}:${id}`)) {
                            changed.add(token);
                            grew = true;
                        }
                    });
                }
            }
            return {
                dependencies,
                ids: new Map(
                    dependencies
                        .filter(b => changed.has(`${b.type}:${b.id}`))
                        .map(b => [`${b.type}:${b.id}`, allocate(b.type, b.type === 'Text' && !originals.get('Text')?.has(b.id) ? b.block : undefined)])
                )
            };
        }
    };
}

export async function exportNativeRundown(
    rundown: MapRundown,
    data: NativeGameData,
    {
        source = null,
        catalog = null,
        templates = [],
        runtimeFeaturesPrepared = false,
        populationPlan,
        compiler = new MapExportCompiler(),
        progress,
        authorId = 'local'
    }: NativeExportOptions = {}
) {
    rundown = selectRundownExport(rundown);
    if (!runtimeFeaturesPrepared)
        for (const entry of rundown.expeditions) {
            assertFixedPlacementPackageExport(entry.project);
            assertZoneEventPackageExport(entry.project);
        }
    // 关卡槽位只在一处推导：写进包的位置与计划里 `level` 挂载的 reference 都读这份表。
    const slots = rundownLevelSlots(rundown);
    const recorded = rundown.packageSettings?.menuMode === 'mtfo' ? mtfoRecordedLevels(rundown) : undefined;
    const numbering = nativeExportNumbering(data);
    const exportedTexts = new Set<number>();
    const populationAllocation = populationPlan ?? (await createNativePopulationPlan(rundown, data));
    const target = nativeDataBlock(data, 'Rundown', targetRundownId);
    if (!target) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !target`});
    const generationBundles: {project: MapProject; bundle: CompiledMapGeneration}[] = [];
    const configs: Record<string, string> = {},
        output = new Map<string, NativeDataBlock[]>(),
        ownedDataBlocks: NativeOwnedBlock[] = [],
        report: NativeExportReport = {
            format: 'infini-gtfo-export-report',
            version: formatVersion,
            gameTested: false,
            source,
            targetRundownId,
            levels: [],
            supplies: [],
            warnings: [
                authoringText('authoringMessages.mapGame.the_game_generates_the_final_5741df', {}),
                authoringText('authoringMessages.mapGame.static_checks_do_not_verify_83eece', {})
            ]
        };
    const custom = clone(target),
        storytelling = nativeObject(custom.StorytellingData);
    if (!storytelling) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !storytelling`});
    custom.name = rundown.name;
    custom.VanityItemLayerDropDataBlock = 0;
    storytelling.Title = nameLiteral(rundown);
    Object.assign(custom, nativeTierUnlock(rundown));
    storytelling.SurfaceDescription = rundown.story?.surfaceDescription || 0;
    storytelling.TextLog = rundown.story?.textLog || 0;
    storytelling.ExternalExpTitle = rundown.story?.externalTitle || 0;
    for (const tier of ['A', 'B', 'C', 'D', 'E']) custom['Tier' + tier] = [];
    const step = progress;
    let completed = 0;
    for (const sourceEntry of rundown.expeditions) {
        const started = performance.now();
        const entry = {...sourceEntry, project: {...sourceEntry.project, roomLibrary: sourceEntry.project.roomLibrary ?? rundown.roomLibrary}};
        const game = await compiler
            .compile({
                project: entry.project,
                data,
                catalog,
                templates,
                language: getLanguage(),
                purpose: 'check',
                population: {plan: populationAllocation, levelId: entry.id}
            })
            .catch(error => {
                if (error instanceof GenerationRefusal) throw Error(generationRefusalIssue(error, entry.project).message, {cause: error});
                throw error;
            });
        // READLOG sends a Text identity. Materialize prose only in this export snapshot;
        // editor views retain author text. Equal prose in distinct files stays unambiguous.
        const used = new Set(Object.entries(game.blocks).flatMap(([type, blocks]) => blocks.map(block => `${type}:${block.persistentID}`)));
        for (const layout of game.blocks.LevelLayout ?? [])
            for (const zone of nativeObjects(layout.Zones))
                for (const [terminalIndex, terminal] of nativeObjects(zone.TerminalPlacements).entries())
                    for (const [logIndex, log] of nativeObjects(terminal.LocalLogFiles).entries()) {
                        if (typeof log.FileContent !== 'string') continue;
                        // An authored text resource already has its own Text block (every language column); point at it
                        // instead of wrapping the reference's characters in a second block.
                        if (isTextResourceLiteral(log.FileContent)) {
                            const textId = Number(/^forge:text:([0-9]+)@/.exec(log.FileContent)![1]);
                            if (!game.blocks.Text?.some(block => block.persistentID === textId)) throw Error(t('logic.textInvalid'));
                            log.FileContent = textId;
                            continue;
                        }
                        const owner = `${entry.id}/${layout.persistentID}/${zone.LocalIndex}/${terminalIndex}/${logIndex}`;
                        const id = nativeBlockIdentity('Text', `terminal-log:${owner}`, data, used);
                        (game.blocks.Text ??= []).push({
                            persistentID: id,
                            name: `${owner} ${log.FileName}`,
                            internalEnabled: true,
                            SkipLocalization: true,
                            MachineTranslation: false,
                            English: log.FileContent,
                            Description: '',
                            CharacterMetaData: 0
                        });
                        log.FileContent = id;
                    }
        const {errors, warnings} = nativeExportDiagnostics(entry, game, data, {templates});
        report.warnings.push(...warnings);
        if (errors.length) throw Error(`${entry.project.name}:\n${errors.join('\n')}`);
        // 包里的位置与计划里的 reference 都从这个槽位来。缺 Rundown tier 的工程已经在上面按原生
        // 关卡数据报过错，这里只挡住“编译得过但没有可写位置”的输入。
        const slot = slots.get(entry.id);
        if (!slot) throw Error(t('authoringMessages.mapGame.expedition_has_no_rundown_tier_99a752', {value1: entry.project.name}));
        if (game.tier !== slot.tier)
            throw Error(
                t('authoringMessages.mapGame.compiled_tier_does_not_match_359748', {value1: entry.project.name, value2: game.tier, value3: slot.reference})
            );
        const {dependencies, ids} = numbering.forLevel(game);
        const rewrite = (value: NativeBlock, type: string): NativeBlock => {
            const result = stripNativeAuthorIds(value);
            walkReferences(result, type, (target, id, parent, key) => {
                const mapped = ids.get(`${target}:${id}`);
                if (mapped === undefined) return;
                if (Array.isArray(parent) && typeof key === 'number') parent[key] = mapped;
                else if (!Array.isArray(parent) && typeof key === 'string') parent[key] = mapped;
            });
            return result;
        };
        const authorKeys = new Map(Object.entries(game.bindings.blocks).map(([key, binding]) => [`${binding.type}:${binding.id}`, key]));
        for (const {type, id, block} of dependencies) {
            const mapped = ids.get(`${type}:${id}`);
            if (mapped === undefined) continue;
            // Only newly authored Text retains its id; vanilla edits are still separate per level.
            const sharedText = type === 'Text' && mapped === id;
            if (sharedText) {
                if (exportedTexts.has(mapped)) continue;
                exportedTexts.add(mapped);
            }
            const result: NativeDataBlock = {
                ...rewrite(block, type),
                persistentID: mapped,
                name: nativeBlockName(type, authorKeys.get(`${type}:${id}`), block.name, mapped, authorId)
            };
            ownedDataBlocks.push({type, id: mapped, sourceId: id, ...(sharedText ? {} : {expeditionId: entry.id})});
            const blocks = output.get(type);
            if (blocks) blocks.push(result);
            else output.set(type, [result]);
        }
        const level = rewrite(game.level, 'Rundown'),
            descriptive = nativeObject(level.Descriptive);
        if (!descriptive) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !descriptive`});
        descriptive.Prefix = slot.tier;
        descriptive.SkipExpNumberInName = false;
        level.Enabled = true;
        Object.assign(level, nativeLevelUnlock(entry, slots, recorded?.has(entry.id)));
        if (game.rules?.generation && rundown.packageSettings?.menuMode !== 'mtfo') {
            const remapped = await remapGenerationForExport(
                entry.project,
                game.rules.generation,
                {
                    packageId: mapPackageId,
                    version: '1.0.0',
                    numberFor: (kind, id) => ids.get(`${kind}:${id}`) ?? id,
                    referenceFor: () => slot.reference,
                    rewriteNative: rewrite
                },
                getLanguage()
            );
            if (remapped.generation) generationBundles.push({project: entry.project, bundle: remapped.generation});
            if (remapped.issues.length) throw Error(remapped.issues.map(check => check.issue.message).join('\n'));
        }
        const exportedId = (type: string, id: number) => ids.get(`${type}:${id}`) ?? id;
        // 签名算在包里那份存档写法上（房间只留引用）：拿包里的 rundown.forge 就能复核。
        const authored = {
            schemaVersion: formatVersion,
            sha256: await nativeDesignSignature(persistMapProject(entry.project, rundown.roomLibrary)),
            source: clone(entry.project.native?.source ?? null),
            layouts: Object.fromEntries(
                Object.entries(game.bindings.layouts).map(([owner, value]) => [owner, {...value, id: exportedId('LevelLayout', value.id)}])
            ),
            zones: Object.fromEntries(
                Object.entries(game.bindings.zones).map(([owner, value]) => [
                    owner,
                    {layoutId: exportedId('LevelLayout', game.bindings.layouts[value.layoutId].id), index: value.index}
                ])
            )
        };
        const tierLevels = custom['Tier' + slot.tier];
        if (!Array.isArray(tierLevels)) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !Array.isArray(tierLevels)`});
        // A skipped author slot remains disabled in the native tier array, preserving every following address.
        const vanillaTier = target['Tier' + slot.tier];
        if (!Array.isArray(vanillaTier) || !vanillaTier.length)
            throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !Array.isArray(vanillaTier) || !vanillaTier.length`});
        const emptySlot = nativeObject(vanillaTier[0]);
        if (!emptySlot) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !emptySlot`});
        for (let index = 0; index < slot.index; index++)
            if (!tierLevels[index]) tierLevels[index] = {...clone(emptySlot), Enabled: false, VanityItemsDropData: {Groups: []}};
        tierLevels[slot.index] = level;
        report.levels.push({
            id: entry.id,
            name: entry.project.name,
            preset: game.presetId,
            tier: slot.tier,
            levelLayout: level.LevelLayoutData,
            blocks: dependencies.length,
            authored
        });
        step?.update(++completed, undefined, {level: {id: entry.id, name: entry.project.name}, itemElapsedMs: performance.now() - started});
    }
    const folder = mapPluginFolder;
    const {generation, issues: generationChecks} = await mergeGenerationForExport(generationBundles, {
        id: `rundown:${targetRundownId}`,
        revision: await rundownGenerationSignature(rundown)
    });
    if (generationChecks.length) throw Error(generationChecks.map(check => check.issue.message).join('\n'));
    if (generation) Object.assign(configs, generationExportFiles(generation, folder));
    // The title's own Text block (every language column), unless a level already carries the same text.
    for (const text of rundown.nameText ? authoredTextBlocks(rundown.nameText) : []) {
        const id = nativeBlockIdentity('Text', text.id, data, new Set());
        if (exportedTexts.has(id)) continue;
        exportedTexts.add(id);
        const block: NativeDataBlock = {
            ...text.fields,
            persistentID: id,
            name: nativeBlockName('Text', undefined, undefined, id, authorId),
            internalEnabled: true
        };
        output.set('Text', [...(output.get('Text') ?? []), block]);
        ownedDataBlocks.push({type: 'Text', id, sourceId: id});
    }
    output.set('Rundown', [custom]);
    ownedDataBlocks.push({type: 'Rundown', id: targetRundownId, sourceId: targetRundownId});
    // Each changed table is the vanilla table with this export's rows in place of the ones they replace. The rows
    // themselves are shared with `data`, never copied or serialized here: readers take them as they are and copy
    // only the rows they change.
    const tables: Record<string, NativeDataFile> = {};
    for (const [type, blocks] of output) {
        const sourceFile = data[type];
        if (!sourceFile) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !sourceFile`});
        const replaced = new Set(blocks.map(block => block.persistentID)),
            rows = [...sourceFile.Blocks.filter(block => !replaced.has(block.persistentID)), ...blocks];
        tables[type] = {...sourceFile, Blocks: rows, LastPersistentID: Math.max(sourceFile.LastPersistentID || 0, ...rows.map(b => b.persistentID))};
    }
    // 玩家基础数值是整包一份的原生块：没改过就不写，保持原版。
    const player = exportRundownPlayerFile(rundown.player, data);
    if (player) tables.Player = player;
    const resolvedDependencies = resolveExportDependencies(nativeExportBaseDependencies(!!recorded?.size), []);
    if (resolvedDependencies.errors.length) throw Error(resolvedDependencies.errors.join(' | '));
    report.warnings.push(...resolvedDependencies.warnings);
    report.warnings = [...new Set(report.warnings)];
    return {files: configs, tables, report, ownedDataBlocks, exportedDependencies: resolvedDependencies.dependencies};
}
