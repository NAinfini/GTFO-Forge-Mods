import {formatVersion} from '../../forge/forge-version.ts';
import {dependencyNamePattern} from '../../forge/content-identity.ts';
import {waveSpawnWarnings} from '../../forge/map/map-wave-anchors.ts';
import {authorExtraDependencyLocks} from '../../forge/extra-dependency-locks.ts';
import {embeddedBehaviorDocuments} from '../../forge/behavior-library.ts';
import {hasBehaviorFogReferences} from '../../forge/map/map-behavior-fog-references.ts';
import {collectReachableEnemyBehaviors, enemyBehaviorMountReference} from '../../forge/map/map-enemy-behavior-usage.ts';
import {PackageMapValidationError} from './map-package-errors.ts';
import {assertMountedLevelResources} from './map-package-level-resources.ts';
export {PackageMapValidationError} from './map-package-errors.ts';
import {loadNativeSchema} from '../../forge/map/native-schema.ts';
import {collectWaveHostBehaviors} from '../../forge/map/map-wave-behavior.ts';
import {terminalGuide} from './export/map-terminal-guide.ts';
import {resolveMapProjectText, assertMapExportDocument} from '../../forge/map/map-text-references.ts';
import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {selectRundownExport} from '../../forge/map/map-export-selection.ts';
import {equipmentReferenceKey, resolveRundownEquipmentSources, type WorkshopEquipmentItem} from '../../forge/rundown-equipment-reference.ts';
import {rundownEquipmentUsageFiles} from '../../forge/rundown-equipment-usage.ts';
import {mapConsumableItemIds} from '../../forge/map/map-item-references.ts';
import {mapDataWithConsumables, mapRundownEquipmentReferences, resolveMapFixedItemReferences} from '../../forge/map/map-consumables.ts';
import {exportNativeRundown, nativeExportNumbering, type NativeExportReport} from '../../forge/map/map-game.ts';
import {nativeNumber, nativeObject} from '../../forge/map/map-native-values.ts';
import {rundownAuthoringSignature} from '../../forge/map/map-design-signature.ts';
import {validateNativeDataFile} from '../../forge/map/map-native-document.ts';
import {type NativeDataFile, type NativeEditingDocument, type NativeGameCatalog, type NativeGameData} from '../../forge/map/map-native-types.ts';
import {createNativePopulationPlan, type NativePopulationPlan} from '../../forge/map/map-native-population-plan.ts';
import {rundownLevelProject, rundownLevelSlots, toPersistedRundown} from '../../forge/map/map-rundown.ts';
import {mtfoRecordedLevels} from '../../forge/map/rundown-unlock.ts';
import {assertNativeRoomExport, referencedRooms} from '../../forge/map/map-room-references.ts';
import {roomIdentity, verifyRoomRecord} from '../../forge/room/room-library-model.ts';
import {requireResource} from '../../forge/resource-schema.ts';
import {
    collectBehaviorUsage,
    compileForgeBehaviorPlans,
    createBehaviorUsage,
    enemyAppearanceDocument,
    enemyAppearancePath,
    enemyVariantExports,
    equipmentAttachments,
    type BehaviorUsage,
    type ForgePlanCompileOptions
} from '../../forge/map/map-forge-plans.ts';
import {authoredScanExportTargets, hasNativeScanResources, prepareAuthoredScanReferences} from '../../forge/map/map-native-resource-references.ts';
import {mapPluginFolder} from '../../forge/map/map-plugin-folder.ts';
import {resolveContentPackResources} from '../../forge/content-pack.ts';
import {buildRundownPack, type RundownOwnedContent} from '../../forge/rundown-pack.ts';
import {resolveSentryTools} from '../../forge/map/map-sentry-equipment.ts';
import {compiledWeaponContentFromFileSet} from '../workshop/weapon-content-native.ts';
import {mapRoomExport} from '../room-editor/map-room-export.ts';
import {collectImageBoardFiles} from '../../forge/map/map-image-resources.ts';
import {customAnimationResourceFiles} from '../../forge/custom-animation.ts';
import {
    collectMapBehaviors,
    collectMapZoneEventBehaviors,
    assertMapObjectAddressLiterals,
    mountInputDocuments,
    mapBehaviorExportInputs
} from '../../forge/map/map-behaviors.ts';
import {assertMapObjectAddressLevelScope} from '../../forge/map/map-object-address.ts';
import {alignLevelGlobals, assertVariablesExportable} from '../../forge/map/map-variables.ts';
import {type RuntimeAuthorReference} from '../../forge/map/map-balance-report.ts';
import type {RuntimeRoomLocator} from '../../forge/map/map-balance-report.ts';
import {collectTriggerZoneDocuments} from '../../forge/map/map-trigger-zone.ts';
import {collectTeleportAreaDocuments} from '../../forge/map/map-teleport-areas.ts';
import {authoredResourceExportScopes} from '../../forge/logic/authored-resource-source.ts';
import {missingLevelResources, levelResourceProblemText, type LevelResourceCatalog} from '../logic/level-resource-problems.ts';
import {collectInteractionPointDocuments} from '../../forge/map/map-interaction-point.ts';
import {collectExtractionDocuments, elevatorExtraction} from '../../forge/map/map-extraction.ts';
import {collectEntryLandingDocuments} from '../../forge/map/map-entry-landing.ts';
import {assertBehaviorTargetsSurvive, collectImportedModelFiles, collectPlacedModelDocuments} from '../../forge/map/map-placed-model.ts';
import type {ExportResources, RemovedFromPackage, ResourceAttribution} from '../../forge/resource-snapshot.ts';
import {browserExportResources} from '../../shared/storage/resource-bytes.ts';
import {collectFixedPlacementDocuments, fixedPlacementWarnings} from '../../forge/map/map-fixed-export.ts';
import {loadLandingFloors} from '../../forge/map/map-dimension-landings.ts';
import {lowModelCatalog} from '../../forge/map/map-catalog.ts';
import {carryItemTableRows, collectCarryItemDocuments, mapDataWithCarryItems} from '../../forge/map/map-carry-items.ts';
import {assertDimensionJourneys} from '../../forge/map/map-dimensions.ts';
import {mapWaveAnchorDocumentPath, waveAnchorDocument, waveAnchorSettingsProblems} from '../../forge/map/map-wave-anchors.ts';
import {
    mapWaveResources,
    prepareWaveResourceExport,
    exportedWaveResources,
    assertWaveResourceLiterals,
    mapWaveResourceDocumentPath,
    type MapWaveResource,
    type WaveResourceRow
} from '../../forge/map/map-wave-resources.ts';
import {completeWaveExport, appendWaveExportBlocks, type WaveExportBlock} from '../../forge/map/map-wave-export.ts';
import {waveHostPrograms, waveResourceDocument, remapWaveResourceDocument, type WaveHostProgram} from '../../forge/map/map-wave-program.ts';
import {
    buildScoutWaveDocument,
    hasScoutWaveOverrides,
    mapScoutWaveDocumentPath,
    remapScoutWaveDocument,
    type ScoutWaveDocument
} from '../../forge/map/map-scout-waves.ts';
import {nativeDesignSignature} from '../../forge/map/map-design-signature.ts';
import {doorBuildEntries, mapDoorBuildDocumentPath} from '../../forge/map/map-door-build.ts';
import {mapSystemObjectDocumentPath, systemObjectDocumentEntries} from '../../forge/map/map-system-objects.ts';
import {collectScanCoverageDocuments} from '../../forge/map/map-scan-coverage.ts';
import {collectDoorLockDocuments} from '../../forge/map/map-door-locks.ts';
import {collectObjectiveRoundDocuments} from '../../forge/map/map-objective-rounds.ts';
import {collectGlobalLightDocuments} from '../../forge/map/map-global-light.ts';
import {collectBotSlotDocuments} from '../../forge/map/map-bot-slots.ts';
import {collectCarryOnBackDocuments} from '../../forge/map/map-carry-on-back.ts';
import {compiledRoomLocators, placementRooms} from '../../forge/map/map-room-locators.ts';
import {assertRoomGenerationReady, mtfoLayoutIssue} from '../../forge/map/map-room-generation.ts';
import {collectInteriorDoorDocuments} from '../../forge/map/map-interior-doors.ts';
import {equipmentDomain} from '../../forge/equipment/equipment-authoring.ts';
import {readWeaponFileSets, mergeNativeTables, weaponPropertyProfilePackageFiles, type WeaponFileSet} from '../workshop/weapon-package-files.ts';
import {contentPackId, stableContentId} from '../../forge/content-pack.ts';
import {issuedContentId} from '../../forge/content-ids.ts';
import {
    assertLoadoutExportable,
    equipmentSlot,
    loadoutIssues,
    loadoutPolicySlots,
    rundownLoadoutMode,
    rundownOfficialGear,
    writeRundownLoadoutPolicy
} from '../../forge/map/rundown-loadout.ts';
import {
    resolvePackageDependencies,
    writeGamePackage,
    packagePluginFolder,
    packageLoadoutPolicyPath,
    type GamePackageResult
} from '../workshop/package-writer.ts';
import {readyLanguage, t} from '../../shared/i18n/i18n.ts';
import {isConsumableProject} from '../../forge/equipment/workshop-data.ts';
import type {NativeBlock, NativeRoomTemplate} from '../../forge/map/map-types.ts';
import {authoredTextBlocks} from '../../forge/text-resource.ts';
import type {ResourceReference} from '../../forge/resource-contracts.ts';
import type {WorkshopCatalog} from '../../forge/equipment/workshop-data.ts';
import {assertForgeJson, cloneForgeSnapshot, freezeForgeJson, errorMessage} from '../../forge/json.ts';
import {MapExportProgress, type MapExportProgressOptions} from '../../forge/map/map-export-progress.ts';
import {MapExportCompiler} from '../../forge/map/map-export-compiler.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {editorDataResources} from '../../forge/lib/data-resource-paths.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';

