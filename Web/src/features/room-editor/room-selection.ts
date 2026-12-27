import {t} from '../../shared/i18n/i18n.ts';
import type {BlankRoomPiece} from '../../forge/room/blank-room-design.ts';
import {blankRoomPieceKind} from '../../forge/room/blank-room-parts.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import {blankRoomKindLabel, blankRoomOpeningSceneId} from './blank-room-scene.ts';

// 多选：树和画布共用一份选中（编辑器外壳里的 `selection`，最后一个是主选中）。这里把选中的 id 按种类分开，并回答每个动作
// 「对这一批能不能做、不能的话为什么」；灰着的菜单项把原因放在提示里。

export interface SelectionFacts {
    /** Every selected id the document still has, in selection order. */
    ids: readonly string[];
    /** Pieces of a blank room. */
    pieces: readonly BlankRoomPiece[];
    /** Exits and interior doors of a blank room. */
    openings: readonly string[];
    decorations: readonly string[];
    connectors: readonly string[];
}

export function selectionFacts(document: RoomDocument, ids: readonly string[]): SelectionFacts {
    const build = document.build;
    const connectors = new Set(document.connectors.map(connector => connector.id)),
        decorations = new Set((document.modelAttachments ?? []).map(row => row.id));
    const pieces = new Map((build?.parts ?? []).map(piece => [piece.id, piece]));
    const openings = new Set(build ? [...build.exits, ...(build.interiorDoors ?? [])].map(row => row.id) : []);
    const facts = {
        ids: [] as string[],
        pieces: [] as BlankRoomPiece[],
        openings: [] as string[],
        decorations: [] as string[],
        connectors: [] as string[]
    };
    for (const id of new Set(ids)) {
        if (pieces.has(id)) facts.pieces.push(pieces.get(id)!);
        else if (openings.has(id)) facts.openings.push(id);
        else if (connectors.has(id)) facts.connectors.push(id);
        else if (decorations.has(id)) facts.decorations.push(id);
        else continue;
        facts.ids.push(id);
    }
    return facts;
}

/** The scene part ids a selection stands for (decorations are drawn as scene parts of their own). */
export function selectionSceneIds(facts: SelectionFacts, decorationScenePart: (id: string) => string): string[] {
    return [
        ...new Set([...facts.pieces.map(piece => piece.id), ...facts.openings.map(blankRoomOpeningSceneId), ...facts.decorations.map(decorationScenePart)])
    ];
}

/** `reason` is the few characters a greyed menu row shows at its right end; `detail` the sentence in its tooltip. */
export type Verdict = {ok: true} | {ok: false; reason: string; detail: string};
export const yes: Verdict = {ok: true};
export const no = (key: string): Verdict => ({
    ok: false,
    reason: t('roomEditorPage.selection.reason.' + key),
    detail: t('roomEditorPage.selection.detail.' + key)
});
const onlyPieces = (facts: SelectionFacts) => facts.pieces.length > 0 && facts.pieces.length === facts.ids.length;

/** 换成…, 对齐到格, 全选同种, 全选同类: blank-room pieces only. */
export function pieceVerdict(facts: SelectionFacts): Verdict {
    if (!facts.ids.length) return no('nothing');
    return onlyPieces(facts) ? yes : no('piecesOnly');
}
export function groupPiecesVerdict(facts: SelectionFacts): Verdict {
    const base = pieceVerdict(facts);
    if (!base.ok) return base;
    return facts.pieces.length > 1 ? yes : no('groupTwo');
}
export function ungroupPiecesVerdict(facts: SelectionFacts): Verdict {
    const base = pieceVerdict(facts);
    if (!base.ok) return base;
    return facts.pieces.some(piece => piece.group) ? yes : no('ungroupNone');
}
export function copyVerdict(facts: SelectionFacts): Verdict {
    if (!facts.ids.length) return no('nothing');
    if (facts.connectors.length) return no('copyConnector');
    return yes;
}
export function deleteVerdict(facts: SelectionFacts, locked: ReadonlySet<string>): Verdict {
    if (!facts.ids.length) return no('nothing');
    if (facts.connectors.length) return no('deleteConnector');
    if (facts.pieces.some(piece => locked.has(piece.id))) return no('locked');
    return yes;
}
export function visibilityVerdict(facts: SelectionFacts): Verdict {
    if (!facts.ids.length) return no('nothing');
    return facts.connectors.length || facts.decorations.length ? no('hideOther') : yes;
}
export function lockVerdict(facts: SelectionFacts): Verdict {
    if (!facts.ids.length) return no('nothing');
    return facts.pieces.length === facts.ids.length ? yes : no('lockParts');
}
export function isolateVerdict(facts: SelectionFacts): Verdict {
    if (!facts.ids.length) return no('nothing');
    return facts.pieces.length + facts.openings.length ? yes : no('isolateOther');
}
/** What the selection is made of, for the inspector: 地面 12, 墙 4. */
export function selectionSummary(facts: SelectionFacts): {label: string; count: number}[] {
    const rows = new Map<string, number>(),
        add = (label: string, count = 1) => rows.set(label, (rows.get(label) ?? 0) + count);
    for (const piece of facts.pieces) add(blankRoomKindLabel(blankRoomPieceKind(piece)));
    if (facts.openings.length) add(blankRoomKindLabel('opening'), facts.openings.length);
    if (facts.decorations.length) add(t('roomEditorPage.decoration'), facts.decorations.length);
    if (facts.connectors.length) add(t('roomEditorPage.connector'), facts.connectors.length);
    return [...rows].map(([label, count]) => ({label, count}));
}
