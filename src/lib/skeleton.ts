// OpenPose (COCO 18関節) 形式の骨格画像をブラウザCanvasで生成する。
// ControlNet openpose にプリプロセッサ無し(module:"none")で渡す想定なので、
// OpenPose標準の関節カラー・ボーンカラーを厳密に再現する必要がある。
//
// 各アクションは関節キーフレーム(位相 0..1 の関数)で定義し、frameCount 枚に展開する。
// 側面(右向き)視のゲームキャラを想定。左向きは水平反転で生成。

import type { Direction } from '../types'

const CANVAS = 512

// COCO 18 keypoints の並び (OpenPose標準)
// 0:nose 1:neck 2:Rsho 3:Relb 4:Rwri 5:Lsho 6:Lelb 7:Lwri
// 8:Rhip 9:Rknee 10:Rank 11:Lhip 12:Lknee 13:Lank 14:Reye 15:Leye 16:Rear 17:Lear
type Pt = [number, number] // 正規化なしのピクセル座標 (512基準)
// undefined = そのキーポイントが見えない (背面ビューの顔など)。OpenPoseの欠損表現に対応。
type Pose = (Pt | undefined)[]

// OpenPose標準の関節色 (index順)
const KP_COLORS = [
  '#ff0000', '#ff5500', '#ffaa00', '#ffff00', '#aaff00', '#55ff00', '#00ff00',
  '#00ff55', '#00ffaa', '#00ffff', '#00aaff', '#0055ff', '#0000ff', '#5500ff',
  '#aa00ff', '#ff00ff', '#ff00aa', '#ff0055',
]

// ボーン (接続ペア) と色。OpenPoseの標準19本
const LIMBS: { a: number; b: number; color: string }[] = [
  { a: 1, b: 2, color: '#ff0000' },
  { a: 1, b: 5, color: '#ff5500' },
  { a: 2, b: 3, color: '#ffaa00' },
  { a: 3, b: 4, color: '#ffff00' },
  { a: 5, b: 6, color: '#aaff00' },
  { a: 6, b: 7, color: '#55ff00' },
  { a: 1, b: 8, color: '#00ff00' },
  { a: 8, b: 9, color: '#00ff55' },
  { a: 9, b: 10, color: '#00ffaa' },
  { a: 1, b: 11, color: '#00ffff' },
  { a: 11, b: 12, color: '#00aaff' },
  { a: 12, b: 13, color: '#0055ff' },
  { a: 1, b: 0, color: '#0000ff' },
  { a: 0, b: 14, color: '#5500ff' },
  { a: 14, b: 16, color: '#aa00ff' },
  { a: 0, b: 15, color: '#ff00ff' },
  { a: 15, b: 17, color: '#ff00aa' },
]

// 基準となる直立ポーズ(側面右向き)。頭身は openpose が効きやすいよう等身高めにとる。
// 画面中央、足元が下部に来るよう配置。
function basePose(): Pt[] {
  const cx = 256
  return [
    [cx + 6, 120], // 0 nose (少し前=右)
    [cx, 150], // 1 neck
    [cx - 4, 155], // 2 Rsho
    [cx - 6, 205], // 3 Relb
    [cx - 6, 255], // 4 Rwri
    [cx + 4, 155], // 5 Lsho
    [cx + 6, 205], // 6 Lelb
    [cx + 6, 255], // 7 Lwri
    [cx - 3, 250], // 8 Rhip
    [cx - 3, 320], // 9 Rknee
    [cx - 3, 390], // 10 Rank
    [cx + 3, 250], // 11 Lhip
    [cx + 3, 320], // 12 Lknee
    [cx + 3, 390], // 13 Lank
    [cx + 9, 114], // 14 Reye
    [cx + 3, 114], // 15 Leye
    [cx + 10, 118], // 16 Rear
    [cx - 2, 118], // 17 Lear
  ]
}

type PoseFn = (t: number) => Pt[] // t = 0..1 (アクション内の位相)

function clonePose(): Pt[] {
  return basePose().map((p) => [p[0], p[1]] as Pt)
}

// 脚を股関節中心に angle(度) 回転、膝から下を kneeBend(度) 追加で曲げる
function swingLeg(pose: Pt[], hip: number, knee: number, ank: number, thighDeg: number, shinDeg: number) {
  const rad = (d: number) => (d * Math.PI) / 180
  const [hx, hy] = pose[hip]
  const thighLen = 70
  const shinLen = 70
  const ka: Pt = [hx + Math.sin(rad(thighDeg)) * thighLen, hy + Math.cos(rad(thighDeg)) * thighLen]
  const totalShin = thighDeg + shinDeg
  const aa: Pt = [ka[0] + Math.sin(rad(totalShin)) * shinLen, ka[1] + Math.cos(rad(totalShin)) * shinLen]
  pose[knee] = ka
  pose[ank] = aa
}

