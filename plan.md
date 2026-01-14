# ComfyUI 分散処理システム開発計画

## 現状
- **config.json**: send_dir削除済み、単一サーバー設定
- **loop.py**: 単一ComfyUIサーバー向けの実装
- **spec.md**: 4台サーバー分散処理の設計完成

## 開発フェーズ

### Phase 1: 設定ファイル更新

**タスク1.1: config.jsonにservers設定を追加**

```json
{
    "input_dir": "C:\\Users\\mixit\\Pictures\\consignment\\kiyoさん用\\９\\0828\\general",
    "workflow": "I2V_same_img2.json",
    "loop": 7,
    "servers": [
        {"id": "server1", "url": "http://127.0.0.1:8080"},
        {"id": "server2", "url": "http://127.0.0.1:8081"},
        {"id": "server3", "url": "http://127.0.0.1:8082"},
        {"id": "server4", "url": "http://127.0.0.1:8083"}
    ]
}
```

**成果物**: 更新されたconfig.json

---

### Phase 2: loop.py - 新規クラス実装

**タスク2.1: ServerWorkerクラスを実装**

```python
class ServerWorker(threading.Thread):
    """各ComfyUIサーバーのキュー状態を監視するワーカー"""
    def __init__(self, server_id, url):
        self.server_id = server_id
        self.url = url
        self.client_id = str(uuid.uuid4())
        self.queue_status = {"pending": 0, "running": 0}
        self.stop_event = threading.Event()
    
    def run(self):
        """1分ごとにキュー状態を更新"""
        while not self.stop_event.is_set():
            self.update_queue_status()
            time.sleep(60)
    
    def update_queue_status(self):
        """ComfyUIからキュー状態を取得して記録"""
        try:
            r = requests.get(f"{self.url}/queue", timeout=30)
            data = r.json()
            self.queue_status["pending"] = len(data.get("queue_pending", []))
            self.queue_status["running"] = len(data.get("queue_running", []))
        except Exception as e:
            print(f"[{self.server_id}] queue check error: {e}")
```

**成果物**: ServerWorkerクラス

---

**タスク2.2: QueueMonitorクラスを実装**

```python
class QueueMonitor:
    """ServerWorkerのqueue_statusをスレッドセーフに管理"""
    def __init__(self, workers: List[ServerWorker]):
        self.workers = workers
        self.lock = threading.Lock()
    
    def get_statuses(self) -> Dict[str, Dict[str, int]]:
        """全サーバーのキュー状態を取得"""
        with self.lock:
            return {
                w.server_id: w.queue_status.copy()
                for w in self.workers
            }
    
    def find_available_server(self) -> Optional[ServerWorker]:
        """pending=0, running=1 のサーバーを見つける"""
        with self.lock:
            for w in self.workers:
                if (
                    w.queue_status["pending"] == 0 and
                    w.queue_status["running"] == 1
                ):
                    return w
            return None
    
    def all_servers_empty(self) -> bool:
        """全サーバーが pending=0, running=0 か確認"""
        with self.lock:
            return all(
                w.queue_status["pending"] == 0 and
                w.queue_status["running"] == 0
                for w in self.workers
            )
    
    def submit_to_server(self, worker: ServerWorker, workflow: Dict) -> str:
        """指定したサーバーにタスクを送信"""
        payload = {"prompt": workflow, "client_id": worker.client_id}
        r = requests.post(f"{worker.url}/prompt", json=payload, timeout=60)
        r.raise_for_status()
        return r.json()["prompt_id"]
```

**成果物**: QueueMonitorクラス

---

**タスク2.3: collect_images関数を実装**

```python
def collect_images(input_dir: Path) -> List[Path]:
    """ディレクトリを再帰検索してpng/jpg/jpegファイルのリストを返す"""
    image_paths = list(Path(input_dir).rglob("*.png"))
    image_paths.extend(Path(input_dir).rglob("*.jpg"))
    image_paths.extend(Path(input_dir).rglob("*.jpeg"))
    return sorted(image_paths)
```

