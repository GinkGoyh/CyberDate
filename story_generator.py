# ==========================================================
# CyberDate — AI 剧情生成器
# 根据角色信息生成 story.json 格式的完整剧情配置
# ==========================================================

import json
import os

CHARACTERS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'characters')

# ----------------------------------------------------------
# Prompt 模板
# ----------------------------------------------------------
SYSTEM_PROMPT = """你是一个专业的互动视频游戏剧情设计师。你需要为一个互动视频游戏生成完整的剧情配置。

游戏机制说明：
- 游戏由多个「节点」组成，每个节点播放一段视频 + 显示字幕
- 节点分三种类型：
  1. autoNext（自动跳转）：视频播完后自动进入下一个节点
  2. choices（分支选择）：视频播完后弹出 2 个选项让玩家选择
  3. ending（结局）：游戏结束，显示结算画面
- 分支有两种模式：
  - fake（假分支）：两个选项指向同一个后续节点（看似有选择，实际都一样）
  - real（真分支）：两个选项指向不同的后续节点（真正的分支）

你必须严格按照以下 JSON 格式输出，不要输出任何其他内容：

```json
{
  "startNode": "第一个节点的ID",
  "nodes": {
    "节点ID": {
      "video": "",
      "subtitle": "该节点的字幕文字（角色对话或旁白，符合角色性格）",
      "autoNext": "下一个节点ID（自动跳转型节点需要此字段）",
      "seedance_prompt": "用于 Seedance 2.0 生成该节点视频的英文提示词（第一人称视角，详细描述画面内容、角色动作、镜头运动）"
    },
    "带选项的节点ID": {
      "video": "",
      "subtitle": "字幕文字",
      "branchMode": "fake 或 real",
      "choices": [
        {"text": "选项A文字", "next": "选项A指向的节点ID"},
        {"text": "选项B文字", "next": "选项B指向的节点ID"}
      ],
      "seedance_prompt": "视频提示词"
    },
    "结局节点ID": {
      "video": "",
      "subtitle": "结局字幕",
      "isEnding": true,
      "endingTitle": "结局标题（如 TO BE CONTINUED、HAPPY END 等）",
      "seedance_prompt": "视频提示词"
    }
  }
}
```

重要规则：
1. video 字段留空（用户后续自行上传视频）
2. seedance_prompt 必须是英文，是完整的视频生成描述，包含以下全部要素：
   a) 画面：场景环境、灯光氛围、镜头角度和运动
   b) 角色外观：服装、发型、配饰等关键特征（immutable 属性必须每个节点都写）
   c) 角色动作：表情、肢体语言、移动方式
   d) 角色台词：角色在该节点说的话（用引号括起来）
   e) 语音风格：音色、语气、语调、情绪状态（如 "Voice: warm alto, soft and shy, slightly breathless"）
3. subtitle 是中文旁白/内心独白（第一人称玩家视角），不包含角色台词
   例如：「你感受到她加快的心跳……」「霓虹灯在她瞳孔中碎裂成星光。」
4. 节点 ID 使用简洁的英文命名（如 intro, first_meet, dance_start）
5. 剧情要有起承转合，节奏合理
6. 每个节点的语音风格描述必须与角色的 voice 设定一致"""

def build_user_prompt(character, mood, duration, custom_plot="", prompt_lang="zh"):
    """构建用户 prompt"""
    
    # 节点数量建议
    duration_map = {
        "short": {"nodes": "6-8", "minutes": "2-3", "choices": "2"},
        "medium": {"nodes": "8-12", "minutes": "3-5", "choices": "3"},
        "long": {"nodes": "12-16", "minutes": "5-8", "choices": "4-5"}
    }
    dur = duration_map.get(duration, duration_map["medium"])
    
    # 氛围描述
    mood_map = {
        "romantic": "浪漫温馨：侧重角色间的情感互动、暧昧氛围、心跳瞬间",
        "suspense": "悬疑紧张：侧重意外转折、紧张氛围、角色的隐藏面",
        "daily": "轻松日常：侧重自然对话、日常生活场景、角色的可爱一面",
        "dramatic": "戏剧冲突：侧重情感张力、选择的后果、深层关系变化"
    }
    mood_desc = mood_map.get(mood, mood_map["romantic"])
    
    # 构建角色信息
    char_info = f"""## 角色信息
- 名称：{character.get('name', '未命名')}
- 风格：{character.get('scene_style', '未指定')}
- 性格：{character.get('personality', '未设定')}
- 背景：{character.get('background', '未设定')}"""
    
    # 添加外观特征（用于生成 seedance_prompt）
    features = character.get('features', {})
    if features:
        char_info += "\n\n## 角色外观（seedance_prompt 中必须体现这些特征）"
        for key, val in features.items():
            if val:
                char_info += f"\n- {key}: {val}"
    
    # 语音特征（用于 seedance_prompt 的语音描述）
    voice = character.get('voice', {})
    if voice and any(voice.values()):
        char_info += "\n\n## 语音特征（seedance_prompt 中必须体现）"
        voice_labels = {
            'tone': '音色', 'pitch': '音调', 'speed': '语速',
            'emotion_style': '情感风格', 'accent': '口音', 'speech_habit': '说话习惯'
        }
        for key, label in voice_labels.items():
            val = voice.get(key, '')
            if val:
                char_info += f"\n- {label}: {val}"

    # 用户自定义剧情
    custom_section = ""
    if custom_plot:
        custom_section = f"\n\n## 用户指定的剧情方向\n{custom_plot}\n请在此基础上扩展和完善剧情。"
    
    prompt = f"""{char_info}

## 生成要求
- 氛围风格：{mood_desc}
- 剧情时长：{dur['minutes']}分钟（约 {dur['nodes']} 个节点）
- 分支选择点：{dur['choices']} 个
- 视角：第一人称（玩家视角 = 指挥官视角）
- 场景：赛博朋克风格环境（霓虹灯、暗色调、未来感）
- 分支模式：以假分支(fake)为主，可以有 1 个真分支(real)
{custom_section}
请生成完整的剧情配置 JSON。"""
    
    return prompt


def generate_story(character_id, provider, mood="romantic", duration="medium", custom_plot="", prompt_lang="zh"):
    """
    生成剧情的主函数
    
    参数:
        character_id: 角色 ID
        provider: AIProvider 实例
        mood: 氛围 (romantic/suspense/daily/dramatic)
        duration: 时长 (short/medium/long)
        custom_plot: 用户自定义剧情方向（可选）
    
    返回:
        dict: story.json 格式的剧情数据
    """
    # 读取角色数据
    char_path = os.path.join(CHARACTERS_DIR, f'{character_id}.json')
    if not os.path.exists(char_path):
        raise Exception(f"角色不存在: {character_id}")
    
    with open(char_path, 'r', encoding='utf-8') as f:
        character = json.load(f)
    
    # 构建 prompt
    user_prompt = build_user_prompt(character, mood, duration, custom_plot, prompt_lang=prompt_lang)
    
    # 调用 AI
    response_text = provider.generate(
        prompt=user_prompt,
        system_prompt=SYSTEM_PROMPT,
        temperature=0.8,
        max_tokens=8192
    )
    
    # 解析 JSON（使用增强型解析器处理 AI 的各种格式问题）
    from consistency_checker import parse_ai_json
    story = parse_ai_json(response_text)
    
    # 校验基本结构
    if 'startNode' not in story or 'nodes' not in story:
        raise Exception("生成的剧情缺少 startNode 或 nodes 字段")
    
    if len(story['nodes']) < 3:
        raise Exception("生成的剧情节点数量不足")
    
    return story
