import {t} from '../../shared/i18n/i18n.ts';
import type equipmentMessages from '../../../locales/en/equipmentAuthoring.json';
export const equipmentText = (key: keyof typeof equipmentMessages) => t('equipmentAuthoring.' + key);
export const equipmentTypeLabel = (key: string) => (key === 'consumable' ? equipmentText('consumable') : t('workshop.equipment.' + key));
export const equipmentTypeShortLabel = (key: string) => t('workshop.equipment.short' + key.charAt(0).toUpperCase() + key.slice(1));
