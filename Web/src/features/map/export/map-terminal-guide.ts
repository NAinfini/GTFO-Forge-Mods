import {nativeZoneAlias, nativeZoneName} from '../../../forge/map/map-zone-alias.ts';
import {textLanguageOf} from '../../../forge/text-resource.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import type {NativeGameData, NativeDataFile} from '../../../forge/map/map-native-types.ts';
import type {NativeExportReport} from '../../../forge/map/map-game.ts';
import type {NativeBlock} from '../../../forge/map/map-types.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import {exportMapText, exportTranslation} from '../../../forge/map/map-text-references.ts';
import {nativeEnumLabel} from '../../../forge/map/native-schema.ts';
import {hasMessage} from '../../../shared/i18n/i18n.ts';
import {nativeTextResource} from '../../../forge/map/map-native-text.ts';

function packageNativeTable(tables: Readonly<Record<string, NativeDataFile>>, type: string): NativeDataFile {
    const table = tables[type];
    if (!table) throw Error('Missing native package table: ' + type);
    return table;
}
const nestedNativeObjects = (value: JsonValue | undefined): NativeBlock[] =>
    Array.isArray(value) ? value.flatMap(row => (Array.isArray(row) ? nativeObjects(row) : [])) : [];
export function terminalGuide(report: NativeExportReport, tables: Readonly<Record<string, NativeDataFile>>, data: NativeGameData, language: string): string {
    const authoringText = (key: string, params: Record<string, unknown>) => exportTranslation(key, params, language);
    const layouts = packageNativeTable(tables, 'LevelLayout').Blocks;
    const objectives = (tables.WardenObjective ?? data.WardenObjective)?.Blocks ?? [];
    const rundowns = packageNativeTable(tables, 'Rundown');
    const textView = {blocks: {Text: tables.Text?.Blocks ?? []}};
    const authoredText = (value: unknown) => {
        const text = nativeTextResource(textView, data, value);
        return text?.texts[textLanguageOf(language)] ?? (text ? text.texts[text.primaryLanguage] : undefined) ?? '';
    };
    const shipped = rundowns.Blocks.find(block => block.persistentID === report.targetRundownId);
    if (!shipped) throw Error('Exported package is missing its Rundown block');
    const cell = (value: unknown) =>
        exportMapText(String(value ?? ''), new Map(), language)
            .replace(/\|/g, '\\|')
            .replace(/[\r\n]+/g, ' ');
    const guide = [authoringText('mapExport.terminalGuide.title', {}), '', authoringText('mapExport.terminalGuide.intro', {}), ''];
    for (const tier of ['A', 'B', 'C', 'D', 'E'])
        for (const [index, level] of nativeObjects(shipped['Tier' + tier]).entries()) {
            const descriptive = nativeObject(level.Descriptive);
            guide.push(`## ${tier}${index + 1} · ${cell(authoredText(descriptive?.PublicName))}`, '');
            // Normal uses the Rundown's tier progression. A zero custom lock is not an
            // entry guarantee unless the game is actually using that custom mode.
            const accessibility = nativeNumber(level.Accessibility);
            if (accessibility !== undefined && nativeEnumLabel('eExpeditionAccessibility', accessibility) === 'AlwaysAllow')
                guide.push(authoringText('mapExport.terminalGuide.accessOpen', {}), '');
            const layerRows: readonly [string, number | undefined, NativeBlock | undefined][] = [
                [authoringText('mapExport.terminalGuide.main', {}), nativeNumber(level.LevelLayoutData), nativeObject(level.MainLayerData)],
                [
                    authoringText('mapExport.terminalGuide.secondary', {}),
                    level.SecondaryLayerEnabled === true ? nativeNumber(level.SecondaryLayout) : undefined,
                    nativeObject(level.SecondaryLayerData)
                ],
                [
                    authoringText('mapExport.terminalGuide.overload', {}),
                    level.ThirdLayerEnabled === true ? nativeNumber(level.ThirdLayout) : undefined,
                    nativeObject(level.ThirdLayerData)
                ]
            ];
            for (const [layer, id, layerData] of layerRows) {
                const layout = layouts.find(block => block.persistentID === id);
                if (!layout) continue;
                const zones = nativeObjects(layout.Zones);
                const alias = (zone: NativeBlock): number => nativeZoneAlias(layout, zone);
                const commands: string[] = [];
                for (const zone of zones)
                    for (const [terminalIndex, terminal] of nativeObjects(zone.TerminalPlacements).entries())
                        for (const command of nativeObjects(terminal.UniqueCommands))
                            commands.push(
                                `| ${cell(alias(zone))} | ${terminalIndex + 1} | ${cell(nativeString(command.Command))} | ${cell([authoringText('mapExport.terminalGuide.repeatable', {}), authoringText('mapExport.terminalGuide.onceListed', {}), authoringText('mapExport.terminalGuide.onceRemoved', {})][nativeNumber(command.SpecialCommandRule) ?? -1] ?? '')} | ${cell(authoredText(command.CommandDesc))} |`
                            );
                guide.push(`### ${layer}`, '');
                const mainObjective = nativeObject(layerData?.ObjectiveData);
                const objectiveRefs = [...(mainObjective ? [mainObjective] : []), ...nativeObjects(layerData?.ChainedObjectiveData)];
                const chain = objectiveRefs.flatMap(ref => {
                    const id = nativeNumber(ref.DataBlockId),
                        objective = objectives.find(row => row.persistentID === id);
                    return objective ? [objective] : [];
                });
                const objectiveOrder = chain.flatMap(objective => {
                    const type = nativeNumber(objective.Type),
                        key = type === 14 ? 'mapExport.terminalGuide.noExtraTask' : 'authoringMessages.objectiveNames.' + type;
                    return type !== undefined && hasMessage(key, language) ? [cell(exportTranslation(key, {}, language))] : [];
                });
                if (objectiveOrder.length) guide.push(authoringText('mapExport.terminalGuide.objectiveOrder', {}) + objectiveOrder.join(' → '), '');
                for (const ref of objectiveRefs) {
                    const objective = objectives.find(row => row.persistentID === nativeNumber(ref.DataBlockId));
                    if (!objective || nativeNumber(objective.Type) !== 5) continue;
                    const candidates = [
                        ...new Set(
                            nestedNativeObjects(ref.ZonePlacementDatas).flatMap(placement => {
                                const dimension = nativeNumber(placement.DimensionIndex),
                                    localIndex = nativeNumber(placement.LocalIndex);
                                if (dimension !== 0 || localIndex === undefined) return [];
                                const zone = zones.find(candidate => nativeNumber(candidate.LocalIndex) === localIndex);
                                return zone ? [nativeZoneName(layout, zone)] : [];
                            })
                        )
                    ];
                    const command = cell(nativeString(objective.SpecialTerminalCommand)).replace(/`/g, '');
                    if (command)
                        guide.push(
                            authoringText(candidates.length ? 'mapExport.terminalGuide.commandCandidates' : 'mapExport.terminalGuide.command', {
                                value1: command,
                                value2: candidates.map(cell).join('、')
                            }),
                            ''
                        );
                }
                if (commands.length) guide.push(authoringText('mapExport.terminalGuide.table', {}), '|---|---|---|---|---|', ...commands, '');
                else guide.push(authoringText('mapExport.terminalGuide.noCommands', {}), '');
                for (const zone of zones)
                    if (zone.TurnOffAlarmOnTerminal === true) {
                        const targetIndex = nativeNumber(nativeObject(zone.TerminalPuzzleZone)?.LocalIndex),
                            target = zones.find(candidate => nativeNumber(candidate.LocalIndex) === targetIndex);
                        if (!target) throw Error('Alarm terminal target zone is missing from the exported layout');
                        guide.push(authoringText('mapExport.terminalGuide.alarm', {value1: alias(zone), value2: alias(target)}));
                    }
                guide.push('');
            }
        }
    return guide.join('\n');
}
