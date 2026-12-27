import {z} from 'zod';
import {publishedProjectIdPattern} from './published-project-id.ts';

/** 一件社区作品当前那份字节的身份：下载时用来核对字节，作品本身不记它。 */
export const publishedProjectSourceSchema = z.strictObject({id: z.string().regex(publishedProjectIdPattern), sha256: z.string().regex(/^[a-f0-9]{64}$/)});
export type PublishedProjectSource = z.infer<typeof publishedProjectSourceSchema>;

/** 作品里的来源只是一条署名：导入时写进文件，不回查原作品，不进内容哈希。 */
export const workOriginSchema = z.strictObject({id: z.string().regex(publishedProjectIdPattern), name: z.string().max(200), author: z.string().max(200)});
export type WorkOrigin = z.infer<typeof workOriginSchema>;
/** 从社区条目的元数据写一条署名。 */
export const workOriginOf = (entry: {id: string; title: string; author: string}): WorkOrigin => ({
    id: entry.id,
    name: entry.title.slice(0, 200),
    author: entry.author.slice(0, 200)
});
