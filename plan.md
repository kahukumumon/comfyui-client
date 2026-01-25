# ComfyUI 分散処理システム開発計画

## 概要
Python実装からTypeScript + Electronベースのデスクトップアプリへ完全移行。以下の2つの主要機能を提供：

1. **ComfyUI分散処理機能**: ローカル画像を複数のComfyUIサーバーで並列処理
2. **Vast.ai管理機能**: Vast.aiのクラウドインスタンスをGUIで管理・自動化

## 現状

- **Python実装**: loop.py (480行), remove_switches.py (270行)
- **設定**: config.json（単一サーバー設定）
- **目標**: Electronデスクトップアプリとして再構築

---

## 開発フェーズ

### Phase 1: プロジェクトセットアップ

**目的**: Electron + TypeScriptプロジェクトの基盤を作成する

**タスク**:
- Node.jsプロジェクトの初期化
- 依存パッケージのインストール
- TypeScriptコンパイラの設定
- ディレクトリ構造の作成

**成果物**:
- `package.json`（依存関係とスクリプト定義）
- `tsconfig.json`（TypeScriptコンパイル設定）
- `src/` ディレクトリ構造

**依存パッケージ**:
- electron
- typescript
- axios
- winston
- winston-daily-rotate-file
- uuid
- form-data
- glob
- ssh2（SSH接続用）
- electron-store（設定永続化用）

---

### Phase 2: 共通定義の作成

**目的**: プロジェクト全体で使用する型と定数を定義する

**タスク**:
- 共通型インターフェースの定義
- 定数値の定義

**成果物**:
- `src/shared/types.ts`（型定義）
- `src/shared/constants.ts`（定数）

**型定義内容**:
- ComfyUI用: ServerConfig, Config, QueueStatus, WorkflowGraph, ModelLoaderGroup, ExtraPngInfo
- Vast.ai用: VastConfig, VastInstance, VastTemplate, CostHistory, MachineStatus

**定数内容**:
- サポートする画像拡張子
- キュー監視間隔
- 待機時間設定
- HTTPタイムアウト
- Vast.ai APIエンドポイント

---

### Phase 3: ComfyUI - 設定管理機能の実装

**目的**: ComfyUI処理に関する設定ファイルの読み込み・保存・更新機能を提供する

**タスク**:
- ComfyUIConfigManagerクラスの実装
- JSONファイルのパース・シリアライズ
- 設定値のバリデーション

**成果物**:
- `src/main/ComfyUIConfigManager.ts`

**機能**:
- 設定ファイルからの読み込み
- 設定値の取得（input_dir, workflow, loop, servers）
- 設定の更新
- 設定ファイルへの保存

---

### Phase 4: ComfyUI - ロギングシステムの実装

**目的**: 処理状況をログとして記録する機能を提供する

**タスク**:
- Winstonベースのロガー設定
- コンソール出力の設定
- ファイル出力の設定（日次ローテーション）
- ログレベルの設定

**成果物**:
- `src/main/Logger.ts`

**機能**:
- DEBUG/INFO/WARNING/ERRORレベルのログ出力
- コンソールへのINFO以上レベル出力
- ファイルへのDEBUG以上レベル出力
- 日次ローテーション（30日保存）
- タイムスタンプ付きログフォーマット

---

### Phase 5: ComfyUI - サーバー監視機能の実装

**目的**: ComfyUIサーバーの状態を監視し、タスク送信を制御する

**タスク**:
- ServerWorkerクラスの実装
- QueueMonitorクラスの実装
- 非同期処理による状態監視
- Mutexパターンによる排他制御

**成果物**:
- `src/main/ComfyUIServerWorker.ts`
- `src/main/ComfyUIQueueMonitor.ts`

**ServerWorker機能**:
- クライアントIDの生成
- 定期的なキュー状態取得（1分間隔）
- キュー状態の保持（pending/running）
- HTTPリクエスト用Axiosインスタンス管理
- ワーカーの開始・停止制御

**QueueMonitor機能**:
- 全ServerWorkerの管理
- 全サーバーのキュー状態取得
- 空きサーバーの検索（pending=0, running<=1）
- タスク送信機能
- 排他制御による状態管理

