import {t} from '../../shared/i18n/i18n.ts';
import type Resources from '../../../locales/resources';

/** Copy of the behaviour editor frame: rail, panels, menus, dock and status bar. */
type LogicShellKey = keyof Resources['logicShell'] & string;
export function logicShellText(key: LogicShellKey, params: Record<string, unknown> = {}): string {
    return t('logicShell.' + key, params);
}
