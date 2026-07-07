// 方向別参照画像の生成ユーティリティ。
// 元キャラの画像をIP-Adapterで参照しつつ、方向指示プロンプトで向きだけ変えて生成する。
//
// 非対称キャラ（マント・鎧・武器等）は左右反転不可のため、
// 各方向をネイティブに生成する必要がある。

import type { Character, Direction, DirectionView } from '../types'
import { directionView } from '../api/sd'
import { buildDirectionPrompt } from './prompts'
import { pixelate } from './pixelate'

export interface ViewGenProgress {
  current: number
  total: number
  direction: Direction
}

/**
 * 指定方向の参照画像を1枚生成する。
 * 元キャラの画像をIP-Adapterの参照に使い、プロンプトで向きだけ変える。
 */
export async function generateDirectionView(
  character: Character,
  direction: Direction,
  modelName: string,
  ipAdapterModel: string,
): Promise<DirectionView> {
  const prompt = buildDirectionPrompt(character.prompt, direction, modelName)
  const result = await directionView({
    prompt,
    seed: character.seed,
    steps: 28,
    cfgScale: 7,
    characterDataUrl: character.raw, // 元キャラ画像をIP-Adapterの参照に使う
    ipAdapterWeight: 0.7, // 見た目を保ちつつ、方向指示にも従わせるバランス
    ipAdapterModel,
  })
  if (result.images.length === 0) {
    throw new Error(`方向「${direction}」の画像生成に失敗しました`)
  }
  const raw = `data:image/png;base64,${result.images[0]}`
  const px = await pixelate(raw, character.gridSize, character.paletteSize)
  return { raw, pixel: px.display, small: px.small }
}

/**
 * 複数方向の参照画像をまとめて生成する。
 * 元キャラの画像をIP-Adapterで参照し、各方向の立ち絵を生成。
 * 進捗コールバックを受け取り、UIで進捗を表示できる。
 */
export async function generateDirectionViews(
  character: Character,
  directions: Direction[],
  modelName: string,
  ipAdapterModel: string,
  onProgress?: (progress: ViewGenProgress) => void,
): Promise<Partial<Record<Direction, DirectionView>>> {
  const views: Partial<Record<Direction, DirectionView>> = { ...character.views }

  for (let i = 0; i < directions.length; i++) {
    const dir = directions[i]
    onProgress?.({ current: i, total: directions.length, direction: dir })

    const view = await generateDirectionView(
      character,
      dir,
      modelName,
      ipAdapterModel,
    )
    views[dir] = view
  }

  onProgress?.({ current: directions.length, total: directions.length, direction: directions[directions.length - 1] })
  return views
}

/**
 * アクションの向きに最適なビューを選んで、IP-Adapter用の参照画像(raw dataURL)を返す。
 * ビューが設定されていなければ既存のraw(初回生成画像)にフォールバック。
 */
export function pickViewForAction(character: Character, actionDirection: Direction): string {
  const view = character.views?.[actionDirection]
  if (view) return view.raw

  // フォールバック順: 近い方向を探す
  const fallbackOrder: Record<Direction, Direction[]> = {
    'right': ['front-right', 'back-right'],
    'left': ['front-left', 'back-left'],
    'front': ['front-right', 'front-left'],
    'back': ['back-right', 'back-left'],
    'front-right': ['front', 'right'],
    'front-left': ['front', 'left'],
    'back-right': ['back', 'right'],
    'back-left': ['back', 'left'],
  }

  for (const fallback of (fallbackOrder[actionDirection] ?? [])) {
    const fbView = character.views?.[fallback]
    if (fbView) return fbView.raw
  }

  // 最終フォールバック: 初回生成画像
  return character.raw
}
