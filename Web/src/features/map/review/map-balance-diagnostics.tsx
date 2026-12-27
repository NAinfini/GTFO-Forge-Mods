import {t} from '../../../shared/i18n/i18n.ts';
import type {BalanceDiagnostic} from './map-balance-plan.ts';

const reasonKeys = {
    noSuitableWeapon: 'mapBalanceUi.helper.reason.noSuitableWeapon',
    missingEnemyIdentity: 'mapBalanceUi.helper.reason.missingEnemyIdentity',
    missingEnemyData: 'mapBalanceUi.helper.reason.missingEnemyData',
    unsupportedEnemyModel: 'mapBalanceUi.helper.reason.unsupportedEnemyModel',
    missingCostRow: 'mapBalanceUi.helper.reason.missingCostRow',
    missingCostResult: 'mapBalanceUi.helper.reason.missingCostResult',
    noDamage: 'mapBalanceUi.helper.reason.noDamage',
    simulationLimit: 'mapBalanceUi.helper.reason.simulationLimit',
    numericLimit: 'mapBalanceUi.helper.reason.numericLimit',
    missingTemplate: 'mapBalanceUi.helper.reason.missingTemplate',
    invalidWeapon: 'mapBalanceUi.helper.reason.invalidWeapon',
    partDataUnavailable: 'mapBalanceUi.helper.reason.partDataUnavailable',
    invalidModifiers: 'mapBalanceUi.helper.reason.invalidModifiers',
    invalidReload: 'mapBalanceUi.helper.reason.invalidReload',
    invalidReloadSequence: 'mapBalanceUi.helper.reason.invalidReloadSequence',
    invalidAmmoCapacity: 'mapBalanceUi.helper.reason.invalidAmmoCapacity',
    invalidCalculationContext: 'mapBalanceUi.helper.reason.invalidCalculationContext',
    invalidPreset: 'mapBalanceUi.helper.reason.invalidPreset',
    invalidScenario: 'mapBalanceUi.helper.reason.invalidScenario',
    selectPart: 'mapBalanceUi.helper.reason.selectPart',
    zeroWeight: 'mapBalanceUi.helper.reason.zeroWeight',
    zeroClip: 'mapBalanceUi.helper.reason.zeroClip',
    unsupportedTool: 'mapBalanceUi.helper.reason.unsupportedTool',
    noKill: 'mapBalanceUi.helper.reason.noKill',
    changedEnemyBalancing: 'mapBalanceUi.helper.reason.changedEnemyBalancing',
    missingEnemyBalancing: 'mapBalanceUi.helper.reason.missingEnemyBalancing',
    missingOriginalEnemyBalancing: 'mapBalanceUi.helper.reason.missingOriginalEnemyBalancing',
    missingAuthoredEnemyBalancing: 'mapBalanceUi.helper.reason.missingAuthoredEnemyBalancing',
    invalidEnemyHealthOriginal: 'mapBalanceUi.helper.reason.invalidEnemyHealthOriginal',
    invalidEnemyHealthAuthored: 'mapBalanceUi.helper.reason.invalidEnemyHealthAuthored',
    invalidEnemyHealthScaling: 'mapBalanceUi.helper.reason.invalidEnemyHealthScaling',
    invalidEnemyPartHealthOriginal: 'mapBalanceUi.helper.reason.invalidEnemyPartHealthOriginal',
    invalidEnemyPartHealthAuthored: 'mapBalanceUi.helper.reason.invalidEnemyPartHealthAuthored',
    invalidEnemyPartHealthScaling: 'mapBalanceUi.helper.reason.invalidEnemyPartHealthScaling',
    invalidEnemyWeakspotOriginal: 'mapBalanceUi.helper.reason.invalidEnemyWeakspotOriginal',
    invalidEnemyWeakspotAuthored: 'mapBalanceUi.helper.reason.invalidEnemyWeakspotAuthored',
    invalidEnemyWeakspotScaling: 'mapBalanceUi.helper.reason.invalidEnemyWeakspotScaling',
    invalidEnemyArmorOriginal: 'mapBalanceUi.helper.reason.invalidEnemyArmorOriginal',
    invalidEnemyArmorAuthored: 'mapBalanceUi.helper.reason.invalidEnemyArmorAuthored',
    invalidEnemyArmorScaling: 'mapBalanceUi.helper.reason.invalidEnemyArmorScaling',
    invalidHitShares: 'mapBalanceUi.helper.reason.invalidHitShares',
    invalidEnemyProfile: 'mapBalanceUi.helper.reason.invalidEnemyProfile',
    unavailable: 'mapBalanceUi.helper.reason.unavailable'
} as const;
const poolKeys = {standard: 'mapBalanceUi.helper.pool.standard', special: 'mapBalanceUi.helper.pool.special', tool: 'mapBalanceUi.helper.pool.tool'} as const;
function balanceDiagnosticReasonKey(reason: string) {
    return Object.hasOwn(reasonKeys, reason) ? reasonKeys[reason as keyof typeof reasonKeys] : reasonKeys.unavailable;
}

function balanceDiagnosticText(row: BalanceDiagnostic): string {
    const location = t('mapBalanceUi.helper.diagnosticLocation', {
        zone: row.zoneName,
        enemy: !row.enemyName || row.enemyName === row.enemyKey ? t('mapBalanceUi.helper.unresolvedEnemy') : row.enemyName,
        pool: t(poolKeys[row.pool]),
        weapon: row.weaponName ?? t('mapBalanceUi.helper.noSelectedWeapon')
    });
    return location + ' ' + t(balanceDiagnosticReasonKey(row.reason));
}
/** Both balance surfaces and the read-only evidence command explain the same unresolved costs. */
export function BalanceDiagnostics({diagnostics}: {diagnostics: readonly BalanceDiagnostic[]}) {
    return diagnostics.length ? (
        <ul className="map-balance-notes" data-balance-diagnostics="">
            {diagnostics.map((row, index) => (
                <li key={index}>{balanceDiagnosticText(row)}</li>
            ))}
        </ul>
    ) : null;
}
