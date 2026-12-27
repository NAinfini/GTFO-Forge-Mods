import {Compass, KeyRound, OctagonX, ShieldX, Wrench, type LucideIcon} from 'lucide-react';

export type StatusPageKind = 'failed' | '500' | '403' | '401' | '404' | 'maintenance';
export type StatusTone = 'danger' | 'warn' | 'info' | 'neutral';

// 一种状态只换图标和状态色，版式不换（FORGE-FRAMEWORK §3.6）：读者在 403 和 500 之间不需要重新找标题在哪。
// 琥珀色仍然只归「当前」和「主操作」，所以故障色走 danger/warn/info，不借 accent。
// 站内的 StatusPage 与 Tools/Web/build-pages.ts 生成的静态文档读同一张表。
export const statusKinds = {
    failed: {icon: OctagonX, tone: 'danger'},
    '500': {icon: OctagonX, tone: 'danger'},
    '403': {icon: ShieldX, tone: 'warn'},
    '401': {icon: KeyRound, tone: 'info'},
    '404': {icon: Compass, tone: 'neutral'},
    maintenance: {icon: Wrench, tone: 'warn'}
} as const satisfies Record<StatusPageKind, {icon: LucideIcon; tone: StatusTone}>;
