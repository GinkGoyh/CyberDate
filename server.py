#!/usr/bin/env python3
# ==========================================================
# CyberDate — 本地开发服务器
# 端口 8080，提供 src/ 静态文件 + API 接口
# 启动方式：python3 server.py
# ==========================================================

import http.server
import json
import os
import urllib.parse
import email.parser
import io

# 脚本所在目录（即项目根目录）
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SRC_DIR = os.path.join(BASE_DIR, 'src')
VIDEOS_DIR = os.path.join(SRC_DIR, 'videos')
STORY_FILE = os.path.join(SRC_DIR, 'story.json')
PORT = 8080


def parse_multipart(environ, data):
    """解析 multipart/form-data，返回字段字典和文件列表"""
    content_type = environ.get('Content-Type', '')
    # 构造符合 email 解析格式的头部
    headers = f'Content-Type: {content_type}\r\n\r\n'
    msg = email.parser.BytesParser().parsebytes(headers.encode() + data)
    fields = {}
    files = {}
    for part in msg.get_payload():
        disposition = part.get('Content-Disposition', '')
        # 解析 name 和 filename
        params = {}
        for item in disposition.split(';'):
            item = item.strip()
            if '=' in item:
                k, v = item.split('=', 1)
                params[k.strip()] = v.strip().strip('"')
        name = params.get('name', '')
        filename = params.get('filename', '')
        payload = part.get_payload(decode=True)
        if filename:
            files[name] = (filename, payload)
        else:
            fields[name] = payload.decode('utf-8') if payload else ''
    return fields, files


class CyberDateHandler(http.server.SimpleHTTPRequestHandler):
    """扩展静态文件服务器，增加 /api/* 接口支持"""

    def __init__(self, *args, **kwargs):
        # 将静态文件根目录指向 src/
        super().__init__(*args, directory=SRC_DIR, **kwargs)

    # ----------------------------------------------------------
    # CORS 头部：允许前端跨域访问 API
    # ----------------------------------------------------------
    def send_cors_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')

    def do_OPTIONS(self):
        """处理预检请求"""
        self.send_response(200)
        self.send_cors_headers()
        self.end_headers()

    # ----------------------------------------------------------
    # GET 请求：静态文件 + GET /api/story
    # ----------------------------------------------------------
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == '/api/story':
            self.handle_get_story()
        else:
            # 默认静态文件服务（由 SimpleHTTPRequestHandler 处理）
            super().do_GET()

    # ----------------------------------------------------------
    # POST 请求：/api/upload-video 和 /api/save-story
    # ----------------------------------------------------------
    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == '/api/upload-video':
            self.handle_upload_video()
        elif path == '/api/save-story':
            self.handle_save_story()
        else:
            self.send_json(404, {'error': '接口不存在'})

    # ----------------------------------------------------------
    # GET /api/story — 读取 story.json 并返回
    # ----------------------------------------------------------
    def handle_get_story(self):
        try:
            with open(STORY_FILE, 'r', encoding='utf-8') as f:
                data = json.load(f)
            self.send_json(200, data)
        except FileNotFoundError:
            self.send_json(404, {'error': 'story.json 不存在'})
        except json.JSONDecodeError as e:
            self.send_json(500, {'error': f'story.json 格式错误: {str(e)}'})

    # ----------------------------------------------------------
    # POST /api/save-story — 保存 JSON 数据到 story.json
    # ----------------------------------------------------------
    def handle_save_story(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            data = json.loads(body.decode('utf-8'))
            with open(STORY_FILE, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            self.send_json(200, {'success': True, 'message': 'story.json 已保存'})
        except json.JSONDecodeError as e:
            self.send_json(400, {'error': f'JSON 格式错误: {str(e)}'})
        except Exception as e:
            self.send_json(500, {'error': str(e)})

    # ----------------------------------------------------------
    # POST /api/upload-video — 接收视频文件，保存到 src/videos/
    # ----------------------------------------------------------
    def handle_upload_video(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)

            # 构造解析所需的 environ 字典
            environ = {'Content-Type': self.headers.get('Content-Type', '')}
            fields, files = parse_multipart(environ, body)

            if 'video' not in files:
                self.send_json(400, {'error': '未收到视频文件，字段名应为 video'})
                return

            original_filename, file_data = files['video']
            # 前端可指定保存文件名，否则使用原始文件名
            save_name = fields.get('filename', original_filename)

            # 确保文件名安全（只保留文件名部分，防止路径穿越）
            save_name = os.path.basename(save_name)
            if not save_name.lower().endswith('.mp4'):
                save_name += '.mp4'

            os.makedirs(VIDEOS_DIR, exist_ok=True)
            save_path = os.path.join(VIDEOS_DIR, save_name)

            with open(save_path, 'wb') as f:
                f.write(file_data)

            self.send_json(200, {
                'success': True,
                'filename': save_name,
                'path': f'videos/{save_name}',
                'size': len(file_data)
            })

        except Exception as e:
            self.send_json(500, {'error': str(e)})

    # ----------------------------------------------------------
    # 辅助：统一发送 JSON 响应
    # ----------------------------------------------------------
    def send_json(self, status_code, data):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        """自定义日志格式"""
        print(f'[CyberDate] {self.address_string()} - {format % args}')


if __name__ == '__main__':
    os.makedirs(VIDEOS_DIR, exist_ok=True)
    server_address = ('', PORT)
    httpd = http.server.HTTPServer(server_address, CyberDateHandler)
    print(f'╔══════════════════════════════════════╗')
    print(f'║   CyberDate 本地服务器已启动          ║')
    print(f'║   http://localhost:{PORT}              ║')
    print(f'║   按 Ctrl+C 停止服务器                ║')
    print(f'╚══════════════════════════════════════╝')
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print('\n服务器已停止')
