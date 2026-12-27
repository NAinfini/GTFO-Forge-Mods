import {queryOptions} from '@tanstack/react-query';
import {listAudioLibrary} from '../../shared/storage/audio-library.ts';

/** The sounds saved on this device. The sounds view and the sound picker read the same cache, so a change in one shows in the other. */
export const audioLibraryQuery = queryOptions({queryKey: ['audio-library'], queryFn: () => listAudioLibrary(), staleTime: 0});
