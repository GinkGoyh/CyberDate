#!/usr/bin/env python3
# ==========================================================
# CyberDate — 本地开发服务器
# 端口 8080，提供 src/ 静态文件 + API 接口
# 启动方式：python3 server.py
# ==========================================================

import http.server
import json
import os
# 从 ai_providers 导入集中管理的常量
from ai_providers import (
    GEMINI_CONFIG_PATH, GEMINI_OFFICIAL_BASE, GEMINI_TEAM_BASE,
    GEMINI_API_PATH, GEMINI_DEFAULT_MODEL
)
import urllib.parse
import email.parser
import io
import base64
import urllib.request
import ssl
import subprocess

# 脚本所在目录（即项目根目录）
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
import sys
sys.path.insert(0, BASE_DIR)
SRC_DIR = os.path.join(BASE_DIR, 'src')
VIDEOS_DIR = os.path.join(SRC_DIR, 'videos')
STORY_FILE = os.path.join(SRC_DIR, 'story.json')
CHARACTERS_DIR = os.path.join(BASE_DIR, 'characters')
SAVES_DIR = os.path.join(BASE_DIR, 'saves')
CHAR_ASSETS_DIR = os.path.join(CHARACTERS_DIR, 'assets')
PORT = 8080



import tempfile as _tmpmod
import platform as _platform
import shutil as _shutil


