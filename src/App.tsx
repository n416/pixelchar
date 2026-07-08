import { useCallback, useEffect, useRef, useState } from 'react'
import type { ActionAnim, Candidate, Character, Direction, GenSettings } from './types'
import { getControlNetModels, getProgress, getStatus, poseFrame, txt2img } from './api/sd'
import { extractPalette, mirrorDataUrl, pixelate } from './lib/pixelate'
import { generateSkeletonFrames, getActionDirection } from './lib/skeleton'
import { ACTION_PRESETS, buildActionPrompt, buildCharacterPrompt } from './lib/prompts'
import { generateViewSheet, pickViewForAction } from './lib/views'
import { detectFacing } from './lib/facing'
import { uid } from './lib/id'
import type { ImportResult } from './lib/importImages'
import * as db from './lib/db'
import { StatusBadge } from './components/StatusBadge'
import { ModelSelector } from './components/ModelSelector'
import { CharacterCreator } from './components/CharacterCreator'
import { ImportPanel } from './components/ImportPanel'
import { CandidateGrid } from './components/CandidateGrid'
import { ActionPanel } from './components/ActionPanel'
import { DirectionViews } from './components/DirectionViews'
import { Gallery } from './components/Gallery'
import { NameDialog } from './components/NameDialog'
import { SpriteEditor } from './components/SpriteEditor'

// スプライト編集モーダル(SpriteEditor)に渡す内容。キャラ本体/方向ビュー/アクション
// フレームのどれを編集中かによらず、モーダル自体はこの形だけを知っていればよい。
interface EditorTarget {
  title: string
  small: string
  smallFull?: string
  onSave: (result: { small: string; display: string }) => void
}

