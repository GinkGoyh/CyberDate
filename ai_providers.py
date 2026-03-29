# ==========================================================
# CyberDate — AI Provider 抽象层
# 支持多模型后端切换：Claude / Gemini / OpenAI（预留）
# ==========================================================

import json
import os
import subprocess
import tempfile

# ----------------------------------------------------------
# 全局常量 — 模型名、API URL、配置路径等集中管理
# ----------------------------------------------------------
# 模型名称
CLAUDE_DEFAULT_MODEL = "claude-sonnet-4-6"
GEMINI_DEFAULT_MODEL = "gemini-2.5-flash"
OPENAI_DEFAULT_MODEL = "gpt-5-codex"

# Claude 模型别名映射
CLAUDE_MODEL_ALIASES = {
    "opus":   "claude-opus-4-6",
    "sonnet": "claude-sonnet-4-6",
    "haiku":  "claude-haiku-4-6",
}

# Gemini API 地址
GEMINI_OFFICIAL_BASE = "https://generativelanguage.googleapis.com"
GEMINI_TEAM_BASE     = "https://co.yes.vg/team/gemini"
GEMINI_API_PATH      = "/v1beta/models/{model}:generateContent"

# 配置文件路径
CLAUDE_CONFIG_PATH   = "~/.claude/settings.json"
GEMINI_CONFIG_PATH   = "~/.gemini/.env"
OPENAI_AUTH_PATH     = "~/.codex/auth.json"
OPENAI_CONFIG_PATH   = "~/.codex/config.toml"
OPENAI_TEAM_BASE     = "https://co.yes.vg/team/v1"

# AI 请求默认参数
DEFAULT_TEMPERATURE  = 0.7
DEFAULT_MAX_TOKENS   = 4096
CURL_TIMEOUT         = 120
CURL_TIMEOUT_VLM     = 180

# ----------------------------------------------------------
# 基类：所有 Provider 继承此类
# ----------------------------------------------------------
class AIProvider:
    """AI 模型 Provider 基类"""
    name = "base"
    
    def generate(self, prompt, system_prompt=None, temperature=DEFAULT_TEMPERATURE, max_tokens=DEFAULT_MAX_TOKENS):
        """发送请求并返回文本响应"""
        raise NotImplementedError

    def generate_with_images(self, prompt, images, system_prompt=None, temperature=DEFAULT_TEMPERATURE, max_tokens=DEFAULT_MAX_TOKENS):
        """发送带图片的多模态请求并返回文本响应
        
        参数:
            images: list of dict, 每个 dict 包含:
                - data: base64 编码的图片数据
                - mime_type: 图片 MIME 类型 (如 image/jpeg)
                - label: 可选，图片标签描述
        """
        raise NotImplementedError(f"{self.__class__.__name__} 不支持多模态（视觉）检查")
    
    @staticmethod
    def available_providers():
        """返回所有已注册的 Provider 信息"""
        providers = []
        # Claude
        claude_cfg = ClaudeProvider._read_config()
        providers.append({
            "id": "claude",
            "name": "Claude (本地部署)",
            "available": claude_cfg["configured"],
            "model": claude_cfg.get("model", CLAUDE_DEFAULT_MODEL)
        })
        # Gemini
        gemini_cfg = GeminiProvider._read_config()
        providers.append({
            "id": "gemini",
            "name": "Gemini",
            "available": gemini_cfg["configured"],
            "model": GEMINI_DEFAULT_MODEL
        })
        # OpenAI (Codex)
        openai_cfg = OpenAIProvider._read_config()
        providers.append({
            "id": "openai",
            "name": "OpenAI (Codex)",
            "available": openai_cfg["configured"],
            "model": openai_cfg.get("model", OPENAI_DEFAULT_MODEL)
        })
        return providers


