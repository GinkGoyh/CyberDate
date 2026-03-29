# ==========================================================
# CyberDate — 角色一致性检查器
# 使用 AI 检查生成的剧情是否与角色设定一致
# 支持文本模式（剧本+提示词）和视觉模式（视频帧+角色图）
# ==========================================================

import json
import os
import base64
import re

CHARACTERS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'characters')
SRC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'src')

# ----------------------------------------------------------
# Prompt 模板 — 文本模式
# ----------------------------------------------------------
CHECK_SYSTEM_PROMPT = """你是一个专业的游戏剧情品质审核员。你的任务是检查互动游戏剧情中的角色一致性。

你需要逐节点检查以下内容：
1. **外观一致性**（seedance_prompt）：每个节点的视频提示词是否正确描述了角色的关键外观特征（发型、服装、配饰、体型、肤色等）。特别注意 immutable（不可变）属性必须严格匹配。
2. **性格一致性**（subtitle / seedance_prompt 台词）：角色的台词、语气、行为是否符合其性格设定。
3. **语音一致性**（seedance_prompt 语音描述）：每个节点中对角色语音的描述（音色、语调、语速、情感风格、口音、说话习惯）是否与角色设定的语音特征一致。检查点包括：
   - 音色/语调描述是否在各节点间保持稳定（不能前一个节点是低沉沙哑，后一个变成清脆明亮）
   - 情感表达方式是否符合角色性格（如：害羞角色不应有自信洪亮的语音描述）
   - 说话习惯是否一致（如：角色有口头禅或特殊语气词，应在多个节点间体现）
   - 口音设定是否前后一致
4. **背景一致性**：剧情内容是否与角色的背景故事矛盾。
5. **跨节点一致性**：角色的外观/语音/行为在不同节点之间是否保持一致（不能前后矛盾）。

你必须严格按照以下 JSON 格式输出，不要输出任何其他内容：

```json
{
  "overall_score": 85,
  "summary": "一句话总结一致性情况",
  "issues": [
    {
      "node_id": "节点ID",
      "severity": "error|warning|info",
      "category": "appearance|personality|voice|background|continuity",
      "field": "seedance_prompt 或 subtitle",
      "detail": "具体问题描述",
      "suggestion": "修复建议"
    }
  ],
  "passed_checks": ["通过的检查项描述"]
}
```

评分标准：
- 100: 完美一致
- 80-99: 小问题（info 级别）
- 60-79: 有明显问题（warning 级别）
- 0-59: 严重不一致（error 级别）

severity 定义：
- error: 严重不一致（如 immutable 属性被改变、性格完全不符）
- warning: 需要注意（如某个外观特征遗漏、语气稍有偏差）
- info: 建议改进（如可以更好地体现角色特色）"""


# ----------------------------------------------------------
# Prompt 模板 — 视觉模式
# ----------------------------------------------------------
VISUAL_CHECK_SYSTEM_PROMPT = """你是一个专业的游戏视觉品质审核员。你的任务是通过查看实际视频帧截图，检查互动游戏中角色的视觉一致性。

你会收到：
1. **角色参考图**：角色的官方设定参考图片
2. **视频帧截图**：来自各个剧情节点的视频帧

你需要对比参考图和视频帧，检查：
1. **外观一致性**：角色在视频帧中的外观是否与参考图一致（发型、发色、服装、配饰、体型等）
2. **服装一致性**：不同节点间角色的服装是否保持一致（除非剧情需要换装）
3. **风格一致性**：画面风格、色调、渲染质量是否在各帧之间保持稳定
4. **细节一致性**：配饰、妆容、特征标记等细节是否在各帧间保持一致

你必须严格按照以下 JSON 格式输出，不要输出任何其他内容：

```json
{
  "overall_score": 85,
  "summary": "一句话总结视觉一致性情况",
  "issues": [
    {
      "node_id": "节点ID",
      "severity": "error|warning|info",
      "category": "appearance|continuity",
      "field": "视觉帧",
      "detail": "具体视觉问题描述",
      "suggestion": "修复建议"
    }
  ],
  "passed_checks": ["通过的视觉检查项描述"]
}
```

评分标准同上。对于 immutable 属性的视觉偏差，直接标记为 error。"""


