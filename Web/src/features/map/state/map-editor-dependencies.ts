// Loaded by the document branch; the library keeps the same MapState and document store.
export {behaviorOverlayTarget, vanillaTriggerWave, withEffectTarget, withTriggerWave} from '../map-behavior-host.ts';
export {blankLevelBehavior, hostRequest, libraryWith, objectAddress} from '../../../forge/map/map-object-host.ts';
export {setObjectiveCount} from '../canvas/map-plan-objectives.ts';
export {objectiveTypeLabelKey} from '../../../forge/map/map-objective-zones.ts';
export {registerLevelResourceScopes, releaseLevelResourceScopes} from '../../logic/resource-data.ts';
export {mapCheckClientFor} from '../review/map-check-client.ts';

export {
    applyRoomReplacement,
    applyRoomBatchReplacement,
    applyRoomUpgrade,
    replacementCandidate,
    replacementProblemTexts,
    savedReplacementUsable
} from '../../../forge/map/map-room-replacement.ts';
export {
    removeMapRoom,
    roomsDeleteImpact,
    availableRoomArchive,
    prepareNativeRoomSource,
    prepareCopiedRoomSource,
    attachObjectiveLayerRoom
} from '../../../forge/map/commands/map-room-commands.ts';
export {customEntryRoom, insertExpedition} from '../../../forge/map/commands/map-rundown-commands.ts';
export {settleLevelEdit} from '../../../forge/map/commands/map-command-context.ts';
export {
    zoneDeletable,
    zoneDeleteImpact,
    zoneDeleteRefusal,
    zoneDeletion,
    zonesLeftEmpty,
    emptyZoneSteps,
    bulkheadLayerOf
} from '../../../forge/map/commands/map-zone-commands.ts';
export {mapCommands} from '../../../forge/map/commands/map-commands.ts';
export {workEdits} from '../../../forge/map/commands/map-edit-commands.ts';
export {objectDeleteImpact, removeMapObject, roomDeleteRefusal} from '../../../forge/map/map-object-delete.ts';
export {removeWithMountedHosts} from '../../../forge/map/map-mounts.ts';
export {beginObjectCopy, deleteInteractionDevice, moveInteractionDeviceInto, objectCanCopy, replacementChoice} from '../map-object-actions.ts';
export {duplicateMapObject} from '../../../forge/map/map-object-copy.ts';
export {removeInteractionDeviceInto} from '../../../forge/map/map-place-objects.ts';
export {newMapObjectIdentity} from '../../../forge/map/map-object-identity.ts';
export {isStartRoom, createChildZone} from '../../../forge/map/map-placement.ts';
export {enemyTitle, fixedItemTitle} from '../map-object-labels.ts';
export {nativeRoomCenters, placementRoomLocatable} from '../../../forge/map/map-room-locators.ts';
export {dimensionRootPending, dimensionRootPrefab, dimensionRootRoom, dimensionSitePrefab, staticDimensionZone} from '../../../forge/map/map-dimension-root.ts';
export {moveFixedEnemy, moveFixedItem, fixedCollectionItemIds, fixedItemName} from '../../../forge/map/map-fixed-placement.ts';
export {isFixedTaskObject} from '../../../forge/map/map-fixed-task-objects.ts';
export {interactionPointAtModelPose} from '../../../forge/map/map-interaction-point.ts';
export {createSystemObject, levelSystemObject, mapSystemObjectScope} from '../../../forge/map/map-system-objects.ts';
export {defaultGroundPoint, placementGround} from '../../../forge/map/map-placement-ground.ts';
export {ensureLevelObject, levelObjectFor, terminalObjectTarget} from '../../../forge/map/map-level-objects.ts';
export {
    addMount,
    dropEmptyUnmountedBehaviors,
    mountDefinition,
    mountProblem,
    mountsOf,
    pruneLevelObjects,
    removeMount,
    setMountInput
} from '../../../forge/map/map-mounts.ts';
export {bindBehaviorDeclaration, templateVariableChoices} from '../../../forge/map/map-variables.ts';
export {removeFixedItem} from '../../../forge/map/map-fixed-ownership.ts';
export {landingTitle, moveDimensionLanding, removeDimensionLanding} from '../../../forge/map/map-dimension-landings.ts';
export {setEntryLanding} from '../../../forge/map/map-entry-landing.ts';
export {extractionRoomLocatable, extractionPoint, extractionPointId, extractionRoomId, moveExtractionPoint} from '../../../forge/map/map-extraction.ts';
export {roomDoorProfile} from '../../../forge/room/room-door-match.ts';
export {
    attachSources,
    automaticExitFits,
    connectionWithKind,
    exitDoorOptions,
    exitFits,
    moveRoom,
    placeMissingRooms,
    settleRooms,
    startRoomDrag,
    swapEntryDoorway,
    roomAltitudeProfile,
    withResolvedPlacements,
    roomWorldPlacements,
    roomExitStates,
    zoneMoveTargets
} from '../../../forge/map/map-room-layout.ts';
export {bulkheadEntranceZoneId} from '../../../forge/map/map-objective-layers.ts';
export {setConnectionKind} from '../../../forge/map/map-door-kind.ts';
export {selectedNativeShuttlebox, isNativeShuttleboxSelection} from '../map-native-shuttlebox.ts';
export {moveWaveSpawnPoint} from '../../../forge/map/map-waves.ts';
export {moveScanRoutePoint, parseScanRoutePointId, scanPointAt, scanRouteDoorId, scanRoutePointId} from '../../../forge/map/map-scan-route.ts';
export {scanDisplayPoints} from '../../../forge/map/map-scan-preview.ts';
export {transformScanAppearance} from '../../../forge/map/map-scan-appearance.ts';
export {scanPreviewDefaults} from '../../../forge/map/map-scan-preview.ts';
export {transferMapObject} from '../map-object-drag.ts';
export {planObjectives} from '../../../forge/map/map-objective-zones.ts';
export {levelRowHeading} from '../inspector/map-inspector-slot.ts';
export {nativeObjects} from '../../../forge/map/map-native-values.ts';
export {removeBehavior, replaceBehaviorDocument} from '../../../forge/behavior-library.ts';
export {copyExpeditionWithinRundown, ExpeditionTransferError, stageExpeditionTransfer} from '../../../forge/map/map-expedition-transfer.ts';
export {recordExportSnapshot} from '../review/map-export-diff.ts';
export {roomTitle} from '../../../forge/map/map-room-title.ts';
export {mapExportIssueTarget} from '../review/map-export-issues.ts';
export {enemyFamilyNames} from '../../../forge/map/map-enemy-candidates.ts';
