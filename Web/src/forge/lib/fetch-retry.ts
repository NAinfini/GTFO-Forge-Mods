// 静态资源读取：一页同时在途的请求最多 16 个，其余排队。线上 nginx 给 /assets、/data 每个 IP 的突发上限是 200、并发连接 48，
// 休息室一次要上千张精灵页，不排队就会被 429 拒掉一大片。限流（429）和网关暂时不可用（502–504）只是一时的：
// 照 Retry-After（最多 4 秒）或递增间隔再试两次；其他状态码和最后一次仍失败的响应照常交给调用方。
import {sleep} from './await-data.ts';
const transientStatus = new Set([429, 502, 503, 504]);
const RETRIES = 2,
    MAX_WAIT = 4000,
    MAX_IN_FLIGHT = 24;
let inFlight = 0;
const waiting: (() => void)[] = [];

async function limited(url: string, init?: RequestInit): Promise<Response> {
    if (inFlight >= MAX_IN_FLIGHT) await new Promise<void>(resolve => waiting.push(resolve));
    else inFlight++;
    try {
        return await fetch(url, init);
    } finally {
        const next = waiting.shift();
        if (next) next();
        else inFlight--;
    }
}

export async function fetchWithRetry(url: string, init?: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
        const response = await limited(url, init);
        if (response.ok || !transientStatus.has(response.status) || attempt >= RETRIES) return response;
        const seconds = Number(response.headers.get('Retry-After'));
        // The discarded error body releases its connection now instead of when it is collected.
        void response.body?.cancel().catch(() => undefined);
        await sleep(seconds > 0 ? Math.min(MAX_WAIT, seconds * 1000) : 500 * (attempt + 1));
    }
}
