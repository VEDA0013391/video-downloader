# AGENTS.md

このリポジトリを変更する人 (AI エージェント含む) 向けの手引き。使い方は README.md を参照。

## 概要

yt-dlp を呼び出す、ローカル専用のダウンローダー。Express (HTTP) と WebSocket を同じサーバーで受け、
画面は素の HTML/CSS/ES Modules (ビルドなし)。YouTube に加え、yt-dlp が対応するサイトを扱う。

## コマンド

```
npm install      # 依存は express / helmet / ws のみ
npm start        # http://127.0.0.1:3020
npm run dev      # nodemon で自動再起動
npm test         # node --test (tests/)
```

設定は src/config.js が唯一の入口 (環境変数と、プロジェクト直下の `.env`。環境変数が優先)。一覧は README.md と `.env.example`。

## 構成

```
server.js              起動と終了処理。外部ツールの確認
src/env.js             .env の読み込み (config.js の冒頭で実行される)
src/config.js          設定値 (環境変数の読み取りはここだけ)
src/formats.js         出力形式の定義。画面の選択肢もここから作る
src/urls.js            URL の解析と検証 (副作用なし)
src/resolver.js        URL を項目の一覧に展開する。ダウンロード対象 URL を決める (toTarget)
src/ytdlp.js           yt-dlp の実行 (引数、同時数制限、タイムアウト、プロセス停止)
src/downloadManager.js キュー、ジョブの状態、進捗の解析、保存先への移動
src/security.js        Host / Origin / Sec-Fetch-Site の検証
src/http.js            Express (API、成果物の配信、静的ファイル、CSP)
src/websocket.js       WebSocket のメッセージ振り分け
public/index.html      画面。項目の行は <template>
public/style.css       色・角丸・フォントは先頭の変数
public/js/main.js      画面全体の組み立て。操作とサーバーのメッセージを受ける
public/js/store.js     リストの状態。DOM に触れない
public/js/list-view.js 描画。store を購読して行を更新する
public/js/connection.js WebSocket (自動再接続)
public/js/api.js       HTTP API
tests/                 単体テスト
```

## データの流れ

1. 追加: `GET /api/resolve?url=` → resolver.js が項目の一覧を返す → main.js が store に追加。
2. ダウンロード: WebSocket で `{type:'download', id, url, format}` → downloadManager が検証してキューへ。
3. 実行: 空きがあれば yt-dlp を起動。標準出力を 1 行ずつ解釈して `progress` / `processing` を送る。
4. 完了: `complete` に成果物と所要時間 (stats) を載せて送る。画面は store 経由で更新する。

WebSocket のメッセージ定義は src/websocket.js の冒頭、画面側の反映は public/js/main.js の `SERVER_EVENTS`。

## 守ること (壊すと問題になる前提)

- **ローカル専用**: `127.0.0.1` で待ち受け、認証はない。security.js の検証 (Host / Origin / Sec-Fetch-Site) が
  ブラウザ経由の攻撃への唯一の防御なので、外すか緩める変更はしない。外部公開が必要になったら、
  認証・TLS・レート制限を設計から足す (後付けの部分的な対応はしない)。
- **yt-dlp は引数の配列で起動する**。シェルを通さない。URL は必ず `toTarget()` を通し、引数では `--` の後ろに置く
  (先頭が `-` の入力がオプションとして解釈されるのを防ぐ)。
- **ジョブは接続に紐づく** (`ws.jobs`)。id はクライアントが付けた値で接続内でのみ一意。接続が切れたら
  `dropConnection` でジョブを止める。グローバルなキーにしない (複数タブで衝突する)。
- **同時実行の枠は、プロセスが終わった時点 (`close`) で空ける**。停止の通知とは別。
- **作業フォルダは専用のサブフォルダ**。起動時と終了時に中身を削除するので、ユーザーのフォルダそのものを指させない
  (config.js の `TMP_DIR` / `OUTPUT_DIR` の組み立てを参照)。保存先モードでも、`OUTPUT_DIR` 直下のファイルは消さない。
- **画面は CSP (script-src / style-src 'self') で動く**。インライン JS・style 属性・`innerHTML` は使わない。
  外部由来の文字列 (題名など) は `textContent` で入れる (XSS 対策)。ボタンは `data-action` とイベント委譲。
- **画面にビルド工程を入れない**。ES Modules をそのまま配信する。
- **サーバー ↔ 画面のプロトコルは両側を同時に変える** (websocket.js / downloadManager.js / main.js / list-view.js)。

## 拡張のしかた

- **出力形式を足す**: formats.js の `FORMATS` に 1 行足す。`streams` は取得するストリーム数
  (映像+音声を別々に取るなら 2)。tests/formats.test.js が整合性を見る。画面側の変更は不要。
- **特定サイトの専用対応**: 既定では yt-dlp に任せる。URL の特別な扱いが必要なら urls.js (解析) と
  resolver.js (展開) に足す。`resolveInput` の分岐が入口。解析のテストは tests/urls.test.js。
- **yt-dlp の引数を足す**: 全呼び出しに共通なら `commonArgs()`、ダウンロードだけなら `downloadTuning()`
  (速度関連) か downloadManager の `_start`。tests/tuning.test.js を更新する。
