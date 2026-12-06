# Media Downloader

[yt-dlp](https://github.com/yt-dlp/yt-dlp) をブラウザから使うための、手元のパソコン専用のダウンローダーです。
YouTube のほか、yt-dlp が対応するサイト ([一覧](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md)) の
動画・音声・プレイリスト、直リンクのメディアファイルを取得できます。

- `127.0.0.1` だけで待ち受けます (外部には公開されません)
- URL を貼ってリストに追加し、形式を選んで、まとめてダウンロードできます
- 進捗、停止、再ダウンロード、所要時間の内訳を画面で確認できます
- 保存先のフォルダへ直接保存することもできます

## 必要なもの

| ツール | 用途 | 備考 |
|---|---|---|
| Node.js 18.15 以上 | このアプリの実行 | YouTubeの解析にも使われます |
| yt-dlp | ダウンロード本体 | 最新バージョンを使ってください |
| ffmpeg | 映像と音声の結合、音声の変換 | 無いとMP4の結合やMP3変換ができません |
| aria2c(任意) | 単一ファイルの高速化 | 主にニコニコ動画のDL時に速度が向上します |

## 1. ツールの導入

### Windows

PowerShellで実行します (wingetが使えない場合は、各公式サイトから入手してください)

```powershell
winget install OpenJS.NodeJS.LTS
winget install yt-dlp.yt-dlp
winget install Gyan.FFmpeg
```

導入後はターミナルを開き直してください (PATH が反映されます)

### macOS

```bash
brew install node yt-dlp ffmpeg
```

### Linux

Node.jsとffmpegはパッケージマネージャーで入れます (Debian / Ubuntu の例)
ディストリビューションのNode.jsが古い場合は、[nodejs.org](https://nodejs.org/) のLTSを使ってください。

```bash
sudo apt install nodejs npm ffmpeg
```

yt-dlp は更新が頻繁なため、`apt` ではなく公式のバイナリかpipxで入れるのがおすすめです。

```bash
# 公式バイナリ (Python 3 が必要)
mkdir -p ~/.local/bin
curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o ~/.local/bin/yt-dlp
chmod a+rx ~/.local/bin/yt-dlp

# または pipx
pipx install yt-dlp
```

`~/.local/bin` がPATHに入っていない場合は追加してください。

### 導入の確認

どれもバージョンが表示されれば成功です。

```bash
node -v
yt-dlp --version
ffmpeg -version
```

PATH を通さずに使う場合は、後述の環境変数 `YTDLP_PATH` / `FFMPEG_PATH` で場所を指定します。

### yt-dlp の更新

サイト側の変更で動かなくなったときは、まずyt-dlpを更新してください。

```bash
yt-dlp -U                     # 公式バイナリ・Windows の exe
pipx upgrade yt-dlp           # pipx
brew upgrade yt-dlp           # macOS (Homebrew)
winget upgrade yt-dlp.yt-dlp  # Windows (winget)
```

## 2. アプリの起動

```bash
cd youtube-downloader
npm install
npm start
```

起動すると、ターミナルに次のように表示されます。

```
起動しました: http://127.0.0.1:3020
```

ブラウザでこのアドレスを開きます。画面右上が「接続済み」になれば準備完了です。
終了するときは、ターミナルで `Ctrl + C` を押します。

起動時に `yt-dlpが見つかりません` や `ffmpegが見つかりません` と表示された場合は、
導入とPATHを確認するか、環境変数で場所を指定してください。

## 3. 使い方

1. 上部の入力欄にURLを貼り、形式を選んで「リストに追加」を押します。
   - 動画、プレイリスト (`list=` 付き)、YouTube チャンネルの「プレイリスト」タブに対応しています。
   - プレイリストは、含まれる動画がまとめてリストに追加されます。
2. 各行の「ダウンロード」、またはリスト上部の「一括ダウンロード」を押します。
3. 完了したら行に出るリンクから保存します (保存先モードではファイルのパスが表示されます)。

そのほかの操作です。

- 行ごとに形式を変えられます (ダウンロード前のみ)。
- 実行中は「停止」で止められ、失敗・停止した行は「再ダウンロード」で取り直せます。
- 上部のタブで「待機 / 実行中 / 完了 / 失敗」に絞り込めます。検索欄でタイトルを絞り込めます。
- 画面を開いている間だけ動きます。**ページを閉じる・再読み込みすると、実行中のダウンロードは止まります。**
- 完了した項目には、所要時間の内訳 (準備 / 転送 / 後処理) が表示されます。

### 出力形式

| 種類 | 形式 |
|---|---|
| 動画 | MP4 (1080p / 720p / 480p)、MKV |
| 音声 | 無変換 (最速・無劣化)、MP3 (320k / 128k)、M4A、OGG、WAV、FLAC、AAC、Opus |

MP4の解像度は「その高さ以下で最良」を選びます (例: 720p までのサイトなら 720p の最高ビットレート)。
映像と音声が別々のサイトは自動で結合します。高さ情報のないサイトでは最良の形式になります。
上限以下の画質が無いサイト (最低が 720p など) では、上限に最も近い最低の画質を選びます。
形式を足したいときは `src/formats.js` に1行足してください。

M4AはAACの音声、OGGはVorbisの音声です。M4Aは、元の音声がAACなら変換せずに取り出します。

## 設定

設定はプロジェクト直下の `.env` ファイル、または環境変数で行います。変更したらサーバーを再起動してください。
同じ項目を両方で指定した場合は、環境変数が優先されます。

### `.env` ファイル (おすすめ)

`.env.example` を `.env` にコピーして、必要な行の `#` を外します。起動のたびに設定し直す必要はありません。

```
# .env の例
ARIA2C_PATH=C:/Users/<ユーザー名>/AppData/Local/.../aria2c.exe
OUTPUT_DIR=D:/Downloads
```

- 行頭の `#` はコメントです。値に引用符は不要で、空白を含むパスもそのまま書けます。
- メモ帳などWindowsのエディタで保存しても読み込めます。`.gitignore` で除外済みです。

### 環境変数

起動前に設定します。

```bash
# macOS / Linux
PORT=4000 MAX_WORKERS=2 npm start
```

```powershell
# Windows (PowerShell)
$env:PORT = "4000"; $env:MAX_WORKERS = "2"; npm start
```

| 変数 | 既定値 | 説明 |
|---|---|---|
| `PORT` | 3020 | 待ち受けポート |
| `YTDLP_PATH` | `yt-dlp` | yt-dlp の実行ファイル |
| `FFMPEG_PATH` | (なし) | ffmpeg の場所 (フォルダまたは実行ファイル。PATH 上にあれば不要) |
| `COOKIES_PATH` | `./cookie.txt` | 存在すれば yt-dlp に渡す (ログインが必要な動画向け) |
| `YOUTUBE_ONLY` | (なし) | `true` で YouTube 以外の URL を拒否 |
| `OUTPUT_DIR` | (なし) | 指定すると、このフォルダへ直接保存する |
| `TMP_DIR` | `./tmp` | 作業フォルダの場所 (配下に専用フォルダを作る) |
| `MAX_WORKERS` | 4 | 同時ダウンロード数 |
| `RESERVED_SPACE_GB` | 5 | 空き容量がこれ未満の間は新規ダウンロードを待機 |
| `FRAGMENTS` | 4 | 断片形式 (HLS / DASH) の並列取得数 |
| `DOWNLOADER` | (なし) | `aria2c` で外部ダウンローダーを使う (`ARIA2C_PATH` を指定した場合は不要) |
| `ARIA2C_PATH` | `aria2c` | aria2c の場所。**指定すると aria2c が有効になる** |
| `ARIA2C_CONNECTIONS` | 8 | aria2c の接続数 (最大 16) |
| `YTDLP_EXTRA_ARGS` | (なし) | 実験用。yt-dlp にそのまま渡す引数 (空白区切り、引用符は使えない) |
| `NO_CHECK_CERTIFICATES` | (なし) | `true` で証明書の検証を無効化 |
| `LOG_TIMING` | (なし) | `true` で完了ごとの所要時間をログに出す |

### 保存先への直接保存 (`OUTPUT_DIR`)

設定すると、ブラウザの「ダウンロード」を経由せず、指定したフォルダへ直接保存します。
ディスクへの書き込みが 1 回で済むので、大きなファイルで有利です。

- 完了した項目にファイルのパスと「パスをコピー」が表示されます。
- 同名のファイルがあるときは `名前 (1).拡張子` として、上書きしません。
- 作業用の `.downloader-tmp` が保存先の配下に作られます。起動時と終了時に中身が削除されます。

設定しない場合は、一時フォルダに保存し、画面のリンクからダウンロードします
(完了から 30 分で一時ファイルが削除されます)。

### ログインが必要な動画 (`cookie.txt`)

ブラウザの拡張機能などで Netscape 形式の `cookie.txt` を書き出し、プロジェクト直下に置くと使われます。
Cookie はアカウントの認証情報にあたるので、他人に渡さないでください (`.gitignore` で除外済みです)。

## 速度の調整

完了した項目に、所要時間の内訳が表示されます (例: `準備 1.5秒 / 転送 3.5秒 (3.4 MB/s) / 後処理 0.4秒`)。
設定を変えて同じ動画を取り直すと、どこが効いたか比べられます。

- **準備**: yt-dlp の起動とページの解析。短い動画を大量に取るときはここが支配的です。`MAX_WORKERS` を上げると重なって短くなります。
- **転送**: 実際の取得。断片形式のサイトは `FRAGMENTS`、単一ファイルは `DOWNLOADER=aria2c` が効くことがあります。
- **後処理**: ffmpeg による結合や変換。「音声 (無変換)」はほぼ 0 です。

### aria2c を使う

1. 導入します (`winget install aria2.aria2` / `brew install aria2` / `sudo apt install aria2`)。
2. PATH に入っていれば `DOWNLOADER=aria2c` だけで使えます。winget の導入先は PATH に入らないことがあり、
   その場合は `.env` に `ARIA2C_PATH` でフルパスを書きます。
3. サーバーを起動し、ログに `ダウンローダー aria2c (...)` と出れば有効です。

Windows でフルパスを調べるには、PowerShell で次を実行します。

```powershell
where.exe aria2c   # PATH に入っていればここで表示される
Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Recurse -Filter aria2c.exe | Select-Object -ExpandProperty FullName
```

指定したパスに aria2c が無い場合は、警告を出して標準のダウンローダーで続けます。

### 実測 (開発環境での模擬テスト)

1 接続あたり約 1 MB/s に制限したローカルの配信元で測った値です。実サイトの数値ではありません。

| 条件 | 転送時間 |
|---|---|
| HLS 60 断片 / `FRAGMENTS=1` | 13.4 秒 |
| 同 / `FRAGMENTS=4` (既定) | 3.4 秒 |
| 同 / `FRAGMENTS=8` | 1.8 秒 |
| 同 / `FRAGMENTS=16` | 約 1 秒 |
| 単一 MP4 24 MB / 標準 | 23.3 秒 |
| 同 / `DOWNLOADER=aria2c` (8 接続) | 約 3.9 秒 (準備を含む合計) |

応答に 1.5 秒の遅延がある配信元から小さな動画 12 本を取った合計は、`MAX_WORKERS=1` で約 44 秒、
`3` で 20.8 秒、`6` で 14.8 秒でした。

## トラブルシューティング

| 症状 | 対処 |
|---|---|
| 「yt-dlpが見つかりません」 | 導入と PATH を確認する。または `YTDLP_PATH` に実行ファイルを指定する |
| 「ffmpegが見つかりません」 | ffmpeg を導入する。または `FFMPEG_PATH` を指定する |
| 「aria2cが見つかりません」 | パスを確認する。`.env` の `ARIA2C_PATH` にフルパスを書く |
| 急に取得できなくなった | yt-dlp を更新する (前述) |
| 「このURLには対応していません」 | yt-dlp が非対応のサイト。対応一覧を確認する |
| 画面が「再接続中」のまま | サーバー (ターミナルの `npm start`) が動いているか確認する |
| ポートが使用中で起動できない | `PORT` を変える |
| 失敗の詳細を知りたい | `npm start` を実行しているターミナルのログを見る |
| 制限・エラーが増えた (403 / 429) | `MAX_WORKERS`、`FRAGMENTS` を下げる。aria2c を使っていれば外す |
| 保存先モードで保存できない | `OUTPUT_DIR` に書き込み権限があるか確認する |

## 開発

```bash
npm run dev    # 変更時に自動で再起動
npm test       # 単体テスト
```

構成や拡張の指針は [AGENTS.md](AGENTS.md) にまとめています。

## 注意

各サービスの利用規約と、著作権などの法令を守って利用してください。DRM で保護されたメディアは取得できません。

## 元プロジェクト
pasannetwork / youtube
https://github.com/psannetwork/youtube
　　
## ライセンス

MIT