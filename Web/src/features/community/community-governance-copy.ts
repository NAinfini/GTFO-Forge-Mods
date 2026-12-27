import {t} from '../../shared/i18n/i18n.ts';
import {ApiError} from '../../shared/api/api.ts';
import {failureText} from '../../shared/api/community-resources.ts';
import {formatNumber} from '../../shared/i18n/format.ts';

// Feature-local copy keeps this lane within its page ownership; both site languages use
// the same controls. No API codes or repository paths are shown to the reader.
const governanceKeys = [
    'details',
    'noRemoved',
    'removedResources',
    'removedHelp',
    'unnamed',
    'noPackage',
    'notifications',
    'noNotifications',
    'resourceRemoved',
    'reexport',
    'reexportHelp',
    'locate',
    'storage',
    'siteUsage',
    'used',
    'limit',
    'warning',
    'full',
    'all',
    'over-limit',
    'suspected',
    'restricted',
    'uploads',
    'UPLOAD_VOLUME',
    'UPLOAD_LIMIT',
    'PUBLICATION_RATE_LIMIT',
    'paused',
    'active',
    'manage',
    'storageBytes',
    'inherit',
    'effective',
    'pause',
    'policyHelp',
    'save',
    'saved',
    'invalidLimit',
    'STATE_CHANGED',
    'OWNER_PROTECTED',
    'OWNER_REQUIRED',
    'INVALID_STORAGE_POLICY',
    'PUBLICATION_PAUSED',
    'STORAGE_LIMIT',
    'emptyAccounts'
] as const;
type GovernanceCopy = (typeof governanceKeys)[number];
export const governanceText = (key: GovernanceCopy) => t('community.governance.' + key);
export function publicationPeriod(milliseconds: number) {
    const [size, unit] = (
        [
            [86400000, 'day'],
            [3600000, 'hour'],
            [60000, 'minute'],
            [1000, 'second'],
            [1, 'millisecond']
        ] as const
    ).find(([size]) => milliseconds % size === 0)!;
    return formatNumber(milliseconds / size, {style: 'unit', unit, unitDisplay: 'long'});
}
export function governanceFailure(error: unknown) {
    const code = error instanceof ApiError ? error.code : error instanceof Error ? error.message : '';
    return (governanceKeys as readonly string[]).includes(code) ? governanceText(code as GovernanceCopy) : failureText(error);
}
