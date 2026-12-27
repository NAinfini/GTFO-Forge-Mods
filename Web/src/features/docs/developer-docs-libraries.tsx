import {t} from '../../shared/i18n/i18n.ts';
import {Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow} from '../../shared/ui/table.tsx';
import {libraryManifest, type LibraryEntry, type LibraryParameter} from '../../forge/library-manifests.ts';

/** `name`, with its bounds when the manifest gives both: the way a setting is written in the table. */
const parameterLabel = (parameter: LibraryParameter) =>
    parameter.min !== undefined && parameter.max !== undefined ? `${parameter.name} ${parameter.min}–${parameter.max}` : parameter.name;

/** Library doc comments run to a paragraph; the table shows the first sentence. */
const firstSentence = (text: string) => text.split(/(?<=\.)\s/)[0];

const entryParameters = (entry: LibraryEntry) => entry.parameters?.map(parameterLabel).join(', ') ?? '';

/** What the public library provides, part by part (core, UI, audio, visual), listed from its generated manifest
 *  (`Mods/ForgeCore/web-manifest.forge`); the page keeps no list of its own. */
export function LibraryManifests() {
    return (
        <>
            <p className="m-0 mb-4 text-fg-2">
                {libraryManifest.packageName} <span className="text-fg-3 tabular-nums">{libraryManifest.version}</span>
            </p>
            {libraryManifest.parts.map(part => (
                <section key={part.id} aria-label={part.namespace} className="mb-8">
                    <h3 className="m-0 mb-3 text-section text-fg-1">
                        <code>{part.namespace}</code>
                    </h3>
                    {part.groups.map(group => (
                        <Table key={group.id} containerProps={{className: 'my-4 rounded-control border border-line bg-panel'}}>
                            <TableCaption>{group.title}</TableCaption>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-[30%] min-w-[150px]">{t('developerDocs.resources.entryColumn')}</TableHead>
                                    <TableHead>{t('developerDocs.libraries.summaryColumn')}</TableHead>
                                    <TableHead className="w-[30%] min-w-[150px]">{t('developerDocs.libraries.parametersColumn')}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {group.entries.map(entry => (
                                    <TableRow key={entry.id}>
                                        <TableCell className="py-3 align-top">
                                            <code>{entry.name ?? entry.id}</code>
                                        </TableCell>
                                        <TableCell className="py-3 align-top text-fg-2">{firstSentence(entry.summary)}</TableCell>
                                        <TableCell className="py-3 align-top text-fg-2">{entryParameters(entry)}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    ))}
                </section>
            ))}
        </>
    );
}