def build_check_prompt(character, story):
    """构建一致性检查的用户 prompt（文本模式）"""
    
    # 角色信息
    char_info = f"""## 角色设定
- 名称：{character.get('name', '未命名')}
- 性格：{character.get('personality', '未设定')}
- 背景：{character.get('background', '未设定')}
- 风格：{character.get('scene_style', '未指定')}"""

    # 外观特征
    features = character.get('features', {})
    if features:
        char_info += "\n\n## 外观特征（关键检查项）"
        for key, val in features.items():
            if val:
                char_info += f"\n- {key}: {val}"
    
    # 语音特征
    voice = character.get('voice', {})
    voice_names = {
        'tone': '音色', 'pitch': '音高', 'speed': '语速',
        'emotion_style': '情感风格', 'accent': '口音', 'speech_habit': '说话习惯'
    }
    has_voice = any(v for v in voice.values()) if voice else False
    if has_voice:
        char_info += "\n\n## 语音特征（语音一致性检查项）"
        for key, val in voice.items():
            if val:
                label = voice_names.get(key, key)
                char_info += f"\n- {label}: {val}"
    
    # 不可变属性
    immutable = character.get('immutable', [])
    if immutable:
        char_info += f"\n\n## 不可变属性（必须严格匹配，任何偏差都是 error）\n{json.dumps(immutable, ensure_ascii=False)}"
    
    # 剧情节点
    nodes_info = "\n\n## 待检查的剧情节点\n"
    for node_id, node in story.get('nodes', {}).items():
        nodes_info += f"\n### 节点: {node_id}\n"
        if node.get('subtitle'):
            nodes_info += f"- subtitle: {node['subtitle']}\n"
        if node.get('seedance_prompt'):
            nodes_info += f"- seedance_prompt: {node['seedance_prompt']}\n"
        if node.get('choices'):
            for i, c in enumerate(node['choices']):
                nodes_info += f"- 选项{i+1}: {c.get('text', '')}\n"
        if node.get('isEnding'):
            nodes_info += f"- 结局标题: {node.get('endingTitle', '')}\n"
    
    return f"""{char_info}
{nodes_info}

请对以上剧情的每个节点进行角色一致性检查，输出 JSON 格式的检查报告。"""


def build_visual_check_prompt(character, story, frame_labels):
    """构建视觉一致性检查的用户 prompt"""
    
    char_info = f"""## 角色设定
- 名称：{character.get('name', '未命名')}
- 风格：{character.get('scene_style', '未指定')}"""
    
    features = character.get('features', {})
    if features:
        char_info += "\n\n## 外观特征（关键视觉检查项）"
        for key, val in features.items():
            if val:
                char_info += f"\n- {key}: {val}"
    
    immutable = character.get('immutable', [])
    if immutable:
        char_info += f"\n\n## 不可变属性（视频帧中必须严格一致）\n{json.dumps(immutable, ensure_ascii=False)}"
    
    # 图片标注
    img_info = "\n\n## 图片说明\n"
    img_info += "以下按顺序附上了图片：\n"
    for label in frame_labels:
        img_info += f"- {label}\n"
    
    return f"""{char_info}
{img_info}

请对比角色参考图和各节点的视频帧截图，进行视觉一致性检查，输出 JSON 格式的检查报告。"""


