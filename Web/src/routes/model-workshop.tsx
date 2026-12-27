import {createFileRoute} from '@tanstack/react-router';
import {ModelWorkshopPage} from '../features/model-workshop/model-workshop-page.tsx';

export const Route = createFileRoute('/model-workshop')({component: ModelWorkshopPage});
