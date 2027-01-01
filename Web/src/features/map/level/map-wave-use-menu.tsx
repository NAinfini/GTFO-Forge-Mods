/** 波次详情里的「用在…」：不离开这条波次，就把它挂到开局增援、侦察兵增援或某扇门的警报上。 */
import {ListPlus} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger
} from '../../../shared/ui/menu.tsx';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {mainObjective} from '../../../forge/map/map-starting-waves.ts';
import type {MapProject, MapWave} from '../../../forge/map/map-types.ts';
import {addDoorAlarmWave, addScoutWave, addStartingWave, scoutWaveIds, waveDoors} from '../../../forge/map/map-wave-uses.ts';
import type {NativeMutate} from '../inspector/map-native-editor-model.ts';

const tu = (key: string, params?: Record<string, unknown>) => t('mapWaves.use.' + key, params as never);

export function WaveUseMenu({
    project,
    game,
    data,
    wave,
    unused,
    mutate
}: {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    wave: MapWave;
    unused: boolean;
    mutate: NativeMutate;
}) {
    const doors = waveDoors(project, game, data),
        noObjective = !mainObjective(game, data),
        scouts = scoutWaveIds(project, game, data),
        note = (text: string) => <span className="ml-auto pl-4 text-ui-sm text-fg-3">{text}</span>;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button size="sm" variant={unused ? 'default' : 'secondary'} className="w-fit" data-wave-use="">
                        <ListPlus />
                        {tu(unused ? 'first' : 'more')}
                    </Button>
                }
            />
            <DropdownMenuContent>
                <DropdownMenuItem
                    data-wave-use-starting=""
                    disabled={noObjective}
                    reason={tu('noObjective')}
                    onClick={() => void mutate((draft, edited) => addStartingWave(edited, draft, data, wave.id))}
                >
                    {tu('starting')}
                </DropdownMenuItem>
                <DropdownMenuItem
                    data-wave-use-scout=""
                    disabled={scouts.includes(wave.id)}
                    reason={tu('already')}
                    onClick={() => void mutate((draft, edited) => addScoutWave(edited, draft, data, wave.id))}
                >
                    {tu('scout')}
                    {scouts.length ? null : note(tu('scoutReplaces'))}
                </DropdownMenuItem>
                {doors.length ? (
                    <DropdownMenuSub>
                        <DropdownMenuSubTrigger data-wave-use-doors="">{tu('door')}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                            {doors.map(door => (
                                <DropdownMenuItem
                                    key={door.zoneId}
                                    data-wave-use-door={door.zoneId}
                                    onClick={() => void mutate((draft, edited) => addDoorAlarmWave(edited, draft, data, door.zoneId, wave.id))}
                                >
                                    {door.name}
                                    {note(tu('doorState.' + (door.waves.includes(wave.id) ? 'has' : door.mode)))}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuSubContent>
                    </DropdownMenuSub>
                ) : (
                    <DropdownMenuItem disabled reason={tu('noDoors')}>
                        {tu('door')}
                    </DropdownMenuItem>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
