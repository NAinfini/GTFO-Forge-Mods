import {
    AudioLines,
    Crosshair,
    DoorOpen,
    FileAudio,
    Megaphone,
    MessageSquareText,
    MessagesSquare,
    Mountain,
    MousePointerClick,
    Music,
    Siren,
    Skull,
    Wind
} from 'lucide-react';
import type {Look} from '../../shared/visual/kinds.ts';

// 声音分类的图标和颜色，音频库左侧目录、右侧列表行、抬头和音频选择对话框共用这一张表（DESIGN.md「音频分类色」）。
// 每个分类一种颜色，目录里相邻的分类不同色：怪物、武器与工具、门与机关、环境借用它们所属内容的含义色，
// 剧情与教学借攻略色，警报用警告色，音乐是音频本色，三类人声 / 动作 / 界面用音频子色。
// 「全部」不是一个分类，未关联录音没有分类，两者都是中性。
const audioCategoryLooks: Record<string, Look> = {
    all: {icon: AudioLines, tone: 'neutral'},
    A1: {icon: MessageSquareText, tone: 'guide'},
    A2: {icon: Megaphone, tone: 'audio-command'},
    A3: {icon: MessagesSquare, tone: 'audio-dialogue'},
    A4: {icon: Siren, tone: 'warn'},
    B1: {icon: Music, tone: 'audio'},
    B2: {icon: Mountain, tone: 'map'},
    B3: {icon: Skull, tone: 'enemy'},
    B4: {icon: Crosshair, tone: 'weapon'},
    B5: {icon: DoorOpen, tone: 'room'},
    C1: {icon: Wind, tone: 'audio-motion'},
    C2: {icon: MousePointerClick, tone: 'audio-interface'},
    recordings: {icon: FileAudio, tone: 'neutral'}
};
/** 音频库分类 id（A1…C2、all、recordings）的图标和颜色；没有分类的声音按未关联录音处理。 */
export const audioCategoryLook = (id: string | undefined): Look => audioCategoryLooks[id || 'recordings'] ?? audioCategoryLooks.recordings!;
