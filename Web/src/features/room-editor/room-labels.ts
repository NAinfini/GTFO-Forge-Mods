import {t} from '../../shared/i18n/i18n.ts';

/** 原版区域名（Area A、Area_B）按玩家的说法念；认不出的写法原样显示。 */
export function areaName(name: string): string {
    const area = /^area[\s_]*([a-z0-9]+)$/i.exec(name.trim());
    return area ? t('roomEditorPage.areaName', {letter: area[1]!.toUpperCase()}) : name;
}
