// 方向別参照画像の生成 (キャラシート方式)。
//
// 方向ごとに個別生成すると、生成が別々である時点でlatentに共有物がなく
// 別人化しやすい (旧実装 cb4fda7 の directionView で実証済み)。
// そこで1枚の512x512に2x2グリッドで4方向を「同時に」生成する。
// 同一画像内の生成はキャラの同一性が自然に保たれ、OpenPose骨格シートが
// 「各セルに1体ずつ」という構図を強制して融合・複製を防ぐ。
// 各セルは256pxと粗いが、最終出力はピクセル化で潰すため問題にならない。

import type { Character, Direction, DirectionView } from '../types'
import { poseFrame } from '../api/sd'
import { buildTurnaroundPrompt } from './prompts'
import { extractPalette, loadImage, pixelate } from './pixelate'
import { generateDirectionSheetSkeleton, SHEET_DIRECTIONS } from './skeleton'

const SHEET = 512
const CELL = SHEET / 2

export interface SheetGenResult {
  views: Partial<Record<Direction, DirectionView>>
  sheetRaw: string // 生成された2x2シートそのもの (プレビュー/デバッグ用)
}

/** シートを4分割し、各セルを512pxに拡大して返す (SHEET_DIRECTIONS順) */
async function sliceSheet(sheetDataUrl: string): Promise<string[]> {
  const img = await loadImage(sheetDataUrl)
  return SHEET_DIRECTIONS.map((_, i) => {
    const canvas = document.createElement('canvas')
    canvas.width = SHEET
    canvas.height = SHEET
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, (i % 2) * CELL, Math.floor(i / 2) * CELL, CELL, CELL, 0, 0, SHEET, SHEET)
    return canvas.toDataURL('image/png')
  })
}

/**
 * 4方向ビューを1回のSD生成でまとめて作る。
 * OpenPose = 4方向骨格シート (構図の強制)、IP-Adapter = 元キャラ画像 (見た目の注入)。
 * ピクセル化時は元キャラのパレットを強制適用し、配色の同一性も担保する。
 */
export async function generateViewSheet(
  character: Character,
  modelName: string,
  models: { openpose: string; ipAdapter: string },
  seed: number,
): Promise<SheetGenResult> {
  const result = await poseFrame({
    prompt: buildTurnaroundPrompt(character.prompt, modelName),
    seed,
    steps: 28,
    cfgScale: 7,
    skeletonDataUrl: generateDirectionSheetSkeleton(),
    characterDataUrl: character.raw,
    // パラメータ比較実験の結果 (2026-07):
    // Balanced + weight0.9 だとLoRAの側面癖とIP-Adapterの参照向きに負けて
    // 全セルが右向き化する。CN優先 + 強weight で方向指示が通る。
    openposeWeight: 1.25,
    openposeControlMode: 'ControlNet is more important',
    ipAdapterWeight: 0.5, // 高すぎると参照画像の向きに全セルが引っ張られる
    openposeModel: models.openpose,
    ipAdapterModel: models.ipAdapter,
  })
  if (result.images.length === 0) throw new Error('方向シートの生成に失敗しました')

  const sheetRaw = `data:image/png;base64,${result.images[0]}`
  const cells = await sliceSheet(sheetRaw)
  const palette = character.paletteSize > 0 ? await extractPalette(character.small) : undefined

  const views: Partial<Record<Direction, DirectionView>> = {}
  for (let i = 0; i < SHEET_DIRECTIONS.length; i++) {
    const px = await pixelate(cells[i], character.gridSize, character.paletteSize, palette)
    views[SHEET_DIRECTIONS[i]] = { raw: cells[i], pixel: px.display, small: px.small, smallFull: px.smallFull }
  }
  return { views, sheetRaw }
}

/**
 * アクションの向きに合った参照画像(IP-Adapter用のraw)を返す。
 * 完全一致 → 近い方向 → 元画像 の順でフォールバック。
 */
export function pickViewForAction(character: Character, direction: Direction): string {
  const views = character.views ?? {}
  const direct = views[direction]
  if (direct) return direct.raw

  // シートが持つのは front/right/back/left の4方向なので、斜めは近い方向へ寄せる
  const fallbacks: Partial<Record<Direction, Direction[]>> = {
    'front-right': ['right', 'front'],
    'front-left': ['left', 'front'],
    'back-right': ['right', 'back'],
    'back-left': ['left', 'back'],
  }
  for (const fb of fallbacks[direction] ?? []) {
    const v = views[fb]
    if (v) return v.raw
  }
  return character.raw
}
