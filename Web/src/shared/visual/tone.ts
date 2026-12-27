// 全站的含义色（DESIGN.md「含义色与图标」）：一个 Tone 就是一种含义，文字、图标底、色边、填充都从这一张表取，
// 页面不自己拼 text-* / bg-* 色名。状态色说「好 / 有问题 / 提醒 / 信息」，内容色说「这是地图 / 敌人 / 武器…」，
// 目标层色与攻略图一致。琥珀（accent）只留给主操作与选中，这里的 accent 只给已经在用它的老位置。
// 类名都写成完整字面量，Tailwind 才能扫到（ui.css 的 @source 包含本目录）。

type StatusTone = 'ok' | 'info' | 'warn' | 'danger' | 'accent' | 'neutral';
export type HueTone = 'map' | 'room' | 'enemy' | 'weapon' | 'behavior' | 'model' | 'audio' | 'mechanism' | 'guide' | 'community';
export type ObjectiveTone = 'objective-main' | 'objective-secondary' | 'objective-overload';
/** 音频库里声音分类的子色：角色快捷指令、角色台词、呼吸与动作、界面与物理细节。其余分类借用它们所属内容的含义色。 */
type AudioTone = 'audio-command' | 'audio-dialogue' | 'audio-motion' | 'audio-interface';
/** 难度色阶：tier-1 最轻、tier-5 最重；关卡等级 A–E 与攻略条目难度共用这一条（DESIGN.md「难度色阶」）。 */
export type TierTone = 'tier-1' | 'tier-2' | 'tier-3' | 'tier-4' | 'tier-5';
export type Tone = StatusTone | HueTone | ObjectiveTone | AudioTone | TierTone;

