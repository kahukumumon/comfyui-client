# アプリケーションフロー仕様

## 概要

本システムは、以下の2つの独立したコンポーネントで構成されるイベント駆動型の疎結合アーキテクチャを採用する。

### コンポーネント構成

1. **ComfyUI Coordinator**
   - アプリ起動時に常駐
   - 登録されたComfyUIサーバー（ローカル＋Vast.ai）にプロンプトを送信
   - サーバー登録/削除イベントを受信して動的にサーバーリストを更新
   - ComfyUIサーバーとの通信のみを担当

2. **Vast.ai Manager**
   - Vast.aiインスタンスのライフサイクル管理
   - SSH接続、初期設定、ComfyUIセットアップ
   - ComfyUI準備完了イベントを発行

### 通信方式

- コンポーネント間: イベントベースの非同期通信（IPC/EventEmitter）
- ComfyUI Coordinator ↔ ComfyUIサーバー: HTTP API
- Vast.ai Manager ↔ Vast.ai: REST API
- Vast.ai Manager ↔ Vast.aiインスタンス: SSH

---

## 全体フロー図

```mermaid
flowchart TD
    Start([アプリ起動]) --> Init[初期化処理]

    Init --> InitComfyUI[ComfyUI Coordinator起動]
    Init --> InitVast[Vast.ai Manager起動]

    InitComfyUI --> LoadConfig[設定ファイル読み込み]
    LoadConfig --> RegisterLocal[ローカルサーバー登録]

    RegisterLocal --> ShowHome[ホーム画面表示]

    ShowHome --> UserAction{ユーザー操作}

    UserAction -->|画像処理開始| CheckImages[画像検索]
    UserAction -->|インスタンス手動起動| ManualStart[Vast.aiインスタンス起動]
    UserAction -->|稼働中マシン管理| ManageInstances[インスタンス管理画面]
    UserAction -->|終了| TerminateApp[アプリ終了]

    CheckImages --> ImagesExist{画像あり?}

    ImagesExist -->|なし| ProcessingComplete[処理完了イベント発行]
    ImagesExist -->|あり| ProcessImages[画像処理開始]

    ProcessingComplete --> StopAllInstances[全インスタンス停止]
    StopAllInstances --> ShowIdle[アイドル状態表示]

    ManualStart --> ShowHome

    ShowIdle --> UserAction
```

---

## アーキテクチャ構成図

```mermaid
flowchart TB
    subgraph "ユーザーインターフェース"
        GUI[GUI Component]
    end

    subgraph "イベントバス"
        EventBus[EventBus / IPC]
    end

    subgraph "ComfyUI Coordinator"
        Coordinator[ComfyUI Coordinator]
        Queue[QueueMonitor]
        Servers[登録済みサーバー一覧]
    end

    subgraph "Vast.ai Manager"
        VastMgr[Vast.ai Manager]
        Instances[Vast.aiインスタンス管理]
        SSH[SSHManager]
        Setup[初期セットアップ]
    end

    subgraph "外部サービス"
        VastAPI[Vast.ai API]
        ComfyUIServers[ComfyUI Servers<br/>HTTP APIで統一]
    end

    GUI -->|操作| EventBus
    EventBus -->|イベント| VastMgr
    VastMgr -->|サーバー準備完了イベント| EventBus
    EventBus -->|サーバー追加| Coordinator

    Coordinator --> Queue
    Queue --> Servers
    Servers -->|HTTP API| ComfyUIServers

    VastMgr -->|REST API| VastAPI
    VastMgr -->|SSH| ComfyUIServers
```

---

## コンポーネント詳細フロー

### ComfyUI Coordinatorフロー

