import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {Lamp} from './status-badge.tsx';

// 游戏端状态标记（C27，FORGE-FRAMEWORK §3.6「游戏端状态标记」）。三种，含义只在合同里定义：
//   not-in-game  游戏内暂未生效  warn 菱形灯 + 字
//   unverified   未经游戏验证    info 圆灯 + 字
//   approximate  以游戏为准      中性，只有字（放在视口角落）
//   verified     不显示
// 放在节标题旁；只有一个字段受影响时放在该字段标签右边。悬停提示就是这几个字，不加长句。
// 显不显示由「游戏端支持表」决定（数据归开发模组单元维护），页面按能力编号查表后把级别传进来，不写死。

export type GameSupportLevel = 'not-in-game' | 'unverified' | 'approximate' | 'verified';

const looks = {
    'not-in-game': {tone: 'warn', text: 'text-warn-ink', key: 'editorShell.kit.gameSupport.notInGame'},
    unverified: {tone: 'info', text: 'text-info-ink', key: 'editorShell.kit.gameSupport.unverified'},
    approximate: {tone: null, text: 'text-fg-3', key: 'editorShell.kit.gameSupport.approximate'}
} as const;

export function GameSupportMark({level, className}: {level: GameSupportLevel; className?: string}) {
    if (level === 'verified') return null;
    const look = looks[level];
    return (
        <span
            data-slot="game-support-mark"
            data-level={level}
            className={cn('inline-flex h-5 shrink-0 items-center gap-1.5 whitespace-nowrap text-eyebrow', look.text, className)}
        >
            {look.tone && <Lamp tone={look.tone} />}
            {t(look.key)}
        </span>
    );
}
