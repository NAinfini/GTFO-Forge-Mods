import {deepCopyForgeJson} from '../json.ts';
import type {NativeBlock} from './map-types.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {singleTextResource, textLanguageOf} from '../text-resource.ts';
// Creation defaults copied from the shipped Type 4 objective 12; compilation never reapplies them.
const defaults: NativeBlock = {
    Type: 4,
    Header: 'Clear a path',
    MainObjective: 'Clear a path to the exit point in [EXTRACTION_ZONE]',
    WardenObjectiveSpecialUpdateType: 0,
    GenericItemFromStart: 0,
    DoNotMarkPickupItemsAsWardenObjectives: false,
    OverrideNoRequiredItemsForExit: false,
    FindLocationInfo: 0,
    FindLocationInfoHelp: 0,
    GoToZone: 0,
    GoToZoneHelp: 0,
    InZoneFindItem: 0,
    InZoneFindItemHelp: 0,
    SolveItem: 0,
    SolveItemHelp: 0,
    GoToWinCondition_Elevator: 0,
    GoToWinConditionHelp_Elevator: 0,
    GoToWinCondition_CustomGeo: 'Go to the forward exit point in [EXTRACTION_ZONE]',
    GoToWinConditionHelp_CustomGeo: 0,
    GoToWinCondition_ToMainLayer: 'Go back to the main objective and complete the expedition.',
    GoToWinConditionHelp_ToMainLayer: 0,
    ShowHelpDelay: 180,
    WavesOnElevatorLand: [],
    EventsOnElevatorLand: [],
    WaveOnElevatorWardenIntel: 0,
    FogTransitionDataOnElevatorLand: 0,
    FogTransitionDurationOnElevatorLand: 0,
    OnActivateOnSolveItem: false,
    WavesOnActivate: [],
    EventsOnActivate: [],
    StopAllWavesBeforeGotoWin: false,
    WavesOnGotoWin: [],
    WaveOnGotoWinTrigger: 0,
    EventsOnGotoWin: [],
    EventsOnGotoWinTrigger: 0,
    FogTransitionDataOnGotoWin: 0,
    FogTransitionDurationOnGotoWin: 0,
    ChainedPuzzleToActive: 0,
    ChainedPuzzleMidObjective: 0,
    ChainedPuzzleAtExit: 11,
    ChainedPuzzleAtExitScanSpeedMultiplier: 0.18,
    Gather_RequiredCount: -1,
    Gather_ItemId: 0,
    Gather_SpawnCount: 0,
    Gather_MaxPerZone: 0,
    Retrieve_Items: [],
    ReactorWaves: [],
    LightsOnFromBeginning: false,
    LightsOnDuringIntro: false,
    LightsOnWhenStartupComplete: false,
    DoNotSolveObjectiveOnReactorComplete: false,
    SpecialTerminalCommand: '',
    SpecialTerminalCommandDesc: '',
    PostCommandOutput: [],
    SpecialCommandRule: 0,
    PowerCellsToDistribute: 0,
    Uplink_NumberOfVerificationRounds: 0,
    Uplink_NumberOfTerminals: 1,
    Uplink_WaveSpawnType: 1,
    CentralPowerGenClustser_NumberOfGenerators: 0,
    CentralPowerGenClustser_NumberOfPowerCells: 4,
    CentralPowerGenClustser_FogDataSteps: [],
    ActivateHSU_ItemFromStart: 0,
    ActivateHSU_ItemAfterActivation: 0,
    ActivateHSU_BringItemInElevator: true,
    ActivateHSU_MarkItemInElevatorAsWardenObjective: false,
    ActivateHSU_StopEnemyWavesOnActivation: false,
    ActivateHSU_ObjectiveCompleteAfterInsertion: false,
    ActivateHSU_RequireItemAfterActivationInExitScan: false,
    ActivateHSU_Events: [],
    Survival_TimeToActivate: 0,
    Survival_TimeToSurvive: 0,
    Survival_TimerTitle: 0,
    Survival_TimerToActivateTitle: 0,
    GatherTerminal_SpawnCount: 0,
    GatherTerminal_RequiredCount: 0,
    GatherTerminal_Command: '',
    GatherTerminal_CommandHelp: '',
    GatherTerminal_DownloadingText: '',
    GatherTerminal_DownloadCompleteText: '',
    GatherTerminal_DownloadTime: -1,
    TimedTerminalSequence_NumberOfRounds: 3,
    TimedTerminalSequence_NumberOfTerminals: 1,
    TimedTerminalSequence_TimePerRound: 90,
    TimedTerminalSequence_TimeForConfirmation: 10,
    TimedTerminalSequence_UseFilterForSourceTerminalPicking: false,
    TimedTerminalSequence_SourceTerminalWorldEventObjectFilter: '',
    TimedTerminalSequence_EventsOnSequenceStart: [],
    TimedTerminalSequence_EventsOnSequenceDone: [],
    TimedTerminalSequence_EventsOnSequenceFail: []
};
// 阶段文字（左上角主目标下面那一行，随进度换）的原版默认：游戏不给空字段补字，原版每种目标都自己写满用到的阶段。
// 这里按目标类型引用原版 Text 行（每类取原版最常用、不含具体关卡内容的那一行），游戏自己按玩家语言显示、代入占位符并上色。
const exitTexts = {
    GoToWinCondition_Elevator: 1787520772, // Return to the point of entrance in [EXTRACTION_ZONE]
    GoToWinConditionHelp_Elevator: 4121158149, // Use the navigational beacon and the floor map ([KEY_MAP]) to find the way back
    GoToWinCondition_CustomGeo: 1497426710, // Go to the forward exit point in [EXTRACTION_ZONE]
    GoToWinConditionHelp_CustomGeo: 2830566973, // Use the navigational beacon and the information in the surroundings to find the exit point
    GoToWinCondition_ToMainLayer: 1496863489 // Go back to the main objective and complete the expedition.
};
const findItem = {
    FindLocationInfo: 939, // Gather information about the location of [ITEM_SERIAL]
    FindLocationInfoHelp: 940, // Access more data in the terminal maintenance system
    GoToZone: 941, // Navigate to [ITEM_ZONE] and find [ITEM_SERIAL]
    GoToZoneHelp: 942, // Use information in the environment to find [ITEM_ZONE]
    InZoneFindItem: 943, // Find [ITEM_SERIAL] somewhere inside [ITEM_ZONE]
    InZoneFindItemHelp: 944 // Use maintenance terminal command PING to find [ITEM_SERIAL]
};
const uplink = {
    FindLocationInfo: 411072604, // Gather information about the location of [ALL_ITEMS]
    FindLocationInfoHelp: 2649416925, // Access more data in the terminal maintenance system
    GoToZone: 1360896111, // Navigate to [ITEM_ZONE] and find [ALL_ITEMS]
    GoToZoneHelp: 1150921465, // Use information in the environment to find [ITEM_ZONE]
    InZoneFindItem: 825546802, // Find [ITEM_SERIAL] somewhere inside
    InZoneFindItemHelp: 2054292338, // Use maintenance terminal command PING to find [ITEM_SERIAL]
    SolveItem: 1760632663, // Use [ITEM_SERIAL] to create an uplink to [UPLINK_ADDRESS]
    SolveItemHelp: 518215231 // Use the UPLINK_CONNECT command to establish the connection
};
const stageTexts: Partial<Record<number, Record<string, number>>> = {
    0: {...findItem, SolveItem: 1980437066, SolveItemHelp: 2428639631}, // collect the DNA sample; close proximity access
    1: {FindLocationInfo: 1529, GoToZone: 2721251557, InZoneFindItem: 4144192458, SolveItem: 838760391}, // reactor startup
    2: {FindLocationInfo: 3585450316, GoToZone: 2404426326, InZoneFindItem: 87182531, SolveItem: 3549343312}, // reactor shutdown
    3: {FindLocationInfo: 1117}, // Current progress: [COUNT_CURRENT] / [COUNT_REQUIRED]
    5: {...findItem, SolveItem: 945}, // Proceed to input the backdoor command [SPECIAL_COMMAND] in [ITEM_SERIAL]
    6: {
        FindLocationInfo: 171125406, // Gather information about the locations of [ALL_ITEMS]
        FindLocationInfoHelp: 1310167541,
        GoToWinCondition_Elevator: 1158190462, // Return the items to the extraction point in [EXTRACTION_ZONE]
        GoToWinCondition_CustomGeo: 1158190462
    },
    7: {FindLocationInfo: 2563337735, FindLocationInfoHelp: 2802124423}, // locate the generators; current progress
    8: uplink,
    9: {FindLocationInfo: 2994782159, FindLocationInfoHelp: 1039135551}, // power the generator cluster; generators online
    10: {...findItem, InZoneFindItem: 427898006}, // Find [ITEM_SERIAL] inside [ITEM_ZONE]
    12: {InZoneFindItem: 1802299183, SolveItem: 1069316686, SolveItemHelp: 1568}, // find the terminals; copy files; progress
    13: {...uplink, FindLocationInfo: 1276320200, GoToZone: 2604125720, InZoneFindItemHelp: 378416389} // the terminals; [ALL_ITEMS]; PING
};
/** The compiler fills every stage text an objective leaves empty (0 or absent) with the vanilla default of its type; written texts stay. */
export function fillVanillaStageTexts(objective: NativeBlock): void {
    if (objective.Type === 14) return; // Empty: no stage and no exit
    const type = typeof objective.Type === 'number' ? objective.Type : -1;
    for (const [field, text] of Object.entries({...exitTexts, ...stageTexts[type]})) if (!objective[field]) objective[field] = text;
}
export function newNativeObjective(type: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 = 4) {
    const d = (kind: number, field: 'name' | 'header' | 'main') => t(`mapNativeObjectiveUi.default.${kind}.${field}`);
    const fields: NativeBlock = {
        ...deepCopyForgeJson(defaults),
        Type: type,
        name: type === 4 ? 'Explore and extract' : type === 5 ? d(5, 'name') : d(9, 'name'),
        internalEnabled: true
    };
    if (type === 5) {
        fields.Header = d(5, 'header');
        fields.MainObjective = d(5, 'main');
    }
    if (type === 9) {
        fields.Header = d(9, 'header');
        fields.MainObjective = d(9, 'main');
        fields.CentralPowerGenClustser_NumberOfGenerators = 4;
        fields.CentralPowerGenClustser_NumberOfPowerCells = 4;
    }
    if (type === 3) {
        fields.name = d(3, 'name');
        fields.Header = d(3, 'header');
        fields.MainObjective = d(3, 'main');
        fields.Gather_RequiredCount = 3;
        fields.Gather_ItemId = 165;
        fields.Gather_SpawnCount = 3;
        fields.Gather_MaxPerZone = 1;
    }
    if (type === 6) {
        fields.name = d(6, 'name');
        fields.Header = d(6, 'header');
        fields.MainObjective = d(6, 'main');
        fields.Retrieve_Items = [176, 176];
    }
    if ([8, 13].includes(type)) {
        fields.name = d(8, 'name');
        fields.Header = d(8, 'header');
        fields.MainObjective = d(8, 'main');
    }
    if (type === 11) {
        fields.name = d(11, 'name');
        fields.Header = d(11, 'header');
        fields.MainObjective = d(11, 'main');
    }
    if (type === 15) {
        fields.name = d(15, 'name');
        fields.Header = d(15, 'header');
        fields.MainObjective = d(15, 'main');
    }
    if (type === 0) {
        fields.name = d(0, 'name');
        fields.Header = d(0, 'header');
        fields.MainObjective = d(0, 'main');
        fields.ChainedPuzzleToActive = 10;
    }
    if (type === 1 || type === 2) {
        fields.name = d(type, 'name');
        fields.Header = fields.name;
        fields.MainObjective = d(type, 'main');
    }
    if (type === 10) {
        fields.name = d(10, 'name');
        fields.Header = d(10, 'header');
        fields.MainObjective = d(10, 'main');
    }
    if (type === 7) {
        fields.name = d(7, 'name');
        fields.Header = d(7, 'header');
        fields.MainObjective = d(7, 'main');
        fields.PowerCellsToDistribute = 4;
    }
    if (type === 12) {
        fields.name = d(12, 'name');
        fields.Header = d(12, 'header');
        fields.MainObjective = d(12, 'main');
        fields.GatherTerminal_SpawnCount = 3;
        fields.GatherTerminal_RequiredCount = 3;
    }
    if (type === 14) {
        fields.name = d(14, 'name');
        fields.Header = 0;
        fields.MainObjective = 0;
    }
    // 建好就能走通：反应堆先有三波（预热、敌潮、验证的常见时长，敌人由作者加），上行先有三轮验证，生存先有可用的计时。
    if (type === 1 || type === 2)
        fields.ReactorWaves = Array.from({length: 3}, () => ({
            Warmup: 30,
            WarmupFail: 30,
            Wave: 60,
            Verify: 45,
            VerifyFail: 45,
            VerifyInOtherZone: false,
            ZoneForVerification: 0,
            EnemyWaves: [],
            Events: []
        }));
    if (type === 8 || type === 13) fields.Uplink_NumberOfVerificationRounds = 3;
    if (type === 11) {
        fields.Survival_TimeToActivate = 60;
        fields.Survival_TimeToSurvive = 180;
    }
    if (type === 4) {
        fields.name = t('map.defaultObjectiveName');
        fields.Header = t('map.defaultObjectiveHeader');
        fields.MainObjective = t('map.defaultObjectiveDescription');
    }
    fields.GoToWinCondition_CustomGeo = t('map.defaultObjectiveExit');
    fields.GoToWinCondition_ToMainLayer = t('map.defaultObjectiveReturn');
    const language = textLanguageOf(getLanguage());
    for (const key of [
        'Header',
        'MainObjective',
        'GoToWinCondition_CustomGeo',
        'GoToWinCondition_ToMainLayer',
        'SpecialTerminalCommandDesc',
        'GatherTerminal_CommandHelp',
        'GatherTerminal_DownloadingText',
        'GatherTerminal_DownloadCompleteText'
    ]) {
        const value = fields[key];
        if (typeof value === 'string') fields[key] = singleTextResource(value, language);
    }
    return fields;
}