// 地图包只负责地图那一半：Rundown 选择与槽位、原生规则与原生表、行为计划的挂载目标、房间与地址、
// 终端清单。包本身的规则（manifest、依赖闭包、武器表合并、随包文档、工程清单、逐文件报告、归档）
// 全在 site/package-writer.ts：地图包与纯武器包写的是同一套代码，不复制第二份。
const json = (value: unknown): string => {
    assertForgeJson(value, 'map package JSON');
    return JSON.stringify(value) + '\n';
};
const message = (error: unknown): string => errorMessage(error);

/** 写包前的房间校验：只校验这次导出引用到的房间，同一 revision 只算一次内容摘要。
 *  没被引用到的房间不展开，也不因为它坏掉而挡住这次导出。 */
async function verifyReferencedRooms(rundown: MapRundown, progress: MapExportProgress) {
    const archive = rundown?.roomLibrary,
        verified = new Set<string>();
    const references = referencedRooms(rundown),
        step = progress.start('rooms', new Set(references.map(roomIdentity)).size);
    try {
        for (const reference of references) {
            const key = roomIdentity(reference);
            if (verified.has(key)) continue;
            const record = archive?.rooms.find((row: {reference: ResourceReference}) => roomIdentity(row.reference) === key);
            requireResource(record, 'Room revision is missing from the project archive: ' + key);
            await verifyRoomRecord(record);
            verified.add(key);
            step.update(verified.size);
        }
        step.finish();
    } catch (error) {
        step.fail();
        throw error;
    }
}
async function preparePackageRundown(value: MapRundown, progress: MapExportProgress) {
    // 导出按引用读房间：编辑器里的 Rundown 已经解析过定义，这里在写包之前把它锁定成引用形状。
    // resolveMapPackageInputs already owns the writable snapshot; selection copies its wrappers.
    const rundown = selectRundownExport(value);
    if (rundown.packageSettings === undefined) delete rundown.packageSettings;
    await verifyReferencedRooms(rundown, progress);
    const persisted = toPersistedRundown(rundown);
    assertNativeRoomExport(rundown);
    // The stored archive lives once at the Rundown boundary; every compiler view of a level reads that same archive.
    for (const entry of rundown.expeditions) entry.project = {...entry.project, roomLibrary: rundown.roomLibrary};
    return {persisted, rundown};
}
/** `forge-project.forge.objectReferences`：每个区域一条区域引用，后面跟着它那条房间引用。房间定位符是
 *  `resolveMapPackageInputs` 从编译后的关卡推导的那一份（`map-room-locators.ts`），与触发区、定点物品和定点敌人
 *  的包文档读同一组数；这里再对照原生导出最终写下的区域绑定核一遍，两边不一致就停下，而不是写两个房间实例。 */
function packageObjectReferences(
    rundown: MapRundown,
    report: NativeExportReport,
    roomLocators: ReadonlyMap<string, ReadonlyMap<string, RuntimeRoomLocator>>
): RuntimeAuthorReference[] {
    const references: RuntimeAuthorReference[] = [];
    for (const entry of rundown.expeditions) {
        const authored = nativeObject(report.levels.find(level => level.id === entry.id)?.authored);
        const authoredZones = nativeObject(authored?.zones),
            authoredLayouts = nativeObject(authored?.layouts);
        if (!authored || !authoredZones || !authoredLayouts)
            throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !authored || !authoredZones || !authoredLayouts`});
        const rooms = roomLocators.get(entry.id) ?? new Map<string, RuntimeRoomLocator>();
        for (const zone of entry.project.zones) {
            const binding = nativeObject(authoredZones[zone.id]),
                layout = nativeObject(authoredLayouts[zone.layoutId]);
            const layoutId = nativeNumber(binding?.layoutId),
                exportedLayoutId = nativeNumber(layout?.id),
                dimension = nativeNumber(layout?.dimension),
                layer = nativeNumber(layout?.layer),
                localIndex = nativeNumber(binding?.index);
            if (
                !binding ||
                !layout ||
                layoutId === undefined ||
                layoutId !== exportedLayoutId ||
                dimension === undefined ||
                layer === undefined ||
                localIndex === undefined
            )
                throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: zone ${zone.id} has no exported layout binding`});
            references.push({expeditionId: entry.id, kind: 'zone', authorId: zone.id, locator: {kind: 'zone', layoutId, dimension, layer, localIndex}});
            for (const [roomId, locator] of rooms) {
                if (locator.zoneAuthorId !== zone.id) continue;
                if (locator.dimension !== dimension || locator.layer !== layer || locator.localIndex !== localIndex)
                    throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {
                        cause: `unmet: room ${roomId} locator differs from zone ${zone.id}`
                    });
                references.push({expeditionId: entry.id, kind: 'room', authorId: roomId, locator});
            }
        }
    }
    return references;
}

