/** 时间单位（FORGE-FRAMEWORK §3.2 I-PLAN「时间单位」）：运行时一律用 tick，编辑器把作者看到的秒换算成 tick。
 *  一个 tick 是主机的一次 `FixedUpdate`（GTFO 为 30Hz）。tick 率只有 `catalog/forge-release/tick-rate.json`
 *  这一个来源：网站从这里读，运行时把同一份文件嵌进 ForgeEngine.Framework，并在每局开始把读到的
 *  `1/Time.fixedDeltaTime` 与它对照，不一致就写 `runtime.tick-rate-mismatch` 错误。
 *
 *  文档与导出计划里的 tick 数是唯一的存储拼写；秒只是作者界面上的读法与写法。声明单位是
 *  `tick` 的输入字面量与参数按秒填写，卡片摘要按秒显示，导出的计划仍带 tick。 */
import tickRate from '../../../catalog/forge-release/tick-rate.json' with {type: 'json'};

export const editorTickRate: number = tickRate.ticksPerSecond;
/** 一个字段声明的时间单位是不是 tick；是就按秒显示和填写。 */
export const isTickUnit = (unit: string | undefined): boolean => unit === 'tick';
/** 作者填的秒 → 文档与计划里的整 tick 数（取整到最近的一个 tick，存下的值按秒显示回去）。不夹值：低于字段下限或为负的
 *  结果原样返回，由 `tickBelowMinimum` 与文档校验拒绝并说出界限；没有下限的字段收负数（例如限时轮次往回挪的秒数）。 */
export const ticksFromSeconds = (seconds: number): number => Math.round(seconds * editorTickRate);
/** 文档里的 tick 数 → 作者读的秒。 */
export const secondsFromTicks = (ticks: number): number => ticks / editorTickRate;
/** 秒在文案里的写法：最多三位小数，不写多余的零（0.6、0.02、2）。 */
export const secondsText = (ticks: number): string => String(Number(secondsFromTicks(ticks).toFixed(3)));
/** 一个 tick 数低于字段声明的下限时的拒绝理由，否则 null。下限是端口或参数的 `minimum`（单位 tick），出处是这张卡在
 *  `primitives.json` 里的契约，运行时按同一份契约读计划。 */
export const tickBelowMinimum = (ticks: number, minimum: number | undefined): string | null =>
    minimum !== undefined && ticks < minimum
        ? `${secondsText(ticks)} s (${ticks} ticks at ${editorTickRate} per second) is below this field's minimum of ${secondsText(minimum)} s (${minimum} ticks)`
        : null;
