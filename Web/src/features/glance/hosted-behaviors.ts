/**
 * 宿主上的行为（FORGE-FRAMEWORK §4.1 行为挂载规则、§4.5 W3）：挂在对象上的行为存在宿主作品自己的行为库里，在宿主页的
 * 行为覆盖层里直接编辑。这里只剩宿主请求的判定。
 */
import {graphHostRefusal} from '../../forge/graph-document.ts';
import type {LogicHostRequest} from '../../forge/graph-host-lock.ts';

/** 宿主请求：只有 `graphHostRefusal` 放行的才算（id 必须是游戏里的正整数 id，名字非空），否则没有宿主入口。 */
export function hostRequest(host: LogicHostRequest): LogicHostRequest | null {
    return graphHostRefusal(host) === null ? host : null;
}