```mermaid
flowchart TD
    InitCoor([ComfyUI Coordinator起動]) --> LoadCoorConfig[設定ファイル読み込み]
    LoadCoorConfig --> RegisterLocalServers[ローカルサーバー登録]

    RegisterLocalServers --> StartQueueMonitor[QueueMonitor起動]
    StartQueueMonitor --> ListenEvents[イベント待機]

    ListenEvents --> EventCheck{イベント受信?}

    EventCheck -->|サーバー追加イベント| AddServer[サーバー追加]
    EventCheck -->|サーバー削除イベント| RemoveServer[サーバー削除]
    EventCheck -->|処理開始イベント| StartProcessing[画像処理開始]
    EventCheck -->|待機| ListenEvents

    AddServer --> ValidateServer{サーバー接続確認}
    ValidateServer -->|成功| UpdateServerList[サーバーリスト更新]
    ValidateServer -->|失敗| LogServerError[エラーログ]

    UpdateServerList --> ListenEvents
    LogServerError --> ListenEvents

    RemoveServer --> StopServerMonitoring[監視停止]
    StopServerMonitoring --> UpdateServerList

    StartProcessing --> ScanImages[画像スキャン]
    ScanImages --> HasImages{画像あり?}

    HasImages -->|なし| ProcessingComplete[処理完了]
    HasImages -->|あり| SelectAvailable[空きサーバー選択]

    SelectAvailable --> CheckQueue{キュー状態確認}

    CheckQueue -->|空きあり| UploadImage[画像アップロード]
    CheckQueue -->|全busy| WaitAvailable[1分待機]

    WaitAvailable --> SelectAvailable

    UploadImage --> BuildWorkflow[ワークフロー構築]
    BuildWorkflow --> SendPrompt[プロンプト送信]

    SendPrompt --> SendResult{送信成功?}

    SendResult -->|成功| UpdateQueueStatus[キュー状態更新]
    SendResult -->|失敗| LogUploadError[エラーログ]

    UpdateQueueStatus --> CheckLoopCount{loop回数達成?}
    LogUploadError --> SelectAvailable

    CheckLoopCount -->|いいえ| SelectAvailable
    CheckLoopCount -->|はい| MoveProcessed[画像移動]

    MoveProcessed --> ScanImages

    ProcessingComplete --> ListenEvents
```

---

### Vast.ai Managerフロー

```mermaid
flowchart TD
    InitVast([Vast.ai Manager起動]) --> LoadVastConfig[Vast.ai設定読み込み]
    LoadVastConfig --> InitSSH[SSHManager初期化]

    InitSSH --> ListenVastEvents[イベント待機]

    ListenVastEvents --> VastEventCheck{イベント受信?}

    VastEventCheck -->|インスタンス起動リクエスト| ValidateTemplate[テンプレート選択]
    VastEventCheck -->|コスト上限通知| CheckCosts[コスト確認]
    VastEventCheck -->|インスタンス停止リクエスト| StopInstance[インスタンス停止]
    VastEventCheck -->|待機| ListenVastEvents

    ValidateTemplate --> CallVastAPI[Vast.ai APIで起動]
    CallVastAPI --> LaunchResult{起動成功?}

    LaunchResult -->|失敗| RetryLaunch{リトライ回数<3?}
    RetryLaunch -->|はい| CallVastAPI
    RetryLaunch -->|いいえ| NotifyLaunchFail[起動失敗通知]

    LaunchResult -->|成功| WaitInstance[インスタンス初期化待機]
    WaitInstance --> CheckReady{準備完了?}

    CheckReady -->|いいえ| CheckReady
    CheckReady -->|はい| ConnectSSH[SSH接続]

    ConnectSSH --> SSHResult{接続成功?}

    SSHResult -->|失敗| NotifySSHFail[SSH接続失敗通知]
    SSHResult -->|成功| RunSetup[初期セットアップ実行]

    RunSetup --> SetupResult{セットアップ成功?}

    SetupResult -->|失敗| NotifySetupFail[セットアップ失敗通知]
    SetupResult -->|成功| StartComfyUI[ComfyUI起動コマンド]

    StartComfyUI --> ComfyUIStart{起動成功?}

    ComfyUIStart -->|失敗| NotifyComfyUIFail[ComfyUI起動失敗通知]
    ComfyUIStart -->|成功| MonitorComfyUI[ComfyUI監視開始]

    MonitorComfyUI --> CheckComfyUIReady{プロンプト待ち状態?}

    CheckComfyUIReady -->|いいえ| MonitorComfyUI
    CheckComfyUIReady -->|はい| EmitReadyEvent[準備完了イベント発行]

    EmitReadyEvent --> RegisterInList[インスタンス登録]
    RegisterInList --> ListenVastEvents

    NotifyLaunchFail --> ListenVastEvents
    NotifySSHFail --> ListenVastEvents
    NotifySetupFail --> ListenVastEvents
    NotifyComfyUIFail --> ListenVastEvents

    CheckCosts --> CostOver{コスト超過?}
    CostOver -->|はい| EmitStopEvent[インスタンス停止イベント発行]
    CostOver -->|いいえ| ListenVastEvents

    EmitStopEvent --> StopInstance

    StopInstance --> StopComfyUIProc[ComfyUI停止]
    StopComfyUIProc --> RunCleanup[終了コマンド実行]
    RunCleanup --> WaitTerminate[終了待機]

    WaitTerminate --> TerminateInstance[インスタンス破棄]
    TerminateInstance --> EmitRemoveEvent[サーバー削除イベント発行]

    EmitRemoveEvent --> ListenVastEvents
```

