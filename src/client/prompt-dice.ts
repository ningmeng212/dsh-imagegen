/**
 * Prompt dice: combine a random subject, style, scene, lighting, camera and
 * palette fragment into one startable prompt. Pure so the roll and lock rules
 * can be tested without a browser; the dialog only renders the result.
 */

export const DICE_CATEGORY_IDS = ['subject', 'style', 'scene', 'lighting', 'camera', 'palette'] as const

export type DiceCategoryId = (typeof DICE_CATEGORY_IDS)[number]

export interface DiceCategory {
  id: DiceCategoryId
  options: readonly string[]
}

export const DICE_CATEGORIES: readonly DiceCategory[] = [
  {
    id: 'subject',
    options: [
      '一位穿汉服的少女',
      '一座悬浮的玻璃城市',
      '一只戴飞行镜的橘猫',
      '一辆复古自行车停在旧街角',
      '一条蒸汽朋克机械鲸鱼',
      '清晨窗边的咖啡杯静物',
      '一位赛博武士',
      '热带雨林中的小木屋',
      '在月面散步的宇航员',
      '一只幻想中的机械蝴蝶',
    ],
  },
  {
    id: 'style',
    options: [
      '电影剧照',
      '水彩插画',
      '赛博朋克',
      '日系动漫',
      '油画厚涂',
      '极简扁平插画',
      '写实摄影',
      '新中式水墨',
      '复古胶片',
      '3D 渲染',
      '像素艺术',
      '超现实主义',
    ],
  },
  {
    id: 'scene',
    options: [
      '雨夜霓虹街道',
      '晨雾森林',
      '海边悬崖',
      '未来实验室',
      '春日樱花庭院',
      '黄昏沙漠',
      '老城区书店',
      '雪山木屋',
      '悬浮云海之上',
      '温馨的厨房',
    ],
  },
  {
    id: 'lighting',
    options: [
      '柔和晨光',
      '金色黄昏逆光',
      '冷蓝霓虹',
      '窗边侧光',
      '摇曳烛光',
      '丁达尔体积光',
      '高对比硬光',
      '漫射阴天光',
      '清冷月光',
      '暖色台灯光',
    ],
  },
  {
    id: 'camera',
    options: [
      '35mm 广角',
      '85mm 人像特写',
      '微距镜头',
      '俯拍视角',
      '低角度仰拍',
      '长焦压缩感',
      '鱼眼镜头',
      '航拍视角',
      '浅景深',
      '电影宽银幕构图',
    ],
  },
  {
    id: 'palette',
    options: [
      '青橙撞色',
      '莫兰迪低饱和',
      '黑白灰单色',
      '暖棕复古',
      '蓝紫霓虹',
      '粉金梦幻',
      '森林绿配米白',
      '赤陶红配沙色',
      '高饱和波普',
      '冷灰银色',
    ],
  },
]

export type DiceLocks = Partial<Record<DiceCategoryId, boolean>>
export type DiceRoll = Record<DiceCategoryId, string>

function pick(options: readonly string[], random: () => number): string {
  const raw = Number(random())
  const normalized = Number.isFinite(raw) ? Math.min(1 - Number.EPSILON, Math.max(0, raw)) : 0
  return options[Math.floor(normalized * options.length)]!
}

/**
 * Roll every unlocked category. With `previous` and `locks`, locked categories
 * keep their previous value so the parts the user wants stay stable.
 */
export function rollDice(
  random: () => number = Math.random,
  previous?: DiceRoll,
  locks: DiceLocks = {},
): DiceRoll {
  const result = {} as DiceRoll
  for (const category of DICE_CATEGORIES) {
    const locked = previous !== undefined && locks[category.id] === true ? previous[category.id] : undefined
    result[category.id] = locked ?? pick(category.options, random)
  }
  return result
}

export function dicePrompt(roll: DiceRoll): string {
  return DICE_CATEGORY_IDS
    .map(id => roll[id].trim())
    .filter(value => value !== '')
    .join('，')
}

/** Append the rolled fragments without erasing what the user already wrote. */
export function insertDicePrompt(prompt: string, addition: string): string {
  const base = prompt.trimEnd()
  if (base.trim() === '') return addition
  return `${base}${/[，,。;；\n]$/.test(base) ? '' : '，'}${addition}`
}
