// ==========================================================
// CyberDate — 角色库（characters.js）
// ==========================================================

const API_BASE = '';
let allCharacters = [];
let selectedCharId = null;
let uploadedImageFiles = [];

// DOM
const charList = document.getElementById('charList');
const charEmpty = document.getElementById('charEmpty');
const charForm = document.getElementById('charForm');
const charDetail = document.getElementById('charDetail');
const charStatus = document.getElementById('charStatus');

// ----------------------------------------------------------
// 初始化
// ----------------------------------------------------------
window.addEventListener('DOMContentLoaded', async () => {
  loadCharacters();
  initFormEvents();

  // 检测本地 Gemini 配置
  try {
    const resp = await fetch('/api/gemini-config');
    const config = await resp.json();
    if (config.configured) {
      document.getElementById('geminiKeyInput').value = 'local';
      document.getElementById('geminiKeyInput').placeholder = `已检测到本地配置 (${config.key_preview})`;
      document.getElementById('geminiKeyInput').disabled = true;
      document.getElementById('toggleKeyVisibility').classList.add('hidden');
      document.querySelector('.field-hint').textContent = '已自动检测到 ~/.gemini/.env 中的配置';
    } else {
      // 从 localStorage 恢复
      const savedKey = localStorage.getItem('gemini_api_key');
      if (savedKey) document.getElementById('geminiKeyInput').value = savedKey;
    }
  } catch (e) {
    const savedKey = localStorage.getItem('gemini_api_key');
    if (savedKey) document.getElementById('geminiKeyInput').value = savedKey;
  }
});

// ----------------------------------------------------------
// 加载角色列表
// ----------------------------------------------------------
async function loadCharacters() {
  try {
    const resp = await fetch(`${API_BASE}/api/characters`);
    const data = await resp.json();
    allCharacters = data.characters || [];
    renderCharList();
  } catch (e) {
    showStatus('加载角色列表失败: ' + e.message, 'error');
  }
}

function renderCharList() {
  if (allCharacters.length === 0) {
    charList.innerHTML = '<div class="char-empty">暂无角色，点击新建</div>';
    return;
  }

  charList.innerHTML = allCharacters.map(c => `
    <div class="char-list-item ${c.id === selectedCharId ? 'active' : ''}"
         data-id="${c.id}" onclick="selectCharacter('${c.id}')">
      ${c.reference_images && c.reference_images.length
        ? `<img class="char-list-thumb" src="/${c.reference_images[0]}" />`
        : `<div class="char-list-thumb-empty">👤</div>`}
      <div class="char-list-info">
        <div class="char-list-name">${c.name || c.id}</div>
        <div class="char-list-id">${c.id}</div>
      </div>
    </div>
  `).join('');
}

// ----------------------------------------------------------
// 选择角色 → 显示详情
// ----------------------------------------------------------
function selectCharacter(charId) {
  selectedCharId = charId;
  renderCharList();

  const char = allCharacters.find(c => c.id === charId);
  if (!char) return;

  charEmpty.classList.add('hidden');
  charForm.classList.add('hidden');
  charDetail.classList.remove('hidden');

  document.getElementById('detailName').textContent = `// ${char.name || char.id}`;
  document.getElementById('detailStyle').textContent = char.scene_style || '未分析';
  document.getElementById('detailPersonality').textContent = char.personality || '-';
  document.getElementById('detailBackground').textContent = char.background || '-';

  // 参考图（多图）
  const imgWrap = document.getElementById('detailImage').parentElement;
  if (char.reference_images && char.reference_images.length) {
    imgWrap.innerHTML = '<div class="char-detail-images">' +
      char.reference_images.map(p => '<img src="/' + p + '" />').join('') +
      '</div>';
    imgWrap.classList.remove('hidden');
  } else {
    imgWrap.innerHTML = '';
    imgWrap.classList.add('hidden');
  }

  // 不可变特征标签
  const immutableDiv = document.getElementById('detailImmutable');
  if (char.immutable && char.immutable.length) {
    immutableDiv.innerHTML = char.immutable.map(t =>
      `<span class="info-tag">${t}</span>`
    ).join('');
  } else {
    immutableDiv.innerHTML = '<span style="color:var(--text-dim);font-size:0.85rem">未分析</span>';
  }

  // 特征表格
  const tbody = document.querySelector('#detailFeatures tbody');
  const features = char.features || {};
  const featureNames = {
    hair: '发型', face: '面部', eyes: '眼睛', accessories: '饰品',
    outfit_upper: '上装', outfit_lower: '下装', tattoo: '纹身',
    body_type: '体型', skin_tone: '肤色', other: '其他'
  };

  if (Object.keys(features).length && Object.values(features).some(v => v)) {
    tbody.innerHTML = Object.entries(features)
      .filter(([k, v]) => v)
      .map(([k, v]) => `<tr><td>${featureNames[k] || k}</td><td>${v}</td></tr>`)
      .join('');
  } else {
    tbody.innerHTML = '<tr><td colspan="2" style="color:var(--text-dim)">点击「AI 分析特征」自动填充</td></tr>';
  }

  // 语音特征
  const voiceTbody = document.querySelector('#detailVoice tbody');
  const voice = char.voice || {};
  const voiceNames = {
    tone: '音色', pitch: '音高', speed: '语速',
    emotion_style: '情感风格', accent: '口音', speech_habit: '说话习惯'
  };
  if (Object.keys(voice).length && Object.values(voice).some(v => v)) {
    voiceTbody.innerHTML = Object.entries(voice)
      .filter(([k, v]) => v)
      .map(([k, v]) => `<tr><td>${voiceNames[k] || k}</td><td>${v}</td></tr>`)
      .join('');
  } else {
    voiceTbody.innerHTML = '<tr><td colspan="2" style="color:var(--text-dim)">未设置语音特征</td></tr>';
  }
}

