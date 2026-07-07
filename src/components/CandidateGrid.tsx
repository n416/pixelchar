import type { Candidate } from '../types'

interface Props {
  candidates: Candidate[]
  onSave: (c: Candidate) => void
}

export function CandidateGrid({ candidates, onSave }: Props) {
  if (candidates.length === 0) return null
  return (
    <div className="panel">
      <h2>生成結果 — 保存するキャラを選んでください</h2>
      <div className="candidate-grid">
        {candidates.map((c, i) => (
          <div key={i} className="candidate">
            <img src={c.pixel} alt={`候補 ${i + 1}`} className="sprite" />
            <button onClick={() => onSave(c)}>💾 保存</button>
          </div>
        ))}
      </div>
    </div>
  )
}
