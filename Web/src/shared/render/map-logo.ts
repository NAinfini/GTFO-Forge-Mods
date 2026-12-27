import type {ProjectKind} from '../../forge/api-contract.ts';

// 导出包（Thunderstore / r2modman）的默认 256×256 icon.png。管理器列表里只有 64–80px，所以信息分三层：
// 颜色与几何符号说种类（与站点 kinds.ts 的类别色一致），顶栏「FORGE」与警示条说这是 Forge 包，下方面板是作品标题。
// 全部程序化绘制，没有随机数：同样的标题和种类在同一套字体下得到同样的像素。

const SIZE = 256;
const ACCENT = '#F2A93B';
const INK = '#EEF2F0';
const CUT = '#0B1013';
const LABEL_FONT = 'Bahnschrift, "Arial Narrow", "Segoe UI", sans-serif';
const TITLE_FONT =
    'Bahnschrift, "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Noto Sans SC", sans-serif';
/** 标题面板里可写字的区域。 */
const TITLE_BOX = {x: 28, y: 152, width: 204, height: 84, maxSize: 40, minSize: 8, leading: 1.16};
const GLYPH_CENTER = {x: 128, y: 97};

type Glyph = (context: CanvasRenderingContext2D, color: string) => void;
interface Category {
    label: string;
    color: string;
    glyph: Glyph;
}

const path = (context: CanvasRenderingContext2D, points: readonly (readonly [number, number])[], close = false) => {
    context.beginPath();
    points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
    if (close) context.closePath();
};

/** Rundown：三层叠放。 */
const layers: Glyph = (context, color) => {
    path(
        context,
        [
            [0, -30],
            [30, -16],
            [0, -2],
            [-30, -16]
        ],
        true
    );
    context.fillStyle = color;
    context.fill();
    for (const y of [4, 18]) {
        path(context, [
            [-30, y - 12],
            [0, y + 2],
            [30, y - 12]
        ]);
        context.stroke();
    }
};
/** 关卡：带区域隔墙和目标点的平面图。 */
const floorPlan: Glyph = (context, color) => {
    context.strokeRect(-28, -28, 56, 56);
    path(context, [
        [-4, -28],
        [-4, -12]
    ]);
    context.stroke();
    path(context, [
        [-4, 2],
        [-4, 28]
    ]);
    context.stroke();
    path(context, [
        [-4, -4],
        [28, -4]
    ]);
    context.stroke();
    path(context, [
        [-28, 10],
        [-16, 10]
    ]);
    context.stroke();
    context.fillStyle = color;
    context.fillRect(8, 8, 12, 12);
};
/** 房间：门框、地面和半开的门扇。 */
const doorway: Glyph = (context, color) => {
    path(context, [
        [-20, 28],
        [-20, -28],
        [20, -28],
        [20, 28]
    ]);
    context.stroke();
    path(context, [
        [-28, 28],
        [28, 28]
    ]);
    context.stroke();
    path(
        context,
        [
            [-20, -28],
            [4, -20],
            [4, 22],
            [-20, 28]
        ],
        true
    );
    context.fillStyle = color;
    context.fill();
    context.save();
    context.shadowColor = 'transparent';
    context.fillStyle = CUT;
    context.fillRect(-6, -1, 5, 5);
    context.restore();
};
/** 敌人：几何骷髅，眼窝和牙缝用底色挖空。 */
const skull: Glyph = (context, color) => {
    context.fillStyle = color;
    context.beginPath();
    context.arc(0, -6, 25, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.roundRect(-14, 8, 28, 20, 4);
    context.fill();
    context.save();
    context.shadowColor = 'transparent';
    context.fillStyle = CUT;
    for (const x of [-10, 10]) {
        context.beginPath();
        context.arc(x, -4, 7.5, 0, Math.PI * 2);
        context.fill();
    }
    path(
        context,
        [
            [0, 6],
            [-4, 13],
            [4, 13]
        ],
        true
    );
    context.fill();
    for (const x of [-5, 5]) context.fillRect(x - 1.5, 19, 3, 10);
    context.restore();
};
/** 武器：准星。 */
const crosshair: Glyph = (context, color) => {
    context.beginPath();
    context.arc(0, 0, 21, 0, Math.PI * 2);
    context.stroke();
    for (const [x, y] of [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0]
    ] as const) {
        path(context, [
            [x * 10, y * 10],
            [x * 32, y * 32]
        ]);
        context.stroke();
    }
    context.fillStyle = color;
    context.beginPath();
    context.arc(0, 0, 3.5, 0, Math.PI * 2);
    context.fill();
};
/** 行为：分支图，两个节点从主干分出。 */
const branch: Glyph = (context, color) => {
    path(context, [
        [-20, -22],
        [-20, 22]
    ]);
    context.stroke();
    path(context, [
        [-20, -2],
        [20, -2]
    ]);
    context.stroke();
    context.fillStyle = color;
    for (const [x, y] of [
        [-20, -24],
        [-20, 24],
        [22, -2]
    ] as const)
        context.fillRect(x - 7, y - 7, 14, 14);
};
/** 复合模块：三块拼在一起，第四块待装入。 */
const blocks: Glyph = (context, color) => {
    context.fillStyle = color;
    for (const [x, y] of [
        [-28, -2],
        [0, -2],
        [-28, -30]
    ] as const)
        context.fillRect(x + 2, y + 2, 24, 24);
    context.save();
    context.lineWidth = 4;
    context.strokeRect(6, -32, 24, 24);
    context.restore();
};