function swingArm(pose: Pt[], sho: number, elb: number, wri: number, upperDeg: number, foreDeg: number) {
  const rad = (d: number) => (d * Math.PI) / 180
  const [sx, sy] = pose[sho]
  const upperLen = 50
  const foreLen = 50
  const ea: Pt = [sx + Math.sin(rad(upperDeg)) * upperLen, sy + Math.cos(rad(upperDeg)) * upperLen]
  const total = upperDeg + foreDeg
  const wa: Pt = [ea[0] + Math.sin(rad(total)) * foreLen, ea[1] + Math.cos(rad(total)) * foreLen]
  pose[elb] = ea
  pose[wri] = wa
}

// 全身の上下動 (歩行/走行のバウンス)
function bounce(pose: Pt[], dy: number) {
  for (const p of pose) p[1] += dy
}

const POSES: Record<string, PoseFn> = {
  idle: (t) => {
    const pose = clonePose()
    const breathe = Math.sin(t * Math.PI * 2) * 2
    bounce(pose, breathe)
    swingArm(pose, 2, 3, 4, 8, 10)
    swingArm(pose, 5, 6, 7, 8, 10)
    swingLeg(pose, 8, 9, 10, 2, 4)
    swingLeg(pose, 11, 12, 13, -2, 4)
    return pose
  },
  walk: (t) => {
    const pose = clonePose()
    const phase = t * Math.PI * 2
    // cos基準: t=0で脚が最大に開く(接地)、t=0.5で左右反転。両脚は常に逆位相。
    const legA = Math.cos(phase) * 30
    const legB = Math.cos(phase + Math.PI) * 30
    // 前方スイング中(角度が増加=−sinが正)に膝を持ち上げる。sinは奇関数なので
    // t↔(1−t)の時間対称性が崩れ、全コマが別ポーズになる。
    const liftA = Math.max(0, -Math.sin(phase)) * 40
    const liftB = Math.max(0, -Math.sin(phase + Math.PI)) * 40
    swingLeg(pose, 8, 9, 10, legA, 10 + liftA + Math.max(0, -legA) * 0.4)
    swingLeg(pose, 11, 12, 13, legB, 10 + liftB + Math.max(0, -legB) * 0.4)
    // 腕は脚と逆
    swingArm(pose, 2, 3, 4, -legA * 0.8, 15)
    swingArm(pose, 5, 6, 7, -legB * 0.8, 15)
    bounce(pose, -Math.abs(Math.sin(phase * 2)) * 6)
    return pose
  },
  run: (t) => {
    const pose = clonePose()
    const phase = t * Math.PI * 2
    const legA = Math.cos(phase) * 45
    const legB = Math.cos(phase + Math.PI) * 45
    const liftA = Math.max(0, -Math.sin(phase)) * 60
    const liftB = Math.max(0, -Math.sin(phase + Math.PI)) * 60
    swingLeg(pose, 8, 9, 10, legA, 25 + liftA + Math.max(0, -legA) * 0.6)
    swingLeg(pose, 11, 12, 13, legB, 25 + liftB + Math.max(0, -legB) * 0.6)
    swingArm(pose, 2, 3, 4, -legA - 20, 55)
    swingArm(pose, 5, 6, 7, -legB - 20, 55)
    // 前傾
    pose[0][0] += 14
    pose[1][0] += 8
    bounce(pose, -Math.abs(Math.sin(phase * 2)) * 12)
    return pose
  },
  attack: (t) => {
    const pose = clonePose()
    // 振りかぶり→振り下ろし
    const swing = -120 + t * 200 // 上から前へ
    swingArm(pose, 5, 6, 7, swing, 10)
    swingArm(pose, 2, 3, 4, 20, 20)
    swingLeg(pose, 8, 9, 10, 18, 12)
    swingLeg(pose, 11, 12, 13, -12, 20)
    return pose
  },
  jump: (t) => {
    const pose = clonePose()
    // 沈み込み(t≈0)→跳躍上昇→頂点→落下→着地沈み込み(t≈1) の非対称アーク。
    // 高さのピークを中央より少し前にずらして上昇/落下を別ポーズにする。
    const up = Math.sin(Math.min(1, t * 1.15) * Math.PI) * 100
    const crouch = t < 0.2 ? (0.2 - t) / 0.2 : t > 0.85 ? (t - 0.85) / 0.15 : 0
    bounce(pose, -up + crouch * 28)
    const tuck = (up / 100) * 45
    swingLeg(pose, 8, 9, 10, 15 + crouch * 18, tuck + crouch * 40 + 15)
    swingLeg(pose, 11, 12, 13, -15 - crouch * 8, tuck + crouch * 40 + 15)
    swingArm(pose, 2, 3, 4, -70 * (up / 100) + crouch * 90, 10)
    swingArm(pose, 5, 6, 7, -70 * (up / 100) + crouch * 90, 10)
    return pose
  },
  hurt: (t) => {
    const pose = clonePose()
    // のけぞり
    const back = Math.sin(t * Math.PI) * 25
    pose[0][0] -= back
    pose[1][0] -= back * 0.5
    swingArm(pose, 2, 3, 4, -40, -20)
    swingArm(pose, 5, 6, 7, -40, -20)
    swingLeg(pose, 8, 9, 10, -10, 15)
    swingLeg(pose, 11, 12, 13, 15, 15)
    bounce(pose, -Math.sin(t * Math.PI) * 8)
    return pose
  },
  down: (t) => {
    const pose = clonePose()
    // 徐々に倒れる: 全体を前に倒し込む(簡易的に上半身を前へ、しゃがむ)
    const fall = t
    bounce(pose, fall * 60)
    pose[0][0] += fall * 40
    pose[1][0] += fall * 25
    pose[2][0] += fall * 20
    pose[5][0] += fall * 20
    swingLeg(pose, 8, 9, 10, 40 * fall, 40 * fall)
    swingLeg(pose, 11, 12, 13, 40 * fall, 40 * fall)
    return pose
  },
  magic: (t) => {
    const pose = clonePose()
    // 両手を前に掲げる詠唱
    const raise = Math.sin(t * Math.PI * 2) * 10
    swingArm(pose, 2, 3, 4, 80 + raise, -30)
    swingArm(pose, 5, 6, 7, 80 - raise, -30)
    swingLeg(pose, 8, 9, 10, 10, 12)
    swingLeg(pose, 11, 12, 13, -10, 12)
    return pose
  },
}

