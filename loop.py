# pip install watchdog requests
from pathlib import Path
import json
import random
import uuid
import time
import requests
import threading
import logging
import logging.handlers
import remove_switches
from typing import Dict, Any, List, Set, Optional

# DEBUGモード: Trueならapi-prompt_payload.jsonをそのまま送信（テスト用）
DEBUG = False


# ロガーの設定（日次ローテーション、30日保存）
logger = logging.getLogger(__name__)
logger.setLevel(logging.DEBUG)

# logsディレクトリの作成
Path("logs").mkdir(exist_ok=True)

# コンソールハンドラー（INFO以上）
console_handler = logging.StreamHandler()
console_handler.setLevel(logging.INFO)
console_formatter = logging.Formatter('%(asctime)s - %(levelname)s - %(message)s')
console_handler.setFormatter(console_formatter)
logger.addHandler(console_handler)

# ファイルハンドラー（DEBUG以上、日次ローテーション、30日保存）
file_handler = logging.handlers.TimedRotatingFileHandler(
    'logs/loop.log',
    when='midnight',
    interval=1,
    backupCount=30,
    encoding='utf-8'
)
file_handler.setLevel(logging.DEBUG)
file_formatter = logging.Formatter('%(asctime)s - %(name)s - %(levelname)s - %(message)s')
file_handler.setFormatter(file_formatter)
logger.addHandler(file_handler)

CONFIG = json.loads(Path("config.json").read_text(encoding="utf-8"))
WORKFLOW_JSON = CONFIG["workflow"]
INPUT_DIR = Path(CONFIG["input_dir"])
# ノード2: LoadImageノードのID
LOAD_NODE_ID = "2"
SAVE_PREFIX_POS = 0  # filename_prefix がある位置（配列index）

logger.info(f"設定ファイル読み込み完了: ワークフロー={WORKFLOW_JSON}, 入力ディレクトリ={INPUT_DIR}")

# ワークフローのロード
wf = json.loads(Path(WORKFLOW_JSON).read_text(encoding="utf-8"))
logger.debug(f"ワークフローロード完了: ノード数={len(wf)}")

# extra_pnginfo.json のロード
EXTRA_PNGINFO = {}
try:
    with open("extra_pnginfo.json", "r", encoding="utf-8") as f:
        EXTRA_PNGINFO = json.load(f)
    logger.debug("extra_pnginfo.json ロード完了")
except FileNotFoundError:
    logger.warning("extra_pnginfo.json が見つかりません。extra_data なしで送信します。")
except Exception as e:
    logger.warning("extra_pnginfo.json ロードエラー: %s", e)

# DEBUG用: api-prompt_payload.jsonのロード
DEBUG_PAYLOAD = None
if DEBUG:
    try:
        with open("api-prompt_payload.json", "r", encoding="utf-8") as f:
            DEBUG_PAYLOAD = json.load(f)
        logger.debug("api-prompt_payload.json ロード完了（DEBUGモード）")
    except FileNotFoundError:
        logger.warning("api-prompt_payload.json が見つかりません。DEBUGモードを無効化します。")
        DEBUG = False
    except Exception as e:
        logger.warning("api-prompt_payload.json ロードエラー: %s", e)
        DEBUG = False

# モデルローダーグループ（トリガー → ノードID群）を読み込み
GROUPS_PATH = Path("out/model_loader_groups.json")
GROUPS: List[Dict[str, Any]] = []
if GROUPS_PATH.exists():
    try:
        GROUPS = json.loads(GROUPS_PATH.read_text(encoding="utf-8"))
    except Exception:
        GROUPS = []


class ServerWorker(threading.Thread):
    """各ComfyUIサーバーのキュー状態を監視するワーカー"""
    def __init__(self, server_id: str, url: str):
        super().__init__()
        self.server_id = server_id
        self.url = url
        self.client_id = str(uuid.uuid4())
        # 初期値は大きく設定し、初回の応答で正しい値に更新されるようにする
        self.queue_status = {"pending": 100, "running": 1}
        self.stop_event = threading.Event()
        logger.debug(f"[{self.server_id}] ServerWorker初期化: url={self.url}, client_id={self.client_id}")
    
    def run(self):
        """1分ごとにキュー状態を更新"""
        logger.debug(f"[{self.server_id}] ServerWorkerスレッド開始")
        while not self.stop_event.is_set():
            self.update_queue_status()
            time.sleep(60)
        logger.debug(f"[{self.server_id}] ServerWorkerスレッド終了")
    
    def update_queue_status(self):
        """ComfyUIからキュー状態を取得して記録"""
        try:
            r = requests.get(f"{self.url}/queue", timeout=30)
            data = r.json()
            self.queue_status["pending"] = len(data.get("queue_pending", []))
            self.queue_status["running"] = len(data.get("queue_running", []))
            logger.debug(f"[{self.server_id}] キュー状態更新: pending={self.queue_status['pending']}, running={self.queue_status['running']}")
        except Exception as e:
            logger.error(f"[{self.server_id}] キュー状態取得エラー: {e}")