const map = {color: '#62B3F5'},
    room = {color: '#45C7A9'},
    enemy = {color: '#F47A8E'},
    weapon = {color: '#F59A5E'},
    behavior = {color: '#AE93F7'};
const categories: Record<ProjectKind, Category> = {
    rundown: {...map, label: 'RUNDOWN', glyph: layers},
    map: {...map, label: 'LEVEL', glyph: floorPlan},
    room: {...room, label: 'ROOM', glyph: doorway},
    enemy: {...enemy, label: 'ENEMY', glyph: skull},
    weapon: {...weapon, label: 'WEAPON', glyph: crosshair},
    model: {...weapon, label: 'MODEL', glyph: blocks},
    behavior: {...behavior, label: 'BEHAVIOR', glyph: branch},
    'behavior-module': {...behavior, label: 'MODULE', glyph: blocks}
};

const alpha = (hex: string, value: number) =>
    hex +
    Math.round(value * 255)
        .toString(16)
        .padStart(2, '0');

// ---- 标题排版：不丢字，按词（拉丁）或按字（中日韩）换行，然后把各行收窄到同一行数下最均匀的宽度，避免孤字。 ----

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}　-〿＀-￯]/u;
/** 不该出现在行首的标点：跟在前一个单元后面。 */
const TRAILING = /^[，。、：；！？）》」』〕】,.;:!?)\]}%]$/u;

function titleUnits(title: string): string[] {
    const units: string[] = [];
    for (const character of Array.from(title)) {
        const last = units.at(-1);
        if (character === ' ') units.push(' ');
        else if (last !== undefined && last !== ' ' && TRAILING.test(character)) units[units.length - 1] = last + character;
        else if (WIDE.test(character) || last === undefined || last === ' ' || WIDE.test(Array.from(last).at(-1)!)) units.push(character);
        else units[units.length - 1] = last + character;
    }
    return units;
}

function wrapUnits(units: readonly string[], fits: (text: string) => boolean): string[] {
    const lines: string[] = [];
    let line = '';
    const place = (piece: string) => {
        if (fits((line + piece).trim())) {
            line += piece;
            return;
        }
        if (line.trim()) {
            lines.push(line.trim());
            line = '';
        }
        if (piece === ' ') return;
        if (fits(piece)) {
            line = piece;
            return;
        }
        for (const character of Array.from(piece)) {
            if (line && !fits(line + character)) {
                lines.push(line);
                line = '';
            }
            line += character;
        }
    };
    units.forEach(place);
    if (line.trim()) lines.push(line.trim());
    return lines;
}

/** 标题全部字符都保留；返回放得下的最大字号和各行。 */
function logoTitleLayout(title: string, measure: (text: string, size: number) => number): {size: number; lines: string[]} {
    const units = titleUnits(title.trim().replace(/\s+/gu, ' '));
    if (!units.length) return {size: TITLE_BOX.maxSize, lines: []};
    for (let size = TITLE_BOX.maxSize; size >= TITLE_BOX.minSize; size--) {
        const wrap = (width: number) => wrapUnits(units, text => measure(text, size) <= width);
        const lines = wrap(TITLE_BOX.width);
        if (lines.length * Math.round(size * TITLE_BOX.leading) > TITLE_BOX.height) continue;
        if (lines.length === 1) return {size, lines};
        // Greedy wrapping never needs more lines at a wider limit, so the narrowest width that keeps the count balances them.
        let low = Math.ceil(measure(units.join(''), size) / lines.length) - 1,
            high = TITLE_BOX.width;
        while (high - low > 1) {
            const middle = (low + high) >> 1;
            if (wrap(middle).length <= lines.length) high = middle;
            else low = middle;
        }
        return {size, lines: wrap(high)};
    }
    throw Error('Logo title is too long');
}

// ---- 绘制 ----

function background(context: CanvasRenderingContext2D, color: string) {
    const base = context.createLinearGradient(0, 0, 0, SIZE);
    base.addColorStop(0, '#141C21');
    base.addColorStop(1, '#090C0F');
    context.fillStyle = base;
    context.fillRect(0, 0, SIZE, SIZE);
    const glow = context.createRadialGradient(GLYPH_CENTER.x, GLYPH_CENTER.y, 8, GLYPH_CENTER.x, GLYPH_CENTER.y, 150);
    glow.addColorStop(0, alpha(color, 0.22));
    glow.addColorStop(1, alpha(color, 0));
    context.fillStyle = glow;
    context.fillRect(0, 0, SIZE, SIZE);
    for (let step = 16; step < SIZE; step += 16) {
        context.fillStyle = step % 64 ? 'rgba(170,200,210,0.045)' : 'rgba(170,200,210,0.09)';
        context.fillRect(step, 0, 1, SIZE);
        context.fillRect(0, step, SIZE, 1);
    }
    context.fillStyle = 'rgba(0,0,0,0.2)';
    for (let y = 1; y < SIZE; y += 3) context.fillRect(0, y, SIZE, 1);
}