function drawPose(ctx: CanvasRenderingContext2D, pose: Pose) {
  // ボーン (半透明の太線)
  ctx.globalAlpha = 0.7
  ctx.lineWidth = 8
  for (const limb of LIMBS) {
    const pa = pose[limb.a]
    const pb = pose[limb.b]
    if (!pa || !pb) continue
    ctx.strokeStyle = limb.color
    ctx.beginPath()
    ctx.moveTo(pa[0], pa[1])
    ctx.lineTo(pb[0], pb[1])
    ctx.stroke()
  }

  // 関節 (不透明の円)
  ctx.globalAlpha = 1
  for (let i = 0; i < pose.length; i++) {
    const p = pose[i]
    if (!p) continue
    ctx.fillStyle = KP_COLORS[i]
    ctx.beginPath()
    ctx.arc(p[0], p[1], 5, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawSkeleton(pose: Pose): string {
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS
  canvas.height = CANVAS
  const ctx = canvas.getContext('2d')!
  // OpenPoseは黒背景
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, CANVAS, CANVAS)
  drawPose(ctx, pose)
  return canvas.toDataURL('image/png')
}

export function hasSkeleton(actionId: string): boolean {
  return actionId in POSES
}

// 各アクションがどの方向の参照画像を必要とするかのマッピング。
// アクション生成時にこの方向に合った参照をIP-Adapterに渡す。
const ACTION_DIRECTION: Record<string, Direction> = {
  idle: 'front-right', // 3/4ビュー的な待機
  walk: 'right',
  run: 'right',
  attack: 'right',
  jump: 'right',
  magic: 'front-right',
  hurt: 'right',
  down: 'right',
}

/** アクションが必要とする参照方向を返す */
export function getActionDirection(actionId: string): Direction {
  return ACTION_DIRECTION[actionId] ?? 'right'
}

/** 骨格の左右反転。左向きアニメの骨格生成に使用。 */
function mirrorSkeleton(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = CANVAS
      canvas.height = CANVAS
      const ctx = canvas.getContext('2d')!
      // 水平反転して描画
      ctx.translate(CANVAS, 0)
      ctx.scale(-1, 1)
      ctx.drawImage(img, 0, 0)
      resolve(canvas.toDataURL('image/png'))
    }
    img.src = dataUrl
  })
}