def load_reference_images(character):
    """加载角色参考图片，返回 base64 编码的图片列表"""
    images = []
    ref_paths = character.get('reference_images', [])
    
    for ref_path in ref_paths:
        # 参考图路径相对于项目根目录
        full_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ref_path)
        if not os.path.exists(full_path):
            continue
        
        with open(full_path, 'rb') as f:
            data = base64.b64encode(f.read()).decode('utf-8')
        
        # 推断 MIME 类型
        ext = os.path.splitext(full_path)[1].lower()
        mime_map = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp'}
        mime_type = mime_map.get(ext, 'image/jpeg')
        
        images.append({
            'data': data,
            'mime_type': mime_type,
            'label': f'角色参考图 ({os.path.basename(full_path)})'
        })
    
    return images


def parse_ai_json(text):
    """增强型 JSON 解析 — 处理 AI 常见的各种 JSON 格式问题"""
    text = text.strip()
    
    # 提取代码块内容
    if '```json' in text:
        text = text.split('```json')[1].split('```')[0]
    elif '```' in text:
        text = text.split('```')[1].split('```')[0]
    
    text = text.strip()
    
    # === 快速路径: 直接解析 ===
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    
    # === 阶段1: 基本清理 ===
    cleaned = text
    cleaned = re.sub(r'//.*$', '', cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r',\s*([\]}])', r'\1', cleaned)
    # 修复结构层面的中文标点（只替换 JSON 结构符号位置的中文标点）
    # "score": 85，  →  "score": 85,
    cleaned = re.sub(r'(?<=\d)\uff0c\s*\n', ',\n', cleaned)  # 数字后的中文逗号
    cleaned = re.sub(r'(?<=\])\uff0c\s*\n', ',\n', cleaned)  # ] 后的中文逗号
    cleaned = re.sub(r'(?<=\})\uff0c\s*\n', ',\n', cleaned)  # } 后的中文逗号
    cleaned = re.sub(r'(?<=")\uff0c\s*\n', ',\n', cleaned)   # " 后的中文逗号
    cleaned = cleaned.replace('\uff1a\s*"', ': "')  # 中文冒号
    start = cleaned.find('{')
    end = cleaned.rfind('}')
    if start >= 0 and end > start:
        cleaned = cleaned[start:end+1]
    
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    
    # === 阶段2: 修复字符串内的换行 (简单情况) ===
    fixed = _fix_newlines_in_strings(cleaned)
    try:
        return json.loads(fixed)
    except json.JSONDecodeError:
        pass
    
    # === 阶段3: 正则重建法 (核心修复) ===
    # 使用正则逐个匹配 JSON 字符串值，修复其内容
    rebuilt = _rebuild_json_strings(cleaned)
    try:
        return json.loads(rebuilt)
    except json.JSONDecodeError:
        pass
    
    # === 阶段4: 暴力替换所有换行 ===
    brute = cleaned.replace('\r\n', '\\n').replace('\r', '\\n').replace('\n', '\\n')
    try:
        return json.loads(brute)
    except json.JSONDecodeError:
        pass
    
    # === 阶段5: 逐行拼接法 ===
    # 按行处理，尝试拼出合法 JSON
    lines = cleaned.split('\n')
    joined = ''
    for line in lines:
        stripped = line.rstrip()
        # 如果行末是字符串内容（不以 JSON 结构符结尾），拼接时加 \\n
        if joined and not joined.rstrip().endswith((',', '{', '[', ':', '}', ']')):
            joined += '\\n' + stripped
        else:
            joined += stripped if not joined else '\n' + stripped
    try:
        return json.loads(joined)
    except json.JSONDecodeError:
        pass
    
    # === 阶段6: ast.literal_eval ===
    try:
        import ast
        result = ast.literal_eval(cleaned)
        if isinstance(result, dict):
            return result
    except:
        pass
    
    # === 阶段7: 提取子 JSON 块 ===
    json_blocks = re.findall(r'\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}', text, re.DOTALL)
    for block in json_blocks:
        for fixer in [_rebuild_json_strings, _fix_newlines_in_strings]:
            try:
                fixed_block = fixer(block)
                return json.loads(fixed_block)
            except:
                continue
        try:
            brute_block = block.replace('\n', '\\n').replace('\r', '')
            return json.loads(brute_block)
        except:
            continue
    
    raise json.JSONDecodeError("所有解析策略均失败", text, 0)