---

## イベント駆動シーケンス（インスタンス起動〜処理追加）

```mermaid
sequenceDiagram
    participant User as ユーザー
    participant GUI as GUI
    participant EventBus as イベントバス
    participant VastMgr as Vast.ai Manager
    participant VastAPI as Vast.ai API
    participant SSH as SSHManager
    participant ComfyUI as ComfyUI Server
    participant Coor as ComfyUI Coordinator
    participant Queue as QueueMonitor

    Note over User,GUI: ユーザーがインスタンス起動ボタンクリック
    User->>GUI: 起動リクエスト
    GUI->>EventBus: イベント発行（インスタンス起動）

    EventBus->>VastMgr: イベント受信
    VastMgr->>VastAPI: インスタンス起動APIコール
    VastAPI-->>VastMgr: 起動成功

    Note over VastMgr,SSH: 初期化待機後SSH接続
    VastMgr->>SSH: SSH接続
    SSH-->>VastMgr: 接続成功

    VastMgr->>ComfyUI: 初期セットアップコマンド
    ComfyUI-->>VastMgr: セットアップ完了

    VastMgr->>ComfyUI: ComfyUI起動コマンド
    ComfyUI->>ComfyUI: プロセス起動

    Note over VastMgr,ComfyUI: ComfyUI準備完了待機
    VastMgr->>ComfyUI: ステータス確認
    ComfyUI-->>VastMgr: プロンプト待ち状態

    Note over VastMgr,EventBus: 準備完了イベント発行
    VastMgr->>EventBus: イベント発行（サーバー準備完了）

    Note over EventBus,Coor: ComfyUI Coordinatorがイベント受信
    EventBus->>Coor: イベント受信（サーバー追加）
    Coor->>ComfyUI: 接続確認
    ComfyUI-->>Coor: レスポンス

    Coor->>Queue: 新サーバー追加

    Note over Coor,ComfyUI: 通常の処理ループへ
    Coor->>Queue: 空きサーバー検索
    Queue-->>Coor: Vast.aiサーバー発見
    Coor->>ComfyUI: タスク送信
    ComfyUI-->>Coor: タスク受信

    Note over User,GUI: ユーザーへの通知はGUIがイベント受信
    EventBus->>GUI: イベント受信（準備完了）
    GUI->>User: "インスタンス準備完了"
```

---

## 画像処理フロー（ComfyUI Coordinatorのみ）