---

### Phase 6: ComfyUI - 画像管理機能の実装

**目的**: 画像の検索、移動、アップロード機能を提供する

**タスク**:
- ImageManagerクラスの実装
- 再帰的な画像検索
- 画像のディレクトリ移動
- ComfyUIサーバーへの画像アップロード

**成果物**:
- `src/main/ImageManager.ts`

**機能**:
- 指定ディレクトリ以下の画像検索（PNG/JPG/JPEG）
- 検索結果のソート
- 処理済み画像の移動（`{dir}_old`フォルダへ）
- サーバーへの画像アップロード（Multipart Form Data）
- Content-Typeの自動判定

---

### Phase 7: ComfyUI - Switchノード削除機能の実装

**目的**: ワークフローからSwitchノードをバイパス・削除する

**タスク**:
- SwitchRemoverクラスの実装
- ノード接続の解析
- 参照置換の実装
- Switchノードの検出と削除

**成果物**:
- `src/main/SwitchRemover.ts`

**機能**:
- Switchノードの検出（class_typeに"Switch"を含む）
- データ接続のリストアップ
- 上流ノードへの参照置換
- Switchノードの削除
- ワークフローのディープコピー

---

### Phase 8: ComfyUI - ワークフロー構築機能の実装

**目的**: 画像パスに応じてワークフローを動的に構築・最適化する

**タスク**:
- WorkflowBuilderクラスの実装
- ワークフローファイルの読み込み
- 画像パスの反映
- LoRA設定の反映（モデル名/強度）
- ノードのスキップ判定
- Switchノード削除の統合

**成果物**:
- `src/main/WorkflowBuilder.ts`

**機能**:
- ワークフローファイルの読み込み
- LoadImageノードへの画像名設定
- 乱数シードの生成
- LoRAノードへのモデル名/強度の反映
- モデルローダーグループに基づくノードスキップ
- Switchノード削除の適用

---

### Phase 9: ComfyUI - メイン処理機能の実装

**目的**: 画像処理の全体フローを制御する

**タスク**:
- ComfyUIMainCoordinatorクラスの実装
- 初期化処理
- メインループの実装
- 終了処理

**成果物**:
- `src/main/ComfyUIMainCoordinator.ts`

**初期化機能**:
- extra_pnginfo.jsonの読み込み
- ワークフロービルダーの初期化
- モデルローダーグループの読み込み
- ServerWorkerの初期化
- QueueMonitorの初期化

**メインループ機能**:
- 定期的な画像検索
- 画像がなくなったら終了判定
- 各画像に対するloop回数分の処理
- 空きサーバーの待機・検索
- 画像のアップロード・ワークフロー構築・タスク送信
- 画像の移動

**終了処理機能**:
- 全Workerの停止
- ログ出力

---

### Phase 10: Vast.ai - 初期設定機能の実装

**目的**: Vast.ai API連携の初期設定を提供する

**タスク**:
- VastConfigManagerクラスの実装
- API Keyの検証機能
- SSH鍵の生成・登録機能
- 設定の永続化（electron-store）

**成果物**:
- `src/main/VastConfigManager.ts`

**機能**:
- API Keyの入力・マスク表示・保存
- コスト上限の設定・保存
- API Keyの有効性検証
- SSH公開鍵の生成（Ed25519）
- SSH鍵のVast.aiへの登録
- 設定の永続化

---

### Phase 11: Vast.ai - APIクライアントの実装

**目的**: Vast.ai APIとの通信を管理する

**タスク**:
- VastAPIClientクラスの実装
- 全APIエンドポイントの実装
- エラーハンドリング

**成果物**:
- `src/main/VastAPIClient.ts`

**機能**:
- テンプレート一覧の取得（検索、フィルタリング）
- インスタンスの起動
- インスタンスの状態確認
- インスタンスの一時停止
- インスタンスの終了
- インスタンスの破棄
- 請求履歴の取得

---

### Phase 12: Vast.ai - インスタンス管理機能の実装

**目的**: Vast.aiインスタンスのライフサイクルを管理する