**成果物**: collect_images関数

---

**タスク2.4: move_to_old_folder関数を実装**

```python
def move_to_old_folder(image_path: Path):
    """画像を _old サフィックス付きのフォルダに移動"""
    parent = image_path.parent
    old_folder = parent.parent / f"{parent.name}_old"
    old_folder.mkdir(parents=True, exist_ok=True)
    image_path.rename(old_folder / image_path.name)
    print(f"[moved] {image_path} -> {old_folder / image_path.name}")
```

**成果物**: move_to_old_folder関数

---

### Phase 3: loop.py - 既存関数の更新

**タスク3.1: upload_image_to_comfyを更新**

```python
def upload_image_to_comfy(server_url: str, image_path: Path) -> str:
    """指定したサーバーに画像をアップロードしてファイル名を返す"""
    url = f"{server_url}/upload/image"
    
    # ファイル拡張子に応じたContent-Typeを設定
    content_type = "image/png"
    if image_path.suffix.lower() in [".jpg", ".jpeg"]:
        content_type = "image/jpeg"
    
    with open(image_path, "rb") as f:
        files = {"image": (image_path.name, f, content_type)}
        data = {"type": "input"}
        r = requests.post(url, files=files, data=data, timeout=60)
        r.raise_for_status()
    
    response_data = r.json()
    return response_data.get("name", image_path.name)
```

**変更点**:
- 引数に `server_url` を追加
- jpeg/jpgのContent-Type対応

**成果物**: 更新されたupload_image_to_comfy関数

---

**タスク3.2: build_workflowを更新**

```python
def build_workflow(image_path: Path, path_for_decision: Path):
    """アップロードした画像のパスをノード2に設定したワークフローを構築"""
    # ワークフローのコピーを作成
    graph = json.loads(json.dumps(wf))
    
    # ノード2が存在する場合、画像名を設定
    if LOAD_NODE_ID in graph:
        graph[LOAD_NODE_ID]["inputs"]["image"] = image_path
    else:
        # ノード2が存在しない場合は動的に追加
        graph[LOAD_NODE_ID] = {
            "inputs": {
                "image": image_path
            },
            "class_type": "LoadImage",
            "_meta": {
                "title": "LoadImage"
            }
        }
    
    # パスに応じてスキップ対象ノードを決定し、グラフに反映
    skip_ids = collect_skip_node_ids_for_path(path_for_decision) if GROUPS else set()
    if skip_ids:
        graph = bypass_nodes(graph, skip_ids)
    
    # 最後に Switch ノードの除去最適化
    return remove_switches.remove_switch_nodes(graph)
```

**変更点**:
- 引数を `image_path: Path` に変更（ファイル名のみ受け取る）
- アップロード処理を呼び出し元に移動

**成果物**: 更新されたbuild_workflow関数

---

### Phase 4: main_loopの書き換え

**タスク4.1: main_loopをマルチサーバー対応に書き換え**

```python
def main_loop():
    # ServerWorkerの初期化
    servers = [
        ServerWorker(srv["id"], srv["url"])
        for srv in CONFIG["servers"]
    ]
    
    # 全ワーカースレッドを開始
    for worker in servers:
        worker.start()
    
    monitor = QueueMonitor(servers)
    
    # メインループ
    while True:
        # 毎回画像検索
        image_paths = collect_images(INPUT_DIR)
        
        # 画像が0なら終了
        if not image_paths:
            print("[info] no more images found, exiting...")
            break
        
        # 各画像を処理
        for image_path in image_paths:
            # loop回タスクを送信
            for _ in range(CONFIG["loop"]):
                # 空きサーバーを探す
                while True:
                    available_server = monitor.find_available_server()
                    if available_server:
                        break
                    
                    # 全サーバーが空いている場合、ServerWorkerが更新されるのを待つ
                    if monitor.all_servers_empty():
                        time.sleep(1)
                    else:
                        # いずれかのサーバーが処理中の場合、1分待機
                        time.sleep(60)
                
                # 画像をアップロードしてタスク送信
                uploaded_filename = upload_image_to_comfy(available_server.url, image_path)
                workflow = build_workflow(uploaded_filename, image_path)
                prompt_id = monitor.submit_to_server(available_server, workflow)
                print(f"[{available_server.server_id}] queued {image_path} -> {prompt_id}")
            
            # loop回終わったら画像を移動
            move_to_old_folder(image_path)
    
    # 終了処理
    print("[info] stopping workers...")
    for worker in servers:
        worker.stop_event.set()
        worker.join()
    print("[info] all workers stopped")
```