export default function App() {
  const [characters, setCharacters] = useState<Character[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [animations, setAnimations] = useState<ActionAnim[]>([])
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [lastRequest, setLastRequest] = useState<{ description: string; settings: GenSettings } | null>(null)
  const [currentModel, setCurrentModel] = useState('')
  // 保存ダイアログ用: 保存待ちの候補を一時保持
  const [savingCandidate, setSavingCandidate] = useState<Candidate | null>(null)
  // スプライト編集モーダル用: 編集対象の種別によらず単一のstateで管理する
  const [editorTarget, setEditorTarget] = useState<EditorTarget | null>(null)

  const [charBusy, setCharBusy] = useState(false)
  const [charProgress, setCharProgress] = useState(0)
  const [animBusy, setAnimBusy] = useState(false)
  const [animProgress, setAnimProgress] = useState<{ current: number; total: number; jobProgress: number } | null>(
    null,
  )
  const [viewBusy, setViewBusy] = useState(false)
  const [viewProgress, setViewProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)

  // ControlNet の正式モデル名(ハッシュ付き)を起動時に解決してキャッシュ
  const cnModels = useRef<{ openpose: string; ipAdapter: string } | null>(null)

  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const busy = charBusy || animBusy || viewBusy

  useEffect(() => {
    db.getAllCharacters().then(setCharacters).catch(console.error)
    getStatus().then((s) => setCurrentModel(s.model))
    getControlNetModels()
      .then((list) => {
        const openpose = list.find((m) => m.includes('openpose')) ?? ''
        // plus版はパッチ単位の特徴を注入するため細部の保持力が高い。あれば優先する。
        // (命名は "ip-adapter-plus_sd15" と "ip-adapter_sd15_plus" の2系統が流通している)
        const ipAdapter =
          list.find((m) => m.includes('plus') && m.includes('sd15') && !m.includes('face')) ??
          list.find((m) => m.includes('ip-adapter_sd15') || m.includes('ip-adapter-plus')) ??
          ''
        cnModels.current = { openpose, ipAdapter }
      })
      .catch(() => {
        cnModels.current = null
      })
  }, [])

  useEffect(() => {
    if (!selectedId) {
      setAnimations([])
      return
    }
    db.getAnimations(selectedId).then(setAnimations).catch(console.error)
  }, [selectedId])

  const stopPolling = useCallback(() => {
    if (pollTimer.current) {
      clearInterval(pollTimer.current)
      pollTimer.current = null
    }
  }, [])

  const startPolling = useCallback(
    (onTick: (p: number) => void) => {
      stopPolling()
      pollTimer.current = setInterval(async () => onTick(await getProgress()), 800)
    },
    [stopPolling],
  )

  const handleGenerateCharacter = useCallback(
    async (description: string, settings: GenSettings) => {
      setError(null)
      setCharBusy(true)
      setCharProgress(0)
      setCandidates([])
      setLastRequest({ description, settings })
      startPolling(setCharProgress)
      try {
        const result = await txt2img({
          prompt: buildCharacterPrompt(description, currentModel),
          steps: settings.steps,
          cfgScale: settings.cfgScale,
          seed: settings.seed,
          batchSize: settings.batchSize,
        })
        const cands: Candidate[] = []
        for (let i = 0; i < result.images.length; i++) {
          const raw = `data:image/png;base64,${result.images[i]}`
          const px = await pixelate(raw, settings.gridSize, settings.paletteSize)
          cands.push({
            raw,
            pixel: px.display,
            small: px.small,
            smallFull: px.smallFull,
            seed: result.seeds[i] ?? -1,
          })
        }
        setCandidates(cands)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        stopPolling()
        setCharBusy(false)
        setCharProgress(0)
      }
    },
    [currentModel, startPolling, stopPolling],
  )

  // 保存ボタン押下時: ダイアログを表示する
  const handleSaveCandidate = useCallback(
    (c: Candidate) => {
      if (!lastRequest) return
      setSavingCandidate(c)
    },
    [lastRequest],
  )

  // ダイアログで名前確定後に実際に保存
  const confirmSave = useCallback(
    async (name: string) => {
      if (!savingCandidate || !lastRequest) return
      const char: Character = {
        id: uid(),
        name,
        prompt: lastRequest.description,
        seed: savingCandidate.seed,
        raw: savingCandidate.raw,
        pixel: savingCandidate.pixel,
        small: savingCandidate.small,
        smallFull: savingCandidate.smallFull,
        gridSize: lastRequest.settings.gridSize,
        paletteSize: lastRequest.settings.paletteSize,
        createdAt: Date.now(),
      }
      await db.putCharacter(char)
      setCharacters((prev) => [char, ...prev])
      setSelectedId(char.id)
      setSavingCandidate(null)
    },
    [savingCandidate, lastRequest],
  )

  // 画像インポート(ImportPanel)の取り込み確定処理: pixelate/パレットロック済みの下書きを
  // 受け取り、id/createdAtを払い出してDBへ保存する。保存後は該当キャラを選択状態にすれば、
  // アニメーション一覧は selectedId の useEffect が db.getAnimations 経由で読み込む。
  const handleImportImages = useCallback(async (result: ImportResult) => {
    const char: Character = { id: uid(), createdAt: Date.now(), ...result.character }
    await db.putCharacter(char)
    for (const draft of result.animations) {
      const anim: ActionAnim = { id: uid(), characterId: char.id, createdAt: Date.now(), ...draft }
      await db.putAnimation(anim)
    }
    setCharacters((prev) => [char, ...prev])
    setSelectedId(char.id)
  }, [])

  const handleDeleteCharacter = useCallback(
    async (id: string) => {
      await db.deleteCharacter(id)
      setCharacters((prev) => prev.filter((c) => c.id !== id))
      if (selectedId === id) setSelectedId(null)
    },
    [selectedId],
  )

  const selected = characters.find((c) => c.id === selectedId) ?? null

  // 4方向ビューをキャラシート方式(2x2グリッドを1回のSD生成)でまとめて生成する。
  // reroll=true なら別バリエーションを引くためシードをランダムにする。
  const handleGenerateViews = useCallback(
    async (reroll: boolean) => {
      if (!selected) return
      const models = cnModels.current
      if (!models || !models.openpose || !models.ipAdapter) {
        setError(
          'ControlNet の OpenPose / IP-Adapter モデルが見つかりません。WebUI に拡張とモデルが導入されているか確認してください。',
        )
        return
      }
      setError(null)
      setViewBusy(true)
      setViewProgress(0)
      startPolling(setViewProgress)
      try {
        const { views } = await generateViewSheet(selected, currentModel, models, reroll ? -1 : selected.seed)
        const updated: Character = { ...selected, views }
        await db.putCharacter(updated)
        setCharacters((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        stopPolling()
        setViewBusy(false)
        setViewProgress(0)
      }
    },
    [selected, currentModel, startPolling, stopPolling],
  )

  // 1コマ分を ControlNet OpenPose + IP-Adapter で生成する共通処理。
  // 一括生成(handleGenerateActions)とコマ単位リロール(handleRerollFrame)の両方で使う。
  // 進捗はポーリングで onProgress に流す。停止(stopPolling)は呼び出し側の finally に任せる。
  const generateFrame = useCallback(
    async (args: {
      prompt: string
      seed: number
      skeletonDataUrl: string
      characterDataUrl: string
      // trueなら参照画像をinit imageにしたimg2imgで生成する。
      // latentが参照の向きから出発するため左右反転がほぼ出なくなる
      // (顔なしキャラでは反転の自動検出が効かないので、この予防が実質的な主対策)。
      // denoise 0.75 はポーズ追従と向き固定の均衡点 (実験 2026-07)
      useInitImage: boolean
      models: { openpose: string; ipAdapter: string }
      onProgress: (p: number) => void
    }): Promise<string> => {
      args.onProgress(0)
      startPolling(args.onProgress)
      const result = await poseFrame({
        prompt: args.prompt,
        seed: args.seed,
        steps: 25,
        cfgScale: 7,
        skeletonDataUrl: args.skeletonDataUrl,
        characterDataUrl: args.characterDataUrl,
        openposeWeight: 1.0,
        ipAdapterWeight: 0.65,
        openposeModel: args.models.openpose,
        ipAdapterModel: args.models.ipAdapter,
        initImage: args.useInitImage ? { dataUrl: args.characterDataUrl, denoise: 0.75 } : undefined,
      })
      stopPolling()
      if (result.images.length === 0) throw new Error('フレームが返ってきませんでした')
      return `data:image/png;base64,${result.images[0]}`
    },
    [startPolling, stopPolling],
  )

  // generateFrame の結果をOpenPose逆解析で検証し、左右反転コマを検出したら
  // 別シードで引き直す共通処理。現行アクションは全て右向き想定なので、
  // 参照画像が方向ビュー由来(usesDirectionRef)のときだけ判定・リトライを行う
  // (元キャラの1枚絵参照では向きの基準が無いため対象外)。
  // 'unknown'(顔検出不能)はリトライしない(誤検出で正常コマを壊すのを防ぐため)。
  // 最大2回のリトライで直らなければそのまま採用し、手動の🔄リロールに委ねる。
  const correctFacing = useCallback(
    async (args: {
      prompt: string
      baseSeed: number
      nextSeed: (attempt: number) => number
      skeletonDataUrl: string
      characterDataUrl: string
      usesDirectionRef: boolean
      models: { openpose: string; ipAdapter: string }
      onProgress: (p: number) => void
    }): Promise<string> => {
      // 方向ビューがあるときは参照をinit imageにも使い(img2img)、向きを予防的に固定する
      let raw = await generateFrame({
        prompt: args.prompt,
        seed: args.baseSeed,
        skeletonDataUrl: args.skeletonDataUrl,
        characterDataUrl: args.characterDataUrl,
        useInitImage: args.usesDirectionRef,
        models: args.models,
        onProgress: args.onProgress,
      })
      if (!args.usesDirectionRef) return raw

      for (let attempt = 1; attempt <= 2; attempt++) {
        const facing = await detectFacing(raw)
        if (facing !== 'left') break
        raw = await generateFrame({
          prompt: args.prompt,
          seed: args.nextSeed(attempt),
          skeletonDataUrl: args.skeletonDataUrl,
          characterDataUrl: args.characterDataUrl,
          useInitImage: true,
          models: args.models,
          onProgress: args.onProgress,
        })
      }
      return raw
    },
    [generateFrame],
  )

  // ポーズ駆動: アクション毎に骨格を生成し、各コマを ControlNet OpenPose + IP-Adapter で描く。
  // 骨格がポーズを強制し、IP-Adapter が同一性を保つ。
  // 方向別ビューが設定されていれば、アクションの向きに合った参照画像を自動選択する。
  const handleGenerateActions = useCallback(
    async (actionIds: string[], frameCount: number) => {
      if (!selected) return
      const models = cnModels.current
      if (!models || !models.openpose || !models.ipAdapter) {
        setError(
          'ControlNet の OpenPose / IP-Adapter モデルが見つかりません。WebUI に拡張とモデルが導入されているか確認してください。',
        )
        return
      }
      setError(null)
      setAnimBusy(true)
      // 総コマ数で進捗を管理
      const total = actionIds.reduce((sum, id) => {
        const preset = ACTION_PRESETS.find((a) => a.id === id)
        return sum + (preset ? frameCount : 0)
      }, 0)
      let done = 0
      try {
        // 元キャラのパレットを全フレームに強制し、コマ間の色ブレを抑える
        const palette = selected.paletteSize > 0 ? await extractPalette(selected.small) : undefined
        for (const actionId of actionIds) {
          const preset = ACTION_PRESETS.find((a) => a.id === actionId)
          if (!preset) continue
          // 方向別ビューがあれば、アクションの向きに合った参照画像を使う
          const refImage = pickViewForAction(selected, getActionDirection(actionId))
          // 方向ビュー由来の参照画像のときだけ向き判定・リトライの対象にする
          const usesDirectionRef = refImage !== selected.raw
          const prompt = buildActionPrompt(selected.prompt, preset, currentModel)
          const skeletons = generateSkeletonFrames(actionId, frameCount)
          const frames: string[] = []
          const smallFrames: string[] = []
          const smallFullFrames: string[] = []
          for (let i = 0; i < skeletons.length; i++) {
            const raw = await correctFacing({
              prompt,
              // 同じシードで下地を揃え、同一性をさらに補強。リトライ時のみシードをずらす
              baseSeed: selected.seed,
              nextSeed: (attempt) => selected.seed + 7919 * attempt,
              skeletonDataUrl: skeletons[i],
              characterDataUrl: refImage,
              usesDirectionRef,
              models,
              onProgress: (p) => setAnimProgress({ current: done, total, jobProgress: p }),
            })
            const px = await pixelate(raw, selected.gridSize, selected.paletteSize, palette)
            frames.push(px.display)
            smallFrames.push(px.small)
            smallFullFrames.push(px.smallFull)
            done++
          }

          const anim: ActionAnim = {
            id: uid(),
            characterId: selected.id,
            actionId: preset.id,
            actionLabel: preset.label,
            frames,
            smallFrames,
            smallFullFrames,
            fps: 8,
            createdAt: Date.now(),
          }
          await db.putAnimation(anim)
          setAnimations((prev) => [
            ...prev.filter((a) => a.actionId !== preset.id || a.characterId !== selected.id),
            anim,
          ])
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        stopPolling()
        setAnimBusy(false)
        setAnimProgress(null)
      }
    },
    [selected, currentModel, correctFacing, stopPolling],
  )

  // コマ単位のリロール: 人間が見て気になったコマ(左右反転など)だけを
  // ランダムシードで引き直す。自動の反転検出(correctFacing)も併用するが、
  // 判定不能('unknown')なコマは棄権するため、最終的な受け皿としてこの手動
  // リロールも残す (実機検証 2026-07 の結果による)。
  const handleRerollFrame = useCallback(
    async (anim: ActionAnim, frameIndex: number) => {
      const character = characters.find((c) => c.id === anim.characterId)
      if (!character) return
      const preset = ACTION_PRESETS.find((a) => a.id === anim.actionId)
      if (!preset) return
      const models = cnModels.current
      if (!models || !models.openpose || !models.ipAdapter) {
        setError(
          'ControlNet の OpenPose / IP-Adapter モデルが見つかりません。WebUI に拡張とモデルが導入されているか確認してください。',
        )
        return
      }
      setError(null)
      setAnimBusy(true)
      try {
        // 生成時と同じ骨格列を再構築し、対象コマの骨格だけを使う
        const skeletons = generateSkeletonFrames(anim.actionId, anim.frames.length)
        const refImage = pickViewForAction(character, getActionDirection(anim.actionId))
        const raw = await correctFacing({
          prompt: buildActionPrompt(character.prompt, preset, currentModel),
          baseSeed: -1, // ランダムシードでリロールごとに違う結果を引く
          nextSeed: () => -1, // リトライ時も同様にランダムシードで単純に再抽選する
          skeletonDataUrl: skeletons[frameIndex],
          characterDataUrl: refImage,
          usesDirectionRef: refImage !== character.raw,
          models,
          onProgress: (p) => setAnimProgress({ current: 0, total: 1, jobProgress: p }),
        })
        // 一括生成時と同様に元キャラのパレットを強制し、他コマとの色ブレを防ぐ
        const palette = character.paletteSize > 0 ? await extractPalette(character.small) : undefined
        const px = await pixelate(raw, character.gridSize, character.paletteSize, palette)
        const frames = anim.frames.slice()
        const smallFrames = anim.smallFrames.slice()
        // 旧データ(smallFullFrames無し)の場合は空文字で埋めた配列を作る (空文字は復元ツール無効化と同じ扱い)
        const smallFullFrames = anim.smallFullFrames ? anim.smallFullFrames.slice() : anim.frames.map(() => '')
        frames[frameIndex] = px.display
        smallFrames[frameIndex] = px.small
        smallFullFrames[frameIndex] = px.smallFull
        const updated: ActionAnim = { ...anim, frames, smallFrames, smallFullFrames }
        await db.putAnimation(updated)
        setAnimations((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        stopPolling()
        setAnimBusy(false)
        setAnimProgress(null)
      }
    },
    [characters, currentModel, correctFacing, stopPolling],
  )

  // スプライト編集モーダルの保存結果を反映する。handleRerollFrame と同様に該当コマだけを
  // 差し替えた新オブジェクトを作ってDBに保存し、state を更新する。smallFullFrames は
  // 復元元として維持したいのでここでは触らない(スプレッドでそのまま引き継がれる)。
  const handleUpdateFrame = useCallback(
    async (anim: ActionAnim, frameIndex: number, images: { small: string; display: string }) => {
      const frames = anim.frames.slice()
      const smallFrames = anim.smallFrames.slice()
      frames[frameIndex] = images.display
      smallFrames[frameIndex] = images.small
      const updated: ActionAnim = { ...anim, frames, smallFrames }
      await db.putAnimation(updated)
      setAnimations((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
    },
    [],
  )

  // コマ単位の左右反転: 反転コマとして生成されてしまった画像を、人間が見て気付いた
  // 際に1クリックで直すためのもの。SD呼び出しは無く即時に処理できる。
  // smallFullFrames(復元元)も揃えて反転しないと、復元編集時に向きがズレてしまう。
  const handleFlipFrame = useCallback(
    async (anim: ActionAnim, frameIndex: number) => {
      const frames = anim.frames.slice()
      const smallFrames = anim.smallFrames.slice()
      frames[frameIndex] = await mirrorDataUrl(frames[frameIndex])
      smallFrames[frameIndex] = await mirrorDataUrl(smallFrames[frameIndex])
      const smallFullFrames = anim.smallFullFrames ? anim.smallFullFrames.slice() : undefined
      if (smallFullFrames?.[frameIndex]) {
        smallFullFrames[frameIndex] = await mirrorDataUrl(smallFullFrames[frameIndex])
      }
      const updated: ActionAnim = { ...anim, frames, smallFrames, ...(smallFullFrames ? { smallFullFrames } : {}) }
      await db.putAnimation(updated)
      setAnimations((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
    },
    [],
  )

  const handleDeleteAnim = useCallback(async (id: string) => {
    await db.deleteAnimation(id)
    setAnimations((prev) => prev.filter((a) => a.id !== id))
  }, [])

  // ギャラリーの✏️編集: キャラ本体のsmall/pixelをスプライト編集モーダルで更新する
  const handleEditCharacter = useCallback(async (character: Character) => {
    // 旧データにはsmallFullが無いが、rawからその場で再計算すれば復元ツールが使える
    let smallFull = character.smallFull
    if (!smallFull && character.raw) {
      try {
        smallFull = (await pixelate(character.raw, character.gridSize, character.paletteSize)).smallFull
      } catch {
        /* 計算に失敗しても編集(消去のみ)は続行できる */
      }
    }
    const backfilled = smallFull
    setEditorTarget({
      title: `${character.name} を編集`,
      small: character.small,
      smallFull,
      onSave: async (result) => {
        // 後付け計算したsmallFullも保存してキャッシュする
        const updated: Character = { ...character, small: result.small, pixel: result.display, smallFull: backfilled }
        await db.putCharacter(updated)
        setCharacters((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
        setEditorTarget(null)
      },
    })
  }, [])

  // 方向別ビューの✏️編集: 該当方向のsmall/pixelを更新する
  const handleEditView = useCallback(
    async (direction: Direction) => {
      if (!selected) return
      const view = selected.views?.[direction]
      if (!view) return
      // 旧データにはsmallFullが無いが、rawからその場で再計算すれば復元ツールが使える
      // (生成時と同じく元キャラのパレットで減色して色を揃える)
      let smallFull = view.smallFull
      if (!smallFull && view.raw) {
        try {
          const palette = selected.paletteSize > 0 ? await extractPalette(selected.small) : undefined
          smallFull = (await pixelate(view.raw, selected.gridSize, selected.paletteSize, palette)).smallFull
        } catch {
          /* 計算に失敗しても編集(消去のみ)は続行できる */
        }
      }
      const backfilled = smallFull
      setEditorTarget({
        title: `${selected.name} — ${direction} を編集`,
        small: view.small,
        smallFull,
        onSave: async (result) => {
          // 後付け計算したsmallFullも保存してキャッシュする
          const updatedView = { ...view, small: result.small, pixel: result.display, smallFull: backfilled }
          const updated: Character = { ...selected, views: { ...selected.views, [direction]: updatedView } }
          await db.putCharacter(updated)
          setCharacters((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
          setEditorTarget(null)
        },
      })
    },
    [selected],
  )

  // 方向別ビューの左右反転: 反転生成されてしまったビューを1クリックで直す。
  // raw はアクション生成時のIP-Adapter参照に使われるため、見た目(pixel/small)だけでなく
  // raw も反転しておかないと後段のアクション生成が逆向きの参照画像を使ってしまう。
  const handleFlipView = useCallback(
    async (direction: Direction) => {
      if (!selected) return
      const view = selected.views?.[direction]
      if (!view) return
      const flippedView = {
        ...view,
        raw: await mirrorDataUrl(view.raw),
        pixel: await mirrorDataUrl(view.pixel),
        small: await mirrorDataUrl(view.small),
        ...(view.smallFull ? { smallFull: await mirrorDataUrl(view.smallFull) } : {}),
      }
      const updated: Character = { ...selected, views: { ...selected.views, [direction]: flippedView } }
      await db.putCharacter(updated)
      setCharacters((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
    },
    [selected],
  )

  // アクションフレームの✏️編集: 該当コマのsmall/displayを更新する (保存処理はhandleUpdateFrameを流用)
  const handleEditFrame = useCallback(
    (anim: ActionAnim, frameIndex: number) => {
      setEditorTarget({
        title: `${anim.actionLabel} — フレーム${frameIndex + 1} を編集`,
        small: anim.smallFrames[frameIndex],
        smallFull: anim.smallFullFrames?.[frameIndex],
        onSave: async (result) => {
          await handleUpdateFrame(anim, frameIndex, result)
          setEditorTarget(null)
        },
      })
    },
    [handleUpdateFrame],
  )

  return (
    <div className="app">
      <header className="header">
        <h1>
          <span className="logo">▦</span> PixelChar
        </h1>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <ModelSelector current={currentModel} disabled={busy} onChanged={setCurrentModel} />
          <StatusBadge />
        </div>
      </header>

      {error && (
        <div className="error-banner" onClick={() => setError(null)}>
          ⚠ {error}（クリックで閉じる）
        </div>
      )}

      <main className="main">
        <div className="col">
          <CharacterCreator busy={charBusy} progress={charProgress} onGenerate={handleGenerateCharacter} />
          <ImportPanel onImport={handleImportImages} onError={setError} />
          <Gallery
            characters={characters}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onDelete={handleDeleteCharacter}
            onEdit={handleEditCharacter}
          />
        </div>
        <div className="col">
          <CandidateGrid candidates={candidates} gridSize={lastRequest?.settings.gridSize ?? 64} onSave={handleSaveCandidate} />
          {selected ? (
            <>
              <DirectionViews
                character={selected}
                busy={busy}
                generating={viewBusy}
                progress={viewProgress}
                onGenerate={handleGenerateViews}
                onEditView={handleEditView}
                onFlipView={handleFlipView}
              />
              <ActionPanel
                character={selected}
                animations={animations}
                busy={animBusy}
                progress={animProgress}
                onGenerate={handleGenerateActions}
                onDeleteAnim={handleDeleteAnim}
                onRerollFrame={handleRerollFrame}
                onEditFrame={handleEditFrame}
                onFlipFrame={handleFlipFrame}
              />
            </>
          ) : (
            <div className="panel welcome">
              <h2>{candidates.length > 0 ? '👇 キャラクターを保存してください' : 'ようこそ 👾'}</h2>
              {candidates.length > 0 ? (
                <p>上の生成結果から気に入ったキャラクターの「💾 保存」ボタンを押すと、アクション生成に進めます。</p>
              ) : (
                <>
                  <p>
                    左のフォームでキャラクターを生成 → 保存すると、ここでアクション（歩く・攻撃など）の
                    アニメーションを生成できます。
                  </p>
                  <p className="hint">※ 初回生成時はモデル読み込みのため30秒ほどかかることがあります。</p>
                </>
              )}
            </div>
          )}
        </div>
      </main>

      {savingCandidate && lastRequest && (
        <NameDialog
          defaultValue={lastRequest.description.split(' ')[0]}
          onConfirm={confirmSave}
          onCancel={() => setSavingCandidate(null)}
        />
      )}

      {editorTarget && (
        <SpriteEditor
          title={editorTarget.title}
          small={editorTarget.small}
          smallFull={editorTarget.smallFull}
          onSave={editorTarget.onSave}
          onCancel={() => setEditorTarget(null)}
        />
      )}
    </div>
  )
}