export interface MapPackageInputs {
    mtfoProgression: boolean;
    populationPlan: NativePopulationPlan;
    waveResources: WaveResourceRow[];
    wavePrograms: WaveHostProgram[];
    waveNativeBlocks: WaveExportBlock[];
    weapons: WeaponFileSet[];
    /** Every selected non-Item work, local or community, becomes this Rundown package's own weapon content entry. */
    ownedWeapons: WeaponFileSet[];
    itemStates: Extract<ReturnType<typeof resolveRundownEquipmentSources>[number]['state'], {item: number}>[];
    behaviorUsage: BehaviorUsage;
    runtimeFiles: Record<string, string | Uint8Array>;
    /** Names of the imported models the package ships, for the README credits. */
    importedModelNames: string[];
    /** 每关能写房间引用的房间（关卡 id → 房间 id → 定位符）。 */
    roomLocators: Map<string, Map<string, RuntimeRoomLocator>>;
    /** 房间局部位姿的包文档：触发区、定点物品 / 敌人 / 卵荚、波次出怪锚点与扫描覆盖。 */
    placementFiles: Record<string, string>;
    /** 不挡导出、但作者该在审阅里看到的摆放提醒（例如区域没开重生时的定点卵荚）。 */
    placementWarnings: string[];
    /** 内嵌进这张地图、作者另外也发过包的装备（包名与作品名）。 */
    embeddedPackages: {package: string; name: string}[];
    planCompileOptions: ForgePlanCompileOptions;
    /** 计划以外的包内容读取所用的挂载种类：作者敌人变体的外观文档由 ForgeEngine 的敌人部分按 `enemy-type` 读取，
     *  地图效果的自定义音频由 ForgeEngine 的地图部分按 `level` 读取。 */
    contentAttachmentKinds: string[];
    scoutWaves: ScoutWaveDocument;
    persisted: MapRundown;
    rundown: MapRundown;
}
/** 随包的终端与警报清单：由本包实际导出的关卡数据生成，列出配置，不代表游戏运行已经通过测试。
 *  它是地图包独有的随包文档，与其他包文件规则无关，所以由地图侧生成后交给写入方原样归档。 */

