# PixelChar 👾

pixellab.ai 風のドット絵キャラクター＆アクション生成アプリ。
ローカルの Stable Diffusion (AUTOMATIC1111 WebUI) を使ってオフラインで動作します。

## 仕組み

1. **キャラクター生成** — 説明文から txt2img でキャラ画像を生成し、ブラウザ上で
   縮小 → メディアンカット減色 → 最近傍拡大 の処理を行いドット絵化します。
2. **アクション生成** — 保存したキャラの元画像を init image に、img2img で
   「歩く」「攻撃」などのポーズ違いのフレームを生成し、パラパラアニメとして再生します。
3. 生成物はブラウザの IndexedDB に保存され、PNG / スプライトシートでダウンロードできます。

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

ブラウザで http://localhost:5173 を開きます。
ヘッダー右上が「● SD接続中」になっていれば準備完了です。

WebUI の画面 (http://127.0.0.1:7860) で Stable Diffusion checkpoint に
`Public-Prompts-Pixel-Model.ckpt` を選択してください（初回のみ）。

## 使い方のコツ

- キャラ説明は**英語**が最も効きます（例: `brave knight with red armor and sword`）
- 気に入った候補が出たら**シード値を固定**すると微調整しやすくなります
- アクションのフレームは img2img のゆらぎで生成しているため、
  denoise が高いアクション（倒れる等）はキャラの見た目が変わりやすいです。
  フレーム数を増やして良いコマだけ使うのがおすすめです
