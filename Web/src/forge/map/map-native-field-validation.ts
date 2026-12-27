import {isRecord} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {NativeBlock} from './map-types.ts';

type Rule = 'seed' | 'count' | 'item' | 'scan' | 'zone' | 'seconds' | 'boolean' | 'text';
type FieldRules = Record<string, readonly [Rule, string]>;

// Only existing B5 landing points. Int32/UInt32/Single and the nested shapes are
// from native-schema.json; references are the existing author-document codec.
const zoneFields: FieldRules = {
    SubSeed: ['seed', 'authoringMessages.mapNativeFieldValidation.zone_layout_seed_3154d8'],
    MarkerSubSeed: ['seed', 'authoringMessages.mapNativeFieldValidation.zone_object_seed_c767c0'],
    LightsSubSeed: ['seed', 'authoringMessages.mapNativeFieldValidation.zone_lighting_seed_261ec6']
};
const objectiveFields: FieldRules = {
    Uplink_NumberOfVerificationRounds: ['count', 'authoringMessages.mapNativeFieldValidation.uplink_verification_rounds_656c1a'],
    Uplink_NumberOfTerminals: ['count', 'authoringMessages.mapNativeFieldValidation.uplink_terminal_count_f0b8f5'],
    CentralPowerGenClustser_NumberOfGenerators: ['count', 'authoringMessages.mapNativeFieldValidation.central_generator_count_5599a0'],
    ActivateHSU_ItemFromStart: ['item', 'authoringMessages.mapNativeFieldValidation.hsu_starting_item_08ccfb'],
    ActivateHSU_ItemAfterActivation: ['item', 'authoringMessages.mapNativeFieldValidation.hsu_item_after_activation_561e43'],
    ActivateHSU_RequireItemAfterActivationInExitScan: ['boolean', 'authoringMessages.mapNativeFieldValidation.require_the_hsu_item_at_c93f13']
};
const reactorFields: FieldRules = {
    Warmup: ['seconds', 'authoringMessages.mapNativeFieldValidation.reactor_warmup_time_416fac'],
    WarmupFail: ['seconds', 'authoringMessages.mapNativeFieldValidation.reactor_retry_warmup_time_163feb'],
    Wave: ['seconds', 'authoringMessages.mapNativeFieldValidation.reactor_wave_time_9eefc1'],
    Verify: ['seconds', 'authoringMessages.mapNativeFieldValidation.reactor_verification_time_adda24'],
    VerifyFail: ['seconds', 'authoringMessages.mapNativeFieldValidation.reactor_retry_verification_time_9391ec'],
    VerifyInOtherZone: ['boolean', 'authoringMessages.mapNativeFieldValidation.find_the_verification_code_in_eb9004'],
    ZoneForVerification: ['zone', 'authoringMessages.mapNativeFieldValidation.verification_code_zone_3794cf']
};
const sceneScanFields: FieldRules = {
    ChainedPuzzle: ['scan', 'authoringMessages.mapNativeFieldValidation.scene_scan_0dcd02'],
    WorldEventObjectFilter: ['text', 'authoringMessages.mapNativeFieldValidation.scene_scan_object_9ff746']
};
const integer = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const reference = (value: unknown, kind: 'block' | 'zone') =>
    isRecord(value) &&
    value.$ref === kind &&
    typeof value.id === 'string' &&
    !!value.id.trim() &&
    Object.keys(value).every(key => key === '$ref' || key === 'id');

function refuse(nameKey: string, requirementKey: string): never {
    throw Error(t('mapProject.native_field_value', {name: t(nameKey), requirement: t(requirementKey)}));
}
function fields(value: NativeBlock, rules: FieldRules): void {
    for (const [key, [rule, nameKey]] of Object.entries(rules)) {
        if (!Object.hasOwn(value, key)) continue;
        const v = value[key];
        if (rule === 'seed' && !integer(v, -2147483648, 2147483647))
            refuse(nameKey, 'authoringMessages.mapNativeFieldValidation.enter_an_integer_from_to_1a98f5');
        // The native type's range; a negative count or time is only a reminder in the export checks (contract 1.1).
        if (rule === 'count' && !integer(v, -2147483648, 2147483647))
            refuse(nameKey, 'authoringMessages.mapNativeFieldValidation.enter_an_integer_from_to_1a98f5');
        if ((rule === 'item' || rule === 'scan') && !integer(v, 0, 4294967295) && !reference(v, 'block'))
            refuse(nameKey, 'authoringMessages.mapNativeFieldValidation.choose_a_valid_item_or_206633');
        // eLocalZoneIndex is an open Int32 enum. The codec resolves authored zone
        // references and export checks that the selected zone exists in the layer.
        if (rule === 'zone' && !integer(v, 0, 2147483647) && !reference(v, 'zone'))
            refuse(nameKey, 'authoringMessages.mapNativeFieldValidation.choose_a_valid_zone_462333');
        if (rule === 'seconds' && (typeof v !== 'number' || !Number.isFinite(v) || !Number.isFinite(Math.fround(v))))
            refuse(nameKey, 'authoringMessages.mapNativeFieldValidation.enter_a_finite_non_negative_c9154f');
        if (rule === 'boolean' && typeof v !== 'boolean') refuse(nameKey, 'authoringMessages.mapNativeFieldValidation.use_an_on_off_value_f0b212');
        if (rule === 'text' && typeof v !== 'string') refuse(nameKey, 'authoringMessages.mapNativeFieldValidation.choose_a_scene_object_0dad62');
    }
}
function rows(value: NativeBlock, key: string, nameKey: string, visit?: (row: NativeBlock) => void): void {
    if (!Object.hasOwn(value, key)) return;
    const list = value[key];
    if (!Array.isArray(list) || !list.every(isRecord)) refuse(nameKey, 'authoringMessages.mapNativeFieldValidation.each_entry_must_be_a_59cb44');
    if (visit) for (const row of list) visit(row as NativeBlock);
}

/** Same gate for author data, save/reopen and native export. Objective type is
 * explicit; other missing overrides keep the existing vanilla defaults. */
export function validateNativeMapFieldValues(value: NativeBlock, type: string): void {
    if (type === 'WardenObjective') {
        if (!integer(value.Type, 0, 15)) throw Error(t('mapReview.objectiveCheck.type'));
        fields(value, objectiveFields);
        rows(value, 'ReactorWaves', 'authoringMessages.mapNativeFieldValidation.reactor_waves_bd4e82', row => {
            fields(row, reactorFields);
            rows(row, 'EnemyWaves', 'authoringMessages.mapNativeFieldValidation.reactor_enemy_waves_104af6');
            rows(row, 'Events', 'authoringMessages.mapNativeFieldValidation.reactor_events_78eadf');
        });
    }
    if (type === 'ExpeditionZoneData') {
        fields(value, zoneFields);
        rows(value, 'WorldEventChainedPuzzleDatas', 'authoringMessages.mapNativeFieldValidation.scene_scans_0dcd02', row => {
            fields(row, sceneScanFields);
            rows(row, 'EventsOnScanDone', 'authoringMessages.mapNativeFieldValidation.effects_after_the_scan_88a7e1');
        });
    }
    if (type === 'LevelLayout')
        rows(value, 'Zones', 'authoringMessages.mapNativeFieldValidation.zones_338287', row => validateNativeMapFieldValues(row, 'ExpeditionZoneData'));
}
