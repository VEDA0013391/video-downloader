# AGENTS.md

このリポジトリを変更する人 (AIエージェント含む) 向けの手引き。使い方はREADME.mdを参照。

## 概要

yt-dlpを呼び出す、ローカル専用のダウンローダー。Express (HTTP) とWebSocketを同じサーバーで受け、
画面は素のHTML/CSS/ES Modules (ビルドなし)。YouTubeに加え、yt-dlpが対応するサイトを扱う。

## コマンド

```
npm install      # 依存は express / helmet / ws のみ
npm start        # http://127.0.0.1:3020
npm run dev      # nodemon で自動再起動
npm test         # node --test (tests/)
```

設定はsrc/config.jsが唯一の入口 (環境変数と、プロジェクト直下の `.env`。環境変数が優先)。一覧はREADME.mdと `.env.example`。

## 構成

```
server.js              起動と終了処理。外部ツールの確認
src/env.js             .env の読み込み (config.js の冒頭で実行される)
src/config.js          設定値 (環境変数の読み取りはここだけ)
src/formats.js         出力形式の定義。画面の選択肢もここから作る
src/urls.js            URL の解析と検証 (副作用なし)
src/resolver.js        URL を項目の一覧に展開する。ダウンロード対象 URL を決める (toTarget)
src/ytdlp.js           yt-dlpとffmpegの起動 (引数、同時数制限、タイムアウト、プロセス停止)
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

1. 追加: `GET /api/resolve?url=` → resolver.jsが項目の一覧を返す → main.jsがstoreに追加。
2. ダウンロード: WebSocketで `{type:'download', id, url, format}` → downloadManagerが検証してキューへ。
3. 実行: 空きがあればyt-dlpを起動。標準出力を 1 行ずつ解釈して `progress` / `processing` を送る。
4. 完了: `complete` に成果物と所要時間 (stats) を載せて送る。画面はstore経由で更新する。

WebSocketのメッセージ定義はsrc/websocket.jsの冒頭、画面側の反映はpublic/js/main.jsの `SERVER_EVENTS`。

## 守ること (壊すと問題になる前提)

- **ローカル専用**: `127.0.0.1` で待ち受け、認証はない。security.jsの検証 (Host / Origin / Sec-Fetch-Site) が
  ブラウザ経由の攻撃への唯一の防御なので、外すか緩める変更はしない。外部公開が必要になったら、
  認証・TLS・レート制限を設計から足す (後付けの部分的な対応はしない)。
- **yt-dlpは引数の配列で起動する**。シェルを通さない。URLは必ず `toTarget()` を通し、引数では `--` の後ろに置く
  (先頭が `-` の入力がオプションとして解釈されるのを防ぐ)。
- **ジョブは接続に紐づく** (`ws.jobs`)。idはクライアントが付けた値で接続内でのみ一意。接続が切れたら
  `dropConnection` でジョブを止める。グローバルなキーにしない (複数タブで衝突する)。
- **同時実行の枠は、プロセスが終わった時点 (`close`) で空ける**。停止の通知とは別。
- **作業フォルダは専用のサブフォルダ**。起動時と終了時に中身を削除するので、ユーザーのフォルダそのものを指させない
  (config.jsの `TMP_DIR` / `OUTPUT_DIR` の組み立てを参照)。保存先モードでも、`OUTPUT_DIR` 直下のファイルは消さない。
- **画面はCSP (script-src / style-src 'self') で動く**。インラインJS・style属性・`innerHTML` は使わない。
  外部由来の文字列 (題名など) は `textContent` で入れる (XSS対策)。ボタンは `data-action` とイベント委譲。
- **画面にビルド工程を入れない**。ES Modulesをそのまま配信する。
- **サーバー ↔ 画面のプロトコルは両側を同時に変える** (websocket.js / downloadManager.js / main.js / list-view.js)。

## 拡張のしかた

- **出力形式を足す**: formats.jsの `FORMATS` に 1 行足す。`streams` は取得するストリーム数
  (映像+音声を別々に取るなら 2)。tests/formats.test.jsが整合性を見る。画面側の変更は不要。
- **特定サイトの専用対応**: 既定ではyt-dlpに任せる。URLの特別な扱いが必要ならurls.js (解析) と
  resolver.js (展開) に足す。`resolveInput` の分岐が入口。解析のテストはtests/urls.test.js。
- **yt-dlpの引数を足す**: 全呼び出しに共通なら `commonArgs()`、ダウンロードだけなら `downloadTuning()`
  (速度関連) かdownloadManagerの `_start`。tests/tuning.test.jsを更新する。
- **設定項目を足す**: config.jsに定義し、READMEの表と `.env.example` に書く。画面に伝えるなら `/api/config` (http.js) に載せる。
  `.env` はユーザーごとの設定 (パスなど) が入るので、リポジトリには含めない (`.gitignore` 済み)。
- **WebSocketのメッセージを足す**:
  1. websocket.jsの `handleMessage` (受信) / downloadManager (送信) に追加。
  2. 新しい状態ならstore.jsのstatus、list-view.jsの `STATUS_VIEW` と `STATUS_FILTERS`、style.cssを足す。
  3. main.jsの `SERVER_EVENTS` に反映内容を足す。
- **画面の部品を足す**: index.htmlに要素 (行内なら `#item-template`)、描画はlist-view.js、状態はstore.js。
  見た目はstyle.css先頭の変数に合わせる。

