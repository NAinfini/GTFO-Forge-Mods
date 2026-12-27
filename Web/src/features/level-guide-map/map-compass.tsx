import {t} from '../../shared/i18n/i18n.ts';
import './map-compass.css';

// 指北针：指针指向游戏内地图的北（Unity +Z，见 map-world 的 WORLD_NORTH），字始终正立。2D 等距图与 3D 视图共用。
// angle 是北在屏幕上从正上方顺时针转过的角度（弧度）；给 onReset 时整个指北针是「回到默认视角」的按钮。

const tr = (key: string) => t('levelGuide.levelGuideMap.compass.' + key);
const SIZE = 52,
    CENTER = SIZE / 2,
    NEEDLE = 12,
    LETTER = 18.5;

export function GuideCompass({angle, onReset, className}: {angle: number; onReset?: () => void; className?: string}) {
    const degrees = (angle * 180) / Math.PI,
        letter = {x: CENTER + Math.sin(angle) * LETTER, y: CENTER - Math.cos(angle) * LETTER};
    const face = (
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
            <circle cx={CENTER} cy={CENTER} r={CENTER - 1} className="gm-compass-dial" />
            <g transform={`rotate(${degrees.toFixed(1)} ${CENTER} ${CENTER})`}>
                <path d={`M${CENTER} ${CENTER - NEEDLE} L${CENTER + 4} ${CENTER} L${CENTER - 4} ${CENTER} Z`} className="gm-compass-north" />
                <path d={`M${CENTER} ${CENTER + NEEDLE * 0.7} L${CENTER + 4} ${CENTER} L${CENTER - 4} ${CENTER} Z`} className="gm-compass-south" />
            </g>
            <text x={letter.x} y={letter.y} className="gm-compass-letter" textAnchor="middle" dominantBaseline="central">
                {tr('north')}
            </text>
        </svg>
    );
    const props = {className: 'gm-compass ' + (className ?? ''), 'data-compass-angle': Math.round(degrees)};
    return onReset ? (
        <button type="button" {...props} aria-label={tr('reset')} title={tr('reset')} onClick={onReset}>
            {face}
        </button>
    ) : (
        <div role="img" {...props} aria-label={tr('label')} title={tr('label')}>
            {face}
        </div>
    );
}
