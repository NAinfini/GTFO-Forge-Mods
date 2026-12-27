/** The technical detail (codes, file paths) an error carries beside its player-facing `message`; '' when it has none.
 *  A toast folds it behind a "details" row (`notify`'s `details` option). */
export function errorDetails(error: unknown): string {
    return error instanceof Error && 'details' in error && typeof error.details === 'string' ? error.details : '';
}