// Single resolver for the pre-export preview (packageDependencies) and the real package
// (exportMapPackage): compile every native rule, collect every behavior actually used (map/room +
// selected equipment) and the plans it compiles to, and hand the same description to the one
// package writer, so the dependency list the player previews cannot drift from manifest.json.
async function resolveMapPackageInputs(
    rundown: MapRundown,
    data: NativeGameData,
    nativeCatalog: NativeGameCatalog | null,
    templates: NativeRoomTemplate[],
    weaponCatalog: WorkshopCatalog | null,
    {
        language = 'zh',
        equipment = [],
        packageName,
        packageTeam = 'ForgeLocal',
        progress = new MapExportProgress(),
        compiler = new MapExportCompiler(),
        resources
    }: {
        resources?: ExportResources;
        packageName?: string;
        packageTeam?: string;
        language?: string;
        equipment?: readonly WorkshopEquipmentItem[];
        progress?: MapExportProgress;
        compiler?: MapExportCompiler;
    } = {}
): Promise<MapPackageInputs> {
    rundown = {...cloneForgeSnapshot(rundown)};
    // This export owns the copy. Lock the archive once, before any validators or projections
    // consume it, so exact room/binding snapshots can reuse their validated base throughout.
    if (rundown.roomLibrary) freezeForgeJson(rundown.roomLibrary);
    // A room's part identity map is as read-only as its definition. Frozen once here, every later
    // level snapshot shares it and the room's materialized base is computed once, not once per snapshot.
    for (const entry of rundown.expeditions) for (const room of entry.project.rooms) if (room.bindings) freezeForgeJson(room.bindings);
    equipment = structuredClone(equipment);
    // These definitions are read-only export inputs. Keep their original field
    // order and bytes; readers still perform their structural/semantic checks.
    for (const document of embeddedBehaviorDocuments(rundown, equipment)) freezeForgeJson(document);
    await preloadDataResources(editorDataResources);
    await readyLanguage(language);
    await loadNativeSchema();
    const equipmentSources = resolveRundownEquipmentSources({weapons: mapRundownEquipmentReferences(rundown)}, equipment);
    rundown.expeditions = rundown.expeditions.map(entry => {
        let changed = false;
        const rooms = entry.project.rooms.map(room => {
            if (!room.fixedItems?.some(item => item.kind === 'item' && item.reference !== undefined)) return room;
            changed = true;
            return {...room, fixedItems: room.fixedItems.map(item => (item.kind === 'item' && item.reference !== undefined ? {...item} : item))};
        });
        return changed ? {...entry, project: {...entry.project, rooms}} : entry;
    });
    resolveMapFixedItemReferences(rundown, equipment);
    const selectedStates = equipmentSources.map(row => row.state);
    // 地图用到的作品（本机或社区）都打进这个包：同一条装备表合并与改号，只有作者显式写的依赖留作依赖。
    const ownedWeaponStates = new Set(equipmentSources.filter(row => !isConsumableProject(row.state)).map(row => row.state));
    const weapons = equipmentSources.map(row => row.state);
    const usedItems = new Set(rundown.expeditions.filter(entry => entry.exportEnabled !== false).flatMap(entry => [...mapConsumableItemIds(entry.project)]));
    const itemStates = selectedStates.filter(isConsumableProject).filter(state => usedItems.has(state.blockId));
    const sentryTools = await resolveSentryTools(rundown, equipment, weaponCatalog);
    for (const source of sentryTools) {
        const existing = weapons.find(state => !isConsumableProject(state) && state.blockId === source.state.blockId);
        const selected = equipmentSources.find(row => row.state === existing);
        if (
            existing &&
            (!selected ||
                equipmentReferenceKey(selected.reference) !== equipmentReferenceKey(source.lock.reference) ||
                JSON.stringify(existing) !== JSON.stringify(source.state))
        )
            throw Error('content-dependency-conflict: sentry equipment');
        if (existing) ownedWeaponStates.add(existing);
        else {
            weapons.push(source.state);
            ownedWeaponStates.add(source.state);
        }
    }
    const sentryGearIds = new Map(sentryTools.flatMap(source => source.objects.map(id => [id, source.state.blockId] as const)));
    data = mapDataWithCarryItems(mapDataWithConsumables(data, weaponCatalog, itemStates), rundown.carryItems);
    if (weapons.length && !weaponCatalog) throw Error(authoringText('authoringMessages.mapPackage.this_export_includes_equipment_but_c91f67', {}));
    // 装备池核对选中身份；数量与空栏位不在这里阻止作者导出。
    const loadoutMode = rundownLoadoutMode(rundown);
    if (loadoutMode === 'replace' && !weaponCatalog) throw Error(authoringText('authoringMessages.mapPackage.this_export_replaces_the_equipment_c278b5', {}));
    try {
        assertLoadoutExportable(
            weaponCatalog,
            weapons,
            loadoutMode,
            weaponCatalog ? rundownOfficialGear(rundown, weaponCatalog) : rundown.loadout.officialGear
        );
    } catch (error) {
        throw new PackageMapValidationError([{id: 'loadout', messages: errorMessage(error).split('\n').filter(Boolean)}]);
    }
    const prepared = await progress.run('prepare', rundown.expeditions.length, () => preparePackageRundown(rundown, progress)),
        snapshot = prepared.rundown;
    const nativeOnly = snapshot.packageSettings?.menuMode === 'mtfo';
    if (nativeOnly) {
        if (loadoutMode === 'replace' || equipmentSources.length || snapshot.defaultTextLanguage || Object.keys(snapshot.player ?? {}).length)
            throw Error(t('mapExport.mtfoExtension'));
        for (const {project} of snapshot.expeditions) {
            const issue = mtfoLayoutIssue(project, language);
            if (issue) throw Error(issue.message);
        }
    }
    const populationPlan = await createNativePopulationPlan(snapshot, data, language);
    const waveOrigins = new Map<string, MapWaveResource[]>();
    const issues: PackageMapValidationError['issues'] = [];
    const nativeStep = progress.start('native', snapshot.expeditions.length);
    let nativeCompleted = 0;
    const compiledGames = await Promise.all(
        snapshot.expeditions.map(async entry => {
            const started = performance.now();
            try {
                const game = await compiler.compile({
                    project: entry.project,
                    data,
                    catalog: nativeCatalog,
                    templates,
                    language,
                    purpose: 'check',
                    population: {plan: populationPlan, levelId: entry.id}
                });
                waveOrigins.set(entry.id, await mapWaveResources(entry.id, entry.project, game, data, {origins: 'all'}));
                nativeStep.update(++nativeCompleted, undefined, {level: {id: entry.id, name: entry.project.name}, itemElapsedMs: performance.now() - started});
                return game;
            } catch (error) {
                issues.push({id: entry.id, messages: message(error).split('\n').filter(Boolean)});
                return null;
            }
        })
    );
    if (issues.length) {
        nativeStep.fail();
        throw new PackageMapValidationError(issues);
    }
    nativeStep.finish();
    const games = compiledGames.filter((game): game is NativeEditingDocument => game !== null);
    if (games.length !== snapshot.expeditions.length)
        throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: games.length !== snapshot.expeditions.length`});
    const behaviorsStep = progress.start('behaviors', snapshot.expeditions.length);

    // 地图/房间行为先收集：与武器行为共用同一张使用表，去重后只编译一次。房间实例的门/终端
    // 地址用刚编译出的绑定渲染（它就是写进 DataBlock 的坐标），再在编译计划前挡掉跨关共用的地址：
    // 门/终端地址本身不带关卡作用域（`level` 挂载才有），同一地址属于两个关卡的计划会在每一关都触发。
    // 关卡 `level` 挂载的 reference 与原生导出写进包的位置读同一份槽位表（rundownLevelSlots）。
    // 复合模块体在收集之前按这次导出的全部内嵌行为（各关、房间库与所选装备）解析好；行为进使用表时展开，
    // 所以下面的挂载推断、写死地址校验、关卡全局值对齐与计划编译读到的都是展开后的图。
    const behaviorInputs = mapBehaviorExportInputs(snapshot.expeditions.map(entry => entry.project));
    const behaviorUsage = await createBehaviorUsage(behaviorInputs, weapons);
    // 挂载各填各的值时，每条挂载实际运行的那份行为也要固化，收集时才认得。
    await behaviorUsage.lock(mountInputDocuments(snapshot.expeditions.map(entry => entry.project)));
    const slots = rundownLevelSlots(snapshot);
    const levels = snapshot.expeditions.map((entry, index) => {
        const slot = slots.get(entry.id);
        if (!slot) throw Error(t('authoringMessages.mapPackage.expedition_has_no_rundown_tier_99a752', {value1: entry.project.name}));
        return {
            id: entry.id,
            slot,
            project: entry.project,
            bindings: games[index].bindings,
            ...(packageName ? {packageIdentity: packageTeam + '-' + packageName} : {})
        };
    });
    // 变量声明要进计划头部才作数；运行清单里还没有声明用的那条能力时，带声明的工程在这里停下，
    // 而不是导出一份把声明丢掉的包。
    try {
        for (const level of levels) assertVariablesExportable(level.project.variables ?? []);
    } catch (error) {
        throw new PackageMapValidationError(levels.map(level => ({id: level.id, messages: [message(error)]})));
    }
    const addressUses = levels.flatMap((level, index) => {
        const started = performance.now(),
            uses = collectMapBehaviors(behaviorUsage, [level], levels);
        behaviorsStep.update(index + 1, undefined, {level: {id: level.id, name: level.project.name}, itemElapsedMs: performance.now() - started});
        return uses;
    });
    const scanDocuments = [...behaviorUsage.values()].map(source => source.document);
    for (const [index, entry] of snapshot.expeditions.entries()) {
        const project = await prepareAuthoredScanReferences(entry.project, data, scanDocuments);
        if (project !== entry.project) {
            entry.project = project;
            games[index] = await compiler.compile({
                project,
                data,
                catalog: nativeCatalog,
                templates,
                language,
                purpose: 'check',
                population: {plan: populationPlan, levelId: entry.id}
            });
            Object.assign(levels[index], {project, bindings: games[index].bindings});
        }
    }
    assertMapObjectAddressLevelScope(addressUses);
    await collectMapZoneEventBehaviors(behaviorUsage, levels, waveOrigins);
    const weaponsets = weaponCatalog ? readWeaponFileSets(weaponCatalog, weapons) : [],
        ownedWeapons = weaponsets.filter(set => ownedWeaponStates.has(set.state));
    for (const set of weaponsets) collectBehaviorUsage(behaviorUsage, set.state.behaviors, equipmentDomain(set.state), equipmentAttachments(set.state));
    assertMountedLevelResources(levels, behaviorUsage, waveOrigins, language);
    // Stored enemy work copies become behavior roots only when the native/wave package uses them.
    // The same closure is used by ordinary checks, dependency preview and the final writer.
    const referencedWaves = await collectReachableEnemyBehaviors(
        behaviorUsage,
        levels.map((level, index) => ({
            ...level,
            game: games[index],
            waves: waveOrigins.get(level.id) ?? []
        })),
        data,
        createBehaviorUsage,
        assertWaveResourceLiterals,
        language
    );
    // 行为图里写死的地图对象地址是编译期常量，导出时逐关对照工程校验：地址指到的对象不在这关就
    // 点名拒绝，而不是导出一份挂不上对象的计划。全部失败一起报，作者一次能看到所有对不上的地址。
    const literalFailures = assertMapObjectAddressLiterals(behaviorUsage, levels);
    if (literalFailures.size) throw new PackageMapValidationError(levels.map(level => ({id: level.id, messages: literalFailures.get(level.id) ?? []})));
    await Promise.all(
        snapshot.expeditions.map(async (entry, index) => {
            try {
                const waves = await prepareWaveResourceExport(entry.id, entry.project, games[index], data, language, referencedWaves);
                waveOrigins.set(entry.id, waves.resources);
                if (waves.project !== entry.project) {
                    entry.project = waves.project;
                    games[index] = await compiler.compile({
                        project: entry.project,
                        data,
                        catalog: nativeCatalog,
                        templates,
                        language,
                        purpose: 'check',
                        population: {plan: populationPlan, levelId: entry.id}
                    });
                    Object.assign(levels[index], {project: entry.project, bindings: games[index].bindings});
                }
            } catch (error) {
                issues.push({id: entry.id, messages: message(error).split('\n').filter(Boolean)});
            }
        })
    );
    if (issues.length) throw new PackageMapValidationError(issues);
    // 计划里的 `enemy-type` 挂载要求变体在包里的编号，而编号是包级的：按关卡顺序取一次，与
    // `exportNativeRundown` 写原生表时读的是同一份分配（`nativeExportNumbering`），所以挂载目标与
    // `EnemyPopulation.RoleDatas[].Enemy` 是同一个数。
    const numbering = nativeExportNumbering(data),
        exportedIds = games.map(game => new Map(numbering.forLevel(game).ids));
    const waveNativeBlocks = completeWaveExport(
        levels.map((level, index) => ({id: level.id, game: games[index], resources: waveOrigins.get(level.id) ?? []})),
        data,
        exportedIds
    );
    const waveResources = levels.flatMap((level, index) =>
        exportedWaveResources(waveOrigins.get(level.id) ?? [], level.slot.reference, games[index], exportedIds[index], data)
    );
    const wavePrograms = levels.flatMap((level, index) =>
        waveHostPrograms(waveOrigins.get(level.id) ?? [], level.slot.reference, games[index], exportedIds[index])
    );
    const enemyBehaviorVariants = new Map(
        levels.flatMap((level, index) =>
            [...enemyVariantExports([level], new Map([[level.id, exportedIds[index]]]))].map(
                ([blockId, ids]) => [enemyBehaviorMountReference(level.id, blockId), ids] as const
            )
        )
    );
    for (const [index, level] of levels.entries())
        await collectWaveHostBehaviors(
            behaviorUsage,
            wavePrograms.filter(program => program.level === level.slot.reference),
            waveOrigins.get(level.id) ?? [],
            level.project,
            games[index],
            data
        );
    const runtimeFiles: Record<string, string | Uint8Array> = {};
    let importedModelNames: string[] = [];
    // 作者变体的外观由 ForgeEngine 的敌人部分按变体在包里的编号读取，和行为挂载读同一张编号表。
    const enemyAppearances = await enemyAppearanceDocument(levels, new Map(levels.map((level, index) => [level.id, exportedIds[index]])), packageTeam);
    if (enemyAppearances) runtimeFiles[enemyAppearancePath] = enemyAppearances;
    const images = await collectImageBoardFiles(
        levels.map(level => level.project),
        mapPluginFolder,
        resources
    );
    Object.assign(runtimeFiles, images.files);
    // Rundown 引用的人形动作与自定义音频同一个资源目录：每段一份 `<revision>.resource.forge`，几关选同一段只写一份。
    Object.assign(
        runtimeFiles,
        await customAnimationResourceFiles(
            levels.flatMap(level => level.project.animations ?? []),
            mapPluginFolder,
            resources
        )
    );

    // 房间定位只推导一次：房间引用、触发区、定点物品与定点敌人读同一份定位符与房间中心。
    // 包文档在这里生成，导出预览与真正导出挡在同一处（定位不到的房间、坏掉的物品都在写包前报出）。
    behaviorsStep.finish();
    const placementsStep = progress.start('placements', levels.length);
    const roomLocators = new Map<string, Map<string, RuntimeRoomLocator>>();
    let placementFiles: Record<string, string>, placementWarnings: string[];
    try {
        for (const level of levels) assertDimensionJourneys(level.project);
        const placementLevels = levels.map((level, index) => {
            const started = performance.now();
            const locators = compiledRoomLocators(level.project, snapshot.roomLibrary, games[index], data);
            roomLocators.set(level.id, locators);
            placementsStep.update(index + 1, undefined, {level: {id: level.id, name: level.project.name}, itemElapsedMs: performance.now() - started});
            return {
                id: level.id,
                reference: level.slot.reference,
                rooms: placementRooms(locators, templates ?? []),
                project: rundownLevelProject(snapshot, level),
                bindings: level.bindings,
                exportedIds: exportedIds[index]
            };
        });
        const zoneLevels = placementLevels.filter(level => (level.project.triggerZones ?? []).length);
        assertRoomGenerationReady(
            placementLevels.map(level => level.project),
            templates ?? []
        );
        // 波次锚点与扫描覆盖按导出后的块编号寻址，编号表每关一份（同一个视图编号在两关导出成不同的数），
        // 所以每关带着自己的编号表进来，生成整份 Rundown 的一份文档。
        const numberedLevels = placementLevels.map((level, index) => ({
            ...level,
            game: games[index],
            data,
            exportedIds: exportedIds[index],
            waveOrigins: waveOrigins.get(level.id) ?? []
        }));
        const waveSettingsProblems = numberedLevels.flatMap(level =>
            waveAnchorSettingsProblems(level).map(problem =>
                t(
                    problem.code === 'missing' ? 'mapProject.wave_anchor_settings_missing' : 'mapProject.wave_anchor_settings_id',
                    {
                        level: level.project.name || level.id,
                        wave: problem.waveName,
                        settings: String(problem.value ?? ''),
                        minimum: problem.minimum,
                        maximum: problem.maximum
                    },
                    language
                )
            )
        );
        if (waveSettingsProblems.length) throw Error(waveSettingsProblems.join('\n'));
        const anchors = waveAnchorDocument(numberedLevels).anchors;
        const doorBuild = doorBuildEntries(placementLevels);
        const systemObjects = systemObjectDocumentEntries(placementLevels, sentryGearIds);
        // 社区房间与作者自己的房间同路：改过的房间写房间文件，房间的模型写软装清单文件，都随地图自己的包。
        const rooms = await mapRoomExport(placementLevels, snapshot.roomLibrary);
        // Imported models are binary sidecars next to the runtime resources, so they join the runtime files, not the text placement documents.
        Object.assign(
            runtimeFiles,
            await collectImportedModelFiles(
                rooms.modelLevels,
                mapPluginFolder,
                resources,
                levels.flatMap(level => (level.project.native?.blocks ?? []).flatMap(block => (block.type === 'Enemy' && block.models ? [block.models] : []))),
                ownedWeapons.flatMap(set => set.state.modelAttachments ?? [])
            )
        );
        if (resources) assertBehaviorTargetsSurvive(placementLevels, resources.ledger);
        importedModelNames = (resources?.ledger.resourceAttributions() ?? [])
            .filter(row => row.kind === 'model')
            .map(row => (row.author ? row.name + ' (' + row.author + ')' : row.name));
        // 维度落点按场地可落脚数据或房间地面核对（与问题面板同一个判定）：先读这些数据。
        const models = await lowModelCatalog.load();
        for (const level of placementLevels) await loadLandingFloors(level.project, templates ?? [], models);
        placementFiles = {
            ...rooms.files,
            ...collectInteriorDoorDocuments(placementLevels),
            ...(zoneLevels.length ? collectTriggerZoneDocuments(zoneLevels) : {}),
            ...(await collectTeleportAreaDocuments(placementLevels)),
            ...(!nativeOnly || placementLevels.some(({project}) => project.interactionPoints?.length) ? collectInteractionPointDocuments(placementLevels) : {}),
            ...collectExtractionDocuments(placementLevels),
            ...collectEntryLandingDocuments(placementLevels, templates ?? []),
            ...(!nativeOnly || placementLevels.some(({project}) => project.placedModels?.length || project.placedModelRules?.length)
                ? await collectPlacedModelDocuments(placementLevels, images.imageHashes)
                : {}),
            ...(await collectCarryItemDocuments(placementLevels, snapshot.carryItems)),
            ...collectFixedPlacementDocuments(placementLevels, data?.Item?.Blocks, data?.StaticSpawn?.Blocks, templates ?? []),
            ...(anchors.length ? {[mapWaveAnchorDocumentPath]: json({schemaVersion: formatVersion, anchors})} : {}),
            ...collectScanCoverageDocuments(numberedLevels),
            ...collectDoorLockDocuments(placementLevels),
            ...collectObjectiveRoundDocuments(numberedLevels),
            ...(!nativeOnly || placementLevels.some(({project}) => project.environment.globalLight || project.zones.some(zone => zone.globalLight))
                ? collectGlobalLightDocuments(placementLevels)
                : {}),
            ...collectBotSlotDocuments(placementLevels, weaponCatalog),
            ...collectCarryOnBackDocuments(placementLevels),
            ...(doorBuild.length ? {[mapDoorBuildDocumentPath]: json({entries: doorBuild})} : {}),
            ...(systemObjects.length ? {[mapSystemObjectDocumentPath]: json({entries: systemObjects})} : {})
        };
        placementWarnings = [
            ...fixedPlacementWarnings(placementLevels, data?.Item?.Blocks, data?.StaticSpawn?.Blocks),
            ...levels.flatMap((level, index) =>
                waveSpawnWarnings(
                    {project: rundownLevelProject(snapshot, level), game: games[index], data, waveOrigins: waveOrigins.get(level.id)},
                    language
                ).map(row => row.text)
            )
        ];
    } catch (error) {
        placementsStep.fail();
        throw new PackageMapValidationError([{id: 'placement', messages: errorMessage(error).split('\n').filter(Boolean)}]);
    }
    placementsStep.finish();
    if (nativeOnly && (Object.keys(placementFiles).length || Object.keys(runtimeFiles).length || behaviorUsage.size)) throw Error(t('mapExport.mtfoExtension'));

    // Registered declarations are resolved per expedition before behavior usage is merged.
    const globalFailures = alignLevelGlobals(behaviorUsage, levels);
    if (globalFailures.length) throw new PackageMapValidationError([{id: 'level-globals', messages: globalFailures}]);

    // Every distinct behavior actually used by this rundown's map/room/equipment documents
    // compiles once into a shippable Forge Engine plan under the fixed discovery path;
    // a compile failure names the offending behavior and blocks export (no partial pack).
    const profiles = await weaponPropertyProfilePackageFiles(mapPluginFolder, weapons);
    const projectResources = authoredResourceExportScopes(
        {...placementFiles, ...profiles},
        levels.map(level => ({id: level.id, reference: level.slot.reference}))
    );
    projectResources.push(
        ...levels.map(level => ({
            kind: 'wave' as const,
            prefix: 'forge.wave/' + level.id + '/',
            level: level.slot.reference,
            entries: (waveOrigins.get(level.id) ?? []).map(row => ({id: row.address, revision: row.revision, name: row.name}))
        }))
    );
    // 区域引用只比对 id：作者阶段的 revision 含关卡编号，打包落定原生编号后重算，编译时统一改写计划引用，
    // 所以这里拿作者阶段的 revision 对照打包后的 revision 必然不等，不能当作"选的东西被改过"。
    const available: LevelResourceCatalog = {
        area_field: projectResources
            .filter(row => row.kind === 'area_field')
            .flatMap(row => row.entries)
            .map(({id}) => ({id})),
        wave: projectResources.filter(row => row.kind === 'wave').flatMap(row => row.entries)
    };
    const unscoped = [...behaviorUsage.values()].flatMap(source =>
        missingLevelResources(source.document, null, available).map(problem => levelResourceProblemText(source.document, problem, language))
    );
    if (unscoped.length) throw new PackageMapValidationError([{id: 'level-resources', messages: [...new Set(unscoped)]}]);
    assertWaveResourceLiterals(behaviorUsage.values(), waveResources);
    const planCompileOptions = {
        extraAudio: levels.flatMap(level => level.project.native?.blocks.flatMap(block => block.audio ?? []) ?? []),
        extraAnimations: levels.flatMap(level => level.project.native?.blocks.flatMap(block => block.animations ?? []) ?? []),
        enemyVariants: enemyBehaviorVariants,
        projectResources,
        mapObjects: levels.map((level, index) => ({
            ...level,
            exportedIds: exportedIds[index],
            scanTargets: authoredScanExportTargets(games[index], waveOrigins.get(level.id) ?? []),
            startFog: nativeNumber(nativeObject(games[index].level.Expedition)?.FogSettings)
        }))
    };
    // 计划编译只把行为里的文字端口降成 forge:text 引用。地图工程里的行为由原生编译登记对应文字行；
    // 装备行为不在任何工程里，没人登记，包里的引用就指向不存在的文字块（切换装备时游戏报缺失块）。
    // 这里把装备行为的文字登记到第一关工程，之后走与地图文字相同的原生导出与改号。
    const gearTexts = authoredTextBlocks(
        [...behaviorUsage.values()].filter(source => source.attachments.some(attachment => attachment.kind === 'gear-block')).map(source => source.document)
    );
    const textHost = snapshot.expeditions[0];
    if (gearTexts.length && textHost?.project.native) {
        const known = new Set(textHost.project.native.blocks.filter(row => row.type === 'Text').map(row => row.id));
        const missing = gearTexts.filter(text => !known.has(text.id));
        if (missing.length)
            textHost.project = {...textHost.project, native: {...textHost.project.native, blocks: [...textHost.project.native.blocks, ...missing]}};
    }
    const scoutWaves = buildScoutWaveDocument(
        levels.map((level, index) => ({
            id: level.id,
            reference: level.slot.reference,
            project: level.project,
            bindings: games[index].bindings,
            exportedIds: exportedIds[index]
        }))
    );
    const hasFixedEnemyVariant = levels.some(level => level.project.rooms.some(room => room.enemySpawns.some(enemy => typeof enemy.typeId === 'object')));
    return {
        mtfoProgression: nativeOnly && mtfoRecordedLevels(snapshot).size > 0,
        populationPlan,
        waveResources,
        wavePrograms,
        waveNativeBlocks,
        scoutWaves,
        weapons: weaponsets,
        ownedWeapons,
        itemStates,
        behaviorUsage,
        runtimeFiles,
        importedModelNames,
        roomLocators,
        embeddedPackages: equipmentSources.flatMap(row =>
            row.packageIdentity ? [{package: row.packageIdentity.team + '-' + row.packageIdentity.name, name: row.state.name}] : []
        ),
        placementFiles,
        placementWarnings,
        planCompileOptions,
        contentAttachmentKinds: [
            ...(enemyAppearances || hasFixedEnemyVariant ? ['enemy-type'] : []),
            ...(Object.keys(placementFiles).length || waveResources.length || hasScoutWaveOverrides(scoutWaves) ? ['level'] : []),
            ...(ownedWeapons.length ? ['gear-block'] : [])
        ],
        persisted: prepared.persisted,
        rundown: snapshot
    };
}

// Read-only preview used before export (features/map/map-package-dialog.tsx): the exact same dependency
// resolution exportMapPackage writes into manifest.json, given the same rundown and equipment
// selection. Both go through the one writer, so neither can diverge from the other.
/** 内嵌进地图的装备不能再被列成依赖：同一份内容会装两遍。按作者的依赖逐个点名拒绝。 */
function assertEmbeddedNotDependency(extraDependencies: readonly string[], embedded: readonly {package: string; name: string}[]): void {
    for (const pin of extraDependencies) {
        const name = dependencyNamePattern.exec(pin)?.[1]?.toLowerCase(),
            hit = name ? embedded.find(row => row.package.toLowerCase() === name) : undefined;
        if (hit) throw Error(t('mapExport.embeddedDependency', {name: hit.name, dependency: pin}));
    }
}
export async function packageDependencies(
    rundown: MapRundown,
    data: NativeGameData,
    nativeCatalog: NativeGameCatalog | null,
    templates: NativeRoomTemplate[],
    weaponCatalog: WorkshopCatalog | null = null,
    options: {
        extraDependencies?: readonly string[];
        packageName?: string;
        packageTeam?: string;
        language?: string;
        equipment?: readonly WorkshopEquipmentItem[];
    } = {}
): Promise<string[]> {
    // 依赖只由用到的内容决定。还没设撤离点的关卡照样要列出依赖，所以这里按「回起始电梯」当作已设；导出（exportMapPackage）不走这一步，仍然拒绝没设撤离点的关卡。
    const complete = {
        ...rundown,
        expeditions: rundown.expeditions.map(entry =>
            entry.project.extraction === null ? {...entry, project: {...entry.project, extraction: elevatorExtraction()}} : entry
        )
    };
    const inputs = await resolveMapPackageInputs(complete, data, nativeCatalog, templates, weaponCatalog, options);
    const plans = await compileForgeBehaviorPlans(inputs.behaviorUsage.values(), inputs.planCompileOptions);
    assertEmbeddedNotDependency(options.extraDependencies ?? [], inputs.embeddedPackages);
    return (
        await resolvePackageDependencies(
            {
                files: {},
                weapons: inputs.weapons,
                weaponCatalog: weaponCatalog ?? undefined,
                contentAttachmentKinds: inputs.contentAttachmentKinds,
                extraDependencies: [...(options.extraDependencies ?? [])],
                mtfoProgression: inputs.mtfoProgression,
                rundown: inputs.rundown.packageSettings?.menuMode === 'mtfo' ? 'mtfo' : true
            },
            plans
        )
    ).dependencies;
}

// Merge complete native tables once; a second file of the same DataBlock type
// would make MTFO choose one and silently discard either the map or equipment.
export interface MapPackageExportOptions {
    progress?: MapExportProgressOptions | MapExportProgress | string;
    compiler?: MapExportCompiler;
    /** Where the imported models' bytes come from; the browser's local library by default, a tool supplies its own. */
    name: string;
    version?: string;
    icon: Uint8Array;
    source?: NativeBlock | null;
    nativeCatalog?: NativeGameCatalog | null;
    templates?: NativeRoomTemplate[];
    team: string;
    displayName?: string;
    extraDependencies?: readonly string[];
    description?: string;
    websiteUrl?: string;
    readme?: string | null;
    equipment?: readonly WorkshopEquipmentItem[];
    language?: string;
    /** Where single resources' bytes come from. By default this device's library, else the community by id. */
    resources?: ExportResources;
}
export type MapPackageReport = GamePackageResult['report'] &
    Omit<NativeExportReport, 'weapons' | 'package'> & {weapons: {name: string; id: number; type: string}[]; placementWarnings: string[]};
export type MapPackageResult = Omit<GamePackageResult, 'report'> & {
    report: MapPackageReport;
    persisted: MapRundown;
    /** Left out of the package because it has been deleted; shown to the author. */ removedResources: RemovedFromPackage[];
    /** Who made the single resources the package ships, for the install notes. */ resourceAttributions: ResourceAttribution[];
};
async function compileOwnedWeaponContent(packageIdentity: string, catalog: WorkshopCatalog, sets: readonly WeaponFileSet[]): Promise<RundownOwnedContent[]> {
    return Promise.all(
        sets.map(async set => {
            // Preserve the primary identity the Rundown allocator already used for local gear; child rows now live
            // under that one content entry instead of being registered a second time by ForgeEngine.
            const id = stableContentId(packageIdentity, 'playerofflinegear-' + set.state.blockId);
            const content = await resolveContentPackResources(await compiledWeaponContentFromFileSet(id, catalog, set));
            return {
                authoringId: set.state.blockId,
                entry: {id, domain: 'weapon', name: set.state.name, references: [], content: content as unknown as {[key: string]: JsonValue}}
            };
        })
    );
}
export async function exportMapPackage(
    rundown: MapRundown,
    data: NativeGameData,
    catalog: WorkshopCatalog | null,
    {
        name,
        team,
        displayName = rundown.name,
        extraDependencies = [],
        version = '1.0.0',
        icon,
        source = null,
        nativeCatalog = null,
        templates = [],
        description = rundown.name.slice(0, 250),
        websiteUrl = '',
        readme = null,
        equipment = [],
        language = 'zh',
        progress: progressOptions,
        compiler = new MapExportCompiler(),
        resources = browserExportResources()
    }: MapPackageExportOptions
): Promise<MapPackageResult> {
    const progress =
        typeof progressOptions === 'string'
            ? MapExportProgress.resolve(progressOptions)!
            : progressOptions instanceof MapExportProgress
              ? progressOptions
              : new MapExportProgress(progressOptions);
    try {
        const vanilla = data;
        const menuMode = rundown.packageSettings?.menuMode ?? 'slot';
        const menuSlot = menuMode === 'slot' ? rundown.packageSettings?.menuSlot : undefined;
        if (menuMode === 'slot' && (!Number.isInteger(menuSlot) || menuSlot! < 1 || menuSlot! > 8)) throw Error(t('mapExport.menuSlotRequired'));
        const packageIdentity = contentPackId(team, name);
        const inputs = await resolveMapPackageInputs(rundown, data, nativeCatalog, templates, catalog, {
            equipment,
            language,
            packageName: name,
            packageTeam: team,
            progress,
            compiler,
            resources
        });
        const ownedContent = inputs.ownedWeapons.length ? await compileOwnedWeaponContent(packageIdentity, catalog!, inputs.ownedWeapons) : [];
        data = mapDataWithCarryItems(mapDataWithConsumables(data, catalog, inputs.itemStates), inputs.rundown.carryItems);
        const named = {...inputs.rundown, name: displayName};
        const titled = {
            ...named,
            expeditions: named.expeditions.map(entry => ({...entry, project: resolveMapProjectText(entry.project, language)}))
        };
        const {
            files: nativeFiles,
            tables: nativeTables,
            report: nativeReport,
            ownedDataBlocks
        } = await progress.run('nativePackage', titled.expeditions.length, step =>
            exportNativeRundown(titled, data, {
                source,
                catalog: nativeCatalog,
                templates,
                runtimeFeaturesPrepared: true,
                populationPlan: inputs.populationPlan,
                compiler,
                progress: step,
                authorId: team
            })
        );
        await compiler.close();
        nativeReport.warnings.push(
            ...loadoutIssues(
                catalog,
                inputs.weapons.map(row => row.state),
                rundownLoadoutMode(inputs.rundown),
                catalog ? rundownOfficialGear(inputs.rundown, catalog) : inputs.rundown.loadout.officialGear
            )
                .filter(issue => issue.level === 'warning')
                .map(issue => issue.message)
        );
        appendWaveExportBlocks(nativeTables, ownedDataBlocks, inputs.waveNativeBlocks, data);
        // Wave copies are compiled content. Provenance continues to name the original saved project.
        for (const entry of inputs.persisted.expeditions) {
            const authored = nativeObject(nativeReport.levels.find(level => level.id === entry.id)?.authored);
            if (authored) authored.sha256 = await nativeDesignSignature(entry.project);
        }
        // 原生导出交给写入方的是插件目录下的生成配置和原生表；包自己的 manifest 与随包文档由写入方生成一次。
        const sourceFiles: Record<string, string> = {...nativeFiles},
            packageTables: Record<string, NativeDataFile> = {...nativeTables};
        // 包里 Rundown 块的块名是作者选定的稳定包名：块名撞了整包被拒，包名唯一就不会撞；
        // 关卡显示名（每关 Descriptive.PublicName）与包身份是两件事。
        const rundowns = packageTables.Rundown;
        if (!rundowns?.Blocks.some(block => block.persistentID === nativeReport.targetRundownId))
            throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: no Rundown block ${nativeReport.targetRundownId}`});
        packageTables.Rundown = {
            ...rundowns,
            Blocks: rundowns.Blocks.map(block =>
                block.persistentID === nativeReport.targetRundownId ? {...block, name: menuMode === 'mtfo' ? packageIdentity : name} : block
            )
        };
        // 自定义任务品是包自己的物品行：克隆底座的整行进物品表，打包改号时与其他自制块一起换成包内编号。
        const carryRows = carryItemTableRows(
            catalog ?? ({exportBlocks: {}} as WorkshopCatalog),
            inputs.rundown.expeditions.filter(entry => entry.exportEnabled !== false).map(entry => entry.project),
            inputs.rundown.carryItems
        );
        if (carryRows.length) {
            const items: unknown = packageTables.Item ?? catalog?.exportBlocks.Item;
            validateNativeDataFile(items, 'Item');
            const rows = [...items.Blocks, ...(carryRows as typeof items.Blocks)];
            packageTables.Item = {
                ...items,
                Blocks: rows,
                LastPersistentID: Math.max(Number(items.LastPersistentID) || 0, ...rows.map(block => block.persistentID))
            };
            // Claimed like every other map-owned row, or the writer drops it and carry-items.forge names a number the package does not have.
            for (const row of carryRows) ownedDataBlocks.push({type: 'Item', id: row.persistentID, sourceId: row.persistentID});
        }
        let nativeNumberFor: ForgePlanCompileOptions['nativeNumberFor'];
        if ([...inputs.behaviorUsage.values()].some(source => hasNativeScanResources(source.document) || hasBehaviorFogReferences(source.document))) {
            // Reuse the native pack writer's allocator; scan parameters and the emitted ChainedPuzzle table share its IDs.
            const numberedTables = mergeNativeTables(catalog, packageTables, inputs.weapons).tables;
            const numbered = await buildRundownPack({
                name,
                team,
                menuSlot,
                menuMode,
                version,
                title: titled.name,
                dependencies: [...new Set(extraDependencies)],
                ownedContent,
                equipment: inputs.weapons.map(set => set.state),
                files: sourceFiles,
                tables: numberedTables,
                mapTables: packageTables,
                ownedDataBlocks,
                vanilla,
                weaponCatalog: catalog ?? undefined,
                generationProjects: titled.expeditions.map(entry => entry.project),
                defaultTextLanguage: inputs.rundown.defaultTextLanguage,
                playerOverrides: inputs.rundown.player,
                contentIds: rundown.contentIds
            });
            nativeNumberFor = numbered.numberFor;
        }
        // Compile once, after native numbering is final. The same checked plans feed
        // dependencies and the writer; no preliminary plan is emitted.
        const plans = await progress.run('plans', inputs.behaviorUsage.size, step =>
            compileForgeBehaviorPlans(inputs.behaviorUsage.values(), {...inputs.planCompileOptions, nativeNumberFor, progress: step, resources})
        );
        assertEmbeddedNotDependency(extraDependencies, inputs.embeddedPackages);
        const requiredPins = (
            await resolvePackageDependencies(
                {
                    files: {},
                    weapons: inputs.weapons,
                    weaponCatalog: catalog ?? undefined,
                    contentAttachmentKinds: inputs.contentAttachmentKinds,
                    mtfoProgression: inputs.mtfoProgression,
                    rundown: menuMode === 'mtfo' ? 'mtfo' : true
                },
                plans
            )
        ).dependencies;
        // 装备池策略只在作者显式替换原版装备时随包发出；merge 下原版装备表原样保留，没有策略文件。
        // 文件声明的随包摘要来自写入方刚算出的逐文件清单，所以它必须在那之后生成（见 projectFilesFromSources）。
        const loadoutMode = rundownLoadoutMode(rundown);
        const startingEquipment = resolveRundownEquipmentSources({weapons: inputs.rundown.weapons ?? []}, equipment).flatMap(({state}) =>
            isConsumableProject(state)
                ? []
                : [
                      {
                          id: state.blockId,
                          slot: state.equipmentType === 'melee' ? ('GearMelee' as const) : equipmentSlot(state)
                      }
                  ]
        );
        const authoringSha256 = await rundownAuthoringSignature(inputs.persisted);
        const result = await progress.run('package', 1, () =>
            writeGamePackage({
                manifest: {name, author: team, version, description, websiteUrl},
                source: {
                    files: sourceFiles,
                    weapons: inputs.weapons,
                    weaponCatalog: catalog ?? undefined,
                    contentAttachmentKinds: inputs.contentAttachmentKinds,
                    extraDependencyLocks: authorExtraDependencyLocks(extraDependencies, team + '-' + name, extraDependencies, requiredPins),
                    extraDependencies: [...extraDependencies],
                    mtfoProgression: inputs.mtfoProgression,
                    rundown: {
                        menuSlot,
                        menuMode,
                        ownedDataBlocks,
                        vanilla,
                        tables: packageTables,
                        generationProjects: titled.expeditions.map(entry => entry.project),
                        defaultTextLanguage: inputs.rundown.defaultTextLanguage,
                        playerOverrides: inputs.rundown.player,
                        contentIds: rundown.contentIds
                    }
                },
                plans,
                ownedContent,
                documents: {
                    profile: 'map',
                    packageName: name,
                    rundownName: titled.name,
                    levels: nativeReport.levels.length,
                    weapons: inputs.weapons.map(set => ({name: set.state.name, type: set.type.key, id: set.state.blockId})),
                    dependencies: [],
                    basePackages: [],
                    importedModels: inputs.importedModelNames,
                    language
                },
                objectReferences: packageObjectReferences(inputs.rundown, nativeReport, inputs.roomLocators),
                projectFilesFromSources: async (sources, numberFor, assembledFiles) => {
                    if (!numberFor) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: !numberFor`});
                    const waveFiles: Record<string, string> = {
                        ...(inputs.waveResources.length
                            ? {
                                  [mapWaveResourceDocumentPath]: json(
                                      remapWaveResourceDocument(waveResourceDocument(inputs.waveResources, inputs.wavePrograms), numberFor)
                                  )
                              }
                            : {}),
                        ...(hasScoutWaveOverrides(inputs.scoutWaves)
                            ? {
                                  [mapScoutWaveDocumentPath]: json(remapScoutWaveDocument(inputs.scoutWaves, numberFor))
                              }
                            : {})
                    };
                    let loadoutFiles: Record<string, string> = {};
                    if (loadoutMode === 'replace') {
                        if (!catalog) throw Error(t('authoringMessages.englisherrors.equipmentCatalogMissing'));
                        const slots = await loadoutPolicySlots(
                            catalog,
                            inputs.weapons.map(set => set.state),
                            rundownOfficialGear(rundown, catalog)
                        );
                        const ownedGear = new Set(inputs.weapons.filter(set => set.type.key !== 'consumable').map(set => set.state.blockId));
                        for (const pins of Object.values(slots))
                            for (const pin of pins) if (ownedGear.has(pin.offlineGearId)) pin.offlineGearId = numberFor('PlayerOfflineGear', pin.offlineGearId);
                        const bytes = await writeRundownLoadoutPolicy(name, issuedContentId(`${packageIdentity}/rundown`, 'Rundown'), slots, {
                            sources: sources.map(row => ({path: row.path, sha256: row.sha256}))
                        });
                        loadoutFiles = {[packageLoadoutPolicyPath]: new TextDecoder().decode(bytes)};
                    }
                    const equipmentUsage = rundownEquipmentUsageFiles(
                        packageIdentity,
                        assembledFiles,
                        startingEquipment.map(gear => ({
                            ...gear,
                            id: numberFor('PlayerOfflineGear', gear.id)
                        }))
                    );
                    return {...waveFiles, ...loadoutFiles, ...equipmentUsage};
                },
                authoringSha256,
                report: {...nativeReport, gameTested: false},
                extraFiles:
                    menuMode === 'mtfo'
                        ? {}
                        : {
                              ...inputs.runtimeFiles,
                              ...inputs.placementFiles,
                              [packagePluginFolder + '/TERMINAL-GUIDE.md']: terminalGuide(nativeReport, nativeTables, data, language)
                          },
                icon,
                readme,
                language
            })
        );
        for (const path of result.files.paths()) if (path.endsWith('.md')) assertMapExportDocument(result.files.text(path), language);
        const report: MapPackageReport = {
            ...nativeReport,
            ...result.report,
            weapons: result.report.weapons as {name: string; id: number; type: string}[],
            placementWarnings: inputs.placementWarnings,
            package: result.report.package,
            zip: result.report.zip
        };
        return {
            ...result,
            report,
            persisted: inputs.persisted,
            removedResources: resources.ledger.removedResources(),
            resourceAttributions: resources.ledger.resourceAttributions()
        };
    } catch (error) {
        progress.fail();
        throw error;
    } finally {
        try {
            await compiler.close();
        } finally {
            progress.dispose();
        }
    }
}