class QueueMonitor:
    """ServerWorkerのqueue_statusをスレッドセーフに管理"""
    def __init__(self, workers: List[ServerWorker]):
        self.workers = workers
        self.lock = threading.Lock()
        logger.debug(f"QueueMonitor初期化: 監視サーバー数={len(workers)}")
    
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
                    w.queue_status["running"] <= 1
                ):
                    logger.debug(f"空きサーバー発見: {w.server_id}")
                    return w
            logger.debug("空きサーバーなし")
            return None
    
    def submit_to_server(self, worker: ServerWorker, workflow: Dict) -> str:
        """指定したサーバーにタスクを送信"""
        # DEBUGモードならapi-prompt_payload.jsonをそのまま送信
        if DEBUG and DEBUG_PAYLOAD:
            payload = DEBUG_PAYLOAD.copy()
            # client_idはサーバー固有のものを設定
            payload["client_id"] = worker.client_id
            logger.debug("[DEBUG] api-prompt_payload.json をそのまま送信")
        else:
            payload = {
                "prompt": workflow,
                "client_id": worker.client_id
            }
            # extra_pnginfo がある場合は extra_data を追加
            if EXTRA_PNGINFO:
                payload["extra_data"] = {
                    "extra_pnginfo": EXTRA_PNGINFO
                }
        r = requests.post(f"{worker.url}/prompt", json=payload, timeout=60)
        r.raise_for_status()
        prompt_id = r.json()["prompt_id"]
        
        # 送信後にキュー状態を更新
        if worker.queue_status["running"] == 0:
            worker.queue_status["running"] += 1
        else:
            worker.queue_status["pending"] += 1
        
        return prompt_id


def collect_images(input_dir: Path) -> List[Path]:
    """ディレクトリを再帰検索してpng/jpg/jpegファイルのリストを返す"""
    image_paths = list(Path(input_dir).rglob("*.png"))
    image_paths.extend(Path(input_dir).rglob("*.jpg"))
    image_paths.extend(Path(input_dir).rglob("*.jpeg"))
    sorted_paths = sorted(image_paths)
    logger.debug(f"画像収集: 入力ディレクトリ={input_dir}, 画像数={len(sorted_paths)}")
    return sorted_paths


def move_to_old_folder(image_path: Path):
    """画像を INPUT_DIR_old フォルダに移動（監視範囲外にするため）"""
    # INPUT_DIRの親フォルダに {INPUT_DIR.name}_old フォルダを作成
    old_root = INPUT_DIR.parent / f"{INPUT_DIR.name}_old"
    old_root.mkdir(parents=True, exist_ok=True)

    # INPUT_DIRからの相対パスを取得して、old_root配下で同じ構造を維持
    relative_path = image_path.relative_to(INPUT_DIR)
    dest_path = old_root / relative_path
    dest_path.parent.mkdir(parents=True, exist_ok=True)

    try:
        image_path.rename(dest_path)
        logger.info(f"画像移動: {image_path} -> {dest_path}")
    except Exception as e:
        logger.error(f"画像移動失敗（エラー出力後停止）: {image_path} -> {dest_path}, エラー: {e}")
        raise


def _path_contains_any_keyword(path: Path, keywords: List[str]) -> bool:
    p = str(path).lower()
    for kw in keywords:
        try:
            if kw and str(kw).lower() in p:
                return True
        except Exception:
            continue
    return False


def collect_skip_node_ids_for_path(target_path: Path) -> Set[str]:
    """各グループについて、パスにトリガーが含まれなければそのグループの node_ids をスキップ対象に追加。"""
    skip: Set[str] = set()
    for grp in GROUPS:
        sub_id = grp.get("subgraph_id")
        triggers = grp.get("trigger_folder_name") or []
        node_ids = grp.get("node_ids") or []
        if not _path_contains_any_keyword(target_path, [str(t) for t in triggers]):
            for nid in node_ids:
                nid_str = str(nid)
                if sub_id:
                    skip.add(f"{str(sub_id)}:{nid_str}")
                else:
                    skip.add(nid_str)
    return skip


