# PixelChar 👾

pixellab.ai 風のドット絵キャラクター＆アクション生成アプリ。
ローカルの Stable Diffusion (AUTOMATIC1111 WebUI) を使ってオフラインで動作します。

## 仕組み

1. **キャラクター生成** — 説明文から txt2img でキャラ画像を生成し、ブラウザ上で
   縮小 → メディアンカット減色 → 最近傍拡大 の処理を行いドット絵化します。
2. **方向別ビュー生成** — 4方向(正面/右/背面/左)の骨格を2x2グリッドに描いた
   OpenPose control画像を使い、1枚の512x512に4方向を「同時に」生成します。
   同一画像内の生成はキャラの同一性が保たれるため、方向ごとの個別生成で起きる
   別人化を回避できます。各セルは256pxですが、ピクセル化で潰すため問題ありません。
3. **アクション生成** — 各コマの骨格(OpenPose)でポーズを強制しつつ、
   IP-Adapter でキャラの見た目を注入してフレームを生成し、パラパラアニメとして再生します。
   方向別ビューがあれば、アクションの向きに合った参照画像が自動選択されます。
4. ピクセル化時は元キャラのパレットを強制適用（パレットロック）し、
   ビュー間・コマ間の色ブレを抑えます。
5. 生成物はブラウザの IndexedDB に保存され、PNG / スプライトシートでダウンロードできます。

## 必要環境

- NVIDIA GPU (VRAM 8GB以上推奨)
- [AUTOMATIC1111 stable-diffusion-webui](https://github.com/AUTOMATIC1111/stable-diffusion-webui)
  （`C:\Users\nakam\stable-diffusion-webui` にセットアップ済み）
- モデル: [Public-Prompts-Pixel-Model](https://huggingface.co/PublicPrompts/All-In-One-Pixel-Model)
  （トリガーワード `pixelsprite` — アプリが自動で付与します）
- Node.js 18+

## 起動方法

```bat
rem 1. Stable Diffusion WebUI をAPI付きで起動 (初回はセットアップに時間がかかります)
C:\Users\nakam\stable-diffusion-webui\run_webui.bat

rem 2. 別のターミナルでアプリを起動
cd C:\Users\nakam\pixelchar
npm run dev
```

ブラウザで http://localhost:5174 を開きます。
ヘッダー右上が「● SD接続中」になっていれば準備完了です。

## mec連携（SD不要の3Dルート）

「画像から取り込み」パネルの「🤖 mecで自動生成（3D）」から、3Dエディタmecで
機体のパラメトリック生成→自動ポーズ（歩き/待機/攻撃）→4方向スプライトシートを
ワンクリックでこのアプリに送り返せます。事前にmecを配信しておいてください:

```bat
npx http-server C:\Users\nakam\Desktop\n416\microtools\mec -p 8321 -c-1
```

別のURLで配信する場合は DevTools で `localStorage.setItem('mecUrl', '<URL>')`。
詳細は mec 側の INTEGRATION_PLAN.md を参照。

WebUI の画面 (http://127.0.0.1:7860) で Stable Diffusion checkpoint に
`Public-Prompts-Pixel-Model.ckpt` を選択してください（初回のみ）。

## 使い方のコツ

- キャラ説明は**英語**が最も効きます（例: `brave knight with red armor and sword`）
- 気に入った候補が出たら**シード値を固定**すると微調整しやすくなります
- アクションのフレームは img2img のゆらぎで生成しているため、
  denoise が高いアクション（倒れる等）はキャラの見た目が変わりやすいです。
  フレーム数を増やして良いコマだけ使うのがおすすめです
