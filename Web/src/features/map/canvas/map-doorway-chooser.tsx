import {useEffect, useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {readPublicData} from '../../../forge/public-data.ts';
import type {LayoutImage} from './map-room-thumbnail-model.ts';
import {doorwayOpenings, roomExits, type RoomDoorProfile} from '../../../forge/room/room-door-match.ts';

/** A doorway as the author reads it: 「门洞 2」, with 「入口」 or 「出口」 when the room marks it so. Numbered among the doorways that lead out. */
export function doorwayLabel(profile: RoomDoorProfile, id: string, index = roomExits(profile).doors.findIndex(door => door.id === id)): string {
    if (index < 0) return '';
    const mark = profile.entrance === id ? 'entrance' : profile.exitMarks?.includes(id) ? 'exit' : null;
    return t('mapNativeLibrary.chooseDoorway.door', {number: index + 1}) + (mark ? ' · ' + t('mapNativeLibrary.chooseDoorway.' + mark) : '');
}

const scale = (values: readonly number[]) => Math.max(...values.map(Math.abs), 4);

function useDoorImage(path: string | undefined) {
    const [loaded, setLoaded] = useState<{path: string; plan: LayoutImage} | null>(null);
    useEffect(() => {
        if (!path) return;
        const request = new AbortController();
        void readPublicData<LayoutImage>(path, request.signal)
            .then(plan => {
                if (!request.signal.aborted) setLoaded({path, plan});
            })
            .catch(error => {
                if (!request.signal.aborted) console.warn('room-plan-unavailable', path, error);
            });
        return () => request.abort();
    }, [path]);
    return loaded && loaded.path === path ? loaded.plan : null;
}

export function DoorwayChooser({
    profile,
    planPath,
    usable,
    chosen,
    label,
    current,
    disabled = false,
    onChoose
}: {
    profile: RoomDoorProfile;
    planPath?: string;
    usable: readonly string[];
    chosen: string | readonly string[] | null;
    label?: string;
    current?: string;
    disabled?: boolean;
    onChoose: (id: string) => void;
}) {
    const plan = useDoorImage(planPath);
    const [failed, setFailed] = useState<string | null>(null);
    const doors = roomExits(profile).doors,
        width = Math.max(profile.box.width, 4),
        depth = Math.max(profile.box.depth, 4);
    const half = Math.max(width / 2, depth / 2, scale(doors.map(door => door.position[0])), scale(doors.map(door => door.position[2]))) + 5,
        size = half * 2;
    // The section renderer mirrors X around the footprint centre. Gate names repeat within a room.
    const points =
        plan && plan.image !== failed
            ? doors.map(({position: [x, y, z]}) => {
                  const local = [profile.center[0] - x, y, z - profile.center[2]];
                  const matches = plan.doors.filter(d => !d.internal && local.every((v, i) => Math.abs(v - d.position[i]!) < 0.0001));
                  return matches.length === 1 ? matches[0]!.point : undefined;
              })
            : null;
    const photo = points?.every(Boolean) ? plan : null;
    useEffect(() => {
        if (plan && !photo && plan.image !== failed) console.warn('room-plan-doorway-mismatch', planPath);
    }, [plan, photo, failed, planPath]);
    const title = label ?? t('mapNativeLibrary.chooseDoorway.title');
    return (
        <figure className="m-0 grid gap-1" data-doorway-chooser="">
            <figcaption className={planPath ? 'sr-only' : 'text-ui-sm text-fg-2'}>{title}</figcaption>
            <svg
                viewBox={photo ? '0 0 1024 768' : `0 0 ${size} ${size}`}
                className="h-44 w-full rounded-control border border-line bg-panel"
                role="group"
                aria-label={title}
            >
                {photo ? (
                    <image
                        href={'/' + photo.image}
                        width="1024"
                        height="768"
                        onError={() => {
                            console.warn('room-plan-image-unavailable', photo.image);
                            setFailed(photo.image);
                        }}
                    />
                ) : (
                    <rect
                        x={half - width / 2}
                        y={half - depth / 2}
                        width={width}
                        height={depth}
                        fill="var(--color-raised,transparent)"
                        stroke="currentColor"
                        strokeOpacity={0.35}
                        strokeWidth={size / 200}
                    />
                )}
                {doors.map((door, index) => {
                    const [x, y] = photo ? points![index]! : [door.position[0] + half, door.position[2] + half],
                        length = Math.hypot(door.outward[0], door.outward[2]) || 1,
                        dx = door.outward[0] / length,
                        dy = door.outward[2] / length;
                    const can = usable.includes(door.id) && !disabled,
                        isChosen = Array.isArray(chosen) ? chosen.includes(door.id) : chosen === door.id,
                        isCurrent = current === door.id,
                        reach = photo ? 29 : size / 16;
                    const name = doorwayLabel(profile, door.id, index) + ' · ' + doorwayOpenings(door).join(' / ').replaceAll('x', '×');
                    const colour = isChosen ? 'var(--color-accent,currentColor)' : can ? 'var(--color-hue-room,currentColor)' : 'currentColor';
                    return (
                        <g
                            key={door.id}
                            data-doorway-option={door.id}
                            data-doorway-usable={usable.includes(door.id) || undefined}
                            data-doorway-chosen={isChosen || undefined}
                            role={can ? 'button' : undefined}
                            tabIndex={can ? 0 : undefined}
                            aria-label={name}
                            aria-pressed={can ? isChosen : undefined}
                            style={{cursor: can ? 'pointer' : 'default', opacity: can || isChosen || isCurrent ? 1 : 0.4}}
                            onClick={can ? () => onChoose(door.id) : undefined}
                            onKeyDown={
                                can
                                    ? event => {
                                          if (event.key === 'Enter' || event.key === ' ') {
                                              event.preventDefault();
                                              onChoose(door.id);
                                          }
                                      }
                                    : undefined
                            }
                        >
                            <title>{name}</title>
                            {!photo && (
                                <line
                                    x1={x}
                                    y1={y}
                                    x2={x + dx * reach * 2}
                                    y2={y + dy * reach * 2}
                                    stroke={colour}
                                    strokeWidth={size / 70}
                                    strokeDasharray={isCurrent ? `${size / 60} ${size / 90}` : undefined}
                                />
                            )}
                            {photo && (
                                <circle cx={x} cy={y} r={reach + 8} fill="var(--ui-bg-panel)" stroke={colour} strokeWidth={2} opacity={can ? 0.85 : 0.45} />
                            )}
                            <circle
                                cx={x}
                                cy={y}
                                r={reach}
                                fill={photo && isChosen ? colour : 'var(--color-panel,#111)'}
                                stroke={colour}
                                strokeWidth={photo ? 4 : isChosen ? size / 60 : size / 120}
                            />
                            <text
                                x={x}
                                y={y}
                                fontSize={photo ? 32 : size / 14}
                                fontWeight={600}
                                textAnchor="middle"
                                dominantBaseline="central"
                                fill={photo && isChosen ? 'var(--ui-bg-panel)' : colour}
                                stroke="none"
                            >
                                {index + 1}
                            </text>
                            {!photo && !label && (isChosen || isCurrent) ? (
                                <text
                                    x={x - dx * reach * 1.5}
                                    y={y - dy * reach * 1.5 - (dx ? reach * 1.3 : 0)}
                                    fontSize={size / 20}
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                    fill={colour}
                                    stroke="none"
                                >
                                    {t(isChosen ? 'mapNativeLibrary.chooseDoorway.chosen' : 'mapNativeLibrary.chooseDoorway.current')}
                                </text>
                            ) : null}
                        </g>
                    );
                })}
            </svg>
        </figure>
    );
}
