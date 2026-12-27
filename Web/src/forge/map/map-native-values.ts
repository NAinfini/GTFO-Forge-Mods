import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import type {NativeBlock} from './map-types.ts';
import type {JsonValue} from '../contracts.ts';
import {isFiniteNumber, isRecord} from '../json.ts';

/** The vanilla LevelLayout block whose zones every generated layout and the zone light picker start from. */
export const nativeBaseLayoutId = 3788602088;

export const isNativeBlock = (value: JsonValue): value is NativeBlock => isRecord(value);

export const nativeObject = (value: JsonValue | undefined): NativeBlock | undefined => (value !== undefined && isNativeBlock(value) ? value : undefined);

/** A list of blocks that must be one: absent is empty, anything else that is not a list of blocks is a malformed document. */
export const requiredNativeObjects = (value: NativeBlock[string] | undefined, label: string): NativeBlock[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every(isNativeBlock)) throw Error('Invalid native ' + label);
    return value;
};

export const nativeObjects = (value: JsonValue | undefined): NativeBlock[] => (Array.isArray(value) ? value.filter(isNativeBlock) : []);

export const nativeNumber = (value: JsonValue | undefined): number | undefined => (isFiniteNumber(value) ? value : undefined);

export const nativeString = (value: JsonValue | undefined): string | undefined => (typeof value === 'string' ? value : undefined);

export const startingAmmoFields = ['StandardAmmoAtExpeditionStart', 'SpecialAmmoAtExpeditionStart', 'ToolAmmoAtExpeditionStart'] as const;

export const objectiveNames = (language = getLanguage()): string[] =>
    Array.from({length: 16}, (_, index) => t('authoringMessages.objectiveNames.' + index, {}, language));
