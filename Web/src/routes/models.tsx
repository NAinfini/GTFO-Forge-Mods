import {createFileRoute} from '@tanstack/react-router';
import {LibraryPage} from '../features/review/library-page.tsx';

export const Route = createFileRoute('/models')({component: () => <LibraryPage />});
