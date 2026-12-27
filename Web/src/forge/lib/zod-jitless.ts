// The page policy forbids eval. Without this zod probes it with new Function on its first object parse and every page and worker logs a CSP violation.
// Import this module first in every entry (the page and each worker that parses with zod): a module evaluated before it may already parse.
import {config} from 'zod';

config({jitless: true});
