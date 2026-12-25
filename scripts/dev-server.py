#!/usr/bin/env python3
"""Serve the site and its editor on loopback, including local content saves."""

import argparse
import base64
import binascii
import hashlib
import json
import os
import re
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent.parent
CONTENT_FILES = {
    "data/site.json": {"profile": dict, "education": list, "experience": list},
    "data/site.en.json": {"profile": dict, "education": list, "experience": list},
    "data/papers.json": {"paper_sections": list},
    "data/private.json": {"intro": dict, "projects": list},
}
IMAGE_PATH = re.compile(r"assets/uploads/private-[a-zA-Z0-9-]+\.(jpg|png|webp|gif|avif)")
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_REQUEST_BYTES = 100 * 1024 * 1024
LOCK = threading.Lock()


class RequestError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def digest(content):
    return hashlib.sha256(content).hexdigest()


def read_content(root):
    files = {}
    for name in CONTENT_FILES:
        path = root / name
        if not path.resolve().is_relative_to(root):
            raise RequestError(403, "コンテンツのパスが不正です。")
        content = path.read_bytes()
        files[name] = {"sha": digest(content), "data": json.loads(content)}
    return {"files": files}


def stage_file(path, content):
    """Prepare a complete temporary file next to the destination."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temporary:
        temporary.write(content)
        temporary.flush()
        os.fsync(temporary.fileno())
        return Path(temporary.name)


def build_updates(root, payload):
    if not isinstance(payload, dict):
        raise RequestError(400, "保存データの形式が不正です。")
    files = payload.get("files")
    images = payload.get("images", [])
    if not isinstance(files, list) or not isinstance(images, list):
        raise RequestError(400, "保存データの形式が不正です。")

    updates = {}
    response_files = {}
    image_references = set()
    for file in files:
        name = file.get("path") if isinstance(file, dict) else None
        data = file.get("data") if isinstance(file, dict) else None
        if (name not in CONTENT_FILES or name in response_files or not isinstance(data, dict) or
                any(not isinstance(data.get(key), kind) for key, kind in CONTENT_FILES[name].items())):
            raise RequestError(400, "許可されていないファイル、または不正なJSONです。")
        if name == "data/private.json":
            image_references.update(project.get("image") for project in data["projects"]
                                    if isinstance(project, dict) and isinstance(project.get("image"), str))
        path = root / name
        if not path.resolve().is_relative_to(root):
            raise RequestError(403, "コンテンツのパスが不正です。")
        if digest(path.read_bytes()) != file.get("sha"):
            raise RequestError(409, f"{name} が別の場所で更新されています。下書きをダウンロードして内容を確認してください。")
        content = (json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")
        updates[path] = content
        response_files[name] = {"sha": digest(content)}

    image_updates = {}
    for image in images:
        name = image.get("path", "") if isinstance(image, dict) else ""
        if not isinstance(name, str) or not IMAGE_PATH.fullmatch(name) or name not in image_references:
            raise RequestError(400, "画像の保存先が不正です。")
        try:
            content = base64.b64decode(image.get("content", ""), validate=True)
        except (ValueError, TypeError, binascii.Error):
            raise RequestError(400, "画像データが不正です。") from None
        if not content or len(content) > MAX_IMAGE_BYTES:
            raise RequestError(400, "画像は5 MB以内で指定してください。")
        path = root / name
        if not path.resolve().is_relative_to(root) or path in image_updates:
            raise RequestError(400, "画像の保存先が不正です。")
        if path.exists():
            if path.read_bytes() != content:
                raise RequestError(409, "同じ名前の画像が既にあります。画像を選び直してください。")
        else:
            image_updates[path] = content

    return {**image_updates, **updates}, {"files": response_files}


def commit_updates(updates):
    """Stage all writes before replacing files; restore originals on an I/O error."""
    staged = {}
    originals = {}
    applied = []
    try:
        for path, content in updates.items():
            originals[path] = path.read_bytes() if path.exists() else None
            staged[path] = stage_file(path, content)
        for path, temporary in staged.items():
            os.replace(temporary, path)
            applied.append(path)
    except OSError:
        for path in reversed(applied):
            old = originals[path]
            if old is None:
                path.unlink(missing_ok=True)
            else:
                os.replace(stage_file(path, old), path)
        raise
    finally:
        for temporary in staged.values():
            temporary.unlink(missing_ok=True)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def local_host(self):
        port = self.server.server_port
        return self.headers.get("Host", "").lower() in {f"127.0.0.1:{port}", f"localhost:{port}"}

    def json_response(self, status, payload):
        content = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def allowed_static_path(self):
        path = Path(self.translate_path(self.path)).resolve()
        if not path.is_relative_to(ROOT):
            return False
        relative = path.relative_to(ROOT).as_posix()
        allowed_files = {
            ".", "index.html", "papers.html", "private.html", "site.js", "styles.css",
            "private-content.js", "favicon.svg", "robots.txt", "sitemap.xml",
            "googlefa359d70c6b997ed.html", "automation/candidates.json",
            "automation/activity-candidates.json",
        }
        return relative in allowed_files or relative.startswith(("admin/", "en/", "data/", "assets/")) or relative in {"admin", "en"}

    def do_GET(self):
        if not self.local_host():
            self.send_error(403)
            return
        if urlsplit(self.path).path == "/api/local-content":
            try:
                with LOCK:
                    result = read_content(ROOT)
                self.json_response(200, result)
            except RequestError as error:
                self.json_response(error.status, {"message": str(error)})
            except (OSError, ValueError) as error:
                self.json_response(500, {"message": str(error)})
        elif self.allowed_static_path():
            super().do_GET()
        else:
            self.send_error(404)

    def do_HEAD(self):
        if self.local_host() and self.allowed_static_path():
            super().do_HEAD()
        else:
            self.send_error(404)

    def do_PUT(self):
        if urlsplit(self.path).path != "/api/local-content":
            self.send_error(404)
            return
        origin = self.headers.get("Origin")
        if not self.local_host() or (origin and origin != f"http://{self.headers.get('Host')}"):
            self.json_response(403, {"message": "ローカル編集画面から保存してください。"})
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
            if length <= 0 or length > MAX_REQUEST_BYTES:
                raise RequestError(413, "保存データが大きすぎます。")
            payload = json.loads(self.rfile.read(length))
            with LOCK:
                updates, result = build_updates(ROOT, payload)
                commit_updates(updates)
            self.json_response(200, result)
        except RequestError as error:
            self.json_response(error.status, {"message": str(error)})
        except (ValueError, TypeError) as error:
            self.json_response(400, {"message": f"保存データを確認してください。{error}"})
        except OSError as error:
            self.json_response(500, {"message": f"ローカルへの保存に失敗しました。{error}"})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Local site and editor: http://127.0.0.1:{args.port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
