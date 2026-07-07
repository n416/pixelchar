import { useEffect, useState } from 'react'
import { getStatus } from '../api/sd'

export function StatusBadge() {
  const [connected, setConnected] = useState<boolean | null>(null)
  const [model, setModel] = useState('')

  useEffect(() => {
    let alive = true
    const check = async () => {
      const s = await getStatus()
      if (!alive) return
      setConnected(s.connected)
      setModel(s.model)
    }
    check()
    const timer = setInterval(check, 5000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  if (connected === null) return <span className="badge">確認中...</span>
  if (!connected)
    return (
      <span className="badge badge-error" title="stable-diffusion-webui フォルダの run_webui.bat を起動してください">
        ● SD未接続
      </span>
    )
  return (
    <span className="badge badge-ok" title={model}>
      ● SD接続中 {model ? `(${model.split(' ')[0]})` : ''}
    </span>
  )
}
