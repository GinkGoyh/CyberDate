# ==========================================================
# CyberDate — AI 剧本修正器
# 接收一致性检查报告 + 原始剧情 → 返回修正后剧情 + 逐项变更日志
# ==========================================================

import json
import os

CHARACTERS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'characters')

# ----------------------------------------------------------
# Prompt 模板 — 修正模式
# ----------------------------------------------------------
FIX_SYSTEM_PROMPT = """你是一个专业的互动游戏剧情修正专家。你的任务是根据一致性检查报告，精确修正剧情中发现的问题。

修正原则：
1. **最小修改**：只修改被报告指出的问题，不要改动没有问题的部分
2. **保持结构**：不要改变节点ID、节点连接关系（autoNext/choices/next）、分支模式（branchMode）
3. **保持风格**：修改后的字幕和提示词要保持原有风格和语气
4. **优先级**：先修复 error，再修复 warning，最后处理 info（info 可以选择不修）
5. **seedance_prompt 修正**：必须保持英文，且确保包含角色的所有 immutable 外观特征
6. **语音一致性修正**：seedance_prompt 中的角色台词和语音风格描述必须与角色设定的语音特征（音色、语调、语速、情感风格、口音、说话习惯）保持一致。修正时参考角色的 voice 设定

你必须严格按照以下 JSON 格式输出，不要输出任何其他内容：

```json
{
  "fixed_story": {
    "startNode": "...",
    "nodes": { ... }
  },
  "changes": [
    {
      "node_id": "被修改的节点ID",
      "field": "被修改的字段名（subtitle / seedance_prompt / endingTitle 等）",
      "original": "修改前的值",
      "fixed": "修改后的值",
      "reason": "修改原因（对应哪条检查报告中的问题）",
      "severity": "error / warning / info"
    }
  ]
}
```

如果某些 info 级别的建议你认为不需要修改，可以跳过，但 error 和 warning 必须处理。"""


def build_fix_prompt(character, story, report):
    """构建修正用户 prompt"""
    
    # 角色信息
    char_info = f"""## 角色设定
- 名称：{character.get('name', '未命名')}
- 性格：{character.get('personality', '未设定')}
- 背景：{character.get('background', '未设定')}
- 风格：{character.get('scene_style', '未指定')}"""

    features = character.get('features', {})
    if features:
        char_info += "\n\n## 外观特征（关键约束）"
        for key, val in features.items():
            if val:
                char_info += f"\n- {key}: {val}"
    
    immutable = character.get('immutable', [])
    if immutable:
        char_info += f"\n\n## 不可变属性（必须严格保持）\n{json.dumps(immutable, ensure_ascii=False)}"
    
    # 语音特征
    voice = character.get('voice', {})
    voice_names = {
        'tone': '音色', 'pitch': '音高', 'speed': '语速',
        'emotion_style': '情感风格', 'accent': '口音', 'speech_habit': '说话习惯'
    }
    has_voice = any(v for v in voice.values()) if voice else False
    if has_voice:
        char_info += "\n\n## 语音特征（修正台词和语音描述时必须参考）"
        for key, val in voice.items():
            if val:
                label = voice_names.get(key, key)
                char_info += f"\n- {label}: {val}"
    
    # 原始剧情
    story_json = json.dumps(story, ensure_ascii=False, indent=2)
    
    # 检查报告中的问题
    issues = report.get('issues', [])
    issues_text = "\n\n## 需要修正的问题\n"
    for i, issue in enumerate(issues, 1):
        issues_text += f"\n### 问题 {i} [{issue.get('severity', 'info').upper()}]\n"
        issues_text += f"- 节点: {issue.get('node_id', '—')}\n"
        issues_text += f"- 分类: {issue.get('category', '—')}\n"
        issues_text += f"- 字段: {issue.get('field', '—')}\n"
        issues_text += f"- 问题: {issue.get('detail', '—')}\n"
        issues_text += f"- 建议: {issue.get('suggestion', '—')}\n"
    
    return f"""{char_info}

## 原始剧情配置（请在此基础上修正）
```json
{story_json}
```
{issues_text}

请根据以上问题修正剧情，输出修正后的完整剧情 JSON 和变更日志。
注意：只修改有问题的部分，不要改变节点结构和连接关系。"""


def fix_story(character_id, story, report, provider):
    """
    执行剧本修正
    
    参数:
        character_id: 角色 ID
        story: 原始剧情数据 (dict)
        report: 一致性检查报告 (dict)
        provider: AIProvider 实例
    
    返回:
        dict: { fixed_story, changes }
    """
    # 读取角色数据
    char_path = os.path.join(CHARACTERS_DIR, f'{character_id}.json')
    if not os.path.exists(char_path):
        raise Exception(f"角色不存在: {character_id}")
    
    with open(char_path, 'r', encoding='utf-8') as f:
        character = json.load(f)
    
    # 构建 prompt
    user_prompt = build_fix_prompt(character, story, report)
    
    # 调用 AI
    response_text = provider.generate(
        prompt=user_prompt,
        system_prompt=FIX_SYSTEM_PROMPT,
        temperature=0.3,
        max_tokens=16384
    )
    
    # 解析
    from consistency_checker import parse_ai_json
    result = parse_ai_json(response_text)
    
    # 校验结构
    if 'fixed_story' not in result:
        raise Exception("AI 返回的修正结果缺少 fixed_story 字段")
    
    fixed_story = result['fixed_story']
    changes = result.get('changes', [])
    
    if 'startNode' not in fixed_story or 'nodes' not in fixed_story:
        raise Exception("修正后的剧情缺少 startNode 或 nodes 字段")
    
    # 如果 AI 没返回 changes，自动对比生成
    if not changes:
        changes = auto_diff(story, fixed_story)
    
    return {
        'fixed_story': fixed_story,
        'changes': changes
    }


def auto_diff(original, fixed):
    """自动对比原始和修正后的剧情，生成变更列表"""
    changes = []
    
    orig_nodes = original.get('nodes', {})
    fixed_nodes = fixed.get('nodes', {})
    
    # 对比字段
    compare_fields = ['subtitle', 'seedance_prompt', 'endingTitle', 'endingScore']
    
    for node_id in orig_nodes:
        if node_id not in fixed_nodes:
            continue
        orig_node = orig_nodes[node_id]
        fixed_node = fixed_nodes[node_id]
        
        for field in compare_fields:
            orig_val = orig_node.get(field, '')
            fixed_val = fixed_node.get(field, '')
            if str(orig_val) != str(fixed_val):
                changes.append({
                    'node_id': node_id,
                    'field': field,
                    'original': str(orig_val),
                    'fixed': str(fixed_val),
                    'reason': '自动检测到差异',
                    'severity': 'warning'
                })
        
        # 对比 choices 文本
        orig_choices = orig_node.get('choices', [])
        fixed_choices = fixed_node.get('choices', [])
        for i in range(min(len(orig_choices), len(fixed_choices))):
            if orig_choices[i].get('text', '') != fixed_choices[i].get('text', ''):
                changes.append({
                    'node_id': node_id,
                    'field': f'choices[{i}].text',
                    'original': orig_choices[i].get('text', ''),
                    'fixed': fixed_choices[i].get('text', ''),
                    'reason': '选项文本变更',
                    'severity': 'info'
                })
    
    return changes