def _drop_all_references(graph: Dict[str, Any], target_node_id: str) -> None:
    """graph 内の inputs から target_node_id 参照を取り除く。"""
    for node_id, node in graph.items():
        if not isinstance(node, dict):
            continue
        inputs: Dict[str, Any] = node.get("inputs", {}) or {}
        for key in list(inputs.keys()):
            val = inputs[key]
            # 直接参照 ["id", idx]
            if (
                isinstance(val, list)
                and len(val) == 2
                and isinstance(val[0], (str, int))
                and str(val[0]) == str(target_node_id)
            ):
                del inputs[key]
                continue
            # 配列内参照を簡易に除去
            if isinstance(val, list) and len(val) > 0:
                new_list: List[Any] = []
                changed = False
                for inner in val:
                    if (
                        isinstance(inner, list)
                        and len(inner) == 2
                        and isinstance(inner[0], (str, int))
                        and str(inner[0]) == str(target_node_id)
                    ):
                        changed = True
                        continue
                    new_list.append(inner)
                if changed:
                    inputs[key] = new_list


def upload_image_to_comfy(server_url: str, image_path: Path) -> str:
    """指定したサーバーに画像をアップロードしてファイル名を返す"""
    url = f"{server_url}/api/upload/image"
    logger.debug(f"画像アップロード開始: 画像={image_path}, サーバー={server_url}")
    
    # ファイル拡張子に応じたContent-Typeを設定
    content_type = "image/png"
    if image_path.suffix.lower() in [".jpg", ".jpeg"]:
        content_type = "image/jpeg"
    
    try:
        with open(image_path, "rb") as f:
            files = {"image": (image_path.name, f, content_type)}
            data = {"type": "input"}
            r = requests.post(url, files=files, data=data, timeout=60)
            r.raise_for_status()
        
        response_data = r.json()
        filename = response_data.get("name", image_path.name)
        logger.debug(f"画像アップロード成功: {image_path} -> {filename}")
        return filename
    except Exception as e:
        logger.error(f"画像アップロード失敗: 画像={image_path}, エラー={e}")
        raise


def bypass_nodes(graph: Dict[str, Any], node_ids_to_skip: Set[str]) -> Dict[str, Any]:
    """指定ノードを上流へバイパス（可能なら）し、最終的に削除する。
    - データ入力の最初の接続があれば、それへ置換してから削除
    - なければ参照を除去してから削除
    """
    new_graph: Dict[str, Any] = json.loads(json.dumps(graph))
    # サブグラフ対応: キーが "<subgraph_id>:<node_id>" の形式を想定し、":<node_id>" 末尾一致で対象キーを解決
    def _resolve_target_keys(g: Dict[str, Any], raw_ids: Set[str]) -> List[str]:
        keys: List[str] = []
        # 1) subgraph_id:id 形式は厳密一致で採用
        colon_ids = [rid for rid in raw_ids if ":" in str(rid)]
        for rid in colon_ids:
            rid_str = str(rid)
            if rid_str in g and rid_str not in keys:
                keys.append(rid_str)

        # 2) 非コロンIDはサブグラフ末尾一致（":<id>"）を優先
        plain_ids = [rid for rid in raw_ids if ":" not in str(rid)]
        for key in g.keys():
            if ":" in key:
                for rid in plain_ids:
                    if key.endswith(f":{str(rid)}") and key not in keys:
                        keys.append(key)
                        break

        # 3) それでも見つからないものは通常キー完全一致
        for rid in plain_ids:
            rid_str = str(rid)
            if rid_str in g and rid_str not in keys:
                keys.append(rid_str)
        return keys

    target_keys: List[str] = _resolve_target_keys(new_graph, node_ids_to_skip)
    for nid in list(target_keys):
        if str(nid) not in new_graph:
            continue
        node_obj: Dict[str, Any] = new_graph.get(str(nid)) or {}
        # データ入力の列挙（remove_switches のユーティリティを流用）
        try:
            conns = remove_switches._list_connection_inputs(node_obj)  # type: ignore[attr-defined]
        except Exception:
            conns = []

        if conns:
            # 先頭の接続にバイパス
            upstream = conns[0][1]
            try:
                remove_switches._replace_all_references(new_graph, str(nid), [upstream[0], int(upstream[1])])  # type: ignore[attr-defined]
            except Exception:
                # 失敗時は参照を全削除
                _drop_all_references(new_graph, str(nid))
        else:
            # 接続が無ければ参照を全削除
            _drop_all_references(new_graph, str(nid))

        # ノード本体を削除
        if str(nid) in new_graph:
            try:
                del new_graph[str(nid)]
            except Exception:
                pass
    return new_graph


