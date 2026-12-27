import {readPublicData} from '../../forge/public-data.ts';
import {queryOptions} from '@tanstack/react-query';
import {levelGuideDataRoot} from '../../forge/level-guide/guide-public.ts';
import {publicGuideReferences} from '../../forge/level-guide/guide-reference.ts';
import {readGuideResource} from './guide-data.ts';

/** 攻略资料（日志、成就……）的查询：攻略页和地图页共用，放在两边都能依赖的共享层。 */
export const guideReferencesQuery = queryOptions({
    queryKey: ['level-guide', 'references'],
    staleTime: Infinity,
    queryFn: async ({signal}) => {
        const resource = levelGuideDataRoot + '/references.json';
        return readGuideResource(resource, async () => publicGuideReferences.parse(await readPublicData(resource.slice(1), signal)), signal);
    }
});