# ----------------------------------------------------------
# Claude Provider — 通过 API Router 代理调用
# ----------------------------------------------------------
class ClaudeProvider(AIProvider):
    name = "claude"
    
    @staticmethod
    def _read_config():
        """读取 ~/.claude/settings.json 中的配置"""
        config = {"configured": False}
        settings_path = os.path.expanduser(CLAUDE_CONFIG_PATH)
        try:
            if os.path.exists(settings_path):
                with open(settings_path, 'r') as f:
                    settings = json.load(f)
                env = settings.get("env", {})
                auth_token = env.get("ANTHROPIC_AUTH_TOKEN", "")
                base_url = env.get("ANTHROPIC_BASE_URL", "")
                model = settings.get("model", CLAUDE_DEFAULT_MODEL)
                if auth_token and base_url:
                    config.update({
                        "configured": True,
                        "auth_token": auth_token,
                        "base_url": base_url.rstrip("/"),
                        "model": model,
                        "token_preview": auth_token[:10] + "..."
                    })
        except Exception:
            pass
        return config
    
    def generate(self, prompt, system_prompt=None, temperature=DEFAULT_TEMPERATURE, max_tokens=DEFAULT_MAX_TOKENS):
        cfg = self._read_config()
        if not cfg["configured"]:
            raise Exception(f"Claude 未配置。请确认 {CLAUDE_CONFIG_PATH} 中包含 ANTHROPIC_AUTH_TOKEN 和 ANTHROPIC_BASE_URL")
        
        # 清理 model 名称（去掉方括号参数如 opus[1m]）
        model = cfg["model"]
        if "[" in model:
            model = model.split("[")[0]
        # 转换别名为完整模型名
        model_map = CLAUDE_MODEL_ALIASES
        model = model_map.get(model, model)
        
        api_url = f'{cfg["base_url"]}/v1/messages'
        
        # 构建请求体（API Router 要求 metadata.session_id）
        import uuid
        request_body = {
            "model": model,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "metadata": {"session_id": f"cyberdate-{uuid.uuid4().hex[:8]}"},
            "messages": [
                {"role": "user", "content": prompt}
            ]
        }
        if system_prompt:
            request_body["system"] = system_prompt
        
        body_json = json.dumps(request_body)
        
        # 用 curl 调用（避免 SSL/代理问题）
        with tempfile.NamedTemporaryFile(mode='w', suffix='.json', delete=False, encoding='utf-8') as tmp:
            tmp.write(body_json)
            tmp_path = tmp.name
        
        try:
            curl_cmd = [
                'curl', '-s', '-X', 'POST', api_url,
                '-H', 'Content-Type: application/json',
                '-H', f'x-api-key: {cfg["auth_token"]}',
                '-H', 'anthropic-version: 2023-06-01',
                '-H', 'User-Agent: claude-code/2.1.85',
                '-d', f'@{tmp_path}',
                '--max-time', str(CURL_TIMEOUT)
            ]
            proc = subprocess.run(curl_cmd, capture_output=True, text=True, timeout=CURL_TIMEOUT + 5)
            
            if proc.returncode != 0:
                raise Exception(f'curl 失败 (rc={proc.returncode}): {proc.stderr[:500]}')
            if not proc.stdout.strip():
                raise Exception(f'API 返回空响应, stderr: {proc.stderr[:500]}')
            
            result = json.loads(proc.stdout)
            
            if 'error' in result:
                raise Exception(f'Claude API 错误: {json.dumps(result["error"], ensure_ascii=False)}')
            
            # 提取文本内容
            text = ""
            for block in result.get("content", []):
                if block.get("type") == "text":
                    text += block["text"]
            
            return text
            
        finally:
            os.unlink(tmp_path)


