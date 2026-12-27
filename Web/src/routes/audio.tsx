import {createFileRoute} from '@tanstack/react-router';
import {AudioLibrary} from '../features/audio/audio-ui.tsx';

// Leaving unmounts AudioLibrary: the catalogue read is cancelled through its query signal and the shared preview stops.
export const Route = createFileRoute('/audio')({
    component: () => (
        <div id="audio-library" className="h-full" data-page="audio" data-router-page="audio">
            <AudioLibrary />
        </div>
    )
});
