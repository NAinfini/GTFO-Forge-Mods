/** Shared wire-code syntax; importing it must not load diagnostic readers or catalogs. */
export const DOMAIN_REASON_CODE_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const DOMAIN_REASON_CODE_MAX_LENGTH = 64;
