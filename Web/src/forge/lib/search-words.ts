import english from '../../../locales/en/roomEditorPage.json' with {type: 'json'};
import chinese from '../../../locales/zh/roomEditorPage.json' with {type: 'json'};

// 物件词的双语词表（`roomEditorPage.addDialog.word.*`）：一个英文原名里的物件词（truck、lamp……）换成两种语言的叫法，
// 没有翻译名的原版零件、模型和内容库条目都靠它按「是什么」被搜到。添加选择器和内容库搜索共用这一份。

const wordsIn = (messages: Record<string, string>, name: string) =>
    name
        .toLowerCase()
        .split(/[^a-z]+/)
        .flatMap(word => {
            const value = messages['addDialog.word.' + word];
            return value ? [value] : [];
        });

/** Search words in both languages for the object words in an English name ("truck" also finds 卡车 / lorry), joined by spaces. */
export const objectSearchWords = (name: string): string =>
    [...new Set([...wordsIn(chinese as Record<string, string>, name), ...wordsIn(english as Record<string, string>, name)])].join(' ');
