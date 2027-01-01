import {formatVersion} from '../forge-version.ts';
import {mtfoRowAt} from '../mtfo.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {assertForgeJson, isRecord, deepCopyForgeJson} from '../json.ts';
import {isNativeBlock, startingAmmoFields} from './map-native-values.ts';
import {gameTypes} from './map-native-references.ts';
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import {validateNativeMapFieldValues} from './map-native-field-validation.ts';
import type {JsonValue} from '../contracts.ts';
import type {NativeDataBlock, NativeDataFile, NativeGameData, NativeGameCatalog, NativeGameDocument, NativeExpeditionPreset} from './map-native-types.ts';
const clone = <T>(value: T): T => deepCopyForgeJson(value);

const isNativeDataBlockValue = (value: JsonValue): value is NativeDataBlock => {
    if (
        !isNativeBlock(value) ||
        typeof value.persistentID !== 'number' ||
        !Number.isInteger(value.persistentID) ||
        value.persistentID <= 0 ||
        value.persistentID > 4294967295
    )
        return false;
    return (value.name === undefined || typeof value.name === 'string') && (value.internalEnabled === undefined || typeof value.internalEnabled === 'boolean');
};

export function readMtfoRow(path: string, value: unknown) {
    const target = mtfoRowAt(path);
    assertForgeJson(value, path);
    if (!target || !isNativeDataBlockValue(value) || value.persistentID !== target.id) throw Error('Invalid MTFO row ' + path);
    return {type: target.type, row: value};
}

export function validateNativeDataFile(value: unknown, path = 'native DataBlock file'): asserts value is NativeDataFile {
    assertForgeJson(value, path);
    if (
        !isNativeBlock(value) ||
        !Array.isArray(value.Blocks) ||
        !value.Blocks.every(isNativeDataBlockValue) ||
        (value.LastPersistentID !== undefined &&
            (typeof value.LastPersistentID !== 'number' || !Number.isInteger(value.LastPersistentID) || value.LastPersistentID < 0))
    ) {
        throw Error(t('authoringMessages.englisherrors.nativeResourceData'));
    }
    const ids = new Set(value.Blocks.map(block => block.persistentID));
    if (ids.size !== value.Blocks.length) throw Error(t('authoringMessages.englisherrors.nativeResourceData'));
}

export function validateNativeGameCatalog(value: unknown): asserts value is NativeGameCatalog {
    assertForgeJson(value, 'native game catalog');
    if (
        !isNativeBlock(value) ||
        value.format !== 'infini-gtfo-game-catalog' ||
        value.version !== formatVersion ||
        !isNativeBlock(value.source) ||
        !isNativeBlock(value.files) ||
        !Array.isArray(value.presets) ||
        !Array.isArray(value.enemies)
    ) {
        throw Error(t('authoringMessages.englisherrors.nativeResourceData'));
    }
    for (const [type, entry] of Object.entries(value.files)) {
        if (
            !/^[A-Za-z][A-Za-z0-9]*$/.test(type) ||
            !isNativeBlock(entry) ||
            typeof entry.file !== 'string' ||
            !/^[A-Za-z][A-Za-z0-9]*[.]json$/.test(entry.file) ||
            typeof entry.blocks !== 'number' ||
            !Number.isSafeInteger(entry.blocks) ||
            entry.blocks < 0 ||
            typeof entry.sha256 !== 'string' ||
            !/^[a-f0-9]{64}$/.test(entry.sha256)
        )
            throw Error(t('authoringMessages.englisherrors.nativeResourceData'));
    }
    if (
        !value.presets.every(
            entry =>
                isNativeBlock(entry) &&
                typeof entry.id === 'string' &&
                typeof entry.name === 'string' &&
                typeof entry.rundownId === 'number' &&
                Number.isSafeInteger(entry.rundownId) &&
                entry.rundownId > 0 &&
                typeof entry.tier === 'string' &&
                ['A', 'B', 'C', 'D', 'E'].includes(entry.tier) &&
                typeof entry.index === 'number' &&
                Number.isSafeInteger(entry.index) &&
                entry.index >= 0
        )
    )
        throw Error(t('authoringMessages.englisherrors.nativeResourceData'));
    if (
        !value.enemies.every(
            entry =>
                isNativeBlock(entry) &&
                typeof entry.id === 'string' &&
                (entry.dataId === undefined || (typeof entry.dataId === 'number' && Number.isSafeInteger(entry.dataId) && entry.dataId > 0))
        )
    )
        throw Error(t('authoringMessages.englisherrors.nativeResourceData'));
}

export function validateNativeGameData(value: unknown): asserts value is NativeGameData {
    assertForgeJson(value, 'native game data');
    if (!isNativeBlock(value)) throw Error(t('authoringMessages.englisherrors.nativeResourceData'));
    for (const [type, file] of Object.entries(value)) validateNativeDataFile(file, 'native ' + type);
    if (!Object.hasOwn(value, 'Rundown')) throw Error(t('authoringMessages.englisherrors.nativeResourceData'));
}

