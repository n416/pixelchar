// 手持ち画像(mecの3Dレンダリング由来スプライトシート等)を Character / ActionAnim へ変換する。
// SD生成(txt2img/poseFrame)を経由しない代替エントリポイント。既存の
// pixelate → パレットロック の流儀(App.tsx の handleGenerateActions 参照)をそのまま踏襲することで、
// 取り込み後もGallery/ActionPanel/SpriteEditor/GIF出力が無改造で使える。

import type { ActionAnim, Character } from '../types'
import { extractPalette, pixelate } from './pixelate'
import { uid } from './id'

// DBのid/characterId/createdAtは呼び出し側(App.tsx)がuid()等で払い出す前提の下書き型
export type CharacterDraft = Omit<Character, 'id' | 'createdAt'>
export type ActionAnimDraft = Omit<ActionAnim, 'id' | 'characterId' | 'createdAt'>

export interface ImportResult {
  character: CharacterDraft
  animations: ActionAnimDraft[]
}

const DIRECTION_DEGREES = ['0', '90', '180', '270']

function buildRowLabel(rows: number, r: number): string {
  if (rows === 4) return `取り込み (${DIRECTION_DEGREES[r]}°)`
  if (rows === 1) return '取り込み'
  return `取り込み (行${r + 1})`
}

/**
 * スプライトシートを取り込む。cells は sheetSlicer.sliceSheet() が返す
 * 行優先(row-major)の512pxセル配列。mecの命名では行=4方向(0/90/180/270°)なので、
 * 行ごとに別々の ActionAnim として保存する(列=コマ)。
 */
export async function importSpriteSheet(
  cells: string[],
  cols: number,
  rows: number,
  name: string,
  gridSize: number,
  paletteSize: number,
): Promise<ImportResult> {
  if (cells.length !== cols * rows) throw new Error('セル数が列数×行数と一致しません')

  // 先頭セル(行0列0 = シート左上)をキャラ本体として扱う
  const basePx = await pixelate(cells[0], gridSize, paletteSize)
  const character: CharacterDraft = {
    name,
    prompt: `imported: ${name}`,
    seed: -1,
    raw: cells[0],
    pixel: basePx.display,
    small: basePx.small,
    smallFull: basePx.smallFull,
    gridSize,
    paletteSize,
  }

  // キャラ本体のパレットを全コマへ強制し、行(方向)間・コマ間の色ブレを防ぐ
  // (SD生成時の handleGenerateActions と同じ流儀)
  const palette = paletteSize > 0 ? await extractPalette(basePx.small) : undefined
  const importTag = uid()

  const animations: ActionAnimDraft[] = []
  for (let r = 0; r < rows; r++) {
    const frames: string[] = []
    const smallFrames: string[] = []
    const smallFullFrames: string[] = []
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c
      // 先頭セル(行0列0)はキャラ本体の pixelate 結果を使い回し、二重計算を避ける
      const px = idx === 0 ? basePx : await pixelate(cells[idx], gridSize, paletteSize, palette)
      frames.push(px.display)
      smallFrames.push(px.small)
      smallFullFrames.push(px.smallFull)
    }
    animations.push({
      // "import-" 接頭辞で ACTION_PRESETS の id と衝突しないようにしつつ、
      // importTag を混ぜて同一キャラへの複数回取り込みでも actionId が重複しないようにする
      actionId: `import-${importTag}-${r}`,
      actionLabel: buildRowLabel(rows, r),
      frames,
      smallFrames,
      smallFullFrames,
      fps: 8,
    })
  }

  return { character, animations }
}

/** 連番PNG(既に512px正規化済みの各コマ)を1本のアニメーションとして取り込む */
export async function importSequence(
  frameDataUrls: string[],
  name: string,
  gridSize: number,
  paletteSize: number,
): Promise<ImportResult> {
  if (frameDataUrls.length === 0) throw new Error('取り込むコマがありません')

  const basePx = await pixelate(frameDataUrls[0], gridSize, paletteSize)
  const character: CharacterDraft = {
    name,
    prompt: `imported: ${name}`,
    seed: -1,
    raw: frameDataUrls[0],
    pixel: basePx.display,
    small: basePx.small,
    smallFull: basePx.smallFull,
    gridSize,
    paletteSize,
  }

  const palette = paletteSize > 0 ? await extractPalette(basePx.small) : undefined

  const frames: string[] = []
  const smallFrames: string[] = []
  const smallFullFrames: string[] = []
  for (let i = 0; i < frameDataUrls.length; i++) {
    const px = i === 0 ? basePx : await pixelate(frameDataUrls[i], gridSize, paletteSize, palette)
    frames.push(px.display)
    smallFrames.push(px.small)
    smallFullFrames.push(px.smallFull)
  }

  return {
    character,
    animations: [
      {
        actionId: `import-${uid()}`,
        actionLabel: '取り込み',
        frames,
        smallFrames,
        smallFullFrames,
        fps: 8,
      },
    ],
  }
}
