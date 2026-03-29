# Seedance 2.0 提示词指南 — CyberDate 专用

## 概述

Seedance 2.0 支持多模态输入：**文本 + 图片(≤9) + 视频(≤3) + 音频(≤3)**，总计 ≤12 个素材。
在提示词中通过 `@素材名` 指定每个素材的用途。

CyberDate 项目中，每个节点的 `seedance_prompt` 将直接作为 Seedance API 的 prompt 发送。

---

## @ 引用系统

| 引用标记（中文） | 引用标记（英文） | 用途 |
|---|---|---|
| `@角色参考图` | `@character_ref` | 角色外观保持一致性 |
| `@场景参考图` | `@scene_ref` | 场景环境风格参考 |
| `@首帧` | `@first_frame` | 作为视频起始画面（首帧固定模式） |

### 引用方式

```
@角色参考图 作为首帧，角色站在酒吧门口……
@场景参考图 参考场景的灯光和环境氛围
@首帧 作为视频起始画面，镜头缓慢推进……
```

---

## 提示词结构模板

### 中文模板

```
[场景描述：环境、灯光、氛围]
@角色参考图 [角色外观+动作+表情描述]
[角色台词："用引号括起来"]
[语音风格：音色、语气、语调、情绪状态]
[镜头运动：推/拉/摇/移/跟]
```

### 英文模板

```
[Scene: environment, lighting, atmosphere]
@character_ref [Character appearance + action + expression]
[Dialogue: "in quotes"]
[Voice: tone, pitch, emotion, speaking style]
[Camera: push/pull/pan/track/follow]
```

---

## CyberDate 示例

### 示例 1：初次相遇（中文）

```
赛博朋克夜总会内部，霓虹灯闪烁，蓝紫色调。第一人称视角推开门。
@角色参考图 浅棕色金发女性，身穿红色亮面束身裙，心形领口，
黑色蕾丝长手套，脖子上戴着红宝石项圈。
她正半侧身坐在吧台，听到开门声缓缓转过身来，
眼神中带着一丝惊喜和害羞。
"指挥官……没想到你会来这里。"
声音：温柔的女中音，带有一丝沙哑的磁性，
语气轻柔害羞，语速缓慢，偶有停顿。
镜头从门口缓慢推向角色面部特写。
```

### 示例 2：初次相遇（英文）

```
Interior cyberpunk nightclub, neon lights flickering, blue-purple tones.
First-person POV pushing through the door.
@character_ref A light brown/golden-haired woman wearing a red glossy
corset dress with a heart-shaped neckline, black lace long gloves,
a choker with a red gemstone pendant around her neck.
She's sitting half-turned at the bar, slowly turning around upon
hearing the door, eyes showing a mix of surprise and shyness.
"Commander... I didn't expect to see you here."
Voice: warm alto with a slight husky quality, soft and shy tone,
slow pace with occasional pauses.
Camera slowly pushes from doorway to character close-up.
```

---

## Seedance API 对接（预备）

### 全能参考模式 (Multi-Reference)

```python
create_result = client.content_generation.tasks.create(
    model="seedance-2.0-pro",
    content=[
        {
            "type": "text",
            "text": seedance_prompt  # 节点的提示词
        },
        {
            "type": "image_url",
            "image_url": {"url": character_ref_url}  # @角色参考图
        },
        {
            "type": "image_url",
            "image_url": {"url": scene_ref_url}  # @场景参考图
        }
    ]
)
```

### 首尾帧模式 (First-Last Frame)

```python
create_result = client.content_generation.tasks.create(
    model="seedance-2.0-pro",
    content=[
        {
            "type": "text",
            "text": seedance_prompt
        },
        {
            "type": "image_url",
            "image_url": {"url": first_frame_url}  # @首帧
        }
    ]
)
```

---

## 最佳实践

1. **角色一致性**：每个节点都应引用 `@角色参考图` 以保持角色外观跨节点一致
2. **语音描述**：每个有台词的节点都应包含完整的语音风格描述
3. **语言选择**：Seedance 2.0 对中文支持优秀，中文提示词通常更精准；英文适合国际化场景
4. **素材上限**：单次生成最多 9 张图 + 3 个视频 + 3 个音频
5. **视频时长**：4-15 秒，建议每个游戏节点对应一段 5-10 秒视频
6. **分辨率**：支持 480p-2K，推荐 1080p 平衡质量与速度

---

## 字段定义

| 字段 | 语言 | 内容 | 用途 |
|---|---|---|---|
| `seedance_prompt` | 中文或英文（可切换） | 完整视频描述 = 画面 + 动作 + 台词 + 语音风格 + @素材引用 | 发送给 Seedance API |
| `subtitle` | 中文 | 旁白 / 内心独白 / 环境描写（不含角色台词） | 游戏中显示 |
| `seedance_refs` | — | 参考素材文件路径 | API 调用时附带 |
