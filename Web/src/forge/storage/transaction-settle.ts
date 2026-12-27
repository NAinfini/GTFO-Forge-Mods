/**
 * 本站丢弃 promise 拒绝的唯一出口：`settled`、`serialQueue`、`evictOnFailure`。其他位置应让拒绝抛出。
 * 丢弃只在这几种情形成立：同一次失败已经由别处报给了调用方或写进了保存状态（事务回滚时 `done` 的第二份报告、
 * 自动保存的失败由保存指示器呈现、缓存条目的失败随它本身交给等待它的调用方），这里只等它落定。
 */
export function settled(done: PromiseLike<unknown> | null | undefined): Promise<void> {
    return Promise.resolve(done).then(
        () => undefined,
        () => undefined
    );
}

/** 一个一次跑一件的队列：每件等上一件落定后开始，上一件失败不挡下一件；每件的结果和失败只交给 `run` 自己的调用方。 */
export function serialQueue(): <T>(job: () => T | PromiseLike<T>) => Promise<T> {
    let tail: Promise<unknown> = Promise.resolve();
    return job => {
        const run = settled(tail).then(job);
        tail = run;
        return run;
    };
}

/** 缓存里的一个 promise 失败时把它清掉（`evict`），下次重新读取；失败本身随原 promise 交给等待它的调用方。
 *  返回的 promise 不会拒绝：失败时以 undefined 落定。 */
export function evictOnFailure<T>(promise: Promise<T>, evict: () => void): Promise<T | void> {
    return promise.catch(() => {
        evict();
    });
}

/** 回滚一个事务。事务已经完成或已中止时浏览器会抛 InvalidStateError，此时没有需要回滚的东西。 */
export function abortTransaction(transaction: {abort(): void}): void {
    try {
        transaction.abort();
    } catch (error) {
        if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error;
    }
}
