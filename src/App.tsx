import { useCallback, useEffect, useRef, useState } from 'react'
import type { ActionAnim, Candidate, Character, Direction, GenSettings } from './types'
import { getControlNetModels, getProgress, getStatus, poseFrame, txt2img } from './api/sd'
import { pixelate } from './lib/pixelate'
import { generateSkeletonFrames } from './lib/skeleton'
import { getActionDirection } from './lib/skeleton'
import { ACTION_PRESETS, buildActionPrompt, buildCharacterPrompt } from './lib/prompts'
import { generateDirectionViews, pickViewForAction } from './lib/views'
import type { ViewGenProgress } from './lib/views'
import * as db from './lib/db'
import { StatusBadge } from './components/StatusBadge'
import { ModelSelector } from './components/ModelSelector'
import { CharacterCreator } from './components/CharacterCreator'
import { CandidateGrid } from './components/CandidateGrid'
import { ActionPanel } from './components/ActionPanel'
import { Gallery } from './components/Gallery'
import { DirectionViews } from './components/DirectionViews'
import { NameDialog } from './components/NameDialog'

function uid() {
  return crypto.randomUUID()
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

  const [charBusy, setCharBusy] = useState(false)
  const [charProgress, setCharProgress] = useState(0)
  const [animBusy, setAnimBusy] = useState(false)
  const [animProgress, setAnimProgress] = useState<{ current: number; total: number; jobProgress: number } | null>(
    null,
  )
  const [error, setError] = useState<string | null>(null)

  // 方向別ビュー生成の状態
  const [viewBusy, setViewBusy] = useState(false)
  const [viewProgress, setViewProgress] = useState<ViewGenProgress | null>(null)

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
        const ipAdapter = list.find((m) => m.includes('ip-adapter_sd15') || m.includes('ip-adapter-plus')) ?? ''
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
          cands.push({ raw, pixel: px.display, small: px.small, seed: result.seeds[i] ?? -1 })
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

  const handleDeleteCharacter = useCallback(
    async (id: string) => {
      await db.deleteCharacter(id)
      setCharacters((prev) => prev.filter((c) => c.id !== id))
      if (selectedId === id) setSelectedId(null)
    },
    [selectedId],
  )

  const selected = characters.find((c) => c.id === selectedId) ?? null

  // 方向別ビューの生成ハンドラー (複数方向をまとめて生成)
  const handleGenerateViews = useCallback(
    async (directions: Direction[]) => {
      if (!selected) return
      const models = cnModels.current
      if (!models?.ipAdapter) {
        setError('ControlNet の IP-Adapter モデルが見つかりません。WebUI に拡張とモデルが導入されているか確認してください。')
        return
      }
      setError(null)
      setViewBusy(true)
      try {
        const views = await generateDirectionViews(
          selected,
          directions,
          currentModel,
          models.ipAdapter,
          setViewProgress,
        )
        const updated: Character = { ...selected, views }
        await db.putCharacter(updated)
        setCharacters((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setViewBusy(false)
        setViewProgress(null)
      }
    },
    [selected, currentModel],
  )

  // 単一方向のビュー生成/再生成
  const handleGenerateSingleView = useCallback(
    async (direction: Direction) => {
      if (!selected) return
      const models = cnModels.current
      if (!models?.ipAdapter) {
        setError('ControlNet の IP-Adapter モデルが見つかりません。')
        return
      }
      setError(null)
      setViewBusy(true)
      try {
        const views = await generateDirectionViews(
          selected,
          [direction],
          currentModel,
          models.ipAdapter,
          setViewProgress,
        )
        const updated: Character = { ...selected, views }
        await db.putCharacter(updated)
        setCharacters((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setViewBusy(false)
        setViewProgress(null)
      }
    },
    [selected, currentModel],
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
        for (const actionId of actionIds) {
          const preset = ACTION_PRESETS.find((a) => a.id === actionId)
          if (!preset) continue
          const skeletons = generateSkeletonFrames(actionId, frameCount)
          const frames: string[] = []
          const smallFrames: string[] = []
          for (let i = 0; i < skeletons.length; i++) {
            setAnimProgress({ current: done, total, jobProgress: 0 })
            startPolling((p) => setAnimProgress({ current: done, total, jobProgress: p }))
            const result = await poseFrame({
              prompt: buildActionPrompt(selected.prompt, preset, currentModel),
              // 同じシードで下地を揃え、同一性をさらに補強
              seed: selected.seed,
              steps: 25,
              cfgScale: 7,
              skeletonDataUrl: skeletons[i],
              // 方向別ビューが設定されていれば、アクションの向きに合った参照を自動選択
              characterDataUrl: pickViewForAction(selected, getActionDirection(actionId)),
              openposeWeight: 1.0,
              ipAdapterWeight: 0.65,
              openposeModel: models.openpose,
              ipAdapterModel: models.ipAdapter,
            })
            stopPolling()
            if (result.images.length === 0) throw new Error('フレームが返ってきませんでした')
            const raw = `data:image/png;base64,${result.images[0]}`
            const px = await pixelate(raw, selected.gridSize, selected.paletteSize)
            frames.push(px.display)
            smallFrames.push(px.small)
            done++
          }

          const anim: ActionAnim = {
            id: uid(),
            characterId: selected.id,
            actionId: preset.id,
            actionLabel: preset.label,
            frames,
            smallFrames,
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
    [selected, currentModel, startPolling, stopPolling],
  )

  const handleDeleteAnim = useCallback(async (id: string) => {
    await db.deleteAnimation(id)
    setAnimations((prev) => prev.filter((a) => a.id !== id))
  }, [])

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
          <Gallery
            characters={characters}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onDelete={handleDeleteCharacter}
          />
        </div>
        <div className="col">
          <CandidateGrid candidates={candidates} onSave={handleSaveCandidate} />
          {selected ? (
            <>
              <DirectionViews
                character={selected}
                busy={viewBusy}
                progress={viewProgress}
                onGenerateViews={handleGenerateViews}
                onGenerateSingleView={handleGenerateSingleView}
              />
              <ActionPanel
                character={selected}
                animations={animations}
                busy={animBusy}
                progress={animProgress}
                onGenerate={handleGenerateActions}
                onDeleteAnim={handleDeleteAnim}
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
    </div>
  )
}
