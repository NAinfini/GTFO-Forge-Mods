// 页面命令的列表读取共用：翻页，以及按词查找。

export interface Page {
    offset?: number;
    limit?: number;
}
export const page = <T>(rows: readonly T[], {offset = 0, limit = 40}: Page) => ({total: rows.length, offset, items: rows.slice(offset, offset + limit)});
/** Every word of the query must be in one of the texts; an empty query matches all. */
export const matcher = (query: unknown) => {
    const words = typeof query === 'string' ? query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean) : [];
    return (...texts: string[]) => words.every(word => texts.some(text => text.toLocaleLowerCase().includes(word)));
};
