// 房间工坊拒绝一次修改的原因：`code` 是登记过的诊断码，`message` 是给助手和控制台看的英文句子，
// `subject` 是出问题的那一项（零件或门洞编号），页面按码取中英文词条并带上它。
export class RoomEditRefusal extends Error {
    constructor(
        readonly code: string,
        message: string,
        readonly subject?: string,
        readonly values?: Record<string, number | string>
    ) {
        super(message);
        this.name = 'RoomEditRefusal';
    }
}