```mermaid
flowchart TD
    StartProc([処理開始]) --> LoadWorkflow[ワークフロー読み込み]
    LoadWorkflow --> LoopImages[画像ループ]

    LoopImages --> GetNextImage[次の画像取得]
    GetNextImage --> HasMoreImage{画像あり?}

    HasMoreImage -->|なし| WaitAllComplete[全サーバーrunning=0待機]
    HasMoreImage -->|あり| LoopCount[loop回数ループ]

    WaitAllComplete --> CheckQueueStatus[全サーバーキュー状態確認]
    CheckQueueStatus --> AllComplete{running=0<br/>pending=0?}

    AllComplete -->|いいえ| WaitAllComplete
    AllComplete -->|はい| RunUpscale[アップスケールコマンド実行]

    RunUpscale --> UpscaleResult{アップスケール成功?}

    UpscaleResult -->|失敗| LogUpscaleError[エラーログ]
    UpscaleResult -->|成功| ProcComplete([処理完了])

    LogUpscaleError --> ProcComplete

    LoopCount --> RequestServer[空きサーバー要求]
    RequestServer --> QueueCheck[QueueMonitor問い合わせ]

    QueueCheck --> QueueResult{空きサーバーあり?}

    QueueResult -->|あり| GetAvailableServer[空きサーバー取得]
    QueueResult -->|なし| WaitOneMin[1分待機]

    WaitOneMin --> RequestServer

    GetAvailableServer --> GetServerURL[サーバーURL取得]
    GetServerURL --> UploadImg[画像アップロード]

    UploadImg --> UploadResult{アップロード成功?}

    UploadResult -->|失敗| LogUploadErr[エラーログ]
    UploadResult -->|成功| BuildWF[ワークフロー構築]

    LogUploadErr --> RequestServer

    BuildWF --> SendHTTP[HTTP POST送信]
    SendHTTP --> HTTPResult{送信成功?}

    HTTPResult -->|失敗| LogHTTPErr[エラーログ]
    HTTPResult -->|成功| IncSuccessCount[成功回数++]

    LogHTTPErr --> RequestServer

    IncSuccessCount --> CheckLoopDone{loop回数達成?}

    CheckLoopDone -->|いいえ| RequestServer
    CheckLoopDone -->|はい| MoveImg[画像移動]

    MoveImg --> LoopImages
```

---

## Vast.aiインスタンス終了シーケンス（処理完了時）

```mermaid
sequenceDiagram
    participant Coor as ComfyUI Coordinator
    participant EventBus as イベントバス
    participant VastMgr as Vast.ai Manager
    participant SSH as SSHManager
    participant SFTP as SFTP
    participant ComfyUI as ComfyUI Server
    participant VastAPI as Vast.ai API
    participant GUI as GUI

    Note over Coor: 全画像処理完了＆アップスケール完了
    Coor->>Coor: 処理完了判定

    Note over Coor,EventBus: 処理完了イベント発行
    Coor->>EventBus: イベント発行（処理完了）
    Coor->>Coor: ローカルサーバーは停止しない

    Note over EventBus,VastMgr: Vast.ai Managerがイベント受信
    EventBus->>VastMgr: イベント受信（処理完了）

    VastMgr->>VastMgr: Vast.aiインスタンス一覧取得
    activate VastMgr

    loop 各インスタンス
        VastMgr->>SSH: SSH接続
        SSH-->>VastMgr: 接続成功

        Note over VastMgr,SFTP: SFTPでファイルダウンロード
        VastMgr->>SFTP: SFTP接続
        SFTP-->>VastMgr: 接続成功

        VastMgr->>SFTP: 出力ファイル一覧取得
        SFTP-->>VastMgr: ファイルリスト

        loop 各ファイル
            VastMgr->>SFTP: ファイルダウンロード
            SFTP-->>VastMgr: ダウンロード完了
        end

        VastMgr->>SFTP: 接続切断
        SFTP-->>VastMgr: 切断完了

        Note over VastMgr,ComfyUI: ComfyUI停止＆終了
        VastMgr->>ComfyUI: ComfyUI停止コマンド
        ComfyUI->>ComfyUI: プロセス停止
        ComfyUI-->>SSH: 停止完了
        SSH-->>VastMgr: 停止完了

        VastMgr->>ComfyUI: 終了コマンド
        ComfyUI-->>SSH: 実行完了
        SSH-->>VastMgr: 実行完了

        VastMgr->>VastAPI: インスタンス破棄API
        VastAPI-->>VastMgr: 破棄完了

        VastMgr->>EventBus: イベント発行（サーバー削除）
    end

    Note over VastMgr,GUI: 通知
    EventBus->>GUI: イベント受信（インスタンス削除完了）
    GUI->>GUI: "処理完了：ファイルダウンロード＆インスタンス停止"
```