# ----------------------------------------------------------
# Gemini Provider — 通过 API Router 或官方 API 调用
# ----------------------------------------------------------
class GeminiProvider(AIProvider):
    name = "gemini"
    
    @staticmethod
    def _read_config():
        """读取 ~/.gemini/.env 中的配置"""
        config = {"configured": False}
        env_file = os.path.expanduser(GEMINI_CONFIG_PATH)
        try:
            if os.path.exists(env_file):
                base_url = ""
                api_key = ""
                with open(env_file, 'r') as f:
                    for line in f:
                        line = line.strip()
                        if line.startswith("GOOGLE_GEMINI_BASE_URL="):
                            base_url = line.split("=", 1)[1].strip().strip('"')
                        elif line.startswith("GEMINI_API_KEY="):
                            api_key = line.split("=", 1)[1].strip().strip('"')
                if api_key:
                    config.update({
                        "configured": True,
                        "api_key": api_key,
                        "base_url": base_url.rstrip("/") if base_url else "",
                        "key_preview": api_key[:10] + "..."
                    })
        except Exception:
            pass
        return config
    
    def generate(self, prompt, system_prompt=None, temperature=DEFAULT_TEMPERATURE, max_tokens=DEFAULT_MAX_TOKENS):
        cfg = self._read_config()
        if not cfg["configured"]:
            raise Exception(f"Gemini 未配置。请确认 {GEMINI_CONFIG_PATH} 中包含 GEMINI_API_KEY")
        
        api_key = cfg["api_key"]
        base_url = cfg.get("base_url", "")
        
        if api_key.startswith("team-") or base_url:
            if not base_url:
                base_url = GEMINI_TEAM_BASE
            gemini_url = f'{base_url}{GEMINI_API_PATH.format(model=GEMINI_DEFAULT_MODEL)}'
        else:
            gemini_url = f'{GEMINI_OFFICIAL_BASE}{GEMINI_API_PATH.format(model=GEMINI_DEFAULT_MODEL)}?key={api_key}'
        
        # 构建请求
        full_prompt = f"{system_prompt}\n\n{prompt}" if system_prompt else prompt
        # 检测 prompt 是否要求 JSON 输出
        wants_json = any(kw in full_prompt.lower() for kw in ['json', 'json格式', 'json 格式'])
        gen_config = {"temperature": temperature, "maxOutputTokens": max_tokens}
        if wants_json:
            gen_config["responseMimeType"] = "application/json"
        
        request_body = json.dumps({
            "contents": [{"parts": [{"text": full_prompt}]}],
            "generationConfig": gen_config
        })
        
        with tempfile.NamedTemporaryFile(mode='w', suffix='.json', delete=False, encoding='utf-8') as tmp:
            tmp.write(request_body)
            tmp_path = tmp.name
        
        try:
            curl_cmd = ['curl', '-s', '-X', 'POST', gemini_url,
                        '-H', 'Content-Type: application/json']
            if api_key.startswith("team-"):
                curl_cmd += ['-H', f'Authorization: Bearer {api_key}']
            curl_cmd += ['-d', f'@{tmp_path}', '--max-time', str(CURL_TIMEOUT)]
            
            proc = subprocess.run(curl_cmd, capture_output=True, text=True, timeout=CURL_TIMEOUT + 5)
            if proc.returncode != 0:
                raise Exception(f'curl 失败: {proc.stderr[:500]}')
            
            result = json.loads(proc.stdout)
            if 'error' in result:
                error_msg = json.dumps(result["error"], ensure_ascii=False)
                # 如果 responseMimeType 导致错误，去掉它重试
                if wants_json and ('responseMimeType' in error_msg or 'mime' in error_msg.lower()):
                    gen_config.pop("responseMimeType", None)
                    retry_body = json.dumps({
                        "contents": [{"parts": [{"text": full_prompt}]}],
                        "generationConfig": gen_config
                    })
                    with tempfile.NamedTemporaryFile(mode='w', suffix='.json', delete=False, encoding='utf-8') as tmp2:
                        tmp2.write(retry_body)
                        tmp2_path = tmp2.name
                    try:
                        retry_cmd = curl_cmd.copy()
                        retry_cmd[-2] = f'@{tmp2_path}'  # replace -d @path
                        # Actually rebuild properly
                        retry_cmd = ['curl', '-s', '-X', 'POST', gemini_url,
                                    '-H', 'Content-Type: application/json']
                        if api_key.startswith("team-"):
                            retry_cmd += ['-H', f'Authorization: Bearer {api_key}']
                        retry_cmd += ['-d', f'@{tmp2_path}', '--max-time', str(CURL_TIMEOUT)]
                        proc2 = subprocess.run(retry_cmd, capture_output=True, text=True, timeout=CURL_TIMEOUT + 5)
                        result = json.loads(proc2.stdout)
                        if 'error' in result:
                            raise Exception(f'Gemini API 错误: {json.dumps(result["error"], ensure_ascii=False)}')
                    finally:
                        os.unlink(tmp2_path)
                else:
                    raise Exception(f'Gemini API 错误: {error_msg}')
            
            # 安全提取响应文本
            try:
                response_text = result['candidates'][0]['content']['parts'][0]['text']
            except (KeyError, IndexError) as e:
                # 调试：打印完整响应结构
                import sys
                print(f"[Gemini DEBUG] 响应结构异常: {json.dumps(result, ensure_ascii=False)[:1000]}", file=sys.stderr)
                raise Exception(f"Gemini 响应结构异常，无法提取文本。candidates: {json.dumps(result.get('candidates', 'missing'), ensure_ascii=False)[:500]}")
            
            if not response_text or not response_text.strip():
                import sys
                print(f"[Gemini DEBUG] 响应文本为空。完整结果: {json.dumps(result, ensure_ascii=False)[:1000]}", file=sys.stderr)
                raise Exception("Gemini 返回了空响应")
            
            return response_text
        finally:
            os.unlink(tmp_path)



    def generate_with_images(self, prompt, images, system_prompt=None, temperature=DEFAULT_TEMPERATURE, max_tokens=DEFAULT_MAX_TOKENS):
        """Gemini 多模态请求 — 发送文本+图片"""
        cfg = self._read_config()
        if not cfg["configured"]:
            raise Exception(f"Gemini 未配置。请确认 {GEMINI_CONFIG_PATH} 中包含 GEMINI_API_KEY")
        
        api_key = cfg["api_key"]
        base_url = cfg.get("base_url", "")
        
        if api_key.startswith("team-") or base_url:
            if not base_url:
                base_url = GEMINI_TEAM_BASE
            gemini_url = f'{base_url}{GEMINI_API_PATH.format(model=GEMINI_DEFAULT_MODEL)}'
        else:
            gemini_url = f'{GEMINI_OFFICIAL_BASE}{GEMINI_API_PATH.format(model=GEMINI_DEFAULT_MODEL)}?key={api_key}'
        
        # 构建多模态 parts
        full_prompt = f"{system_prompt}\n\n{prompt}" if system_prompt else prompt
        parts = [{"text": full_prompt}]
        
        for img in images:
            parts.append({
                "inline_data": {
                    "mime_type": img.get("mime_type", "image/jpeg"),
                    "data": img["data"]  # base64 string
                }
            })
        
        # 检测 prompt 是否要求 JSON 输出
        wants_json = any(kw in full_prompt.lower() for kw in ['json', 'json格式', 'json 格式'])
        gen_config = {"temperature": temperature, "maxOutputTokens": max_tokens}
        if wants_json:
            gen_config["responseMimeType"] = "application/json"
        
        request_body = json.dumps({
            "contents": [{"parts": parts}],
            "generationConfig": gen_config
        })
        
        with tempfile.NamedTemporaryFile(mode='w', suffix='.json', delete=False, encoding='utf-8') as tmp:
            tmp.write(request_body)
            tmp_path = tmp.name
        
        try:
            curl_cmd = ['curl', '-s', '-X', 'POST', gemini_url,
                        '-H', 'Content-Type: application/json']
            if api_key.startswith("team-"):
                curl_cmd += ['-H', f'Authorization: Bearer {api_key}']
            curl_cmd += ['-d', f'@{tmp_path}', '--max-time', str(CURL_TIMEOUT_VLM)]
            
            proc = subprocess.run(curl_cmd, capture_output=True, text=True, timeout=CURL_TIMEOUT_VLM + 5)
            if proc.returncode != 0:
                raise Exception(f'curl 失败: {proc.stderr[:500]}')
            
            result = json.loads(proc.stdout)
            if 'error' in result:
                raise Exception(f'Gemini API 错误: {json.dumps(result["error"], ensure_ascii=False)}')
            
            return result['candidates'][0]['content']['parts'][0]['text']
        finally:
            os.unlink(tmp_path)