def _rebuild_json_strings(text):
    """
    重建 JSON 中的字符串值 — 找到每个 "key": "value" 模式，
    对 value 部分内的特殊字符做正确转义。
    这能处理 AI 在字符串值内输出未转义引号的情况。
    """
    result = []
    i = 0
    length = len(text)
    
    while i < length:
        ch = text[i]
        
        if ch != '"':
            result.append(ch)
            i += 1
            continue
        
        # 找到一个引号，开始提取字符串
        result.append('"')
        i += 1
        string_content = []
        
        while i < length:
            ch = text[i]
            
            if ch == '\\':
                # 转义序列 — 保留
                if i + 1 < length:
                    next_ch = text[i + 1]
                    if next_ch in ('"', '\\', '/', 'b', 'f', 'n', 'r', 't'):
                        string_content.append(ch)
                        string_content.append(next_ch)
                        i += 2
                        continue
                    elif next_ch == 'u' and i + 5 < length:
                        string_content.append(text[i:i+6])
                        i += 6
                        continue
                    else:
                        # 未知转义 — 转义反斜杠本身
                        string_content.append('\\\\')
                        i += 1
                        continue
                else:
                    string_content.append('\\\\')
                    i += 1
                    continue
            
            if ch == '\n':
                string_content.append('\\n')
                i += 1
                continue
            
            if ch == '\r':
                i += 1
                continue
            
            if ch == '\t':
                string_content.append('\\t')
                i += 1
                continue
            
            if ch == '"':
                # 这个引号是字符串结束符还是内容中的引号？
                # 判断方法：看后面的字符是否是 JSON 结构符
                rest = text[i+1:].lstrip()
                if not rest or rest[0] in (',', '}', ']', ':'):
                    # 是字符串结束符
                    result.append(''.join(string_content))
                    result.append('"')
                    i += 1
                    break
                elif rest.startswith('"') or rest[0] == '{' or rest[0] == '[':
                    # 后面紧跟另一个字符串或结构 — 也是结束符
                    result.append(''.join(string_content))
                    result.append('"')
                    i += 1
                    break
                else:
                    # 很可能是内容中的引号 — 转义它
                    string_content.append('\\"')
                    i += 1
                    continue
            
            # 普通字符
            string_content.append(ch)
            i += 1
        else:
            # 字符串未闭合 — 强制闭合
            result.append(''.join(string_content))
            result.append('"')
    
    return ''.join(result)


def _fix_newlines_in_strings(text):
    """修复 JSON 字符串值内的未转义换行符"""
    result = []
    in_string = False
    escape_next = False
    
    for ch in text:
        if escape_next:
            result.append(ch)
            escape_next = False
            continue
        
        if ch == '\\' and in_string:
            result.append(ch)
            escape_next = True
            continue
        
        if ch == '"':
            in_string = not in_string
            result.append(ch)
            continue
        
        if in_string and ch == '\n':
            result.append('\\n')
            continue
        if in_string and ch == '\r':
            continue  # skip \r
        if in_string and ch == '\t':
            result.append('\\t')
            continue
        
        result.append(ch)
    
    return ''.join(result)