// ----------------------------------------------------------
// 新建角色表单
// ----------------------------------------------------------
function showNewCharForm() {
  selectedCharId = null;
  renderCharList();
  charEmpty.classList.add('hidden');
  charDetail.classList.add('hidden');
  charForm.classList.remove('hidden');
  document.getElementById('charFormTitle').textContent = '// 新建角色';

  // 清空表单
  document.getElementById('charIdInput').value = '';
  document.getElementById('charIdInput').disabled = false;
  document.getElementById('charNameInput').value = '';
  document.getElementById('charPersonality').value = '';
  document.getElementById('charBackground').value = '';
  // 清空语音字段
  document.getElementById('voiceTone').value = '';
  document.getElementById('voicePitch').value = '';
  document.getElementById('voiceSpeed').value = '';
  document.getElementById('voiceEmotion').value = '';
  document.getElementById('voiceAccent').value = '';
  document.getElementById('voiceHabit').value = '';
  document.getElementById('charImagePreviewList').classList.add('hidden');
  document.getElementById('charImagePreviewList').innerHTML = '';
  document.getElementById('dropPlaceholder').classList.remove('hidden');
  uploadedImageFiles = [];
}

function showEditCharForm(char) {
  charEmpty.classList.add('hidden');
  charDetail.classList.add('hidden');
  charForm.classList.remove('hidden');
  document.getElementById('charFormTitle').textContent = `// 编辑 ${char.name || char.id}`;

  document.getElementById('charIdInput').value = char.id;
  document.getElementById('charIdInput').disabled = true;
  document.getElementById('charNameInput').value = char.name || '';
  document.getElementById('charPersonality').value = char.personality || '';
  document.getElementById('charBackground').value = char.background || '';
  // 填充语音字段
  const editVoice = char.voice || {};
  document.getElementById('voiceTone').value = editVoice.tone || '';
  document.getElementById('voicePitch').value = editVoice.pitch || '';
  document.getElementById('voiceSpeed').value = editVoice.speed || '';
  document.getElementById('voiceEmotion').value = editVoice.emotion_style || '';
  document.getElementById('voiceAccent').value = editVoice.accent || '';
  document.getElementById('voiceHabit').value = editVoice.speech_habit || '';

  if (char.reference_images && char.reference_images.length) {
    const list = document.getElementById('charImagePreviewList');
    list.innerHTML = char.reference_images.map(p =>
      '<div class="char-preview-item"><img src="/' + p + '" /></div>'
    ).join('');
    list.classList.remove('hidden');
    document.getElementById('dropPlaceholder').classList.add('hidden');
  }

  uploadedImageFiles = [];
}

