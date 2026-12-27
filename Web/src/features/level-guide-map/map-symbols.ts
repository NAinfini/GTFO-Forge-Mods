import {CircuitBoard, EyeOff, FileKey, Footprints, Hourglass, RefreshCw, Shuffle, SquareTerminal, Swords} from 'lucide-react';
import type {MapChip} from './map-types.ts';
import {GuideBulkheadKey} from './guide-icons.ts';

/** 图标颜色表达种类；配对编号和边框仍可使用物品身份色。令牌在攻略图 CSS 中分别适配明暗主题。 */
export const guideMarkerColors: Record<string, string> = {
    keycard: 'var(--guide-marker-keycard)',
    'power-cell': 'var(--guide-marker-cell)',
    generator: 'var(--guide-marker-generator)',
    'objective-item': 'var(--guide-marker-objective)',
    terminal: 'var(--guide-marker-terminal)',
    password: 'var(--guide-marker-password)',
    'bulkhead-key': 'var(--guide-marker-bulkhead-key)',
    'bulkhead-controller': 'var(--guide-marker-controller)',
    security: 'var(--guide-marker-door)',
    apex: 'var(--guide-marker-apex)',
    bulkhead: 'var(--guide-marker-bulkhead)',
    reactor: 'var(--guide-marker-reactor)',
    hsu: 'var(--guide-marker-hsu)',
    hsuActivator: 'var(--guide-marker-hsu-activator)',
    generatorCluster: 'var(--guide-marker-cluster)',
    'generator-cluster': 'var(--guide-marker-cluster)',
    elevatorLanding: 'var(--guide-marker-landing)',
    start: 'var(--guide-marker-landing)',
    extractionScan: 'var(--guide-marker-extraction)',
    extraction: 'var(--guide-marker-exit)',
    scan: 'var(--guide-marker-scan)',
    bioscan: 'var(--guide-marker-scan)',
    warp: 'var(--guide-marker-warp)',
    light: 'var(--guide-marker-light)',
    fog: 'var(--guide-marker-fog)',
    log: 'var(--guide-marker-log)',
    respawn: 'var(--guide-marker-respawn)',
    enemy: 'var(--guide-marker-enemy)'
};
export const guideChipColor = (chip: Pick<MapChip, 'kind' | 'objectiveKind'>) => guideMarkerColors[chip.objectiveKind ?? ''] ?? guideMarkerColors[chip.kind]!;

/** 隔离钥匙与隔离门控制器各有自己的图标：钥匙用钥匙图标，和钥匙卡的卡片图标、终端区分开；哪把钥匙插哪台控制器靠配对颜色看出来。 */
export const bulkheadIcons = {key: GuideBulkheadKey, dc: CircuitBoard};
export const mechanismIcons = {terminal: SquareTerminal, password: FileKey};
/** 布防位置：封胶封门、哨戒炮、挂雷。只标位置，不画已部署的模型。 */
export {defenseIcons} from './guide-icons.ts';
/** 区域建议（与路线打法分开）：建议潜行。 */
export const adviceIcon = Footprints;
/** 本路线在一个区域的打法：潜行、清敌后搜寻、潜行结合清敌、待确认；条件击杀另加沙漏。 */
export const tacticIcons = {sneak: EyeOff, clear: Swords, mixed: Shuffle, conditional: Hourglass};
/** 区域敌人可能重现。 */
export const respawnIcon = RefreshCw;