export function nativeExpedition(data: NativeGameData, preset: NativeExpeditionPreset): NativeGameDocument {
    const source = nativeDataBlock(data, 'Rundown', preset.rundownId);
    const tier = source?.['Tier' + preset.tier];
    const level = Array.isArray(tier) ? tier[preset.index] : undefined;
    if (!isRecord(level)) throw Error(t('authoringMessages.mapNativeDocument.native_expedition_is_missing_aa90cd'));
    return {version: formatVersion, presetId: preset.id, tier: preset.tier, level: clone(level), blocks: {}};
}

export function validateGameDocument(value: unknown): asserts value is NativeGameDocument | null {
    if (value === null) return;
    assertForgeJson(value, 'native expedition');
    if (
        !isNativeBlock(value) ||
        Object.keys(value).some(
            key => !['version', 'presetId', 'tier', 'level', 'blocks', 'rules', 'bindings', 'source', 'privateEnemyGroups', 'fixedEnemyTypes'].includes(key)
        ) ||
        value.version !== formatVersion ||
        typeof value.presetId !== 'string' ||
        typeof value.tier !== 'string' ||
        !['A', 'B', 'C', 'D', 'E'].includes(value.tier) ||
        !isRecord(value.level) ||
        !isRecord(value.blocks)
    ) {
        throw Error(t('authoringMessages.mapNativeDocument.invalid_native_expedition_4994f4'));
    }
    for (const field of startingAmmoFields) {
        const override = isRecord(value.level.SpecialOverrideData) ? value.level.SpecialOverrideData : undefined;
        const amount = override?.[field];
        if (amount !== undefined && (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || !Number.isFinite(Math.fround(amount)))) {
            throw Error(t('authoringMessages.mapNativeDocument.starting_ammo_multiplier_must_be_42b9b6', {value1: field}));
        }
    }
    if (value.rules !== undefined) {
        if (
            !isRecord(value.rules) ||
            value.rules.version !== formatVersion ||
            typeof value.rules.signature !== 'string' ||
            !/^[a-f0-9]{64}$/.test(value.rules.signature) ||
            (!(isRecord(value.rules.generation) && isRecord(value.rules.generation.plan)) &&
                (!Array.isArray(value.rules.generationIssues) ||
                    !value.rules.generationIssues.length ||
                    !value.rules.generationIssues.every(
                        issue =>
                            isRecord(issue) &&
                            typeof issue.code === 'string' &&
                            issue.code.startsWith('gen-') &&
                            typeof issue.path === 'string' &&
                            typeof issue.message === 'string'
                    ))) ||
            !Array.isArray(value.rules.warnings) ||
            !value.rules.warnings.every(warning => typeof warning === 'string')
        ) {
            throw Error(t('authoringMessages.englisherrors.authoringData'));
        }
    }
    if (value.privateEnemyGroups !== undefined && (!Array.isArray(value.privateEnemyGroups) || !value.privateEnemyGroups.every(Number.isSafeInteger))) {
        throw Error(t('authoringMessages.englisherrors.authoringData'));
    }
    if (
        value.fixedEnemyTypes !== undefined &&
        (!Array.isArray(value.fixedEnemyTypes) || !value.fixedEnemyTypes.every(id => typeof id === 'number' && Number.isSafeInteger(id) && id > 0))
    ) {
        throw Error(t('authoringMessages.englisherrors.authoringData'));
    }
    let nodes = 0;
    const safe = (candidate: unknown, depth = 0): void => {
        if (++nodes > 500000 || depth > 30) throw Error(t('authoringMessages.mapNativeDocument.native_data_exceeds_limits_4750cf'));
        if (typeof candidate === 'number' && !Number.isFinite(candidate)) throw Error(t('authoringMessages.englisherrors.authoringData'));
        if (candidate !== null && typeof candidate === 'object') {
            for (const [key, child] of Object.entries(candidate)) {
                if (['__proto__', 'prototype', 'constructor'].includes(key)) throw Error(t('authoringMessages.englisherrors.authoringData'));
                safe(child, depth + 1);
            }
        }
    };
    safe(value);
    for (const [type, blocks] of Object.entries(value.blocks)) {
        if (!gameTypes.includes(type) || type === 'Rundown' || !Array.isArray(blocks) || blocks.length > 4096) {
            throw Error(t('authoringMessages.mapNativeDocument.invalid_datablock_type_1ba041'));
        }
        const ids = new Set<number>();
        for (const block of blocks) {
            if (
                !isRecord(block) ||
                typeof block.persistentID !== 'number' ||
                !Number.isInteger(block.persistentID) ||
                block.persistentID <= 0 ||
                block.persistentID > 4294967295 ||
                ids.has(block.persistentID)
            ) {
                throw Error(t('authoringMessages.mapNativeDocument.invalid_or_duplicate_datablock_id_742bbc'));
            }
            ids.add(block.persistentID);
            validateNativeMapFieldValues(block as NativeDataBlock, type);
        }
    }
}

export function editNativeBlock(
    game: Pick<NativeGameDocument, 'blocks'>,
    data: NativeGameData,
    type: string,
    id: number,
    update: (block: NativeDataBlock) => void
): void {
    let block = game.blocks[type]?.find(candidate => candidate.persistentID === id);
    if (!block) {
        const source = blockFor(game, data, type, id);
        if (!source) throw Error(t('authoringMessages.englisherrors.authoringData'));
        block = clone(source);
        (game.blocks[type] ??= []).push(block);
    }
    update(block);
}
