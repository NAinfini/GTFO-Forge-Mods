import {createFileRoute} from '@tanstack/react-router';
import {EnemyEditorPage} from '../features/enemy-editor/enemy-editor-page.tsx';

export const Route = createFileRoute('/enemy-editor')({
    component: () => (
        <div data-router-page="enemy-editor">
            <EnemyEditorPage />
        </div>
    )
});