// ----------------------------------------------------------
// 表单事件绑定
// ----------------------------------------------------------
function initFormEvents() {
  // 新建按钮
  document.getElementById('newCharBtn').addEventListener('click', showNewCharForm);

  // 取消按钮
  document.getElementById('cancelCharBtn').addEventListener('click', () => {
    charForm.classList.add('hidden');
    if (selectedCharId) {
      selectCharacter(selectedCharId);
    } else {
      charEmpty.classList.remove('hidden');
    }
  });

  // 图片拖放 + 点击上传
  const dropZone = document.getElementById('charImageDrop');
  const fileInput = document.getElementById('charImageInput');

  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    if (e.dataTransfer.files.length) handleImageFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) handleImageFiles(e.target.files);
  });

  // 保存
  document.getElementById('saveCharBtn').addEventListener('click', saveCharacter);

  // AI 分析
  document.getElementById('analyzeCharBtn').addEventListener('click', analyzeCharacter);

  // 详情页按钮
  document.getElementById('editCharBtn').addEventListener('click', () => {
    const char = allCharacters.find(c => c.id === selectedCharId);
    if (char) showEditCharForm(char);
  });

  document.getElementById('deleteCharBtn').addEventListener('click', deleteCharacter);

  // 详情页的 AI 分析按钮
  document.getElementById('analyzeFromDetail').addEventListener('click', () => {
    if (selectedCharId) analyzeCharacter(selectedCharId);
  });

  document.getElementById('selectCharBtn').addEventListener('click', () => {
    if (selectedCharId) {
      // 将已选角色信息写入 localStorage，供编辑器读取
      const char = allCharacters.find(c => c.id === selectedCharId);
      if (char) {
        localStorage.setItem('cyberdate_selected_character', JSON.stringify({
          id: char.id,
          name: char.name || char.id,
          scene_style: char.scene_style || '',
          reference_images: char.reference_images || [],
          timestamp: Date.now()
        }));
      }
      // 跳转回编辑器，带上角色 ID
      window.location.href = `/?character=${selectedCharId}`;
    }
  });

  // API Key 显示/隐藏
  document.getElementById('toggleKeyVisibility').addEventListener('click', () => {
    const input = document.getElementById('geminiKeyInput');
    const btn = document.getElementById('toggleKeyVisibility');
    if (input.type === 'password') {
      input.type = 'text';
      btn.textContent = '隐藏';
    } else {
      input.type = 'password';
      btn.textContent = '显示';
    }
  });
}

// ----------------------------------------------------------
// 图片处理
// ----------------------------------------------------------
function handleImageFiles(fileList) {
  const files = Array.from(fileList).filter(f => f.type.startsWith('image/'));
  if (files.length === 0) {
    showStatus('请选择图片文件', 'error');
    return;
  }
  uploadedImageFiles = [...uploadedImageFiles, ...files];
  renderImagePreviews();
}

function renderImagePreviews() {
  const list = document.getElementById('charImagePreviewList');
  if (uploadedImageFiles.length === 0) {
    list.classList.add('hidden');
    document.getElementById('dropPlaceholder').classList.remove('hidden');
    return;
  }
  list.classList.remove('hidden');
  document.getElementById('dropPlaceholder').classList.add('hidden');
  list.innerHTML = '';

  uploadedImageFiles.forEach((file, idx) => {
    const item = document.createElement('div');
    item.className = 'char-preview-item';

    const img = document.createElement('img');
    const reader = new FileReader();
    reader.onload = (e) => { img.src = e.target.result; };
    reader.readAsDataURL(file);

    const removeBtn = document.createElement('button');
    removeBtn.className = 'remove-img-btn';
    removeBtn.textContent = '✕';
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      uploadedImageFiles.splice(idx, 1);
      renderImagePreviews();
    });

    item.appendChild(img);
    item.appendChild(removeBtn);
    list.appendChild(item);
  });
}

