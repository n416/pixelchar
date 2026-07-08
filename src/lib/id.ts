// 一意なID生成。App.tsx と 画像インポート(lib/importImages.ts)の両方から使う共通ユーティリティ。

export function uid(): string {
  // crypto.randomUUID はセキュアコンテキスト(https/localhost)限定。
  // LAN IP経由のhttpアクセスでは存在しないため、getRandomValues で代替する。
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40 // version 4
  b[8] = (b[8] & 0x3f) | 0x80 // variant
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
