import type {
    AttestationFormat,
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialCreationOptionsJSON,
    PublicKeyCredentialDescriptorJSON,
    PublicKeyCredentialHint,
    PublicKeyCredentialRequestOptionsJSON
} from '@simplewebauthn/browser';
import {assertForgeJson, isRecord, isFiniteNumber} from '../../forge/json.ts';

const hints: readonly PublicKeyCredentialHint[] = ['hybrid', 'security-key', 'client-device'];
const formats: readonly AttestationFormat[] = ['fido-u2f', 'packed', 'android-safetynet', 'android-key', 'tpm', 'apple', 'none'];
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
function descriptor(value: unknown): PublicKeyCredentialDescriptorJSON {
    if (!isRecord(value) || typeof value.id !== 'string' || value.type !== 'public-key' || (value.transports !== undefined && !stringList(value.transports)))
        throw Error('INVALID_RESPONSE');
    return {id: value.id, type: 'public-key', ...(value.transports === undefined ? {} : {transports: [...value.transports]})};
}
function selection(value: unknown): AuthenticatorSelectionCriteria | undefined {
    if (value === undefined) return undefined;
    if (!isRecord(value)) throw Error('INVALID_RESPONSE');
    const attachment = value.authenticatorAttachment,
        residentKey = value.residentKey,
        verification = value.userVerification;
    if (
        (attachment !== undefined && attachment !== 'cross-platform' && attachment !== 'platform') ||
        (residentKey !== undefined && residentKey !== 'discouraged' && residentKey !== 'preferred' && residentKey !== 'required') ||
        (verification !== undefined && verification !== 'discouraged' && verification !== 'preferred' && verification !== 'required') ||
        (value.requireResidentKey !== undefined && typeof value.requireResidentKey !== 'boolean')
    )
        throw Error('INVALID_RESPONSE');
    return {
        ...(attachment === undefined ? {} : {authenticatorAttachment: attachment}),
        ...(residentKey === undefined ? {} : {residentKey}),
        ...(verification === undefined ? {} : {userVerification: verification}),
        ...(value.requireResidentKey === undefined ? {} : {requireResidentKey: value.requireResidentKey})
    };
}
function readHints(value: unknown): PublicKeyCredentialHint[] | undefined {
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || !value.every((item): item is PublicKeyCredentialHint => typeof item === 'string' && hints.some(hint => hint === item)))
        throw Error('INVALID_RESPONSE');
    return [...value];
}
/** The only registration extension the server asks for is credProps; anything else is a malformed response. */
function readExtensions(value: unknown): AuthenticationExtensionsClientInputs | undefined {
    if (value === undefined) return undefined;
    if (!isRecord(value) || Object.keys(value).some(key => key !== 'credProps') || (value.credProps !== undefined && typeof value.credProps !== 'boolean'))
        throw Error('INVALID_RESPONSE');
    return value.credProps === undefined ? {} : {credProps: value.credProps};
}
function readTimeout(value: unknown): number | undefined {
    if (value === undefined) return undefined;
    if (!isFiniteNumber(value) || value <= 0) throw Error('INVALID_RESPONSE');
    return value;
}

export function readRegistrationOptions(value: unknown): PublicKeyCredentialCreationOptionsJSON {
    assertForgeJson(value, 'passkey registration options');
    if (
        !isRecord(value) ||
        !isRecord(value.rp) ||
        typeof value.rp.name !== 'string' ||
        (value.rp.id !== undefined && typeof value.rp.id !== 'string') ||
        !isRecord(value.user) ||
        typeof value.user.id !== 'string' ||
        typeof value.user.name !== 'string' ||
        typeof value.user.displayName !== 'string' ||
        typeof value.challenge !== 'string' ||
        !Array.isArray(value.pubKeyCredParams)
    )
        throw Error('INVALID_RESPONSE');
    const pubKeyCredParams = value.pubKeyCredParams.map(row => {
        if (!isRecord(row) || row.type !== 'public-key' || typeof row.alg !== 'number' || !Number.isSafeInteger(row.alg)) throw Error('INVALID_RESPONSE');
        return {type: 'public-key' as const, alg: row.alg};
    });
    const excludeCredentials =
        value.excludeCredentials === undefined ? undefined : Array.isArray(value.excludeCredentials) ? value.excludeCredentials.map(descriptor) : null;
    if (excludeCredentials === null) throw Error('INVALID_RESPONSE');
    const authenticatorSelection = selection(value.authenticatorSelection),
        timeout = readTimeout(value.timeout),
        optionHints = readHints(value.hints),
        extensions = readExtensions(value.extensions);
    const attestation = value.attestation;
    if (attestation !== undefined && attestation !== 'direct' && attestation !== 'enterprise' && attestation !== 'indirect' && attestation !== 'none')
        throw Error('INVALID_RESPONSE');
    let attestationFormats: AttestationFormat[] | undefined;
    if (value.attestationFormats !== undefined) {
        if (
            !Array.isArray(value.attestationFormats) ||
            !value.attestationFormats.every((item): item is AttestationFormat => typeof item === 'string' && formats.some(format => format === item))
        )
            throw Error('INVALID_RESPONSE');
        attestationFormats = [...value.attestationFormats];
    }
    return {
        rp: {name: value.rp.name, ...(value.rp.id === undefined ? {} : {id: value.rp.id})},
        user: {id: value.user.id, name: value.user.name, displayName: value.user.displayName},
        challenge: value.challenge,
        pubKeyCredParams,
        ...(timeout === undefined ? {} : {timeout}),
        ...(excludeCredentials === undefined ? {} : {excludeCredentials}),
        ...(authenticatorSelection === undefined ? {} : {authenticatorSelection}),
        ...(optionHints === undefined ? {} : {hints: optionHints}),
        ...(attestation === undefined ? {} : {attestation}),
        ...(extensions === undefined ? {} : {extensions}),
        ...(attestationFormats === undefined ? {} : {attestationFormats})
    };
}

