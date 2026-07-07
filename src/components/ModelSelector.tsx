import { useEffect, useState } from 'react'
import { getModels, setModel, type SdModel } from '../api/sd'

interface Props {
  current: string // 現在のチェックポイントtitle
  disabled: boolean
  onChanged: (title: string) => void
}

export function ModelSelector({ current, disabled, onChanged }: Props) {
  const [models, setModels] = useState<SdModel[]>([])
  const [switching, setSwitching] = useState(false)

  useEffect(() => {
    getModels()
      .then(setModels)
      .catch(() => setModels([]))
  }, [])

  const handleChange = async (title: string) => {
    if (!title || title === current) return
    setSwitching(true)
    try {
      await setModel(title)
      onChanged(title)
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e))
    } finally {
      setSwitching(false)
    }
  }

  if (models.length === 0) return null

  // options の sd_model_checkpoint と sd-models の title は通常一致するが、
  // ハッシュ付き/なしの揺れに備えてファイル名先頭一致でも探す
  const matched =
    models.find((m) => m.title === current) ??
    models.find((m) => current.startsWith(m.model_name) || m.title.startsWith(current))

  return (
    <label className="model-selector" title="Stable Diffusion チェックポイント切替">
      <select
        value={matched?.title ?? ''}
        disabled={disabled || switching}
        onChange={(e) => handleChange(e.target.value)}
      >
        {!matched && <option value="">（モデル選択）</option>}
        {models.map((m) => (
          <option key={m.title} value={m.title}>
            {m.model_name}
          </option>
        ))}
      </select>
      {switching && <span className="hint">モデル読込中...（初回は30秒ほど）</span>}
    </label>
  )
}
