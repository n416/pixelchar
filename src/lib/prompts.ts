// プロンプト組み立て。
// ドット絵は PixelArtRedmond LoRA (trigger: PixArFK) + アプリ側ピクセル化処理で作る。
// Public-Prompts-Pixel-Model 使用時のみ従来トリガー "pixelsprite" を使う。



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

/**
 * 4方向シート(2x2キャラターンアラウンド)生成用プロンプト。
 * 「同一キャラの複数ビューを1枚に描く」ことをタグで明示し、
 * OpenPose骨格シートと合わせてキャラシート構図に誘導する。
 */
export function buildTurnaroundPrompt(description: string, modelName: string): string {
  return `${styleHead(modelName)}, ${description.trim()}, character turnaround sheet, multiple views of the same character, from front, from side, from behind, full body, standing pose, solid white background, ${QUALITY_TAGS}`
}
