/** Direct landing observations of one exact native door. Missing evidence is never a state. */
import {z} from 'zod';

const text = z.string().min(1),
    sha = z.string().regex(/^[a-f0-9]{64}$/);
const zoneId = z.string().regex(/^zone\/(?:\d+\/[0-2]\/\d+|22\/[0-2]\/\d+\/arena\/\d+)\/zone$/);
const observation = <T extends z.ZodType>(value: T) =>
    z.discriminatedUnion('status', [
        z.strictObject({status: z.literal('observed'), value, source: text, missingReason: z.null()}),
        z.strictObject({status: z.literal('unknown'), value: z.null(), source: text, missingReason: text})
    ]);
// The native opening/mode selectors have not been verified; a pose vector or status cannot stand in for them.
const unsupportedObservation = z.strictObject({status: z.literal('unknown'), value: z.null(), source: text, missingReason: text});
const referenceEvidence = {itemNativePath: text.nullable(), itemReferenceMissingReason: text.nullable()};
/** GateKeyItem metadata is preserved independently from the referenced pickup metadata. */
const requiredKey = z
    .strictObject({name: z.string().nullable(), typeId: z.int().min(0).max(0xffffffff).nullable(), zoneId: zoneId.nullable(), ...referenceEvidence})
    .superRefine((value, ctx) => {
        if ((value.itemNativePath === null) !== (value.itemReferenceMissingReason !== null))
            ctx.addIssue({code: 'custom', path: ['itemNativePath'], message: '钥匙的直接实例引用与缺失原因不一致'});
    });
const power = z.strictObject({nativePath: text, terrainObjectId: text.nullable(), objectReferenceMissingReason: text.nullable()}).superRefine((value, ctx) => {
    if ((value.terrainObjectId === null) !== (value.objectReferenceMissingReason !== null))
        ctx.addIssue({code: 'custom', path: ['terrainObjectId'], message: '电源的直接实例引用与缺失原因不一致'});
});
const fields = {
    status: observation(text),
    lockKinds: observation(z.array(text)),
    weakLocks: observation(
        z.array(
            z.strictObject({type: text, status: text.nullable(), statusMissingReason: text.nullable()}).superRefine((value, ctx) => {
                if ((value.status === null) !== (value.statusMissingReason !== null))
                    ctx.addIssue({code: 'custom', path: ['status'], message: '门锁的状态与缺失原因不一致'});
            })
        )
    ),
    requiredKey: observation(requiredKey.nullable()),
    powerRequirement: observation(power.nullable()),
    alarm: observation(z.boolean()),
    openingDirection: unsupportedObservation,
    graphicsDisplayMode: unsupportedObservation,
    graphicsCurrentStatus: observation(text)
};
const publicKey = requiredKey.safeExtend({itemId: text.nullable()}).superRefine((value, ctx) => {
    if ((value.itemId === null) !== (value.itemNativePath === null))
        ctx.addIssue({code: 'custom', path: ['itemId'], message: '钥匙必须保留同代物品的精确引用'});
});
export const guideDoorSnapshot = z
    .strictObject({
        gameRevision: z.int().positive(),
        gameBuild: text,
        generationId: text,
        sourceSha256: sha.nullable(),
        seed: z.int().nonnegative(),
        capturedAtUtc: z.string().datetime({offset: true}),
        terrainDoorId: text,
        nativePath: text.nullable(),
        identity: z.discriminatedUnion('status', [
            z.strictObject({status: z.literal('observed'), reason: z.null()}),
            z.strictObject({status: z.literal('unknown'), reason: text})
        ]),
        ...fields,
        requiredKey: observation(publicKey.nullable())
    })
    .superRefine((value, ctx) => {
        if (value.identity.status === 'observed') {
            if (value.nativePath === null || value.sourceSha256 === null)
                ctx.addIssue({code: 'custom', path: ['identity'], message: '门的直接引用必须有原生路径与已核对的来源哈希'});
        } else if (value.nativePath !== null || Object.keys(fields).some(key => value[key as keyof typeof fields].status === 'observed'))
            ctx.addIssue({code: 'custom', path: ['identity'], message: '无法唯一关联的门不能填写推测的本代状态'});
    });