def compress_image(img_path, max_width=512, quality=60):
    """跨平台图片压缩：PIL -> ImageMagick -> sips(macOS) -> 原图兜底
    返回 (bytes, mime_type)
    """
    # ---------- 1) PIL / Pillow（推荐，pip install Pillow）----------
    try:
        from PIL import Image
        img = Image.open(img_path)
        if img.mode in ('RGBA', 'P'):
            img = img.convert('RGB')
        if img.width > max_width:
            ratio = max_width / img.width
            img = img.resize((max_width, int(img.height * ratio)), Image.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format='JPEG', quality=quality, optimize=True)
        return buf.getvalue(), 'image/jpeg'
    except ImportError:
        pass  # Pillow 未安装，继续尝试下一种方式
    except Exception as e:
        print(f'[compress] PIL failed: {e}')

    # ---------- 2) ImageMagick（跨平台命令行工具）----------
    import subprocess as _sp
    magick_cmd = _shutil.which('magick') or _shutil.which('convert')
    if magick_cmd:
        try:
            tmp = _tmpmod.NamedTemporaryFile(suffix='.jpg', delete=False)
            tmp.close()
            _sp.run(
                [magick_cmd, img_path, '-resize', f'{max_width}x>',
                 '-quality', str(quality), tmp.name],
                capture_output=True, timeout=15, check=True
            )
            with open(tmp.name, 'rb') as f:
                data = f.read()
            os.unlink(tmp.name)
            return data, 'image/jpeg'
        except Exception as e:
            print(f'[compress] ImageMagick failed: {e}')
            if os.path.exists(tmp.name):
                os.unlink(tmp.name)

    # ---------- 3) sips（macOS 专属）----------
    import subprocess as _sp2
    if _platform.system() == 'Darwin' and _shutil.which('sips'):
        try:
            tmp = _tmpmod.NamedTemporaryFile(suffix='.jpg', delete=False)
            tmp.close()
            _sp2.run(
                ['sips', '--resampleWidth', str(max_width), img_path,
                 '--setProperty', 'formatOptions', str(quality),
                 '-s', 'format', 'jpeg', '--out', tmp.name],
                capture_output=True, timeout=10, check=True
            )
            with open(tmp.name, 'rb') as f:
                data = f.read()
            os.unlink(tmp.name)
            return data, 'image/jpeg'
        except Exception as e:
            print(f'[compress] sips failed: {e}')
            if os.path.exists(tmp.name):
                os.unlink(tmp.name)

    # ---------- 4) 兜底：读取原图，打印警告 ----------
    print(f'[compress] WARNING 无可用压缩工具，将发送原图: {img_path}')
    print(f'[compress]   建议安装 Pillow: pip install Pillow')
    ext = os.path.splitext(img_path)[1].lower()
    mime_map = {'.png': 'image/png', '.jpg': 'image/jpeg',
                '.jpeg': 'image/jpeg', '.webp': 'image/webp'}
    with open(img_path, 'rb') as f:
        return f.read(), mime_map.get(ext, 'image/jpeg')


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
            # 同名字段收集为列表（支持多文件上传）
            if name in files:
                if not isinstance(files[name], list):
                    files[name] = [files[name]]
                files[name].append((filename, payload))
            else:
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
        elif path == '/api/characters':
            self.handle_list_characters()
        elif path == '/api/gemini-config':
            self.handle_gemini_config()
        elif path == '/api/ai-providers':
            self.handle_list_providers()
        elif path == '/api/story-slots':
            self.handle_list_slots()
        elif path.startswith('/api/character/') and path.endswith('.json'):
            self.handle_get_character(path)
        elif path.startswith('/characters/assets/'):
            self.handle_serve_character_asset(path)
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
        elif path == '/api/character/create':
            self.handle_create_character()
        elif path == '/api/character/delete':
            self.handle_delete_character()
        elif path == '/api/character/analyze':
            self.handle_analyze_character()
        elif path == '/api/story-slot/save':
            self.handle_save_slot()
        elif path == '/api/story-slot/load':
            self.handle_load_slot()
        elif path == '/api/story-slot/delete':
            self.handle_delete_slot()
        elif path == '/api/story-slot/rename':
            self.handle_rename_slot()
        elif path == '/api/generate-story':
            self.handle_generate_story()
        elif path == '/api/consistency-check':
            self.handle_consistency_check()
        elif path == '/api/fix-story':
            self.handle_fix_story()
        elif path == '/api/translate':
            self.handle_translate()
        else:
            self.send_json(404, {'error': '接口不存在'})


    # ----------------------------------------------------------
    # 存档管理 API
    # ----------------------------------------------------------
    def handle_list_slots(self):
        """GET /api/story-slots"""
        try:
            os.makedirs(SAVES_DIR, exist_ok=True)
            slots = []
            for fname in sorted(os.listdir(SAVES_DIR)):
                if not fname.endswith('.json'):
                    continue
                fpath = os.path.join(SAVES_DIR, fname)
                slot_id = fname[:-5]
                try:
                    with open(fpath, 'r', encoding='utf-8') as f:
                        data = json.load(f)
                    meta = data.get('_meta', {})
                    node_count = len(data.get('nodes', {}))
                    slots.append({
                        'id': slot_id,
                        'name': meta.get('name', slot_id),
                        'node_count': node_count,
                        'saved_at': meta.get('saved_at', ''),
                        'is_auto': meta.get('is_auto', False),
                        'start_node': data.get('startNode', ''),
                    })
                except Exception:
                    continue
            self.send_json(200, {'success': True, 'slots': slots})
        except Exception as e:
            self.send_json(500, {'error': str(e)})

    def handle_save_slot(self):
        """POST /api/story-slot/save"""
        try:
            os.makedirs(SAVES_DIR, exist_ok=True)
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            payload = json.loads(body.decode('utf-8'))
            slot_id = payload.get('slot_id', '').strip()
            story_data = payload.get('story')
            slot_name = payload.get('name', slot_id)
            is_auto = payload.get('is_auto', False)
            if not slot_id:
                self.send_json(400, {'error': '存档 ID 不能为空'})
                return
            if not story_data or not isinstance(story_data, dict):
                self.send_json(400, {'error': '剧情数据无效'})
                return
            import re as _re
            if not _re.match(r'^[a-zA-Z0-9_-]+$', slot_id):
                self.send_json(400, {'error': '存档 ID 只能包含字母数字下划线横线'})
                return
            from datetime import datetime
            story_data['_meta'] = {
                'name': slot_name,
                'saved_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                'is_auto': is_auto,
            }
            fpath = os.path.join(SAVES_DIR, f'{slot_id}.json')
            with open(fpath, 'w', encoding='utf-8') as f:
                json.dump(story_data, f, ensure_ascii=False, indent=2)
            self.send_json(200, {'success': True, 'message': f'存档 {slot_name} 已保存'})
        except json.JSONDecodeError:
            self.send_json(400, {'error': 'JSON 格式错误'})
        except Exception as e:
            self.send_json(500, {'error': str(e)})

    def handle_load_slot(self):
        """POST /api/story-slot/load"""
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            payload = json.loads(body.decode('utf-8'))
            slot_id = payload.get('slot_id', '').strip()
            if not slot_id:
                self.send_json(400, {'error': '存档 ID 不能为空'})
                return
            fpath = os.path.join(SAVES_DIR, f'{slot_id}.json')
            if not os.path.exists(fpath):
                self.send_json(404, {'error': f'存档 {slot_id} 不存在'})
                return
            with open(fpath, 'r', encoding='utf-8') as f:
                data = json.load(f)
            meta = data.pop('_meta', {})
            self.send_json(200, {'success': True, 'story': data, 'meta': meta})
        except Exception as e:
            self.send_json(500, {'error': str(e)})

    def handle_delete_slot(self):
        """POST /api/story-slot/delete"""
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            payload = json.loads(body.decode('utf-8'))
            slot_id = payload.get('slot_id', '').strip()
            if not slot_id:
                self.send_json(400, {'error': '存档 ID 不能为空'})
                return
            fpath = os.path.join(SAVES_DIR, f'{slot_id}.json')
            if os.path.exists(fpath):
                os.remove(fpath)
            self.send_json(200, {'success': True, 'message': f'存档 {slot_id} 已删除'})
        except Exception as e:
            self.send_json(500, {'error': str(e)})


    def handle_rename_slot(self):
        """POST /api/story-slot/rename"""
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            payload = json.loads(body.decode('utf-8'))
            slot_id = payload.get('slot_id', '').strip()
            new_name = payload.get('name', '').strip()
            if not slot_id or not new_name:
                self.send_json(400, {'error': '存档 ID 和新名称不能为空'})
                return
            fpath = os.path.join(SAVES_DIR, f'{slot_id}.json')
            if not os.path.exists(fpath):
                self.send_json(404, {'error': f'存档 {slot_id} 不存在'})
                return
            with open(fpath, 'r', encoding='utf-8') as f:
                data = json.load(f)
            if '_meta' not in data:
                data['_meta'] = {}
            data['_meta']['name'] = new_name
            with open(fpath, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            self.send_json(200, {'success': True, 'message': f'已重命名为 {new_name}'})
        except Exception as e:
            self.send_json(500, {'error': str(e)})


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
            valid_exts = ('.mp4', '.mov')
            if not any(save_name.lower().endswith(e) for e in valid_exts):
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
    # GET /api/gemini-config — 返回本地 Gemini 配置状态
    # ----------------------------------------------------------
    def handle_gemini_config(self):
        env_file = os.path.expanduser(GEMINI_CONFIG_PATH)
        config = {'configured': False, 'base_url': '', 'key_preview': ''}
        if os.path.exists(env_file):
            with open(env_file, 'r') as f:
                for line in f:
                    line = line.strip()
                    if line.startswith('GOOGLE_GEMINI_BASE_URL='):
                        config['base_url'] = line.split('=', 1)[1].strip().strip('"')
                    elif line.startswith('GEMINI_API_KEY='):
                        key = line.split('=', 1)[1].strip().strip('"')
                        config['key_preview'] = key[:10] + '...' + key[-4:] if len(key) > 14 else key[:4] + '...'
                        config['configured'] = True
        self.send_json(200, config)

    # ----------------------------------------------------------
    # GET /api/characters — 列出所有角色
    # ----------------------------------------------------------
    def handle_list_characters(self):
        os.makedirs(CHARACTERS_DIR, exist_ok=True)
        characters = []
        for fname in sorted(os.listdir(CHARACTERS_DIR)):
            if fname.endswith('.json') and not fname.startswith('_'):
                fpath = os.path.join(CHARACTERS_DIR, fname)
                try:
                    with open(fpath, 'r', encoding='utf-8') as f:
                        data = json.load(f)
                    characters.append(data)
                except Exception:
                    pass
        self.send_json(200, {'characters': characters})

    # ----------------------------------------------------------
    # GET /api/character/<id>.json — 获取单个角色
    # ----------------------------------------------------------
    def handle_get_character(self, path):
        char_id = path.replace('/api/character/', '').replace('.json', '')
        fpath = os.path.join(CHARACTERS_DIR, f'{char_id}.json')
        if os.path.exists(fpath):
            with open(fpath, 'r', encoding='utf-8') as f:
                self.send_json(200, json.load(f))
        else:
            self.send_json(404, {'error': f'角色 {char_id} 不存在'})

    # ----------------------------------------------------------
    # GET /characters/assets/xxx — 静态提供角色参考图
    # ----------------------------------------------------------
    def handle_serve_character_asset(self, path):
        # path: /characters/assets/luna_ref.png
        rel = path.lstrip('/')
        fpath = os.path.join(BASE_DIR, rel)
        if os.path.exists(fpath) and os.path.isfile(fpath):
            ext = os.path.splitext(fpath)[1].lower()
            mime_map = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif'}
            mime = mime_map.get(ext, 'application/octet-stream')
            with open(fpath, 'rb') as f:
                data = f.read()
            self.send_response(200)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(len(data)))
            self.send_cors_headers()
            self.end_headers()
            self.wfile.write(data)
        else:
            self.send_json(404, {'error': '文件不存在'})

    # ----------------------------------------------------------
    # POST /api/character/create — 创建角色（含图片上传）
    # ----------------------------------------------------------
    def handle_create_character(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            content_type = self.headers.get('Content-Type', '')

            if 'multipart/form-data' in content_type:
                environ = {'Content-Type': content_type}
                fields, files = parse_multipart(environ, body)
            else:
                fields = json.loads(body.decode('utf-8'))
                files = {}

            char_id = fields.get('id', '').strip()
            char_name = fields.get('name', '').strip()
            personality = fields.get('personality', '').strip()
            background = fields.get('background', '').strip()

            if not char_id:
                self.send_json(400, {'error': '角色 ID 不能为空'})
                return

            os.makedirs(CHARACTERS_DIR, exist_ok=True)
            os.makedirs(CHAR_ASSETS_DIR, exist_ok=True)

            # 保存参考图（支持多张）
            ref_images = []
            # 保留已有的参考图（编辑时不上传新图则保留旧图）
            existing_path = os.path.join(CHARACTERS_DIR, f'{char_id}.json')
            existing_data = None
            if os.path.exists(existing_path):
                with open(existing_path, 'r', encoding='utf-8') as ef:
                    existing_data = json.load(ef)
                    ref_images = existing_data.get('reference_images', [])

            # 处理新上传的图片（multipart 中可能有多个 images 字段）
            if 'images' in files:
                # files['images'] 可能是单个或列表
                img_list = files['images'] if isinstance(files['images'], list) else [files['images']]
                for i, (original_name, file_data) in enumerate(img_list):
                    ext = os.path.splitext(original_name)[1] or '.png'
                    idx = len(ref_images) + 1
                    asset_name = f'{char_id}_ref{idx}{ext}'
                    asset_path = os.path.join(CHAR_ASSETS_DIR, asset_name)
                    with open(asset_path, 'wb') as wf:
                        wf.write(file_data)
                    ref_images.append(f'characters/assets/{asset_name}')

            # 加载模板（编辑时保留已有的 AI 分析结果）
            template_path = os.path.join(CHARACTERS_DIR, '_template.json')
            if existing_data:
                char_data = existing_data
            elif os.path.exists(template_path):
                with open(template_path, 'r', encoding='utf-8') as f:
                    char_data = json.load(f)
            else:
                char_data = {"features": {}, "immutable": [], "voice": {}}

            char_data['id'] = char_id
            char_data['name'] = char_name
            char_data['reference_images'] = ref_images
            char_data['personality'] = personality
            char_data['background'] = background

            # 语音特征 — 从表单字段中读取，或保留已有值
            voice_tone = fields.get('voice_tone', '').strip()
            voice_pitch = fields.get('voice_pitch', '').strip()
            voice_speed = fields.get('voice_speed', '').strip()
            voice_emotion = fields.get('voice_emotion', '').strip()
            voice_accent = fields.get('voice_accent', '').strip()
            voice_habit = fields.get('voice_habit', '').strip()
            
            # 如果任何语音字段有值，就更新 voice 对象
            if any([voice_tone, voice_pitch, voice_speed, voice_emotion, voice_accent, voice_habit]):
                char_data['voice'] = {
                    'tone': voice_tone,
                    'pitch': voice_pitch,
                    'speed': voice_speed,
                    'emotion_style': voice_emotion,
                    'accent': voice_accent,
                    'speech_habit': voice_habit
                }
            elif 'voice' not in char_data:
                # 模板中已有 voice 字段，保持即可
                pass

            # 保存 JSON
            output_path = os.path.join(CHARACTERS_DIR, f'{char_id}.json')
            with open(output_path, 'w', encoding='utf-8') as f:
                json.dump(char_data, f, ensure_ascii=False, indent=2)

            self.send_json(200, {'success': True, 'character': char_data})

        except Exception as e:
            self.send_json(500, {'error': str(e)})


    # ----------------------------------------------------------
    # POST /api/character/delete — 删除角色
    # ----------------------------------------------------------
    def handle_delete_character(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            data = json.loads(body.decode('utf-8'))
            char_id = data.get('id', '')
            if not char_id:
                self.send_json(400, {'error': 'id 不能为空'})
                return
            char_path = os.path.join(CHARACTERS_DIR, f'{char_id}.json')
            if os.path.exists(char_path):
                os.remove(char_path)
            # 也删除参考图
            for ext in ['.png', '.jpg', '.jpeg', '.webp']:
                asset = os.path.join(CHAR_ASSETS_DIR, f'{char_id}_ref{ext}')
                if os.path.exists(asset):
                    os.remove(asset)
            self.send_json(200, {'success': True})
        except Exception as e:
            self.send_json(500, {'error': str(e)})

    # ----------------------------------------------------------
    # POST /api/character/analyze — 用 Gemini VLM 分析角色图片
    # ----------------------------------------------------------
    def handle_analyze_character(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            data = json.loads(body.decode('utf-8'))

            char_id = data.get('id', '')
            api_key = data.get('api_key', '')

            if not char_id:
                self.send_json(400, {'error': '需要 id'})
                return

            # 支持从本地 .env 自动读取配置
            if api_key == 'LOCAL_ENV' or not api_key:
                env_file = os.path.expanduser(GEMINI_CONFIG_PATH)
                if os.path.exists(env_file):
                    with open(env_file, 'r') as ef:
                        for line in ef:
                            line = line.strip()
                            if line.startswith('GEMINI_API_KEY='):
                                api_key = line.split('=', 1)[1].strip().strip('"')
                if not api_key or api_key == 'LOCAL_ENV':
                    self.send_json(400, {'error': '未找到本地 Gemini 配置，请手动输入 API Key'})
                    return

            # 读取角色图片
            char_path = os.path.join(CHARACTERS_DIR, f'{char_id}.json')
            if not os.path.exists(char_path):
                self.send_json(404, {'error': '角色不存在'})
                return

            with open(char_path, 'r', encoding='utf-8') as f:
                char_data = json.load(f)

            if not char_data.get('reference_images'):
                self.send_json(400, {'error': '角色没有参考图'})
                return

            # 读取所有参考图（跨平台自动压缩到 512px 以控制请求体大小）
            image_parts = []
            for img_rel_path in char_data['reference_images']:
                img_abs_path = os.path.join(BASE_DIR, img_rel_path)
                if not os.path.exists(img_abs_path):
                    continue
                img_bytes, mime_type = compress_image(img_abs_path)
                img_b64 = base64.b64encode(img_bytes).decode('utf-8')
                image_parts.append({"inline_data": {"mime_type": mime_type, "data": img_b64}})

            if not image_parts:
                self.send_json(400, {'error': '没有可用的参考图文件'})
                return

            # 调用 Gemini API
            analysis_prompt = """你是一个专业的角色视觉特征分析师。请仔细观察图片中的角色，提取所有可辨识的外貌特征。

请严格按以下 JSON 格式输出，不要输出其他内容：

{
  "features": {
    "hair": "发型、发色、长度、编发方式、刘海等细节",
    "face": "脸型、五官特征、妆容",
    "eyes": "眼睛颜色、形状",
    "accessories": "所有饰品的材质和样式",
    "outfit_upper": "上身服装款式、颜色、材质",
    "outfit_lower": "下身服装（如果可见）",
    "tattoo": "纹身或标记（没有则填无）",
    "body_type": "体型",
    "skin_tone": "肤色",
    "other": "其他显著特征"
  },
  "immutable": ["3-5个最关键的特征字段名"],
  "scene_style": "角色风格类型"
}"""

            # 支持代理 URL 或官方 URL
            # 代理格式：GEMINI_TEAM_BASE → 拼接 GEMINI_API_PATH
            # 官方格式：AIzaSy... → 用官方地址
            if api_key.startswith('team-') or api_key.startswith('http'):
                # 代理模式：从 GEMINI_CONFIG_PATH 读 base URL，或使用传入的 base_url
                base_url = data.get('base_url', '').rstrip('/')
                if not base_url:
                    # 尝试从环境变量读取
                    env_file = os.path.expanduser(GEMINI_CONFIG_PATH)
                    if os.path.exists(env_file):
                        with open(env_file, 'r') as ef:
                            for line in ef:
                                if line.startswith('GOOGLE_GEMINI_BASE_URL='):
                                    base_url = line.split('=', 1)[1].strip().strip('"')
                                    break
                                if line.startswith('GEMINI_API_KEY=') and not api_key.startswith('team-'):
                                    api_key = line.split('=', 1)[1].strip().strip('"')
                if not base_url:
                    base_url = GEMINI_TEAM_BASE
                gemini_url = f'{base_url}{GEMINI_API_PATH.format(model=GEMINI_DEFAULT_MODEL)}'
            else:
                gemini_url = f'{GEMINI_OFFICIAL_BASE}{GEMINI_API_PATH.format(model=GEMINI_DEFAULT_MODEL)}?key={api_key}'

            # 组装 parts：文本 prompt + 所有参考图
            parts = [{"text": analysis_prompt}] + image_parts

            request_body = json.dumps({
                "contents": [{"parts": parts}],
                "generationConfig": {"temperature": 0.1}
            }).encode('utf-8')

            # 使用 curl 调用 Gemini API（避免 Cloudflare 拦截 urllib）
            import tempfile
            with tempfile.NamedTemporaryFile(mode='wb', suffix='.json', delete=False) as tmp:
                tmp.write(request_body)
                tmp_path = tmp.name
            try:
                curl_cmd = ['curl', '-s', '-X', 'POST', gemini_url,
                            '-H', 'Content-Type: application/json']
                if api_key.startswith('team-'):
                    curl_cmd += ['-H', f'Authorization: Bearer {api_key}']
                curl_cmd += ['-d', f'@{tmp_path}', '--max-time', '60']
                proc = subprocess.run(curl_cmd, capture_output=True, text=True, timeout=65)
                if proc.returncode != 0:
                    raise Exception(f'curl 失败 (rc={proc.returncode}): {proc.stderr[:500]}')
                if not proc.stdout.strip():
                    raise Exception(f'Gemini API 返回空响应, stderr: {proc.stderr[:500]}')
                try:
                    result = json.loads(proc.stdout)
                except json.JSONDecodeError:
                    raise Exception(f'Gemini API 返回非 JSON: {proc.stdout[:500]}')
                if 'error' in result:
                    raise Exception(f'Gemini API 错误: {json.dumps(result["error"], ensure_ascii=False)}')
            finally:
                os.unlink(tmp_path)

            # 解析 Gemini 响应
            text = result['candidates'][0]['content']['parts'][0]['text']
            if '```json' in text:
                text = text.split('```json')[1].split('```')[0]
            elif '```' in text:
                text = text.split('```')[1].split('```')[0]

            analysis = json.loads(text.strip())

            # 更新角色 JSON
            char_data['features'] = analysis.get('features', {})
            char_data['immutable'] = analysis.get('immutable', [])
            char_data['scene_style'] = analysis.get('scene_style', '')

            with open(char_path, 'w', encoding='utf-8') as f:
                json.dump(char_data, f, ensure_ascii=False, indent=2)

            self.send_json(200, {'success': True, 'character': char_data})

        except urllib.error.HTTPError as e:
            error_body = e.read().decode('utf-8') if e.fp else str(e)
            self.send_json(500, {'error': f'Gemini API 错误 ({e.code}): {error_body}'})
        except Exception as e:
            self.send_json(500, {'error': str(e)})


    # ----------------------------------------------------------
    # GET /api/ai-providers — 返回可用的 AI Provider 列表
    # ----------------------------------------------------------
    # ----------------------------------------------------------
    # POST /api/consistency-check — 角色一致性检查
    # ----------------------------------------------------------
    def handle_consistency_check(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            data = json.loads(body.decode('utf-8'))

            character_id = data.get('character_id', '')
            provider_id = data.get('provider', 'claude')
            story = data.get('story', None)

            if not character_id:
                self.send_json(400, {'error': '请指定角色 ID'})
                return
            if not story or not story.get('nodes'):
                self.send_json(400, {'error': '请提供有效的剧情数据'})
                return

            mode = data.get('mode', 'text')
            frames = data.get('frames', [])

            from ai_providers import get_provider
            from consistency_checker import check_consistency

            provider = get_provider(provider_id)
            report = check_consistency(
                character_id=character_id,
                story=story,
                provider=provider,
                mode=mode,
                frames=frames
            )

            self.send_json(200, {
                'success': True,
                'report': report,
                'provider': provider_id
            })

        except json.JSONDecodeError as e:
            self.send_json(500, {'success': False, 'error': f'AI 返回的检查报告格式异常，请重试。详情: {str(e)[:200]}'})
        except Exception as e:
            self.send_json(500, {'error': f'一致性检查失败: {str(e)}'})


    # ----------------------------------------------------------
    # POST /api/fix-story — AI 自动修正剧本
    # ----------------------------------------------------------
    def handle_fix_story(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            data = json.loads(body.decode('utf-8'))

            character_id = data.get('character_id', '')
            provider_id = data.get('provider', 'claude')
            story = data.get('story', None)
            report = data.get('report', None)

            if not character_id:
                self.send_json(400, {'error': '请指定角色 ID'})
                return
            if not story or not story.get('nodes'):
                self.send_json(400, {'error': '请提供有效的剧情数据'})
                return
            if not report or not report.get('issues'):
                self.send_json(400, {'error': '请提供一致性检查报告'})
                return

            from ai_providers import get_provider
            from story_fixer import fix_story

            provider = get_provider(provider_id)
            result = fix_story(
                character_id=character_id,
                story=story,
                report=report,
                provider=provider
            )

            self.send_json(200, {
                'success': True,
                'fixed_story': result['fixed_story'],
                'changes': result['changes'],
                'provider': provider_id
            })

        except json.JSONDecodeError as e:
            self.send_json(500, {'success': False, 'error': f'AI 返回的修正结果格式异常，请重试。详情: {str(e)[:200]}'})
        except Exception as e:
            self.send_json(500, {'error': f'剧本修正失败: {str(e)}'})

    # ----------------------------------------------------------
    # POST /api/translate — 翻译文本（英→中）
    # ----------------------------------------------------------
    def handle_translate(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            data = json.loads(body.decode('utf-8'))

            text = data.get('text', '').strip()
            provider_id = data.get('provider', 'gemini')
            target_lang = data.get('target_lang', 'zh')  # 'zh' or 'en'

            if not text:
                self.send_json(400, {'error': '请提供待翻译文本'})
                return

            from ai_providers import get_provider
            provider = get_provider(provider_id)

            if target_lang == 'en':
                prompt = f"""请将以下中文视频提示词翻译为英文，保持专业影视描述风格。@ 引用标记（如 @角色参考图、@场景参考图、@首帧）翻译为对应英文标记（@character_ref、@scene_ref、@first_frame）。只输出翻译结果，不要添加任何说明。

{text}"""
                system_prompt = "你是一个专业的影视翻译，擅长将中文视频场景描述翻译为地道自然的英文。保持 @ 引用标记格式。"
            else:
                prompt = f"""请将以下英文视频提示词翻译为中文，保持专业影视描述风格。@ 引用标记（如 @character_ref、@scene_ref、@first_frame）翻译为对应中文标记（@角色参考图、@场景参考图、@首帧）。只输出翻译结果，不要添加任何说明。

{text}"""
                system_prompt = "你是一个专业的影视翻译，擅长将英文视频场景描述翻译为流畅自然的中文。保持 @ 引用标记格式。"

            result = provider.generate(
                prompt=prompt,
                system_prompt=system_prompt,
                temperature=0.2,
                max_tokens=2048
            )

            self.send_json(200, {
                'success': True,
                'translation': result.strip()
            })

        except Exception as e:
            self.send_json(500, {'error': f'翻译失败: {str(e)}'})

    def handle_list_providers(self):
        try:
            from ai_providers import AIProvider
            providers = AIProvider.available_providers()
            self.send_json(200, {"providers": providers})
        except Exception as e:
            self.send_json(500, {"error": str(e)})

    # ----------------------------------------------------------
    # POST /api/generate-story — AI 生成剧情
    # ----------------------------------------------------------
    def handle_generate_story(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            data = json.loads(body.decode('utf-8'))

            character_id = data.get('character_id', '')
            provider_id = data.get('provider', 'claude')
            mood = data.get('mood', 'romantic')
            duration = data.get('duration', 'medium')
            custom_plot = data.get('custom_plot', '')
            prompt_lang = data.get('prompt_lang', 'zh')

            if not character_id:
                self.send_json(400, {'error': '请先选择一个角色'})
                return

            from ai_providers import get_provider
            from story_generator import generate_story

            provider = get_provider(provider_id)
            story = generate_story(
                character_id=character_id,
                provider=provider,
                mood=mood,
                duration=duration,
                custom_plot=custom_plot,
                prompt_lang=prompt_lang
            )

            self.send_json(200, {
                'success': True,
                'story': story,
                'provider': provider_id,
                'node_count': len(story.get('nodes', {}))
            })

        except json.JSONDecodeError as e:
            self.send_json(400, {'error': f'AI 返回的内容无法解析为 JSON，请重试: {str(e)}'})
        except Exception as e:
            self.send_json(500, {'error': f'剧情生成失败: {str(e)}'})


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
    class ReusableHTTPServer(http.server.HTTPServer):
        allow_reuse_address = True
    httpd = ReusableHTTPServer(server_address, CyberDateHandler)
    print(f'╔══════════════════════════════════════╗')
    print(f'║   CyberDate 本地服务器已启动          ║')
    print(f'║   http://localhost:{PORT}              ║')
    print(f'║   按 Ctrl+C 停止服务器                ║')
    print(f'╚══════════════════════════════════════╝')
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print('\n服务器已停止')
