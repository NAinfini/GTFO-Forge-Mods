/** 作品与关卡是不可变对象，等异步结果回来的操作拿“还是不是那一版”决定要不要继续。但换上房间档案、展开房间零件也会换对象，
 *  作者什么都没改：换出来的对象在这里记成原来那一版，判断一律用 `sameEdition`，不直接比对象。 */
const origins = new WeakMap<object, object>();
const originOf = (value: object): object => origins.get(value) ?? value;

/** `next` 与 `previous` 内容相同，只是换了对象。 */
export function keepEdition<T extends object>(previous: T, next: T): T {
    if (next !== previous) origins.set(next, originOf(previous));
    return next;
}
/** 两份作品（或两份关卡）是同一版：同一个对象，或其间只换过对象、没有编辑。 */
export function sameEdition(a: object | null | undefined, b: object | null | undefined): boolean {
    return a === b || (!!a && !!b && originOf(a) === originOf(b));
}