**タスク**:
- InstanceManagerクラスの実装
- 自動起動・終了のフロー管理
- SSH接続と初期設定の自動化
- 起動直後のフォルダ配布（SSHでファイルコピー）
- 起動直後のコマンド実行
- ComfyUIの起動・停止の自動化

**成果物**:
- `src/main/InstanceManager.ts`

**機能**:
- 稼働中マシンの一覧表示
- 稼働中マシンの詳細表示
- 稼働中マシンの一時停止
- 稼働中マシンの終了
- 候補インスタンスの起動
- 起動後の自動SSH接続
- 初期設定の自動実行
- 起動後の指定フォルダ配布（SSHでファイルコピー）
- 起動後の自動コマンド実行
- ComfyUIの自動起動
- 処理完了後のComfyUI自動停止
- コマンド実行後のインスタンス破棄

---

### Phase 13: Vast.ai - SSH接続機能の実装

**目的**: Vast.aiインスタンスへのSSH接続を管理する

**タスク**:
- SSHManagerクラスの実装（ssh2ライブラリ使用）
- コマンド実行機能
- ファイル転送機能

**成果物**:
- `src/main/SSHManager.ts`

**機能**:
- SSH接続の確立
- コマンドの非同期実行
- 出力のリアルタイム監視
- ファイルのアップロード・ダウンロード
- 接続の切断

---

### Phase 14: Vast.ai - コスト・履歴管理機能の実装

**目的**: 使用コストの追跡・表示機能を提供する

**タスク**:
- CostTrackerクラスの実装
- コスト計算機能
- 履歴の保存・エクスポート

**成果物**:
- `src/main/CostTracker.ts`

**機能**:
- 本日/今月の使用額計算
- インスタンス別の累計コスト計算
- ingress/egressの請求額計算
- 請求履歴の更新（手動・自動）
- CSV形式でのエクスポート
- コスト上限の監視・自動停止

---

### Phase 15: Vast.ai - 自動処理連携機能の実装

**目的**: Vast.aiインスタンスとComfyUI処理の連携を自動化する

**タスク**:
- AutoWorkflowIntegrationクラスの実装
- ComfyUIMainCoordinatorとの連携
- 動的サーバー設定の更新

**成果物**:
- `src/main/AutoWorkflowIntegration.ts`

**機能**:
- Vast.aiインスタンス起動後にComfyUIを自動起動
- ComfyUIがプロンプト待ち状態になったら自動タスク送信
- 全タスク送信完了後にComfyUIを停止
- 終了コマンド実行後の待機
- インスタンスの破棄
- 動的なサーバー設定の追加・削除

---

### Phase 16: Electronメインプロセスの実装

**目的**: Electronアプリのメインプロセスを作成する

**タスク**:
- main.tsの実装
- BrowserWindowの作成
- IPCハンドラーの実装（ComfyUI + Vast.ai）
- アプリケーションライフサイクルの管理

**成果物**:
- `src/main/main.ts`

**機能**:
- BrowserWindowの作成・管理
- ComfyUI用IPCハンドラー
- Vast.ai用IPCハンドラー
- アプリ終了時のクリーンアップ

---

### Phase 17: レンダラープロセス（GUI）の実装

**目的**: GUIユーザーインターフェースを作成する

**タスク**:
- HTMLの作成（タブ対応）
- CSSの作成
- TypeScriptの実装
- IPC通信の実装

**成果物**:
- `src/renderer/index.html`
- `src/renderer/styles.css`
- `src/renderer/renderer.ts`

**GUI機能**:

**ヘッダー**:
- タイトル
- 設定ボタン（ComfyUI/Vast.ai切り替え）
- コスト・履歴ボタン

**ComfyUIタブ**:
- 入力ディレクトリ設定
- ワークフローファイル設定
- ループ回数設定
- サーバー設定（追加・削除・編集）
- 設定保存ボタン
- サーバーステータス表示
- ログパネル
- 処理開始・停止ボタン

**Vast.aiタブ**:
- **初期設定エリア**:
  - API Key入力（マスク表示・保存可）
  - コスト上限入力（USD）
  - API Key検証ボタン
  - SSH公開鍵生成&登録ボタン
  - 設定保存ボタン

- **稼働中マシン管理**:
  - 一覧表示（状態、経過時間）
  - 詳細ボタン
  - 一時停止ボタン
  - 終了ボタン

