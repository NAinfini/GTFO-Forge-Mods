import {t} from '../../shared/i18n/i18n.ts';
import type {EnemyDraft, ProfilePrototype} from '../../forge/enemy/enemy-editor-model.ts';
import {sourceEnemyId} from '../../forge/enemy/enemy-authoring-fields.ts';
import {enemyVersionLabel, prototypeName, variantName} from './enemy-choice-labels.ts';

/** 这件作品基于哪只原版敌人（「白皮（休眠）」）；认不出来源版本时是 null。 */
export function enemySourceName(prototype: ProfilePrototype | null, draft: Pick<EnemyDraft, 'sourceVariant'>): string | null {
    if (!prototype) return null;
    const row = draft.sourceVariant ? prototype.variants.find(entry => entry.enemyIdText === draft.sourceVariant!.enemyIdText) : undefined;
    if (draft.sourceVariant && !row) return null;
    const state = enemyVersionLabel(sourceEnemyId(prototype, draft.sourceVariant));
    return row && !row.isPrimary
        ? variantName(prototype, row)
        : state
          ? t('enemy.basedOnState', {name: prototypeName(prototype), state})
          : prototypeName(prototype);
}
