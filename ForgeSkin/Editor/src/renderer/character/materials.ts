// What the material list calls a model's materials and which group it puts each in: the author's own name and group first, else what
// the file's name says (VRoid's kind suffix, then words in English, Chinese and Japanese), else 其他 / 材质 N.
import { t } from '../i18n';
import { MATERIAL_GROUPS, type CharacterState, type MaterialGroup } from './state';

/** Words in a material's name and the group they put it in, tried in this order (an eye material is often called Face-something). */
const MATERIAL_KINDS: [RegExp, MaterialGroup][] = [
  [/eye|iris|pupil|lash|眼|目|瞳|睫|まつげ|白目/i, 'eye'],
  [/hair|bang|fringe|ahoge|发|髪|髮|呆毛|辫|辮/i, 'hair'],
  [
    /cloth|outfit|dress|shirt|skirt|jacket|coat|pants|shoe|sock|tops|bottoms|acc|hat|glove|boot|衣|裙|袖|外套|帽|手套|靴|鞋|袜|襪|裤|褲|服|领|領|饰|飾|带|帯|结|結|流苏|花边|蕾丝|bow|ribbon|lace|ズボン|スカート/i,
    'cloth',
  ],
  [/face|mouth|brow|head|teeth|tongue|脸|臉|顔|颜|顏|面|口|眉|齿|歯|牙|舌|表情/i, 'face'],
  [/skin|body|肤|膚|肌|身体|体/i, 'skin'],
];

/** VRoid names its materials `<what>_<n>_<KIND>` (`FaceEyeline_00_FACE`, `Face_00_SKIN`): that last word is the kind and wins over
 * words earlier in the name. */
const VROID_KIND = /_(FACE|EYE|SKIN|CLOTH|HAIR)(?:_\d+)?$/;

/** The name the file gives a material, null when nothing readable is left of it (empty, or garbled: a byte the file's text lost). */
export const fileMaterialName = (name: string): string | null => (!name.trim() || name.includes('�') ? null : name);

/** The group a material's file name puts it in. */
export function guessGroup(name: string): MaterialGroup {
  const vroid = VROID_KIND.exec(name)?.[1].toLowerCase() as MaterialGroup | undefined;
  if (vroid) return vroid;
  const readable = fileMaterialName(name);
  return (readable && MATERIAL_KINDS.find(([re]) => re.test(readable))?.[1]) || 'other';
}

/** `材质 N`: how the list numbers a material (1-based, the file's order). */
export const materialNumber = (i: number) => t('character.mat.other', { v0: i + 1 });

/** A material as the list shows it: its name (the author's, else the file's, else 材质 N), the number under it when the name is not
 * that, and its group. */
export function materialRow(s: Pick<CharacterState, 'materials' | 'matNames' | 'matGroups'>, i: number) {
  const own = s.matNames[i]?.trim();
  const name = own || fileMaterialName(s.materials[i] ?? '') || materialNumber(i);
  return { name, number: materialNumber(i), group: s.matGroups[i] ?? guessGroup(s.materials[i] ?? ''), renamed: !!own };
}

/** The material indices of each group, in the list's group order; empty groups left out. */
export function materialGroups(s: Pick<CharacterState, 'materials' | 'matNames' | 'matGroups'>): { group: MaterialGroup; items: number[] }[] {
  const by = new Map<MaterialGroup, number[]>(MATERIAL_GROUPS.map((g) => [g, []]));
  s.materials.forEach((_, i) => by.get(materialRow(s, i).group)!.push(i));
  return MATERIAL_GROUPS.flatMap((group) => (by.get(group)!.length ? [{ group, items: by.get(group)! }] : []));
}
