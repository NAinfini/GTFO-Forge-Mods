import {mapObjectIcons} from './guide-icons.ts';
import {pairId, type StepPair} from './map-pairs.ts';
import {bulkheadIcons} from './map-symbols.ts';
import './guide-items.css';

/** 这一步拿起或用掉的钥匙与电池：「电池 ① → ZONE 509 的发电机（在 ZONE 506）」，拿起的那一步再写它在哪。
 *  颜色与编号和地图上的配对一致；悬停一行在地图上突出这一对。 */
export function PairLines({pairs, onHoverPair}: {pairs: StepPair[]; onHoverPair?: (pair: string | undefined) => void}) {
    // 同一对在一步里只列一次（同一步既拿起又用掉时步骤数据里会出现两次）。
    const unique = pairs.filter((entry, index) => pairs.findIndex(other => pairId(other.pair) === pairId(entry.pair)) === index);
    if (!unique.length) return null;
    return (
        <ul className="gm-pair-lines">
            {unique.map(({pair, pickup}) => {
                const Glyph = pair.kind === 'keycard' ? mapObjectIcons.keycard : pair.kind === 'bulkhead-key' ? bulkheadIcons.key : mapObjectIcons.powerCell;
                return (
                    <li
                        key={pairId(pair)}
                        style={{'--c': pair.color} as never}
                        onMouseEnter={() => onHoverPair?.(pairId(pair))}
                        onMouseLeave={() => onHoverPair?.(undefined)}
                    >
                        <Glyph aria-hidden="true" />
                        <span>
                            <span className="gm-pair-text">{pair.text}</span>
                            {pickup && <span className="gm-pair-from">{pair.from}</span>}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}
