#!/usr/bin/env python3
"""
角色特征提取工具
用法：python3 generate_character.py <角色图片路径> [角色ID]

功能：
1. 读取角色图片
2. 调用 VLM（视觉语言模型）分析角色外貌特征
3. 按模板输出结构化 JSON
4. 保存到 characters/<角色ID>.json

支持的 VLM 后端（按优先级）：
- 豆包视觉模型（Doubao Vision）
- OpenAI GPT-4o
"""

import json
import sys
import os
import base64
import shutil
from pathlib import Path

PROJECT_ROOT = Path(__file__).parent.parent
CHARACTERS_DIR = PROJECT_ROOT / "characters"
ASSETS_DIR = CHARACTERS_DIR / "assets"

ANALYSIS_PROMPT = """你是一个专业的角色视觉特征分析师。请仔细观察图片中的角色，提取以下所有可辨识的外貌特征。

请严格按以下 JSON 格式输出，不要输出其他内容：

{
  "name": "根据角色风格起一个合适的名字（如果能识别出已知角色则用原名）",
  "features": {
    "hair": "发型、发色、长度、编发方式、刘海等细节",
    "face": "脸型、五官特征、妆容",
    "eyes": "眼睛颜色、形状、瞳孔特征",
    "accessories": "所有饰品：项圈/项链、耳环、发饰、手环等，描述材质和样式",
    "outfit_upper": "上身服装：款式、颜色、材质、设计细节",
    "outfit_lower": "下身服装：款式、颜色（如果可见）",
    "tattoo": "纹身或身体标记的位置和图案（没有则填'无'）",
    "body_type": "体型特征",
    "skin_tone": "肤色",
    "other": "其他显著视觉特征"
  },
  "immutable": ["选出3-5个最能识别该角色的关键特征字段名"],
  "scene_style": "赛博朋克/古风/现代/奇幻/科幻 等"
}"""


def load_image_as_base64(image_path):
    with open(image_path, "rb") as f:
        return base64.b64encode(f.read()).decode("utf-8")


def get_image_mime_type(image_path):
    ext = Path(image_path).suffix.lower()
    return {".png": "image/png", ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg", ".webp": "image/webp"}.get(ext, "image/png")


def analyze_with_doubao(image_path):
    from volcenginesdkarkruntime import Ark
    api_key = os.environ.get("ARK_API_KEY")
    if not api_key:
        raise EnvironmentError("未设置 ARK_API_KEY")
    client = Ark(api_key=api_key)
    b64 = load_image_as_base64(image_path)
    mime = get_image_mime_type(image_path)
    resp = client.chat.completions.create(
        model=os.environ.get("ARK_MODEL_ID", "doubao-1.5-vision-pro-32k-250115"),
        messages=[{"role": "user", "content": [
            {"type": "text", "text": ANALYSIS_PROMPT},
            {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}}
        ]}],
        temperature=0.1,
    )
    return parse_vlm_response(resp.choices[0].message.content)


def analyze_with_openai(image_path):
    import openai
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise EnvironmentError("未设置 OPENAI_API_KEY")
    client = openai.OpenAI(api_key=api_key)
    b64 = load_image_as_base64(image_path)
    mime = get_image_mime_type(image_path)
    resp = client.chat.completions.create(
        model="gpt-4o",
        messages=[{"role": "user", "content": [
            {"type": "text", "text": ANALYSIS_PROMPT},
            {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}}
        ]}],
        temperature=0.1,
    )
    return parse_vlm_response(resp.choices[0].message.content)


def parse_vlm_response(text):
    if "```json" in text:
        text = text.split("```json")[1].split("```")[0]
    elif "```" in text:
        text = text.split("```")[1].split("```")[0]
    return json.loads(text.strip())


def generate_character_json(image_path, character_id=None):
    image_path = os.path.abspath(image_path)
    if not os.path.exists(image_path):
        print(f"错误：图片不存在 -> {image_path}")
        sys.exit(1)

    print(f"正在分析角色图片: {image_path}")

    result = None
    for name, func in [("豆包 Vision", analyze_with_doubao), ("OpenAI GPT-4o", analyze_with_openai)]:
        try:
            print(f"  尝试 {name}...")
            result = func(image_path)
            print(f"  OK {name} 分析成功")
            break
        except Exception as e:
            print(f"  [跳过] {name}: {e}")
            continue

    if result is None:
        print("\n错误：所有 VLM 后端均不可用。请设置环境变量：")
        print("  - ARK_API_KEY（豆包）")
        print("  - OPENAI_API_KEY（OpenAI）")
        sys.exit(1)

    if not character_id:
        character_id = result.get("name", "unknown").lower().replace(" ", "_")
        if any("\u4e00" <= c <= "\u9fff" for c in character_id):
            character_id = input(f"角色名「{result.get('name')}」，请输入英文 ID: ").strip() or "character_01"

    # 复制参考图
    ext = Path(image_path).suffix
    asset_filename = f"{character_id}_ref{ext}"
    os.makedirs(ASSETS_DIR, exist_ok=True)
    shutil.copy2(image_path, ASSETS_DIR / asset_filename)

    character_data = {
        "id": character_id,
        "name": result.get("name", ""),
        "reference_images": [f"characters/assets/{asset_filename}"],
        "features": result.get("features", {}),
        "immutable": result.get("immutable", []),
        "scene_style": result.get("scene_style", ""),
        "notes": "",
    }

    output_path = CHARACTERS_DIR / f"{character_id}.json"
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(character_data, f, ensure_ascii=False, indent=2)

    print(f"\n角色配置已生成: {output_path}")
    print(f"  角色名: {character_data['name']}")
    print(f"  风格: {character_data['scene_style']}")
    print(f"  不可变特征: {', '.join(character_data['immutable'])}")
    return str(output_path)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("用法: python3 generate_character.py <角色图片> [角色ID]")
        print("示例: python3 generate_character.py ~/Downloads/luna.png luna")
        sys.exit(1)
    generate_character_json(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
