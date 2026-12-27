import {createFileRoute} from '@tanstack/react-router';
import {RecoveryPage} from '../app/recovery-page.tsx';

export const Route = createFileRoute('/429')({component: () => <RecoveryPage pageId="rate-limited" />});
