import {readPublicData} from '../../forge/public-data.ts';
import {queryOptions} from '@tanstack/react-query';
import {z} from 'zod';
import {localized} from '../i18n/i18n.ts';
import {levelGuideDataRoot, publicGuideIndex, publicLevelGuide, publicMechanics, type PublicText} from '../../forge/level-guide/guide-public.ts';
import {errorMessage} from '../../forge/json.ts';

/** 保留原始拒绝，并在控制台标出失败资源与校验位置；正常取消不报加载错误。 */
export async function readGuideResource<T>(resource: string, read: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    try {
        return await read();
    } catch (error) {
        if (!signal?.aborted)
            console.error('Level guide resource failed', {
                resource,
                error,
                validationErrors:
                    error instanceof z.ZodError
                        ? error.issues.map(issue => ({
                              schemaPath: issue.path.length ? issue.path.map(String).join('.') : '$',
                              code: issue.code,
                              message: issue.message
                          }))
                        : [{schemaPath: '$', message: errorMessage(error)}]
            });
        throw error;
    }
}

// 攻略页读的三种公开数据：目录（全部官方关卡与模块条目数）、机制条目、每关攻略。形状不对就当加载失败。
async function load<T extends z.ZodType>(path: string, schema: T, signal: AbortSignal): Promise<z.infer<T>> {
    const resource = levelGuideDataRoot + path;
    return readGuideResource(resource, async () => schema.parse(await readPublicData(resource.slice(1), signal)), signal);
}
// 攻略在页面间往返时沿用同一 canonical queryKey；无限 GC 与无限 stale 配套，离开后不重新下载不变的成品。
export const guideIndexQuery = queryOptions({
    queryKey: ['level-guide', 'index'],
    queryFn: ({signal}) => load('/index.json', publicGuideIndex, signal),
    staleTime: Infinity,
    gcTime: Infinity
});
export const guideMechanicsQuery = queryOptions({
    queryKey: ['level-guide', 'mechanics'],
    queryFn: ({signal}) => load('/mechanics.json', publicMechanics, signal),
    staleTime: Infinity,
    gcTime: Infinity
});
export const guideLevelQuery = (code: string) =>
    queryOptions({
        queryKey: ['level-guide', 'level', code],
        queryFn: ({signal}) => load('/levels/' + code + '.json', publicLevelGuide, signal),
        staleTime: Infinity,
        gcTime: Infinity
    });

/** 攻略图的地址。放在这里而不是攻略图的模型里：攻略目录页与聊天工具只要地址，不该把攻略图（连带 three）拉进首屏。 */
export function guideMapUrl(level: string, options: {plan?: string; focus?: string; view?: string; step?: string; branch?: string} = {}) {
    const query = new URLSearchParams({level});
    for (const [key, value] of Object.entries(options)) if (value) query.set(key, value);
    return '/level-guide-map?' + query;
}

/** 攻略文字按当前语言取。 */
export const pick = (text: PublicText) => localized(text);
