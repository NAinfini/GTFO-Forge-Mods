import {endpoints} from '../forge/api-contract.ts';

/** Anonymous page-error count (the privacy page says so): the server learns the page and whether it was an error or a rejected promise,
 *  never the message, the stack or who saw it. At most five reports per page load, so a loop cannot flood the counter. */
export function installErrorCount() {
    let sent = 0;
    const report = (category: 'error' | 'rejection') => {
        if (sent++ >= 5) return;
        fetch(endpoints.clientError + '?' + new URLSearchParams({page: location.pathname, category}), {method: 'POST', keepalive: true}).catch(
            () => {} /* 计数只是统计，发不出去就算了，不能再触发一次计数 */
        );
    };
    window.addEventListener('error', () => report('error'));
    window.addEventListener('unhandledrejection', () => report('rejection'));
}