/** 文字与线性图标的颜色：每个值在本主题所有表面上都 ≥4.5:1。 */
export const toneInk: Record<Tone, string> = {
    ok: 'text-ok-ink',
    info: 'text-info-ink',
    warn: 'text-warn',
    danger: 'text-danger-ink',
    accent: 'text-accent-ink',
    neutral: 'text-fg-2',
    map: 'text-hue-map',
    room: 'text-hue-room',
    enemy: 'text-hue-enemy',
    weapon: 'text-hue-weapon',
    behavior: 'text-hue-behavior',
    model: 'text-hue-model',
    audio: 'text-hue-audio',
    mechanism: 'text-hue-mechanism',
    guide: 'text-hue-guide',
    community: 'text-hue-community',
    'objective-main': 'text-objective-main',
    'objective-secondary': 'text-objective-secondary',
    'objective-overload': 'text-objective-overload',
    'audio-command': 'text-hue-audio-command',
    'audio-dialogue': 'text-hue-audio-dialogue',
    'audio-motion': 'text-hue-audio-motion',
    'audio-interface': 'text-hue-audio-interface',
    'tier-1': 'text-tier-1',
    'tier-2': 'text-tier-2',
    'tier-3': 'text-tier-3',
    'tier-4': 'text-tier-4',
    'tier-5': 'text-tier-5'
};
/** 图标方块、徽章底：同色的低饱和底，不与选中底（accent-soft）混用。 */
export const toneSoft: Record<Tone, string> = {
    ok: 'bg-ok-soft',
    info: 'bg-info-soft',
    warn: 'bg-warn-soft',
    danger: 'bg-danger-soft',
    accent: 'bg-accent-soft',
    neutral: 'bg-raised',
    map: 'bg-hue-map-soft',
    room: 'bg-hue-room-soft',
    enemy: 'bg-hue-enemy-soft',
    weapon: 'bg-hue-weapon-soft',
    behavior: 'bg-hue-behavior-soft',
    model: 'bg-hue-model-soft',
    audio: 'bg-hue-audio-soft',
    mechanism: 'bg-hue-mechanism-soft',
    guide: 'bg-hue-guide-soft',
    community: 'bg-hue-community-soft',
    'objective-main': 'bg-objective-main-soft',
    'objective-secondary': 'bg-objective-secondary-soft',
    'objective-overload': 'bg-objective-overload-soft',
    'audio-command': 'bg-hue-audio-command-soft',
    'audio-dialogue': 'bg-hue-audio-dialogue-soft',
    'audio-motion': 'bg-hue-audio-motion-soft',
    'audio-interface': 'bg-hue-audio-interface-soft',
    'tier-1': 'bg-tier-1-soft',
    'tier-2': 'bg-tier-2-soft',
    'tier-3': 'bg-tier-3-soft',
    'tier-4': 'bg-tier-4-soft',
    'tier-5': 'bg-tier-5-soft'
};
/** 实心填充：图例点、甜甜圈扇区、状态灯。 */
export const toneFill: Record<Tone, string> = {
    ok: 'bg-ok',
    info: 'bg-info',
    warn: 'bg-warn',
    danger: 'bg-danger',
    accent: 'bg-accent',
    neutral: 'bg-fg-3',
    map: 'bg-hue-map',
    room: 'bg-hue-room',
    enemy: 'bg-hue-enemy',
    weapon: 'bg-hue-weapon',
    behavior: 'bg-hue-behavior',
    model: 'bg-hue-model',
    audio: 'bg-hue-audio',
    mechanism: 'bg-hue-mechanism',
    guide: 'bg-hue-guide',
    community: 'bg-hue-community',
    'objective-main': 'bg-objective-main',
    'objective-secondary': 'bg-objective-secondary',
    'objective-overload': 'bg-objective-overload',
    'audio-command': 'bg-hue-audio-command',
    'audio-dialogue': 'bg-hue-audio-dialogue',
    'audio-motion': 'bg-hue-audio-motion',
    'audio-interface': 'bg-hue-audio-interface',
    'tier-1': 'bg-tier-1',
    'tier-2': 'bg-tier-2',
    'tier-3': 'bg-tier-3',
    'tier-4': 'bg-tier-4',
    'tier-5': 'bg-tier-5'
};
/** 卡片左侧色边（配 border-l-4 / border-l-2）。 */
export const toneEdge: Record<Tone, string> = {
    ok: 'border-l-ok',
    info: 'border-l-info',
    warn: 'border-l-warn',
    danger: 'border-l-danger',
    accent: 'border-l-accent',
    neutral: 'border-l-line-strong',
    map: 'border-l-hue-map',
    room: 'border-l-hue-room',
    enemy: 'border-l-hue-enemy',
    weapon: 'border-l-hue-weapon',
    behavior: 'border-l-hue-behavior',
    model: 'border-l-hue-model',
    audio: 'border-l-hue-audio',
    mechanism: 'border-l-hue-mechanism',
    guide: 'border-l-hue-guide',
    community: 'border-l-hue-community',
    'objective-main': 'border-l-objective-main',
    'objective-secondary': 'border-l-objective-secondary',
    'objective-overload': 'border-l-objective-overload',
    'audio-command': 'border-l-hue-audio-command',
    'audio-dialogue': 'border-l-hue-audio-dialogue',
    'audio-motion': 'border-l-hue-audio-motion',
    'audio-interface': 'border-l-hue-audio-interface',
    'tier-1': 'border-l-tier-1',
    'tier-2': 'border-l-tier-2',
    'tier-3': 'border-l-tier-3',
    'tier-4': 'border-l-tier-4',
    'tier-5': 'border-l-tier-5'
};
/** SVG 里用的颜色值（fill / stroke 属性），随主题变。 */
export const toneColor: Record<Tone, string> = {
    ok: 'var(--ui-ok)',
    info: 'var(--ui-info)',
    warn: 'var(--ui-warn)',
    danger: 'var(--ui-danger)',
    accent: 'var(--ui-accent)',
    neutral: 'var(--ui-fg-3)',
    map: 'var(--ui-hue-map)',
    room: 'var(--ui-hue-room)',
    enemy: 'var(--ui-hue-enemy)',
    weapon: 'var(--ui-hue-weapon)',
    behavior: 'var(--ui-hue-behavior)',
    model: 'var(--ui-hue-model)',
    audio: 'var(--ui-hue-audio)',
    mechanism: 'var(--ui-hue-mechanism)',
    guide: 'var(--ui-hue-guide)',
    community: 'var(--ui-hue-community)',
    'objective-main': 'var(--ui-objective-main)',
    'objective-secondary': 'var(--ui-objective-secondary)',
    'objective-overload': 'var(--ui-objective-overload)',
    'audio-command': 'var(--ui-hue-audio-command)',
    'audio-dialogue': 'var(--ui-hue-audio-dialogue)',
    'audio-motion': 'var(--ui-hue-audio-motion)',
    'audio-interface': 'var(--ui-hue-audio-interface)',
    'tier-1': 'var(--ui-tier-1)',
    'tier-2': 'var(--ui-tier-2)',
    'tier-3': 'var(--ui-tier-3)',
    'tier-4': 'var(--ui-tier-4)',
    'tier-5': 'var(--ui-tier-5)'
};

/** 局部「当前含义色」：放在外壳或卡片根上，子组件用 text-hue-current、bg-hue-current-soft、border-hue-current 自动换色。 */
export function hueScope(tone: HueTone | 'neutral'): {'data-hue': HueTone | 'neutral'} {
    return {'data-hue': tone};
}