- **設定項目を足す**: config.js に定義し、README の表と `.env.example` に書く。画面に伝えるなら `/api/config` (http.js) に載せる。
  `.env` はユーザーごとの設定 (パスなど) が入るので、リポジトリには含めない (`.gitignore` 済み)。
- **WebSocket のメッセージを足す**:
  1. websocket.js の `handleMessage` (受信) / downloadManager (送信) に追加。
  2. 新しい状態なら store.js の status、list-view.js の `STATUS_VIEW` と `STATUS_FILTERS`、style.css を足す。
  3. main.js の `SERVER_EVENTS` に反映内容を足す。
- **画面の部品を足す**: index.html に要素 (行内なら `#item-template`)、描画は list-view.js、状態は store.js。
  見た目は style.css 先頭の変数に合わせる。

## 今後の拡張で考えておくこと

- **ジョブの永続化・再接続での復元**: 現在は接続が切れるとジョブが止まり、リストは画面にしかない。
  復元するなら、ジョブ id をサーバー発行にして接続から切り離し、リストの保存先
  (localStorage かサーバー側) を決める必要がある。store.js が唯一の状態なので、保存はここに足す。
- **中断からの再開**: `.part` を残せば yt-dlp が再開できるが、現状は停止時に作業フォルダごと消す。
  やるなら保存先モード (`OUTPUT_DIR`) 限定にする方が安全。
- **完了済みのスキップ**: 保存先モードなら `--download-archive` が使える。
- **字幕・サムネイルの埋め込み**: formats.js の `args` に足せる。出力ファイルが増えるので `_complete` の
  成果物の扱い (一覧への出し方) も確認する。
- **準備時間の短縮**: 小さな動画を大量に取るときは yt-dlp の起動と解析が支配的。追加時に取得した
  情報 JSON を `--load-info-json` で再利用する案がある (URL の有効期限切れの再取得が必要)。
- **文言の多言語化**: 画面とサーバーのメッセージは日本語を直書きしている。対応するなら文言を 1 か所に集める。
- **サイト別の制限**: 同時数 (`MAX_WORKERS`) や並列断片 (`FRAGMENTS`) を上げすぎると、サイト側に制限される。

## 落とし穴

- **進捗は yt-dlp の出力行に依存する**: `[prog]` (progress-template)、`[download] Destination:`、
  `[info] ... Downloading N format(s): ...`、`[Merger]` など。yt-dlp 更新で出力が変わると壊れうる。
  `--quiet` や `--print` を足す変更は、これらの行を消す可能性があるので動作確認が必要。
- **外部ツールのパスは必ず設定から使う** (`YTDLP_PATH` / `FFMPEG_PATH` / `ARIA2C_PATH`)。Windows では winget の
  導入先が PATH に入らないことがあるため、コマンド名の直書きはしない。パスには空白が入りうるので、引数は配列で渡す。
- **`PYTHONUNBUFFERED=1`** (ytdlp.js の `spawnDownload`) を外すと、出力がまとまって届き進捗が終了間際に出る。
- **aria2c 利用時は進捗が遅れる**: aria2c が標準出力をバッファするため。進捗行の形式も別 (`ARIA2C_PROGRESS_RE`)。
- **`FRAGMENTS` は断片形式 (HLS/DASH) にだけ効く**。通常の YouTube の形式には効かない可能性がある。
- **形式の指定は `<=?`**: 高さ情報のない形式 (YouTube 以外に多い) を通すため。外すと「形式が見つからない」になる。
  音声の拡張子も m4a とは限らない (ニコニコは mp4) ので、拡張子を問わない映像+音声の候補を残すこと。
  サイトを足したら、`yt-dlp -F URL` の一覧で、選択が空にならないかを確認する。
- **プロセスの停止**: Windows は `taskkill /T`、それ以外はプロセスグループ (`detached: true` + 負の pid)。
- **入れ子のプレイリスト** (プレイリストの中のプレイリスト) は YouTube 以外では対象外。
- **`statfsSync` は Node 18.15 以降**。空き容量が取れない環境では制限なしで進む。

## テストと動作確認

- 単体テストは `npm test`。純粋な関数 (urls.js、formats.js、downloadTuning) が中心。
- 実際の yt-dlp での確認は、ネットワークなしでもできる。ffmpeg でテスト用の MP4 / HLS を作り、
  `python3 -m http.server` などで配信して、その URL を追加する (直リンクと m3u8 は汎用の extractor が扱う)。
  断片形式の並列や遅い配信元は、配信側に遅延・速度制限を入れて再現する。
- 画面の確認は、サーバーを起動してヘッドレスブラウザで行う (CSP が有効なので、ページ内での eval 系の待機は使えない)。

## コードの書き方

- コメントは日本語で簡潔に。対象の上に書き、「何をしているか」より「なぜそうしているか」を書く。
  区切り線などの装飾コメントは使わない。横に書くのは、ごく短い補足だけ。
- 文言 (画面・エラー) は日本語。利用者に見せるエラーは `UserError` を投げる (HTTP 400 になる)。
- サーバーは CommonJS、画面は ES Modules。`'use strict'` を付ける。
- 依存パッケージは増やさない。標準機能で足りるかを先に考える。
- 見た目は白地・角丸 2px・装飾なしを維持する。色や角丸は CSS の変数だけで変える。