/** アクションを frameCount 枚の骨格画像(dataURL)に展開する */
export function generateSkeletonFrames(actionId: string, frameCount: number): string[] {
  const fn = POSES[actionId] ?? POSES.idle
  const frames: string[] = []
  for (let i = 0; i < frameCount; i++) {
    // ループ系はt=1でt=0に戻るよう i/frameCount、非ループ(attack/jump/down)は i/(frameCount-1)
    const looping = ['walk', 'run', 'idle', 'magic'].includes(actionId)
    const t = looping ? i / frameCount : i / Math.max(1, frameCount - 1)
    frames.push(drawSkeleton(fn(t)))
  }
  return frames
}

/** 左向き版の骨格フレームを生成（右向きを水平反転） */
export async function generateMirroredSkeletonFrames(actionId: string, frameCount: number): Promise<string[]> {
  const rightFrames = generateSkeletonFrames(actionId, frameCount)
  return Promise.all(rightFrames.map(mirrorSkeleton))
}

/** デバッグ用: 単一フレームの骨格を返す */
export function generateSingleSkeleton(actionId: string, t: number): string {
  const fn = POSES[actionId] ?? POSES.idle
  return drawSkeleton(fn(t))
}

// ---- 方向別ビュー用の骨格シート ----
// 4方向の直立ポーズを2x2グリッドの1枚に描き、ControlNetに
// 「各セルに同一キャラを1体ずつ」という構図を強制させる。
// SD1.5が非ネイティブ構図で起こすキャラ融合・複製はこれで抑えられる。

/** シートのセル順 (左上→右上→左下→右下) */
export const SHEET_DIRECTIONS: Direction[] = ['front', 'right', 'back', 'left']

// 正面向きの直立ポーズ。OpenPoseの慣例では、視聴者に向いた人物の
// 右半身(R系キーポイント)は画像の左側に写る。
function frontPose(): Pose {
  const cx = 256
  return [
    [cx, 118], // 0 nose
    [cx, 150], // 1 neck
    [cx - 30, 157], // 2 Rsho (画像左)
    [cx - 36, 207], // 3 Relb
    [cx - 38, 257], // 4 Rwri
    [cx + 30, 157], // 5 Lsho
    [cx + 36, 207], // 6 Lelb
    [cx + 38, 257], // 7 Lwri
    [cx - 17, 252], // 8 Rhip
    [cx - 18, 322], // 9 Rknee
    [cx - 18, 392], // 10 Rank
    [cx + 17, 252], // 11 Lhip
    [cx + 18, 322], // 12 Lknee
    [cx + 18, 392], // 13 Lank
    [cx - 8, 110], // 14 Reye
    [cx + 8, 110], // 15 Leye
    [cx - 16, 116], // 16 Rear
    [cx + 16, 116], // 17 Lear
  ]
}

function mirrorPose(pose: Pose): Pose {
  return pose.map((p) => (p ? ([512 - p[0], p[1]] as Pt) : undefined))
}

// 背面向き: 右半身が画像の右側に写り、鼻・目は見えない(耳のみ残す)。
// 顔キーポイントの欠損が、ControlNetに前後どちら向きかを伝える最重要シグナル。
function backPose(): Pose {
  const pose = mirrorPose(frontPose())
  pose[0] = undefined // nose
  pose[14] = undefined // Reye
  pose[15] = undefined // Leye
  return pose
}

const DIRECTION_POSES: Partial<Record<Direction, () => Pose>> = {
  front: frontPose,
  right: basePose,
  back: backPose,
  left: () => mirrorPose(basePose()),
}

/** 4方向の直立骨格を2x2グリッドに描いた1枚のOpenPose control画像 (512x512) */
export function generateDirectionSheetSkeleton(): string {
  const cell = CANVAS / 2
  // セルに対する人物の占有率。小さい骨格はControlNetに無視されやすいので大きめに取る
  const fill = 0.86
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS
  canvas.height = CANVAS
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, CANVAS, CANVAS)
  SHEET_DIRECTIONS.forEach((dir, i) => {
    const poseFn = DIRECTION_POSES[dir]
    if (!poseFn) return
    const pose = poseFn()
    const pts = pose.filter((p): p is Pt => !!p)
    const xs = pts.map((p) => p[0])
    const ys = pts.map((p) => p[1])
    // 骨格には頭頂・足先が無い(鼻/足首まで)ので、その分の余白を足してからセルに収める
    const top = Math.min(...ys) - 30
    const bottom = Math.max(...ys) + 14
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    const s = (cell * fill) / (bottom - top)
    ctx.save()
    ctx.translate(
      (i % 2) * cell + cell / 2 - cx * s,
      Math.floor(i / 2) * cell + (cell - (bottom - top) * s) / 2 - top * s,
    )
    ctx.scale(s, s)
    drawPose(ctx, pose)
    ctx.restore()
  })
  return canvas.toDataURL('image/png')
}
