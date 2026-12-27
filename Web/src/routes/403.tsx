import {createFileRoute} from '@tanstack/react-router';
import {RecoveryPage} from '../app/recovery-page.tsx';

export const Route = createFileRoute('/403')({component: () => <RecoveryPage pageId="forbidden" />});