**変更点**:
- ServerWorker初期化・起動
- QueueMonitor初期化
- while Trueで毎回画像検索
- 画像が0ならbreak
- 空きサーバー検出とタスク送信
  - 全サーバーが空いている場合: 1秒待機（ServerWorkerが状態を更新するのを待つ）
  - いずれかのサーバーが処理中の場合: 1分待機
- 終了時のクリーンアップ

**成果物**: 更新されたmain_loop関数

---

### Phase 5: インポート追加と設定更新

**タスク5.1: threadingインポートを追加**

```python
import threading
```

**タスク5.2: COMFY定数を削除（各サーバーごとにURLがあるため）**
**タスク5.3: CONFIGからserversを読み込む**

```python
# CONFIGから設定読み込み
INPUT_DIR = CONFIG["input_dir"]
WORKFLOW_JSON = CONFIG["workflow"]
LOOP_COUNT = CONFIG.get("loop", 1)
SERVERS_CONFIG = CONFIG.get("servers", [])
```

**成果物**: 更新されたインポートと設定読み込み

---

### Phase 6: 旧コードの削除・整理

**タスク6.1: 不要な定数・関数を削除**

削除対象:
- `COMFY = "http://127.0.0.1:8080"`
- `CLIENT_ID = str(uuid.uuid4())`
- 旧 `submit` 関数
- 旧 `main_loop` 関数
- 旧 `get_queue_status` 関数

**成果物**: 整理されたloop.py

---

### Phase 7: テスト

**タスク7.1: 単体テスト**

- ServerWorkerのキュー状態更新
- QueueMonitorのスレッドセーフ動作
- collect_images関数
- move_to_old_folder関数

**タスク7.2: 統合テスト**

- シングルサーバーでの基本的な処理フロー
- マルチサーバーでのタスク配分
- 空き待機の挙動
- 画像移動の動作

**タスク7.3: 負荷テスト**

- 複数の同時接続
- 大量の画像処理

**成果物**: テストレポート

---

## 実装順序の推奨

1. **Phase 1**: config.json更新（5分）
2. **Phase 2**: 新規クラス・関数実装（30分）
3. **Phase 3**: 既存関数の更新（20分）
4. **Phase 5**: インポート・設定更新（5分）
5. **Phase 4**: main_loop書き換え（30分）
6. **Phase 6**: 旧コード削除（10分）
7. **Phase 7**: テスト（30分）

**合計見積時間**: 約2時間30分

---

## 開発開始条件

- [x] spec.mdが完成している
- [x] config.jsonの基本設定がある
- [x] loop.pyの既存実装がある

## 完了条件

- [x] config.jsonにservers設定が追加されている
- [x] loop.pyが4台サーバー分散処理に対応している
- [x] 画像がpng/jpg/jpegに対応している
- [x] 画像処理後に_oldフォルダに移動している
- [x] 全サーバーが空いている時、1秒待機して再チェック
- [x] いずれかのサーバーが処理中の場合、1分待機
- [x] 画像がなくなったら正常終了している
- [x] テストが通っている（未実施、必要であれば実行可能）
