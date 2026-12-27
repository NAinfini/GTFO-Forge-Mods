// 数值框里可以输入算式与单位：`2*1.5`、`30cm+2m`、`90°`、`-(1+2)/4`。回车求值；算不出或单位不认识时返回原因，
// 数值框把文字留在框里提示，不提交。只认四则运算、括号、一元正负和下面登记的单位，不执行任何代码。

/** 单位族：长度换算到米，角度换算到度，时间换算到秒，百分比换算到 0–1。字段声明自己的单位族，别的族的单位不认。 */
export type UnitFamily = 'length' | 'angle' | 'time' | 'percent' | 'none';

const units: Record<Exclude<UnitFamily, 'none'>, Record<string, number>> = {
    length: {m: 1, 米: 1, cm: 0.01, 厘米: 0.01, mm: 0.001, 毫米: 0.001, km: 1000},
    angle: {'°': 1, deg: 1, 度: 1, rad: 180 / Math.PI},
    time: {s: 1, 秒: 1, ms: 0.001, 毫秒: 0.001, min: 60, 分: 60, 分钟: 60},
    percent: {'%': 0.01}
};

export type ExpressionResult = {ok: true; value: number} | {ok: false; reason: 'syntax' | 'unit' | 'divide'};

/** 求一个算式的值。`family` 决定认哪些单位；单位写在数字后面（`30cm`），没写单位的数字按字段自己的单位算。 */
export function evaluateNumberExpression(text: string, family: UnitFamily = 'none'): ExpressionResult {
    // 逗号（含全角「，」）不当小数点也不当千分位：`1，000` 猜哪一种都可能错，留给作者改，不悄悄算出一个数。
    const source = text.replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
    if (!source) return {ok: false, reason: 'syntax'};
    let at = 0;
    const table = family === 'none' ? {} : units[family];
    const unitNames = Object.keys(table).sort((a, b) => b.length - a.length);
    let failure: ExpressionResult | null = null;
    const fail = (reason: 'syntax' | 'unit' | 'divide') => {
        failure ??= {ok: false, reason};
        return NaN;
    };

    function number(): number {
        const match = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(source.slice(at));
        if (!match) return fail('syntax');
        at += match[0].length;
        let value = Number(match[0]);
        const rest = source.slice(at);
        const unit = unitNames.find(name => rest.startsWith(name));
        if (unit) {
            at += unit.length;
            value *= table[unit]!;
        } else if (/^[a-z°%一-鿿]/i.test(rest)) return fail('unit');
        return value;
    }
    function factor(): number {
        const char = source[at];
        if (char === '+') {
            at++;
            return factor();
        }
        if (char === '-') {
            at++;
            return -factor();
        }
        if (char === '(') {
            at++;
            const value = sum();
            if (source[at] !== ')') return fail('syntax');
            at++;
            return value;
        }
        return number();
    }
    function product(): number {
        let value = factor();
        while (source[at] === '*' || source[at] === '/') {
            const op = source[at++];
            const right = factor();
            if (op === '/' && right === 0) return fail('divide');
            value = op === '*' ? value * right : value / right;
        }
        return value;
    }
    function sum(): number {
        let value = product();
        while (source[at] === '+' || source[at] === '-') {
            const op = source[at++];
            const right = product();
            value = op === '+' ? value + right : value - right;
        }
        return value;
    }
    const value = sum();
    if (failure) return failure;
    if (at !== source.length || !Number.isFinite(value)) return {ok: false, reason: 'syntax'};
    return {ok: true, value};
}

/** 文字里有没有算式或单位（纯数字交给浏览器自己的数字解析）。 */
export function isExpression(text: string): boolean {
    return /[*/()+°%a-z一-鿿×÷]|\d\s*-|^\s*-\s*\(/i.test(text.trim().replace(/^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i, ''));
}
