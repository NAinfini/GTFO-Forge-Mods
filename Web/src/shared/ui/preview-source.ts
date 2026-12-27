/** Preview images and hover requests stay on the current site. */
export function isLocalPreviewSource(src: string | null | undefined): src is string {
    return !!src && src.startsWith('/') && !src.startsWith('//') && !src.includes('\\') && !/[\u0000-\u001f]/.test(src);
}