def check_consistency(character_id, story, provider, mode='text', frames=None):
    """
    执行角色一致性检查
    
    参数:
        character_id: 角色 ID
        story: 剧情数据 (dict)
        provider: AIProvider 实例
        mode: 'text' 或 'visual'
        frames: 视觉模式下，前端传来的帧数据列表
               每帧: { node_id, frame_index, data (base64), mime_type }
    
    返回:
        dict: 检查报告
    """
    # 读取角色数据
    char_path = os.path.join(CHARACTERS_DIR, f'{character_id}.json')
    if not os.path.exists(char_path):
        raise Exception(f"角色不存在: {character_id}")
    
    with open(char_path, 'r', encoding='utf-8') as f:
        character = json.load(f)
    
    if mode == 'visual':
        report = _check_visual(character, story, provider, frames or [])
    else:
        report = _check_text(character, story, provider)
    
    # 校验基本结构
    if 'overall_score' not in report:
        report['overall_score'] = 0
    if 'issues' not in report:
        report['issues'] = []
    if 'summary' not in report:
        report['summary'] = '检查完成'
    
    # 添加统计
    error_count = sum(1 for i in report['issues'] if i.get('severity') == 'error')
    warning_count = sum(1 for i in report['issues'] if i.get('severity') == 'warning')
    info_count = sum(1 for i in report['issues'] if i.get('severity') == 'info')
    report['stats'] = {
        'total_issues': len(report['issues']),
        'errors': error_count,
        'warnings': warning_count,
        'infos': info_count,
        'nodes_checked': len(story.get('nodes', {})),
        'mode': mode
    }
    
    if mode == 'visual':
        report['stats']['frames_checked'] = len(frames or [])
        report['stats']['reference_images'] = len(character.get('reference_images', []))
    
    return report


def _check_text(character, story, provider):
    """文本模式检查"""
    user_prompt = build_check_prompt(character, story)
    
    response_text = provider.generate(
        prompt=user_prompt,
        system_prompt=CHECK_SYSTEM_PROMPT,
        temperature=0.3,
        max_tokens=8192
    )
    
    return parse_ai_json(response_text)


def _check_visual(character, story, provider, frames):
    """视觉模式检查 — 发送参考图+视频帧给 VLM"""
    
    if not frames:
        raise Exception("视觉模式需要提供视频帧数据。请确保已生成视频并在前端完成截帧。")
    
    # 检查 provider 是否支持多模态
    if not hasattr(provider, 'generate_with_images'):
        raise Exception(f"{provider.__class__.__name__} 不支持视觉检查。请选择支持多模态的模型（如 Gemini）。")
    
    # 加载角色参考图
    ref_images = load_reference_images(character)
    
    # 构建图片列表和标签
    all_images = []
    frame_labels = []
    
    # 先放参考图
    for img in ref_images:
        all_images.append(img)
        frame_labels.append(img['label'])
    
    # 再放视频帧（按 node_id 分组排列）
    sorted_frames = sorted(frames, key=lambda f: (f.get('node_id', ''), f.get('frame_index', 0)))
    for frame in sorted_frames:
        node_id = frame.get('node_id', 'unknown')
        frame_idx = frame.get('frame_index', 0)
        label = f"节点 [{node_id}] 第{frame_idx + 1}帧"
        all_images.append({
            'data': frame['data'],
            'mime_type': frame.get('mime_type', 'image/jpeg'),
            'label': label
        })
        frame_labels.append(label)
    
    # 限制图片总数（Gemini 单次请求最多约 16 张图）
    MAX_IMAGES = 16
    if len(all_images) > MAX_IMAGES:
        # 保留所有参考图，截断视频帧
        n_ref = len(ref_images)
        max_frames = MAX_IMAGES - n_ref
        all_images = all_images[:n_ref] + all_images[n_ref:n_ref + max_frames]
        frame_labels = frame_labels[:n_ref] + frame_labels[n_ref:n_ref + max_frames]
    
    # 构建 prompt
    user_prompt = build_visual_check_prompt(character, story, frame_labels)
    
    # 调用多模态 AI
    response_text = provider.generate_with_images(
        prompt=user_prompt,
        images=all_images,
        system_prompt=VISUAL_CHECK_SYSTEM_PROMPT,
        temperature=0.3,
        max_tokens=8192
    )
    
    return parse_ai_json(response_text)