# ----------------------------------------------------------
# OpenAI Provider — 通过 API Router 代理调用 (Responses API)
# ----------------------------------------------------------
class OpenAIProvider(AIProvider):
    name = "openai"
    
    @staticmethod
    def _read_config():
        """读取 ~/.codex/auth.json + config.toml 中的配置"""
        config = {"configured": False}
        try:
            auth_path = os.path.expanduser(OPENAI_AUTH_PATH)
            config_path = os.path.expanduser(OPENAI_CONFIG_PATH)
            
            api_key = ""
            base_url = ""
            model = "gpt-5-codex"
            wire_api = "responses"
            
            # 读取 auth.json
            if os.path.exists(auth_path):
                import json as _json
                with open(auth_path, 'r') as f:
                    auth = _json.load(f)
                api_key = auth.get("APIROUTER_API_KEY", "") or auth.get("OPENAI_API_KEY", "")
            
            # 读取 config.toml（简单解析，不依赖 toml 库）
            if os.path.exists(config_path):
                with open(config_path, 'r') as f:
                    for line in f:
                        line = line.strip()
                        if line.startswith("model =") and "model_provider" not in line:
                            model = line.split("=", 1)[1].strip().strip('"')
                        elif line.startswith("base_url ="):
                            base_url = line.split("=", 1)[1].strip().strip('"')
                        elif line.startswith("wire_api ="):
                            wire_api = line.split("=", 1)[1].strip().strip('"')
            
            if api_key:
                config.update({
                    "configured": True,
                    "api_key": api_key,
                    "base_url": base_url.rstrip("/") if base_url else OPENAI_TEAM_BASE,
                    "model": model,
                    "wire_api": wire_api,
                    "key_preview": api_key[:10] + "..."
                })
        except Exception:
            pass
        return config
    
    def generate(self, prompt, system_prompt=None, temperature=DEFAULT_TEMPERATURE, max_tokens=DEFAULT_MAX_TOKENS):
        cfg = self._read_config()
        if not cfg["configured"]:
            raise Exception(f"OpenAI/Codex 未配置。请确认 {OPENAI_AUTH_PATH} 和 {OPENAI_CONFIG_PATH} 存在")
        
        api_key = cfg["api_key"]
        base_url = cfg["base_url"]
        model = cfg["model"]
        wire_api = cfg.get("wire_api", "responses")
        
        if wire_api == "responses":
            return self._call_responses_api(api_key, base_url, model, prompt, system_prompt, temperature, max_tokens)
        else:
            return self._call_chat_api(api_key, base_url, model, prompt, system_prompt, temperature, max_tokens)
    
    def _call_responses_api(self, api_key, base_url, model, prompt, system_prompt, temperature, max_tokens):
        """OpenAI Responses API 格式"""
        api_url = f'{base_url}/responses'
        
        # Responses API 格式
        request_body = {
            "model": model,
            "input": prompt,
            "temperature": temperature,
        }
        if system_prompt:
            request_body["instructions"] = system_prompt
        
        body_json = json.dumps(request_body)
        
        with tempfile.NamedTemporaryFile(mode='w', suffix='.json', delete=False, encoding='utf-8') as tmp:
            tmp.write(body_json)
            tmp_path = tmp.name
        
        try:
            curl_cmd = [
                'curl', '-s', '-X', 'POST', api_url,
                '-H', 'Content-Type: application/json',
                '-H', f'Authorization: Bearer {api_key}',
                '-d', f'@{tmp_path}',
                '--max-time', str(CURL_TIMEOUT)
            ]
            proc = subprocess.run(curl_cmd, capture_output=True, text=True, timeout=CURL_TIMEOUT + 5)
            
            if proc.returncode != 0:
                raise Exception(f'curl 失败 (rc={proc.returncode}): {proc.stderr[:500]}')
            if not proc.stdout.strip():
                raise Exception(f'API 返回空响应, stderr: {proc.stderr[:500]}')
            
            result = json.loads(proc.stdout)
            
            # 检查错误
            if 'error' in result:
                raise Exception(f'OpenAI API 错误: {json.dumps(result["error"], ensure_ascii=False)}')
            if 'detail' in result:
                raise Exception(f'OpenAI API: {result["detail"]}')
            
            # Responses API 返回格式
            # output 是一个数组，每项有 type 和 content
            output = result.get("output", [])
            text = ""
            for item in output:
                if item.get("type") == "message":
                    for content_item in item.get("content", []):
                        if content_item.get("type") == "output_text":
                            text += content_item.get("text", "")
            
            if not text:
                # 兜底：尝试直接取 output_text
                text = result.get("output_text", "")
            
            if not text:
                raise Exception(f'无法从响应中提取文本: {json.dumps(result, ensure_ascii=False)[:500]}')
            
            return text
            
        finally:
            os.unlink(tmp_path)
    
    def _call_chat_api(self, api_key, base_url, model, prompt, system_prompt, temperature, max_tokens):
        """OpenAI Chat Completions API 格式（备选）"""
        api_url = f'{base_url}/chat/completions'
        
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})
        
        request_body = {
            "model": model,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "messages": messages
        }
        
        body_json = json.dumps(request_body)
        
        with tempfile.NamedTemporaryFile(mode='w', suffix='.json', delete=False, encoding='utf-8') as tmp:
            tmp.write(body_json)
            tmp_path = tmp.name
        
        try:
            curl_cmd = [
                'curl', '-s', '-X', 'POST', api_url,
                '-H', 'Content-Type: application/json',
                '-H', f'Authorization: Bearer {api_key}',
                '-d', f'@{tmp_path}',
                '--max-time', str(CURL_TIMEOUT)
            ]
            proc = subprocess.run(curl_cmd, capture_output=True, text=True, timeout=CURL_TIMEOUT + 5)
            
            if proc.returncode != 0:
                raise Exception(f'curl 失败: {proc.stderr[:500]}')
            
            result = json.loads(proc.stdout)
            if 'error' in result:
                raise Exception(f'OpenAI API 错误: {json.dumps(result["error"], ensure_ascii=False)}')
            
            return result['choices'][0]['message']['content']
        finally:
            os.unlink(tmp_path)

# ----------------------------------------------------------
# Provider 工厂
# ----------------------------------------------------------
PROVIDERS = {
    "claude": ClaudeProvider,
    "gemini": GeminiProvider,
    "openai": OpenAIProvider,
}

def get_provider(provider_id="claude"):
    """获取指定的 AI Provider 实例"""
    cls = PROVIDERS.get(provider_id)
    if not cls:
        raise Exception(f"未知的 AI Provider: {provider_id}，可选: {list(PROVIDERS.keys())}")
    return cls()