## 今後の拡張で考えておくこと

- **ジョブの永続化・再接続での復元**: 現在は接続が切れるとジョブが止まり、リストは画面にしかない。
  復元するなら、ジョブidをサーバー発行にして接続から切り離し、リストの保存先
  (localStorageかサーバー側) を決める必要がある。store.jsが唯一の状態なので、保存はここに足す。
- **中断からの再開**: `.part` を残せばyt-dlpが再開できるが、現状は停止時に作業フォルダごと消す。
  やるなら保存先モード (`OUTPUT_DIR`) 限定にする方が安全。
- **完了済みのスキップ**: 保存先モードなら `--download-archive` が使える。
- **字幕・サムネイルの埋め込み**: formats.jsの `args` に足せる。出力ファイルが増えるので `_complete` の
  成果物の扱い (一覧への出し方) も確認する。
- **準備時間の短縮**: 小さな動画を大量に取るときはyt-dlpの起動と解析が支配的。追加時に取得した
  情報JSONを `--load-info-json` で再利用する案がある (URLの有効期限切れの再取得が必要)。
- **文言の多言語化**: 画面とサーバーのメッセージは日本語を直書きしている。対応するなら文言を 1 か所に集める。
- **サイト別の制限**: 同時数 (`MAX_WORKERS`) や並列断片 (`FRAGMENTS`) を上げすぎると、サイト側に制限される。

## 落とし穴

- **進捗はyt-dlpの出力行に依存する**: `[prog]` (progress-template)、`[download] Destination:`、
  `[info] ... Downloading N format(s): ...`、`[Merger]` など。yt-dlp更新で出力が変わると壊れうる。
  `--quiet` や `--print` を足す変更は、これらの行を消す可能性があるので動作確認が必要。
- **外部ツールのパスは必ず設定から使う** (`YTDLP_PATH` / `FFMPEG_PATH` / `ARIA2C_PATH`)。Windowsではwingetの
  導入先がPATHに入らないことがあるため、コマンド名の直書きはしない。パスには空白が入りうるので、引数は配列で渡す。
- **`PYTHONUNBUFFERED=1`** (ytdlp.jsの `spawnDownload`) を外すと、出力がまとまって届き進捗が終了間際に出る。
- **aria2c利用時は進捗が遅れる**: aria2cが標準出力をバッファするため。進捗行の形式も別 (`ARIA2C_PROGRESS_RE`)。
- **`FRAGMENTS` は断片形式 (HLS/DASH) にだけ効く**。通常のYouTubeの形式には効かない可能性がある。
- **形式の指定は `<=?`**: 高さ情報のない形式 (YouTube以外に多い) を通すため。外すと「形式が見つからない」になる。
  音声の拡張子もm4aとは限らない (ニコニコはmp4) ので、拡張子を問わない映像+音声の候補を残すこと。
  サイトを足したら、`yt-dlp -F URL` の一覧で、選択が空にならないかを確認する。
- **プロセスの停止**: Windowsは `taskkill /T`、それ以外はプロセスグループ (`detached: true` + 負のpid)。
- **FFMPEG_PATHはフォルダでも実行ファイルでもよい**: ffmpegの実行ファイルを決めるときは、必ず `ffmpegCommand()` を使う。
- **入れ子のプレイリスト** (プレイリストの中のプレイリスト) はYouTube以外では対象外。
- **`statfsSync` はNode 18.15 以降**。空き容量が取れない環境では制限なしで進む。

## テストと動作確認

- 単体テストは `npm test`。純粋な関数 (urls.js、formats.js、downloadTuning) が中心。
- 実際のyt-dlpでの確認は、ネットワークなしでもできる。ffmpegでテスト用のMP4 / HLSを作り、
  `python3 -m http.server` などで配信して、そのURLを追加する (直リンクとm3u8は汎用のextractorが扱う)。
  断片形式の並列や遅い配信元は、配信側に遅延・速度制限を入れて再現する。
- 画面の確認は、サーバーを起動してヘッドレスブラウザで行う (CSPが有効なので、ページ内でのeval系の待機は使えない)。

## コードの書き方

- 日本語の文章では、かっこは半角の `()` を使う。英字の単語と日本語のあいだには、半角スペースを入れない
  (例: `yt-dlpが`、`ffmpegで`)。コードと数字のまわりは対象外。コメント、画面の文言、README、AGENTS.mdのすべてに適用する。
  既存の記述は、手を入れるときに合わせればよい。
- コメントは日本語で簡潔に。対象の上に書き、「何をしているか」より「なぜそうしているか」を書く。
  区切り線などの装飾コメントは使わない。横に書くのは、ごく短い補足だけ。
- 文言 (画面・エラー) は日本語。利用者に見せるエラーは `UserError` を投げる (HTTP 400 になる)。
- サーバーはCommonJS、画面はES Modules。`'use strict'` を付ける。
- 依存パッケージは増やさない。標準機能で足りるかを先に考える。
- 見た目は白地・角丸 2px・装飾なしを維持する。色や角丸はCSSの変数だけで変える。