import {createFileRoute} from '@tanstack/react-router';
import {RecoveryPage} from '../app/recovery-page.tsx';

export const Route = createFileRoute('/503')({component: () => <RecoveryPage pageId="unavailable" />});