export function readAuthenticationOptions(value: unknown): PublicKeyCredentialRequestOptionsJSON {
    assertForgeJson(value, 'passkey authentication options');
    if (
        !isRecord(value) ||
        typeof value.challenge !== 'string' ||
        (value.rpId !== undefined && typeof value.rpId !== 'string') ||
        value.extensions !== undefined
    )
        throw Error('INVALID_RESPONSE');
    const allowCredentials =
        value.allowCredentials === undefined ? undefined : Array.isArray(value.allowCredentials) ? value.allowCredentials.map(descriptor) : null;
    if (allowCredentials === null) throw Error('INVALID_RESPONSE');
    const verification = value.userVerification;
    if (verification !== undefined && verification !== 'discouraged' && verification !== 'preferred' && verification !== 'required')
        throw Error('INVALID_RESPONSE');
    const timeout = readTimeout(value.timeout),
        optionHints = readHints(value.hints);
    return {
        challenge: value.challenge,
        ...(timeout === undefined ? {} : {timeout}),
        ...(value.rpId === undefined ? {} : {rpId: value.rpId}),
        ...(allowCredentials === undefined ? {} : {allowCredentials}),
        ...(verification === undefined ? {} : {userVerification: verification}),
        ...(optionHints === undefined ? {} : {hints: optionHints})
    };
}

export function readPasskeyResult(value: unknown): true {
    if (!isRecord(value) || value.ok !== true) throw Error('INVALID_RESPONSE');
    return true;
}

export type PasskeyProblem =
    | 'cancelled'
    | 'unsupported'
    | 'exists'
    | 'domain'
    | 'limit'
    | 'expired'
    | 'rejected'
    | 'invalid'
    | 'recentLogin'
    | 'verifyFirst'
    | 'signIn'
    | 'failed';
const serverProblems: Readonly<Record<string, PasskeyProblem>> = {
    PASSKEY_LIMIT: 'limit',
    CHALLENGE_EXPIRED: 'expired',
    VERIFICATION_FAILED: 'rejected',
    RECENT_LOGIN_REQUIRED: 'recentLogin',
    VERIFY_REQUIRED: 'verifyFirst',
    SIGN_IN_REQUIRED: 'signIn'
};
const browserProblems: Readonly<Record<string, PasskeyProblem>> = {
    ERROR_CEREMONY_ABORTED: 'cancelled',
    ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: 'exists',
    ERROR_INVALID_DOMAIN: 'domain',
    ERROR_INVALID_RP_ID: 'domain',
    ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT: 'unsupported',
    ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT: 'unsupported',
    ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG: 'unsupported',
    ERROR_MALFORMED_PUBKEYCREDPARAMS: 'unsupported'
};
const domNames: Readonly<Record<string, PasskeyProblem>> = {
    NotAllowedError: 'cancelled',
    AbortError: 'cancelled',
    InvalidStateError: 'exists',
    SecurityError: 'domain',
    NotSupportedError: 'unsupported'
};
/** Maps what a passkey ceremony threw (server answer, library wrapper, raw browser exception) to the one reason the account page tells the player. */
export function classifyPasskeyError(error: unknown, serverCode: string | undefined): PasskeyProblem {
    if (serverCode !== undefined) return serverProblems[serverCode] ?? 'failed';
    if (!(error instanceof Error)) return 'failed';
    if (error.message === 'INVALID_RESPONSE') return 'invalid';
    const code = isRecord(error) && typeof error.code === 'string' ? error.code : undefined;
    if (code !== undefined && browserProblems[code]) return browserProblems[code];
    // The library keeps the browser's own exception name in `cause` or on the error itself.
    const cause = error.cause instanceof Error ? error.cause.name : undefined;
    return domNames[cause ?? error.name] ?? domNames[error.name] ?? (error.message.includes('WebAuthn is not supported') ? 'unsupported' : 'failed');
}