---

## Vast.aiインスタンス終了シーケンス（ユーザー手動停止時）

```mermaid
sequenceDiagram
    participant User as ユーザー
    participant GUI as GUI
    participant EventBus as イベントバス
    participant VastMgr as Vast.ai Manager
    participant SSH as SSHManager
    participant ComfyUI as ComfyUI Server
    participant VastAPI as Vast.ai API
    participant Coor as ComfyUI Coordinator

    Note over User,GUI: ユーザーがインスタンス停止ボタンクリック
    User->>GUI: インスタンス停止リクエスト
    GUI->>EventBus: イベント発行（インスタンス停止）

    EventBus->>VastMgr: イベント受信（インスタンス停止）
    EventBus->>Coor: イベント受信（インスタンス停止）

    Note over Coor,ComfyUI: Coordinatorはサーバー削除のみ
    Coor->>Coor: サーバーリストから削除
    Coor->>ComfyUI: （通信なし）

    Note over VastMgr,ComfyUI: Vast.ai Managerは完全制御
    VastMgr->>SSH: SSH接続
    SSH-->>VastMgr: 接続成功

    VastMgr->>ComfyUI: 停止コマンド
    ComfyUI->>ComfyUI: プロセス停止
    ComfyUI-->>SSH: 停止完了
    SSH-->>VastMgr: 停止完了

    VastMgr->>ComfyUI: 終了コマンド
    ComfyUI-->>SSH: 実行完了
    SSH-->>VastMgr: 実行完了

    VastMgr->>VastAPI: インスタンス破棄API
    VastAPI-->>VastMgr: 破棄完了

    VastMgr->>EventBus: イベント発行（サーバー削除完了）
    EventBus->>GUI: イベント受信
    GUI->>User: "インスタンス削除完了"
```

---

## メインループ状態遷移

```mermaid
stateDiagram-v2
    [*] --> Initializing: アプリ起動

    Initializing --> ComfyUIIdle: Coordinator起動
    Initializing --> VastIdle: Vast.ai Manager起動

    Note over ComfyUIIdle,VastIdle: 2つのコンポーネントが独立して稼働

    state ComfyUIIdle {
        [*] --> LoadConfig: 設定読み込み
        LoadConfig --> Waiting: ローカルサーバー登録完了
        Waiting --> Waiting: イベント待機
        Waiting --> Processing: 処理開始イベント
        Processing --> Waiting: 処理完了
    }

    state VastIdle {
        [*] --> Ready: 準備完了
        Ready --> Ready: イベント待機
        Ready --> Launching: 起動イベント
        Launching --> Ready: 起動失敗
        Launching --> SettingUp: 起動成功
        SettingUp --> Monitoring: 準備完了イベント発行
        Monitoring --> Ready: 停止イベント
        Monitoring --> Error: エラー
        Error --> Ready
    }

    ComfyUIIdle --> [*]: アプリ終了
    VastIdle --> [*]: アプリ終了
```

---

## イベント定義

### イベント名一覧

