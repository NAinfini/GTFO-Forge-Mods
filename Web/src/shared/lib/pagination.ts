/** 数字翻页器的页码序列：首页、末页和当前页两侧保持可点，跳过的区段用一个 gap 表示。
 *  各目录共用同一份页码规则，与界面框架无关。 */
export function pageNumbers(page: number, pages: number): (number | 'gap')[] {
    if (pages <= 7) return Array.from({length: pages}, (_, index) => index);
    const entries: (number | 'gap')[] = [];
    const push = (entry: number | 'gap') => {
        if (entries.at(-1) !== entry) entries.push(entry);
    };
    for (let index = 0; index < pages; index++) push(index === 0 || index === pages - 1 || Math.abs(index - page) <= 1 ? index : 'gap');
    return entries;
}
