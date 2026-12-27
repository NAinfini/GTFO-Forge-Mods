import {t} from '../../shared/i18n/i18n.ts';
import type Resources from '../../../locales/resources';

type LogicKey = keyof Resources['logic'] & string;
export function logicText(key: LogicKey): string {
    return t('logic.' + key);
}