| イベント名 | 送信元 | 受信先 | 説明 | ペイロード |
|-----------|--------|--------|------|-----------|
| `vast:instance:launch` | GUI | Vast.ai Manager | インスタンス起動リクエスト | templateId, options |
| `vast:instance:ready` | Vast.ai Manager | EventBus, GUI | ComfyUI準備完了 | instanceId, serverUrl |
| `comfyui:server:add` | EventBus | ComfyUI Coordinator | サーバー追加通知 | serverId, serverUrl |
| `comfyui:server:remove` | Vast.ai Manager | EventBus | サーバー削除通知 | serverId |
| `comfyui:processing:start` | GUI | ComfyUI Coordinator | 画像処理開始 | - |
| `comfyui:processing:complete` | ComfyUI Coordinator | EventBus | 画像処理完了 | - |
| `comfyui:processing:stop` | GUI | ComfyUI Coordinator | 画像処理停止 | - |
| `vast:instance:stop` | GUI, EventBus | Vast.ai Manager | インスタンス停止リクエスト | instanceId |
| `vast:cost:exceeded` | Vast.ai Manager | GUI, Vast.ai Manager | コスト超過通知 | currentCost, limit |
| `error:occurred` | 全コンポーネント | GUI | エラー通知 | code, message, details |

---

## データフロー

```mermaid
flowchart LR
    subgraph "ユーザー設定"
        Config[config.json]
        Workflow[workflow JSON]
    end

    subgraph "ComfyUI Coordinator"
        Queue[QueueMonitor]
        ImageDir[画像ディレクトリ]
    end

    subgraph "Vast.ai Manager"
        Templates[テンプレート一覧]
        Instances[インスタンス管理]
        SSH[SSH接続]
        Cost[コスト追跡]
    end

    subgraph "外部"
        VastAPI[Vast.ai API]
        ComfyUIServers[ComfyUI Servers<br/>ローカル+Vast.ai]
    end

    Config --> Queue

    ImageDir --> Queue

    Queue -->|HTTP| ComfyUIServers
    ComfyUIServers -->|HTTP| Queue

    Templates --> Instances
    VastAPI -->|REST| Instances
    Instances -->|REST| VastAPI

    Instances --> SSH
    SSH -->|SSH| ComfyUIServers
    Cost --> Instances
```

---

## 重要なポイント

### 疎結合の実現

1. **イベント駆動アーキテクチャ**
   - コンポーネント間の直接呼び出しを排除
   - イベントバス経由で疎結合に通信

2. **責務の分離**
   - ComfyUI Coordinator: ComfyUIサーバーとの通信のみ
   - Vast.ai Manager: Vast.aiインスタンスのライフサイクル管理のみ

3. **独立稼働**
   - どちらのコンポーネントも独立して起動・終了可能
   - 一方の障害が他方に影響しない

### ComfyUI Coordinatorの動作

- 起動時にローカルサーバーを登録
- 常にイベント待機
- サーバー追加イベント受信時、サーバーを追加
- サーバー削除イベント受信時、サーバーを削除
- 処理開始イベント受信時、画像処理開始

### Vast.ai Managerの動作

- 起動時に準備完了
- インスタンス起動イベント受信時、起動プロセス開始
- ComfyUI準備完了時、イベント発行
- コスト超過時、停止イベント発行
- インスタンス停止イベント受信時、停止プロセス開始

### 通信の分離

- **ComfyUI Coordinator ↔ ComfyUIサーバー**: HTTP API（プロンプト送信、キュー状態確認）
- **Vast.ai Manager ↔ Vast.ai API**: REST API（インスタンス起動、破棄）
- **Vast.ai Manager ↔ Vast.aiインスタンス**: SSH（初期設定、ComfyUI起動/停止）
- **ComfyUI Coordinator ↔ Vast.ai Manager**: イベントバス（準備完了、削除通知）

### スケーラビリティ

- ComfyUI Coordinatorは他のクラウドプロバイダーにも対応可能（イベント駆動のため）
- Vast.ai Managerは独立してVast.aiの機能拡張に対応可能
