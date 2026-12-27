import {Crosshair, History, Sparkles, type LucideIcon} from 'lucide-react';
import type {Tone} from '../../shared/visual/tone.ts';
// 模板分组的图标和含义色，首页与这个弹窗共用：武器与装备玩法 = 武器橙，新玩法 = 行为紫，原版复刻 = 攻略绿（照着原版来）。
const groupLooks: Record<string, {icon: LucideIcon; tone: Tone}> = {
    'gear-play': {icon: Crosshair, tone: 'weapon'},
    'new-play': {icon: Sparkles, tone: 'behavior'},
    'vanilla-play': {icon: History, tone: 'guide'}
};
export const templateGroupLook = (group: string) => groupLooks[group] ?? {icon: Sparkles, tone: 'behavior' as Tone};
