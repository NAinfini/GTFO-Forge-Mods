/** A bulleted list of plain sentences, the body of a help or privacy section. */
export function Facts({lines}: {lines: readonly string[]}) {
    return (
        <ul className="m-0 grid list-disc gap-2.5 pl-5 text-doc leading-[1.65] text-fg-1 marker:text-fg-3">
            {lines.map((text, index) => (
                <li key={index}>{text}</li>
            ))}
        </ul>
    );
}
