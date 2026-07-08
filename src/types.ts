export interface GenSettings {
  steps: number
  cfgScale: number
  seed: number // -1 = ランダム
  gridSize: number // ドット解像度 (例: 64 → 64x64)
  paletteSize: number // 0 = 減色なし
  batchSize: number
}

export interface Candidate {
  raw: string // SDが出力した512pxのdataURL
  pixel: string // ピクセル化後の表示用dataURL (512pxにNN拡大済み)
  small: string // ネイティブ解像度のdataURL (gridSize x gridSize)
  smallFull: string // 背景・影を透過する前の完全版 (スプライト編集の復元用)
  seed: number
}

// 方向ごとの参照画像 (IP-Adapter用)
// 非対称キャラは左右反転不可のため、各方向ごとにネイティブ生成した基準が必要
export type Direction =
  | 'front'
  | 'front-right'
  | 'right'
  | 'back-right'
  | 'back'
  | 'back-left'
  | 'left'
  | 'front-left'

// 最小構成で必要な3方向
export const CORE_DIRECTIONS: Direction[] = ['front-right', 'right', 'left']

export interface DirectionView {
  raw: string // SD出力の512px dataURL
  pixel: string // ピクセル化後の表示用dataURL
  small: string // ネイティブ解像度
  smallFull?: string // 透過前の完全版 (スプライト編集の復元用、後方互換のためオプショナル)
}

export interface Character {
  id: string
  name: string
  prompt: string // ユーザーが入力したキャラ説明 (英語)
  seed: number
  raw: string
  pixel: string
  small: string
  smallFull?: string // 透過前の完全版 (スプライト編集の復元用、後方互換のためオプショナル)
  gridSize: number
  paletteSize: number
  createdAt: number
  views?: Partial<Record<Direction, DirectionView>> // 方向別参照画像 (オプショナルで後方互換)
}

export interface ActionAnim {
  id: string
  characterId: string
  actionId: string
  actionLabel: string
  frames: string[] // 表示用dataURL (NN拡大済み)
  smallFrames: string[] // ネイティブ解像度
  smallFullFrames?: string[] // 各フレームの透過前完全版 (スプライト編集の復元用、後方互換のためオプショナル)
  fps: number
  createdAt: number
}