def build_workflow(image_path: Path, path_for_decision: Path):
    """アップロードした画像のパスをノード2に設定したワークフローを構築"""
    logger.debug(f"ワークフロー構築開始: 画像={image_path}, パス={path_for_decision}")
    # ワークフローのコピーを作成
    graph = json.loads(json.dumps(wf))
    graph["3"]["inputs"]["seed"] = random.randint(0, 4294967295)
    # ノード2が存在する場合、画像名を設定
    if LOAD_NODE_ID in graph:
        graph[LOAD_NODE_ID]["inputs"]["image"] = str(image_path)
    else:
        # ノード2が存在しない場合は動的に追加
        graph[LOAD_NODE_ID] = {
            "inputs": {
                "image": str(image_path)
            },
            "class_type": "LoadImage",
            "_meta": {
                "title": "LoadImage"
            }
        }
        logger.debug(f"ノード{LOAD_NODE_ID}を動的に追加")
    
    # パスに応じてスキップ対象ノードを決定し、グラフに反映
    skip_ids = collect_skip_node_ids_for_path(path_for_decision) if GROUPS else set()
    if skip_ids:
        logger.debug(f"スキップノードID: {skip_ids}")
        graph = bypass_nodes(graph, skip_ids)
    
    # 最後に Switch ノードの除去最適化
    result = remove_switches.remove_switch_nodes(graph)
    logger.debug(f"ワークフロー構築完了: ノード数={len(result)}")
    return result


def main_loop():
    logger.info("=" * 50)
    logger.info("メインループ開始")
    logger.info(f"サーバー数: {len(CONFIG['servers'])}")
    
    # ServerWorkerの初期化
    servers = [
        ServerWorker(srv["id"], srv["url"])
        for srv in CONFIG["servers"]
    ]
    
    # 全ワーカースレッドを開始
    for worker in servers:
        worker.start()
    
    monitor = QueueMonitor(servers)
    logger.info("全ワーカースレッド開始")
    
    # メインループ
    loop_count = 0
    while True:
        loop_count += 1
        logger.info(f"=== ループ {loop_count} 開始 ===")
        
        # 毎回画像検索
        image_paths = collect_images(INPUT_DIR)
        
        # 画像が0なら終了
        if not image_paths:
            logger.info("画像なし、ループ終了")
            break
        
        logger.info(f"処理対象画像数: {len(image_paths)}")
        
        # 各画像を処理
        for idx, image_path in enumerate(image_paths, 1):
            logger.info(f"画像処理開始 [{idx}/{len(image_paths)}]: {image_path}")
            
            # loop回タスクを送信
            success_count = 0
            loop_idx = 0
            while success_count < CONFIG["loop"]:
                loop_idx += 1
                logger.debug(f"送信ループ {loop_idx} (成功: {success_count}/{CONFIG['loop']})")

                # 空きサーバーを探す
                while True:
                    available_server = monitor.find_available_server()
                    if available_server:
                        break
                    logger.debug("サーバー処理中、1分待機")
                    time.sleep(60)

                # 画像をアップロードしてタスク送信
                try:
                    uploaded_filename = upload_image_to_comfy(available_server.url, image_path)
                    workflow = build_workflow(uploaded_filename, image_path)
                    prompt_id = monitor.submit_to_server(available_server, workflow)
                    logger.info(f"[{available_server.server_id}] タスク送信成功: {image_path.name} -> prompt_id={prompt_id}")
                    success_count += 1
                except Exception as e:
                    logger.error(f"[{available_server.server_id}] タスク送信失敗（リトライ）: {e}")
                    
            
            # loop回終わったら画像を移動
            move_to_old_folder(image_path)
    
    # 終了処理
    logger.info("ワーカー停止中...")
    for worker in servers:
        worker.stop_event.set()
        worker.join()
    logger.info("全ワーカー停止完了")
    logger.info("メインループ終了")
    logger.info("=" * 50)


if __name__ == "__main__":
    # watchdog を使用しない運用に切替
    main_loop()