// ----------------------------------------------------------
// 保存角色
// ----------------------------------------------------------
async function saveCharacter() {
  const charId = document.getElementById('charIdInput').value.trim();
  const charName = document.getElementById('charNameInput').value.trim();
  const personality = document.getElementById('charPersonality').value.trim();
  const background = document.getElementById('charBackground').value.trim();

  if (!charId) { showStatus('请输入角色 ID', 'error'); return; }
  if (!/^[a-zA-Z0-9_]+$/.test(charId)) { showStatus('角色 ID 只能包含英文、数字和下划线', 'error'); return; }

  const formData = new FormData();
  formData.append('id', charId);
  formData.append('name', charName);
  formData.append('personality', personality);
  formData.append('background', background);

  // 语音特征
  formData.append('voice_tone', document.getElementById('voiceTone').value.trim());
  formData.append('voice_pitch', document.getElementById('voicePitch').value.trim());
  formData.append('voice_speed', document.getElementById('voiceSpeed').value.trim());
  formData.append('voice_emotion', document.getElementById('voiceEmotion').value.trim());
  formData.append('voice_accent', document.getElementById('voiceAccent').value.trim());
  formData.append('voice_habit', document.getElementById('voiceHabit').value.trim());

  uploadedImageFiles.forEach((file, idx) => {
    formData.append('images', file);
  });

  try {
    showStatus('保存中...', 'info');
    const resp = await fetch(`${API_BASE}/api/character/create`, {
      method: 'POST',
      body: formData
    });
    const data = await resp.json();

    if (data.success) {
      // 保存 Gemini Key 到 localStorage
      const key = document.getElementById('geminiKeyInput').value.trim();
      if (key) localStorage.setItem('gemini_api_key', key);

      showStatus('角色已保存', 'success');
      await loadCharacters();
      selectedCharId = charId;
      selectCharacter(charId);
    } else {
      showStatus('保存失败: ' + data.error, 'error');
    }
  } catch (e) {
    showStatus('保存失败: ' + e.message, 'error');
  }
}

// ----------------------------------------------------------
// AI 分析角色特征（Gemini）
// ----------------------------------------------------------
async function analyzeCharacter(overrideCharId) {
  const charId = overrideCharId || document.getElementById('charIdInput').value.trim();
  let apiKey = document.getElementById('geminiKeyInput').value.trim();

  // 如果输入框禁用（本地配置模式），直接用 LOCAL_ENV
  if (document.getElementById('geminiKeyInput').disabled) {
    apiKey = 'LOCAL_ENV';
  }

  if (!charId) { showStatus('请先填写角色 ID 并保存', 'error'); return; }
  if (!apiKey && apiKey !== 'local') { showStatus('请输入 Gemini API Key', 'error'); return; }

  if (apiKey === 'local') apiKey = 'LOCAL_ENV';

  // 确保角色已存在
  const existing = allCharacters.find(c => c.id === charId);
  if (!existing) {
    showStatus('请先保存角色，再进行 AI 分析', 'error');
    return;
  }

  // 找到触发按钮（可能是表单里的或详情页的）
  const btn = overrideCharId
    ? document.getElementById('analyzeFromDetail')
    : document.getElementById('analyzeCharBtn');
  const originalText = btn.textContent;
  btn.textContent = '⏳ 分析中...';
  btn.disabled = true;

  try {
    // 保存 key
    localStorage.setItem('gemini_api_key', apiKey);

    const resp = await fetch(`${API_BASE}/api/character/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: charId, api_key: apiKey })
    });

    const data = await resp.json();

    if (data.success) {
      showStatus('AI 分析完成！角色特征已更新', 'success');
      await loadCharacters();
      selectedCharId = charId;
      selectCharacter(charId);
    } else {
      showStatus('分析失败: ' + data.error, 'error');
    }
  } catch (e) {
    showStatus('分析失败: ' + e.message, 'error');
  } finally {
    btn.textContent = originalText;
    btn.disabled = false;
  }
}

// ----------------------------------------------------------
// 删除角色
// ----------------------------------------------------------
async function deleteCharacter() {
  if (!selectedCharId) return;
  if (!confirm(`确定删除角色「${selectedCharId}」？此操作不可撤回。`)) return;

  try {
    // 通过 save 接口覆盖为空（简单方案，或者后续加 DELETE API）
    // 这里直接请求删除文件
    const resp = await fetch(`${API_BASE}/api/character/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: selectedCharId })
    });

    showStatus('角色已删除', 'success');
    selectedCharId = null;
    await loadCharacters();
    charDetail.classList.add('hidden');
    charEmpty.classList.remove('hidden');
  } catch (e) {
    showStatus('删除失败: ' + e.message, 'error');
  }
}

// ----------------------------------------------------------
// 状态提示
// ----------------------------------------------------------
function showStatus(msg, type = 'info') {
  charStatus.textContent = msg;
  charStatus.className = 'editor-status';
  if (type === 'error') charStatus.style.color = '#ff4444';
  else if (type === 'success') charStatus.style.color = 'var(--neon-cyan)';
  else charStatus.style.color = 'var(--text-dim)';
  charStatus.classList.remove('hidden');
  setTimeout(() => charStatus.classList.add('hidden'), 3000);
}
