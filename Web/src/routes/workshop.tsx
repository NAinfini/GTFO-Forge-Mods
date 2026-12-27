import {createFileRoute} from '@tanstack/react-router';
import {WorkshopPage} from '../features/workshop/workshop-page.tsx';

export const Route = createFileRoute('/workshop')({component: WorkshopPage});