- **候補一覧（テーブル）**:
  - GPU時間単価表示
  - ストレージ時間単価表示
  - ingress単価表示
  - egress単価表示
  - reliability表示
  - 回線速度（up/down）表示
  - 自動起動後SSH接続チェック
  - 起動失敗時リトライチェック
  - 検索機能
  - 行ごとの起動ボタン

- **コスト・履歴**:
  - 本日/今月の使用額表示
  - インスタンス別累計表示
  - ingress/egress請求額表示
  - 請求履歴更新ボタン
  - CSVエクスポートボタン

- **安全装置**:
  - 上限コスト超過時の自動停止チェック

---

### Phase 18: ビルド設定の作成

**目的**: TypeScriptコンパイルとElectronパッケージングの設定

**タスク**:
- tsconfig.jsonの作成
- package.jsonの更新
- スクリプトの定義
- electron-builderの設定

**成果物**:
- `tsconfig.json`
- 更新された`package.json`
- `electron-builder.json`

**ビルド設定**:
- TypeScriptコンパイルオプション
- 出力ディレクトリの設定
- ソースマップの設定
- ビルドスクリプト（build, start, dev, watch）
- パッケージ化設定（Windows/macOS/Linux）

---

## 実装順序の推奨

### 並列実行可能なフェーズ

**並列グループ1**:
- Phase 2: 共通定義の作成
- Phase 3: ComfyUI設定管理機能の実装
- Phase 4: ロギングシステムの実装

**並列グループ2**（グループ1完了後）:
- Phase 5: ComfyUIサーバー監視機能の実装
- Phase 6: ComfyUI画像管理機能の実装
- Phase 7: ComfyUI Switchノード削除機能の実装

**並列グループ3**（グループ2完了後）:
- Phase 8: ComfyUIワークフロー構築機能の実装
- Phase 9: ComfyUIメイン処理機能の実装

**並列グループ4**（グループ1完了後、グループ3と並列可能）:
- Phase 10: Vast.ai初期設定機能の実装
- Phase 11: Vast.ai APIクライアントの実装
- Phase 13: Vast.ai SSH接続機能の実装

**並列グループ5**（グループ4完了後）:
- Phase 12: Vast.aiインスタンス管理機能の実装
- Phase 14: Vast.aiコスト・履歴管理機能の実装

**並列グループ6**（グループ3とグループ5完了後）:
- Phase 15: Vast.ai自動処理連携機能の実装

**並列グループ7**（グループ6完了後）:
- Phase 16: Electronメインプロセスの実装
- Phase 17: レンダラープロセス（GUI）の実装

**最後**:
- Phase 18: ビルド設定の作成

---

## テスト計画

### 単体テスト

対象モジュール:
- ComfyUI系:
  - ComfyUIConfigManager
  - Logger
  - ComfyUIServerWorker
  - ComfyUIQueueMonitor
  - ImageManager
  - SwitchRemover
  - WorkflowBuilder

- Vast.ai系:
  - VastConfigManager
  - VastAPIClient
  - InstanceManager
  - SSHManager
  - CostTracker
  - AutoWorkflowIntegration

カバレッジ目標: 80%以上

### 統合テスト

ComfyUI系:
- シングルサーバーでの処理フロー
- マルチサーバーでのタスク配分
- 空き待機の挙動
- 画像移動の動作
- IPC通信の動作

Vast.ai系:
- インスタンス起動〜終了のフロー
- SSH接続とコマンド実行
- 自動処理連携
- コスト計算の正確性
- コスト上限による自動停止

### E2Eテスト

テストシナリオ:
- ComfyUI設定のGUI操作
- Vast.ai初期設定のGUI操作
- インスタンス起動・管理
- 処理の開始・停止
- ステータスの確認
- ログの確認

---

## 品質管理

### コード品質
- ESLintルールの適用
- Prettierフォーマットの適用
- TypeScript strictモードの使用
- コードレビューの実施

### ドキュメント
- APIドキュメントの作成
- コメントの追加（重要なロジックのみ）
- READMEの作成

---

## リスク管理

### 技術的リスク

