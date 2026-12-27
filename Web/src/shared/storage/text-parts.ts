// A large stored text is kept as parts, so a save writes only the parts whose text changed. Any cut joins back
// to the same text, so where a part ends is never a correctness question.

/** Fresh text is cut into parts of this many characters. */
const PART_CHARS = 128 * 1024;

function blocks(text: string): string[] {
    const parts: string[] = [];
    for (let start = 0; start < text.length; ) {
        let end = Math.min(start + PART_CHARS, text.length);
        // Never cut between the two halves of a surrogate pair.
        if (end < text.length && (text.charCodeAt(end - 1) & 0xfc00) === 0xd800) end++;
        parts.push(text.slice(start, end));
        start = end;
    }
    return parts;
}

/** The parts of `text` when the parts of an earlier version are known. An edit touches few parts, so the parts that
 *  still match at the start and at the end of the text are kept as they are (a memory comparison) and only the
 *  stretch between them is cut anew. A change spread over distant places therefore rewrites the stretch between them. */
export function splitAgainst(text: string, before: readonly string[] | null | undefined): string[] {
    if (!before?.length) return blocks(text);
    let first = 0,
        head = 0;
    while (first < before.length && text.startsWith(before[first]!, head)) {
        head += before[first]!.length;
        first++;
    }
    if (first === before.length && head === text.length) return [...before];
    let last = before.length,
        tail = text.length;
    while (last > first && tail - before[last - 1]!.length >= head && text.startsWith(before[last - 1]!, tail - before[last - 1]!.length)) {
        tail -= before[last - 1]!.length;
        last--;
    }
    const middle = text.slice(head, tail);
    return [...before.slice(0, first), ...(middle.length > 2 * PART_CHARS ? blocks(middle) : middle ? [middle] : []), ...before.slice(last)];
}