function frame(context: CanvasRenderingContext2D) {
    context.strokeStyle = alpha(ACCENT, 0.32);
    context.lineWidth = 1;
    context.strokeRect(6.5, 6.5, SIZE - 13, SIZE - 13);
    context.fillStyle = ACCENT;
    const arm = 26,
        thick = 4,
        inset = 4;
    for (const [x, y] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1]
    ] as const) {
        const left = x ? SIZE - inset - arm : inset,
            top = y ? SIZE - inset - thick : inset;
        context.fillRect(left, top, arm, thick);
        context.fillRect(x ? SIZE - inset - thick : inset, y ? SIZE - inset - arm : inset, thick, arm);
    }
}

function header(context: CanvasRenderingContext2D, category: Category) {
    // Hazard chip.
    context.save();
    context.beginPath();
    context.rect(18, 20, 28, 22);
    context.clip();
    context.fillStyle = '#14110A';
    context.fillRect(18, 20, 28, 22);
    context.fillStyle = ACCENT;
    for (let x = 4; x < 70; x += 11) {
        path(
            context,
            [
                [x, 20],
                [x + 6, 20],
                [x - 16, 42],
                [x - 22, 42]
            ],
            true
        );
        context.fill();
    }
    context.restore();
    context.textBaseline = 'middle';
    context.textAlign = 'left';
    context.fillStyle = ACCENT;
    context.font = `700 25px ${LABEL_FONT}`;
    context.fillText('FORGE', 54, 32);
    context.textAlign = 'right';
    context.fillStyle = category.color;
    context.font = `700 16px ${LABEL_FONT}`;
    context.fillText(category.label, 236, 33, 96);
    context.fillStyle = alpha(ACCENT, 0.45);
    context.fillRect(18, 50, 220, 1);
    for (let x = 18; x <= 238; x += 20) context.fillRect(x, 50, 1, 4);
}

function emblem(context: CanvasRenderingContext2D, category: Category) {
    const {x, y} = GLYPH_CENTER;
    context.save();
    context.translate(x, y);
    path(
        context,
        Array.from({length: 6}, (_, index) => [Math.cos((index * Math.PI) / 3) * 46, Math.sin((index * Math.PI) / 3) * 46] as const),
        true
    );
    context.fillStyle = alpha(category.color, 0.1);
    context.fill();
    context.strokeStyle = alpha(category.color, 0.6);
    context.lineWidth = 2;
    context.stroke();
    for (const side of [-1, 1]) {
        context.fillStyle = alpha(category.color, 0.5);
        context.fillRect(side < 0 ? -108 : 54, -1, 54, 2);
        context.fillStyle = category.color;
        context.fillRect(side < 0 ? -110 : 104, -4, 6, 8);
    }
    context.strokeStyle = category.color;
    context.lineWidth = 6;
    context.lineCap = 'butt';
    context.lineJoin = 'miter';
    context.shadowColor = alpha(category.color, 0.7);
    context.shadowBlur = 12;
    category.glyph(context, category.color);
    context.restore();
}

function titlePanel(context: CanvasRenderingContext2D, category: Category, title: string) {
    context.fillStyle = 'rgba(5,8,10,0.72)';
    context.fillRect(16, 146, 224, 96);
    context.fillStyle = category.color;
    context.fillRect(16, 146, 4, 96);
    context.fillStyle = alpha(category.color, 0.5);
    context.fillRect(20, 146, 220, 1);
    const font = (size: number) => `700 ${size}px ${TITLE_FONT}`;
    const {size, lines} = logoTitleLayout(title, (value, fontSize) => {
        context.font = font(fontSize);
        return context.measureText(value).width;
    });
    const height = Math.round(size * TITLE_BOX.leading),
        center = TITLE_BOX.y + TITLE_BOX.height / 2;
    context.fillStyle = INK;
    context.font = font(size);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    lines.forEach((line, index) => context.fillText(line, TITLE_BOX.x + TITLE_BOX.width / 2, center + (index - (lines.length - 1) / 2) * height));
}

/** 画一个导出包的默认图标：作品种类决定颜色和符号，标题一字不丢。 */
export function drawPackageIcon(canvas: HTMLCanvasElement, title: string, kind: ProjectKind) {
    canvas.width = canvas.height = SIZE;
    const context = canvas.getContext('2d');
    if (!context) throw Error('Canvas is unavailable');
    const category = categories[kind];
    background(context, category.color);
    frame(context);
    header(context, category);
    emblem(context, category);
    titlePanel(context, category, title);
}
