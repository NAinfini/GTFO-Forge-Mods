import {createFileRoute} from '@tanstack/react-router';
import {LogicEditorPage} from '../features/logic/logic-editor-page.tsx';

export const Route = createFileRoute('/logic')({
    component: () => (
        <div data-router-page="logic">
            <LogicEditorPage />
        </div>
    )
});
