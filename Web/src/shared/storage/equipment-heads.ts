// 装备仓库的只读元数据读取：每件装备工程的 id、名字和保存时间。只读列表的地方（首页「继续工作」）
// 引这个文件，不连带装备校验 schema 与装备目录（workshop-projects.ts）。库定义只在 local-records.ts。
import {isRecord} from '../../forge/json.ts';
import {listLocalRecords} from './local-records.ts';

// 本地文档的 key 是 openDocumentStore 的设备内身份，即 JSON.stringify([null,id])；
// Rundown 的装备引用存的就是同一个字符串，所以这个编码不能改。
export const localDocumentKey = (id: string) => JSON.stringify([null, id]);

export interface EquipmentHead {
    id: string;
    name: string;
    updatedAt: number;
}

/** 有名字的装备工程。不按装备 schema 校验：读不成工程的记录由工坊自己列出原因。 */
export async function listEquipmentHeads(): Promise<EquipmentHead[]> {
    return (await listLocalRecords('weapon')).flatMap(row =>
        isRecord(row.data) && typeof row.data.name === 'string' && row.data.name.trim() ? [{id: row.id, name: row.data.name, updatedAt: row.updatedAt}] : []
    );
}
