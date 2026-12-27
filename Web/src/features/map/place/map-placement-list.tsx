import {ArrowDown, ArrowUp, Copy, Plus, Trash2} from 'lucide-react';
import {useContext, useEffect, useState, type ReactNode} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {PropertyGroup} from '../../../shared/ui/property-row.tsx';
import {nativeObject} from '../../../forge/map/map-native-values.ts';
import {nativeSingleMax} from '../../../forge/native-single.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import {MapDraftContext, NumberInput, TextField} from '../inspector/map-fields.tsx';
import {editPlacementList, placementEntries, type PlacementListEdit} from '../../../forge/map/map-placement-list-model.ts';
import './map-placement-list.css';

const tr = (key: string, params?: Record<string, unknown>) => t('mapPlacement.list.' + key, params as never);
const weights = ['Start', 'Middle', 'End'] as const;
const seeds = ['AreaSeedOffset', 'MarkerSeedOffset'] as const;
const weightError = (text: string): string | null =>
    !text.trim() || !Number.isFinite(Number(text))
        ? t('mapInspector.numberRequired')
        : Math.abs(Number(text)) > nativeSingleMax
          ? t('mapInspector.numberRange', {min: -nativeSingleMax, max: nativeSingleMax})
          : null;

/** Keep the native value's precision and let equivalent numeric spellings finish their text draft. */
function PlacementWeight({label, value, onCommit}: {label: string; value: number; onCommit: (value: number) => boolean}) {
    const [text, setText] = useState(() => String(value));
    useEffect(() => setText(String(value)), [value]);
    return (
        <TextField
            label={label}
            value={text}
            maxLength={null}
            validate={weightError}
            onCommit={next => {
                const ok = onCommit(Number(next));
                if (ok) setText(next);
                return ok;
            }}
        />
    );
}

/** All entries stay visible and editable; the native type supplies the only numeric boundaries. */
export function MapPlacementList({
    field,
    label,
    value,
    write,
    modify,
    entryId,
    entryActions
}: {
    field: string;
    label: string;
    value: JsonValue | undefined;
    write: (value: JsonValue) => boolean;
    modify?: (edit: (current: JsonValue | undefined) => JsonValue) => boolean;
    entryId?: string;
    entryActions?: (id: string) => ReactNode;
}) {
    const rows = placementEntries(value);
    const [failed, setFailed] = useState(false),
        drafts = useContext(MapDraftContext);
    const commit = (edit: PlacementListEdit) => {
        const ok = modify ? modify(current => editPlacementList(current, edit)) : write(editPlacementList(value, edit));
        setFailed(!ok);
        return ok;
    };
    const act = (edit: PlacementListEdit) => {
        if (!drafts || drafts.commitAll().ok) commit(edit);
    };
    return (
        <section className="col-span-full grid min-w-0 gap-2" aria-label={label} data-placement-list={field}>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 flex items-center gap-1 text-ui font-semibold text-fg-1">
                    {label} <span className="font-mono font-normal text-fg-3 tabular-nums">{rows.length}</span>
                    <FieldHelp text={tr('help') + ' ' + tr(field === 'PowerGeneratorPlacements' ? 'generatorGenerated' : 'generated')} />
                </h3>
                <Button type="button" size="sm" variant="secondary" data-placement-add={field} onClick={() => act({kind: 'add'})}>
                    <Plus aria-hidden="true" />
                    {tr('add')}
                </Button>
            </div>
            {failed ? (
                <p role="alert" className="m-0 text-ui-sm text-danger">
                    {tr('saveFailed')}
                </p>
            ) : null}
            {!rows.length ? <p className="m-0 text-ui-sm text-fg-2">{tr('empty')}</p> : null}
            <div className="grid min-w-0">
                {rows.map((row, index) => {
                    if (entryId && row.authorId !== entryId) return null;
                    const placement = nativeObject(row.PlacementWeights);
                    return (
                        <PropertyGroup
                            key={typeof row.authorId === 'string' ? row.authorId : index}
                            data-placement-entry={index}
                            data-placement-id={row.authorId}
                            title={tr('entry', {n: index + 1})}
                            actions={
                                <>
                                    <IconButton
                                        type="button"
                                        size="icon-xs"
                                        variant="ghost"
                                        icon={<ArrowUp />}
                                        label={tr('up', {n: index + 1})}
                                        disabled={index === 0}
                                        onClick={() => act({kind: 'move', index, to: index - 1})}
                                    />
                                    <IconButton
                                        type="button"
                                        size="icon-xs"
                                        variant="ghost"
                                        icon={<ArrowDown />}
                                        label={tr('down', {n: index + 1})}
                                        disabled={index === rows.length - 1}
                                        onClick={() => act({kind: 'move', index, to: index + 1})}
                                    />
                                    <IconButton
                                        type="button"
                                        size="icon-xs"
                                        variant="ghost"
                                        icon={<Copy />}
                                        label={tr('duplicate', {n: index + 1})}
                                        onClick={() => act({kind: 'duplicate', index})}
                                    />
                                    <IconButton
                                        type="button"
                                        size="icon-xs"
                                        variant="ghost"
                                        icon={<Trash2 />}
                                        label={tr('remove', {n: index + 1})}
                                        onClick={() => act({kind: 'remove', index})}
                                    />
                                </>
                            }
                        >
                            {typeof row.authorId === 'string' ? entryActions?.(row.authorId) : null}
                            {weights.map(key => (
                                <PlacementWeight
                                    key={key}
                                    label={tr(key)}
                                    value={Number(placement?.[key] ?? 0)}
                                    onCommit={value => commit({kind: 'value', index, field: key, value})}
                                />
                            ))}
                            {seeds.map(key => (
                                <NumberInput
                                    key={key}
                                    label={tr(key)}
                                    value={Number(row[key] ?? 0)}
                                    min={-2147483648}
                                    max={2147483647}
                                    integer
                                    step={1}
                                    onCommit={value => commit({kind: 'value', index, field: key, value})}
                                />
                            ))}
                        </PropertyGroup>
                    );
                })}
            </div>
        </section>
    );
}
