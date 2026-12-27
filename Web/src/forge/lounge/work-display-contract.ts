import {sha256Bytes} from '../lib/hash.ts';
import type {LoungeEquipmentSlot, LoungeEquipmentSelection} from '../api-contract.ts';
import type {WorkshopState} from '../equipment/workshop-data.ts';
import type {EnemyDraft} from '../enemy/enemy-editor-model.ts';
import type {PublishedProjectSource} from '../published-project-identity.ts';
import type {ResourceReference} from '../resource-contracts.ts';
import {readPublicationVersion} from '../publication-metadata.ts';
import {canonicalResourceJson} from '../json.ts';

/** A checked public snapshot, never a local project id or a model URL. Weapon references pin
 * payload bytes; enemy references keep the author document's own id/revision. Neither follows latest. */
export interface LoungeWorkIdentity {
    kind: 'weapon' | 'enemy';
    publication: PublishedProjectSource;
    reference: ResourceReference;
}
export function loungeWorkIdentity(metadata: unknown): LoungeWorkIdentity {
    const version = readPublicationVersion(metadata);
    if ((version.kind !== 'weapon' && version.kind !== 'enemy') || !version.reference) throw Error('LOUNGE_DISPLAY_IDENTITY_INVALID');
    return {kind: version.kind, publication: {id: version.id, sha256: version.checks.sha256}, reference: structuredClone(version.reference)};
}

/** Preserve the existing authoring semantics, including native colours and added/transformed parts.
 * B05 resolves and validates these fields against the same catalogues as the editors. */
type LoungeEquipmentAppearance = Pick<
    WorkshopState,
    | 'equipmentType'
    | 'templateId'
    | 'parts'
    | 'stats'
    | 'partTransforms'
    | 'extraParts'
    | 'modelAttachments'
    | 'nativeTables'
    | 'borrow'
    | 'toolFields'
    | 'meleeAnimationSet'
>;
type LoungeEnemyAppearance = Pick<
    EnemyDraft,
    'prototypeId' | 'sourceVariant' | 'appearance' | 'values' | 'nativeLimbOverrides' | 'partOverrides' | 'forgeFields'
>;
export interface LoungeEquipmentDisplay {
    kind: 'weapon';
    identity: LoungeWorkIdentity & {kind: 'weapon'};
    slot: LoungeEquipmentSlot;
    selection: Extract<LoungeEquipmentSelection, {source: 'published'}>;
    appearance: LoungeEquipmentAppearance;
}
export interface LoungeEnemyDisplay {
    kind: 'enemy';
    identity: LoungeWorkIdentity & {kind: 'enemy'};
    appearance: LoungeEnemyAppearance;
}
export type LoungeWorkDisplay = LoungeEquipmentDisplay | LoungeEnemyDisplay;

/** B06 renders close/overview world sprites and, for equipment, held sprites and nameplate icons.
 * B07/B08 resolve assetKey through the published manifest, never through participant-supplied URLs. */
export interface LoungeRenderRequest {
    display: LoungeWorkDisplay;
    contentHash: string;
    assetKey: string;
}
/** Input is B05's validated visual projection. This checks identity consistency and hashes it;
 * it does not replace document/catalogue validation or the community permission/status check. */
export async function loungeRenderRequest(display: LoungeWorkDisplay): Promise<LoungeRenderRequest> {
    // Identity is checked with the published boundary, not a second identity grammar.
    const identity = display.identity;
    loungeWorkIdentity({
        id: identity.publication.id,
        kind: identity.kind,
        title: '',
        author: '',
        created: 0,
        checks: {sha256: identity.publication.sha256, bytes: 0},
        reference: identity.reference
    });
    if (
        display.kind !== identity.kind ||
        (display.kind === 'weapon' &&
            (display.selection.source !== 'published' ||
                display.selection.publicationId !== identity.publication.id ||
                display.selection.baseGearId !== display.appearance.templateId))
    )
        throw Error('LOUNGE_DISPLAY_IDENTITY_INVALID');
    const copy = structuredClone(display),
        canonical = canonicalResourceJson(copy);
    const digest = await sha256Bytes(new TextEncoder().encode(canonical));
    const contentHash = digest;
    return {display: copy, contentHash, assetKey: 'lounge-work-' + contentHash};
}
