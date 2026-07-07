// プロンプト組み立て。
// ドット絵は PixelArtRedmond LoRA (trigger: PixArFK) + アプリ側ピクセル化処理で作る。
// Public-Prompts-Pixel-Model 使用時のみ従来トリガー "pixelsprite" を使う。

import type { Direction } from '../types'

const PIXEL_LORA = '<lora:PixelArtRedmond15V-PixelArt-PIXARFK:1>'
const QUALITY_TAGS = 'masterpiece, best quality, clean lines'

function usesPixelLora(modelName: string): boolean {
  return !modelName.includes('Public-Prompts')
}

function styleHead(modelName: string): string {
  if (usesPixelLora(modelName)) return `${PIXEL_LORA}, PixArFK, pixel art, game character sprite`
  return 'pixelsprite, game character sprite'
}

export function buildCharacterPrompt(description: string, modelName: string): string {
  return `${styleHead(modelName)}, ${description.trim()}, full body, standing pose, side view, centered, solid white background, ${QUALITY_TAGS}`
}

export interface ActionPreset {
  id: string
  label: string // UI表示 (日本語)
  motion: string // 動作の短い記述 (骨格が主導するので補助的)
  defaultFrames: number
}

// id は skeleton.ts の POSES キーと一致させること
export const ACTION_PRESETS: ActionPreset[] = [
  { id: 'idle', label: '待機', motion: 'standing idle', defaultFrames: 4 },
  { id: 'walk', label: '歩く', motion: 'walking', defaultFrames: 8 },
  { id: 'run', label: '走る', motion: 'running', defaultFrames: 8 },
  { id: 'attack', label: '攻撃', motion: 'attacking with weapon', defaultFrames: 6 },
  { id: 'jump', label: 'ジャンプ', motion: 'jumping', defaultFrames: 6 },
  { id: 'magic', label: '魔法詠唱', motion: 'casting a magic spell', defaultFrames: 6 },
  { id: 'hurt', label: 'ダメージ', motion: 'taking damage', defaultFrames: 4 },
  { id: 'down', label: '倒れる', motion: 'falling down defeated', defaultFrames: 6 },
]

export function buildActionPrompt(description: string, action: ActionPreset, modelName: string): string {
  return `${styleHead(modelName)}, ${description.trim()}, ${action.motion}, side view, full body, solid white background, ${QUALITY_TAGS}`
}

// 方向別の参照画像を生成するためのビュー指示語
const DIRECTION_PROMPTS: Record<Direction, string> = {
  'front': 'facing viewer, front view',
  'front-right': 'facing slightly right, three-quarter view',
  'right': 'facing right, right side profile, side view',
  'back-right': 'facing away slightly right, back three-quarter view',
  'back': 'facing away, back view',
  'back-left': 'facing away slightly left, back three-quarter view',
  'left': 'facing left, left side profile, side view',
  'front-left': 'facing slightly left, three-quarter view',
}

// UI表示用の日本語ラベル
export const DIRECTION_LABELS: Record<Direction, string> = {
  'front': '正面',
  'front-right': '右斜め前',
  'right': '右側面',
  'back-right': '右斜め後',
  'back': '背面',
  'back-left': '左斜め後',
  'left': '左側面',
  'front-left': '左斜め前',
}

/** 方向指定付きのキャラクター生成プロンプトを構築する */
export function buildDirectionPrompt(description: string, direction: Direction, modelName: string): string {
  return `${styleHead(modelName)}, ${description.trim()}, full body, standing pose, ${DIRECTION_PROMPTS[direction]}, centered, solid white background, ${QUALITY_TAGS}`
}
