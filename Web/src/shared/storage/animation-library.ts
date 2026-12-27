import type {RecordLibrary} from './local-records.ts';
import {newestFirst} from './work-kinds.ts';
import {readCustomAnimation, type CustomAnimation} from '../../forge/custom-animation.ts';
import {workStorage} from '../host-ports.ts';

// 作者的本机动作库：和本机音频库一样，转换好的动作每段一行，只留在这台机器上，作品按引用选用。

async function withAnimations<R>(run: (records: RecordLibrary) => Promise<R>): Promise<R> {
    const records = await workStorage().records('animation');
    try {
        return await run(records);
    } finally {
        records.close();
    }
}

/** 动作库里读得出来的每一段，最新的在前。 */
export function listAnimationLibrary(): Promise<CustomAnimation[]> {
    return withAnimations(async records =>
        (await records.list()).sort(newestFirst).flatMap(row => {
            try {
                return [readCustomAnimation(row.data)];
            } catch {
                return [];
            }
        })
    );
}
/** One motion by id, read as a single row; a missing or unreadable row is undefined. */
export function getAnimation(id: string): Promise<CustomAnimation | undefined> {
    return withAnimations(async records => {
        const row = await records.get(id);
        try {
            return row && readCustomAnimation(row.data);
        } catch {
            return undefined;
        }
    });
}
export function saveToAnimationLibrary(animation: CustomAnimation): Promise<void> {
    const checked = readCustomAnimation(animation);
    return withAnimations(records => records.put({id: checked.reference.id, data: checked, updatedAt: Date.now()}));
}
export function removeFromAnimationLibrary(id: string): Promise<void> {
    return withAnimations(records => records.remove(id));
}