| リスク | 影響 | 緩和策 |
|--------|------|--------|
| Node.jsのバージョン互換性 | 高 | Node.jsバージョン固定、依存パッケージのバージョン管理 |
| Electronのセキュリティ更新 | 中 | 定期的なバージョン更新、セキュリティパッチの適用 |
| 非同期処理の複雑さ | 中 | テストによる動作保証、ログによるデバッグ支援 |
| Vast.ai API仕様変更 | 中 | APIバージョン固定、変更監視 |
| SSH接続の安定性 | 中 | リトライ実装、エラーハンドリング強化 |

### 開発リスク

| リスク | 影響 | 緩和策 |
|--------|------|--------|
| スケジュール遅延 | 中 | マイルストーン設定、進捗の可視化 |
| 要件変更 | 中 | 変更管理プロセスの導入 |
| フェーズ数増加による複雑化 | 中 | 並列実行による短縮、タスク管理ツール活用 |

---

## 進捗管理

### マイルストーン

| マイルストーン | 完了目標 | 成果物 |
|--------------|---------|--------|
| MS1 | プロジェクト基盤完了 | Phase 1-4 |
| MS2 | ComfyUIコア機能完了 | Phase 5-9 |
| MS3 | Vast.ai基本機能完了 | Phase 10-14 |
| MS4 | 自動連携機能完了 | Phase 15 |
| MS5 | GUI実装完了 | Phase 16-17 |
| MS6 | リリース準備完了 | Phase 18 + テスト |

### タスク管理ツール

- GitHub Issues（タスク管理）
- GitHub Projects（進捗可視化）
- GitHub Actions（CI/CD）

---

## 開発開始条件

- Node.js 18+ インストール済み
- Python実装の仕様理解済み
- Electronの基本知識あり
- TypeScriptの基礎知識あり
- Vast.aiの基本知識あり

---

## 完了条件

### 必須

**ComfyUI機能**:
- [ ] TypeScriptコードがコンパイル可能
- [ ] Electronアプリが起動する
- [ ] ComfyUI設定がGUIで可能
- [ ] 画像処理が正常に動作
- [ ] ログが正常に出力される
- [ ] マルチサーバー分散処理が動作

**Vast.ai機能**:
- [ ] API Key検証が可能
- [ ] SSH鍵の生成・登録が可能
- [ ] インスタンスの起動・終了が可能
- [ ] SSH接続とコマンド実行が可能
- [ ] コスト追跡が正確
- [ ] コスト上限による自動停止が動作
- [ ] 自動処理連携が動作

**GUI**:
- [ ] タブ切り替えがスムーズ
- [ ] 全ての入力欄・ボタンが機能
- [ ] ステータス表示がリアルタイム
- [ ] エラーメッセージが表示される

### 推奨

- [ ] 単体テストが全て合格
- [ ] 統合テストが全て合格
- [ ] デプロイ手順が確立
- [ ] ユーザーマニュアルが完成

---

## 付録

### 用語集

**ComfyUI関連**:
- **Renderer Process**: ElectronのUIを描画するプロセス
- **Main Process**: Electronのバックエンド処理を行うプロセス
- **IPC**: Inter-Process Communication（プロセス間通信）
- **Mutex**: 相互排他ロック（共有資源の保護）

**Vast.ai関連**:
- **Instance**: Vast.aiのクラウドGPUインスタンス
- **Template**: インスタンス起動用のテンプレート設定
- **Ed25519**: SSH用公開鍵暗号方式
- **ingress**: データ受信量
- **egress**: データ送信量

### 参考リソース

- Electron公式ドキュメント: https://www.electronjs.org/docs
- TypeScript公式ドキュメント: https://www.typescriptlang.org/docs/
- Winstonロギング: https://github.com/winstonjs/winston
- Vast.ai APIドキュメント: https://docs.vast.ai/
- ssh2モジュール: https://github.com/mscdex/ssh2

---

## 改版履歴

| バージョン | 日付 | 変更内容 |
|-----------|------|---------|
| 1.0 | 2026-01-18 | 初版 (Python → TypeScript/Electron移行計画) |
| 1.1 | 2026-01-18 | Vast.ai管理機能を追加、フェーズを18個に拡張 |
