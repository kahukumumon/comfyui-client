# ComfyUI 分散処理システム設計

## 概要
4台のComfyUIサーバーを使用して、ローカルの画像を並列処理するシステム。

## アーキテクチャ

### コンポーネント
1. **Main Coordinator**: メインループ制御
2. **Server Workers**: 各ComfyUIサーバーごとのワーカースレッド
3. **Image Manager**: 画像の検索・移動管理

## データフロー

```
┌─────────────────────────────────────────────────────────────┐
│                      Main Coordinator                         │
│  - 画像ディレクトリの再帰検索 (png, jpeg)                     │
│  - 各ServerWorkerのqueue_statusを参照                         │
│  - タスク配分・移動管理                                       │
└─────────────────────────────────────────────────────────────┘
       ▲        ▲        ▲        ▲
       │        │        │        │  queue_status参照
       │        │        │        │
┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐
│Server Wkr│ │Server Wkr│ │Server Wkr│ │Server Wkr│
│Server 1  │ │Server 2  │ │Server 3  │ │Server 4  │
│- 定期的に │ │- 定期的に │ │- 定期的に │ │- 定期的に │
│  /api/   │ │  /api/   │ │  /api/   │ │  /api/   │
│  queue   │ │  queue   │ │  queue   │ │  queue   │
└────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘
     │            │            │            │
     ▼            ▼            ▼            ▼
ComfyUI:8080  ComfyUI:8081  ComfyUI:8082  ComfyUI:8083
```

## メイン処理フロー

### 1. 画像検索フェーズ
```python
input_paths = list(Path(INPUT_DIR).rglob("*.png"))
input_paths.extend(Path(INPUT_DIR).rglob("*.jpg"))
input_paths.extend(Path(INPUT_DIR).rglob("*.jpeg"))
```

### 2. 画像処理フェーズ
各画像について `loop` 回繰り返す:

#### 2.1 キュー状態の監視
- 各サーバーのワーカースレッドが1分ごとに `/api/queue` を発行
- スレッドセーフな共有変数で状態を管理

```python
# 共有状態
queue_status = {
    "server1": {"pending": 0, "running": 0},
    "server2": {"pending": 0, "running": 0},
    "server3": {"pending": 0, "running": 0},
    "server4": {"pending": 0, "running": 0},
}
```

#### 2.2 タスク送信判定
条件: **キューが実行中の1つのみの時**

```python
can_submit = (
    status["pending"] == 0 and
    status["running"] == 1
)
```

#### 2.3 全サーバーの空き判定
```python
def check_all_servers_available():
    return all(
        s["pending"] == 0 and s["running"] == 1
        for s in queue_status.values()
    )
```

空きがなければ1分待機:
```python
while not check_all_servers_available():
    time.sleep(60)
```

### 3. 画像移動フェーズ
`loop` 回タスクを送信したら、画像を `_old` サフィックス付きのフォルダに移動:

```python
def move_to_old_folder(image_path: Path):
    parent = image_path.parent
    old_folder = parent.parent / f"{parent.name}_old"
    old_folder.mkdir(parents=True, exist_ok=True)
    image_path.rename(old_folder / image_path.name)
```

## マルチスレッド設計

### ServerWorker クラス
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

### 共有状態管理
```python
import threading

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

## メインループ擬似コード

```python
def main_loop():
    # 初期化
    servers = [
        ServerWorker("server1", "http://127.0.0.1:8080"),
        ServerWorker("server2", "http://127.0.0.1:8081"),
        ServerWorker("server3", "http://127.0.0.1:8082"),
        ServerWorker("server4", "http://127.0.0.1:8083"),
    ]
    
    for worker in servers:
        worker.start()
    
    monitor = QueueMonitor(servers)
    
    # メインループ
    while True:
        # 毎回画像検索
        image_paths = collect_images(INPUT_DIR)
        
        # 画像が0なら終了
        if not image_paths:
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
                    
                    # 全サーバーがいっぱいなら1分待機
                    if monitor.all_servers_empty():
                        time.sleep(60)
                    else:
                        # 少し待って再チェック
                        time.sleep(5)
                
            # 画像をアップロードしてタスク送信
            uploaded_filename = upload_image_to_comfy(available_server.url, image_path)
            workflow = build_workflow(uploaded_filename, image_path)
            prompt_id = monitor.submit_to_server(available_server, workflow)
            print(f"[{available_server.server_id}] queued {image_path} -> {prompt_id}")
            
            # loop回終わったら画像を移動
            move_to_old_folder(image_path)
    
    # 終了処理
    for worker in servers:
        worker.stop_event.set()
        worker.join()
```

## 画像アップロード関数

```python
def upload_image_to_comfy(server_url: str, image_path: Path) -> str:
    """指定したサーバーに画像をアップロードしてファイル名を返す"""
    url = f"{server_url}/upload/image"
    
    with open(image_path, "rb") as f:
        files = {"image": (image_path.name, f, "image/png")}
        data = {"type": "input"}
        r = requests.post(url, files=files, data=data, timeout=60)
        r.raise_for_status()
    
    response_data = r.json()
    return response_data.get("name", image_path.name)
```

## 設定ファイル (config.json)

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

### 画像検索関数

```python
def collect_images(input_dir: Path) -> List[Path]:
    """ディレクトリを再帰検索してpng/jpg/jpegファイルのリストを返す"""
    image_paths = list(Path(input_dir).rglob("*.png"))
    image_paths.extend(Path(input_dir).rglob("*.jpg"))
    image_paths.extend(Path(input_dir).rglob("*.jpeg"))
    return sorted(image_paths)
```

## エラーハンドリング

- 通信エラー時は再試行（最大3回）
- 画像移動失敗時はログ出力して継続
- 各ワーカースレッドの例外はキャッチしてログ出力

## テスト計画

1. **単体テスト**
   - `ServerWorker` クラスのキュー状態更新
   - `QueueMonitor` のスレッドセーフ動作
   - 画像検索・移動関数

2. **統合テスト**
   - シングルサーバーでの基本的な処理フロー
   - マルチサーバーでのタスク配分
   - 空き待機の挙動

3. **負荷テスト**
   - 複数の同時接続
   - 大量の画像処理
