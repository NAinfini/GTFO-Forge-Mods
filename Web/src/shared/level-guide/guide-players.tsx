// 四名队员的标识：配装页与攻略图的队员标记共用同一组编号与颜色。

export const guidePlayers = [1, 2, 3, 4] as const;
const colors = ['#ef6b5f', '#4cc38a', '#5aa9ff', '#c792ff'];
export const playerLabel = (player: number) => 'P' + player;
export const playerColor = (player: number) => colors[player - 1] ?? 'var(--ui-fg-2)';

/** 圆形队员标记「P1」，配装卡标题用。 */
export function PlayerTag({player}: {player: number}) {
    return (
        <span
            className="inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 font-mono text-ui-sm font-bold text-[#101114]"
            style={{background: playerColor(player)}}
        >
            {playerLabel(player)}
        </span>
    );
}
