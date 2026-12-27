import {t} from '../i18n/i18n.ts';
import type {PublicObject} from '../../forge/level-guide/guide-public.ts';

export function objectLabel(object: PublicObject): string {
    if (object.kind === 'zone')
        return object.staticDimension !== undefined
            ? t('levelGuide.overview.dimension', {dimension: object.staticDimension})
            : t('levelGuide.object.zone', {zone: object.zone});
    if (object.kind === 'door') return t('levelGuide.object.door', {zone: object.zone});
    if (object.kind === 'terminal')
        return object.staticDimension !== undefined
            ? t('levelGuide.object.dimensionTerminal', {dimension: object.staticDimension, number: object.index + 1})
            : t('levelGuide.object.terminal', {zone: object.zone, number: object.index + 1});
    // 检查点由页面先换成玩家选定的区域；没有进度上下文时只说「查到的区域」。
    if (object.kind === 'checkpoint') return t(object.door ? 'levelGuide.object.checkpointDoor' : 'levelGuide.object.checkpoint');
    return t('levelGuide.object.objective.' + object.layer);
}
