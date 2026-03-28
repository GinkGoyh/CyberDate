// ==========================================================
// CyberDate — 编辑器逻辑（editor.js）
// 负责：流程树渲染、节点编辑、视频上传、配置保存
// 与 app.js（游戏逻辑）完全分离
// ==========================================================

// ----------------------------------------------------------
// 编辑器全局状态
// ----------------------------------------------------------
let editorStory = null;       // 当前编辑中的剧情数据（深拷贝，不影响游戏运行中的数据）
let selectedNodeId = null;    // 当前正在编辑的节点 ID
let isPanelCollapsed = false; // 面板是否已折叠

// ----------------------------------------------------------
// DOM 元素引用
// ----------------------------------------------------------
const editorPanel      = document.getElementById('editorPanel');
const togglePanelBtn   = document.getElementById('togglePanelBtn');
const flowTree         = document.getElementById('flowTree');
const nodeEditor       = document.getElementById('nodeEditor');
const nodeEditorTitle  = document.getElementById('nodeEditorTitle');
const closeNodeEditor  = document.getElementById('closeNodeEditor');

// 节点编辑字段
const videoStatus      = document.getElementById('videoStatus');
const uploadVideoBtn   = document.getElementById('uploadVideoBtn');
const videoFileInput   = document.getElementById('videoFileInput');
const previewVideo     = document.getElementById('previewVideo');
const subtitleInput    = document.getElementById('subtitleInput');
const autoNextField    = document.getElementById('autoNextField');
const autoNextSelect   = document.getElementById('autoNextSelect');
const choicesField     = document.getElementById('choicesField');
const choicesList      = document.getElementById('choicesList');
const addChoiceBtn     = document.getElementById('addChoiceBtn');
const endingField      = document.getElementById('endingField');
const endingTitleInput = document.getElementById('endingTitleInput');
const endingScoreInput = document.getElementById('endingScoreInput');
const deleteNodeBtn    = document.getElementById('deleteNodeBtn');

// 底部操作
const addNodeBtn       = document.getElementById('addNodeBtn');
const saveStoryBtn     = document.getElementById('saveStoryBtn');
const editorStatus     = document.getElementById('editorStatus');

// 游戏区
const welcomeScreen    = document.getElementById('welcomeScreen');
const gameContainer    = document.getElementById('gameContainer');
const startGameBtn     = document.getElementById('startGameBtn');
const stopGameBtn      = document.getElementById('stopGameBtn');

// 添加节点对话框
const addNodeDialog    = document.getElementById('addNodeDialog');
const newNodeId        = document.getElementById('newNodeId');
const confirmAddNode   = document.getElementById('confirmAddNode');
const cancelAddNode    = document.getElementById('cancelAddNode');

// ----------------------------------------------------------
// 初始化：页面加载后从服务器获取剧情数据并渲染流程树
// ----------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  loadEditorStory();
  bindEditorEvents();
});

// ----------------------------------------------------------
// loadEditorStory — 从 /api/story 加载剧情，渲染流程树
// ----------------------------------------------------------
function loadEditorStory() {
  fetch('/api/story')
    .then((res) => {
      if (!res.ok) throw new Error('加载失败');
      return res.json();
    })
    .then((data) => {
      editorStory = JSON.parse(JSON.stringify(data)); // 深拷贝
      renderFlowTree();
    })
    .catch(() => {
      showStatus('无法连接服务器，请运行 python3 server.py', 'error');
    });
}

// ----------------------------------------------------------
// renderFlowTree — 根据 editorStory 渲染左侧流程树
// ----------------------------------------------------------
function renderFlowTree() {
  flowTree.innerHTML = '';
  if (!editorStory || !editorStory.nodes) return;

  // 按 startNode 开始，BFS 遍历节点顺序
  const nodeOrder = getNodeOrder(editorStory);

  nodeOrder.forEach((nodeId) => {
    const node = editorStory.nodes[nodeId];
    if (!node) return;

    const item = document.createElement('div');
    item.className = 'flow-node-item';
    item.dataset.nodeId = nodeId;
    if (nodeId === selectedNodeId) item.classList.add('selected');

    // 视频状态
    const hasVideo = node.video && node.video !== '';
    const videoIcon = hasVideo ? '🎬' : '📹';
    const videoClass = hasVideo ? 'has-video' : 'no-video';

    // 字幕预览（截断显示）
    const subtitlePreview = (node.subtitle || '').slice(0, 18) + ((node.subtitle || '').length > 18 ? '…' : '');

    // 节点类型标签
    let typeTag = '';
    if (node.isEnding) typeTag = '<span class="node-tag ending-tag">结局</span>';
    else if (node.autoNext) typeTag = '<span class="node-tag auto-tag">自动</span>';
    else if (node.choices) typeTag = '<span class="node-tag choice-tag">分支</span>';

    item.innerHTML = `
      <div class="flow-node-box ${videoClass}">
        <div class="flow-node-top">
          <span class="flow-node-id">${nodeId}</span>
          <span class="flow-node-video-icon">${videoIcon}</span>
          ${typeTag}
        </div>
        <div class="flow-node-subtitle">${subtitlePreview || '（无字幕）'}</div>
      </div>
      ${renderNodeConnector(node, editorStory)}
    `;

    item.querySelector('.flow-node-box').addEventListener('click', () => {
      openNodeEditor(nodeId);
    });

    flowTree.appendChild(item);
  });
}

// ----------------------------------------------------------
// getNodeOrder — 从 startNode 开始 BFS 遍历，返回有序节点 ID 数组
// ----------------------------------------------------------
function getNodeOrder(story) {
  const visited = new Set();
  const order = [];
  const queue = [story.startNode];

  while (queue.length > 0) {
    const id = queue.shift();
    if (!id || visited.has(id) || !story.nodes[id]) continue;
    visited.add(id);
    order.push(id);

    const node = story.nodes[id];
    if (node.autoNext) queue.push(node.autoNext);
    if (node.choices) node.choices.forEach((c) => queue.push(c.next));
  }

  // 将未被遍历到的节点（孤立节点）也加入末尾
  Object.keys(story.nodes).forEach((id) => {
    if (!visited.has(id)) order.push(id);
  });

  return order;
}

// ----------------------------------------------------------
// renderNodeConnector — 渲染节点之间的连线/分支文字
// ----------------------------------------------------------
function renderNodeConnector(node, story) {
  if (node.isEnding) return '';

  if (node.autoNext) {
    return `<div class="flow-connector">
      <div class="connector-line"></div>
      <div class="connector-arrow">▼</div>
    </div>`;
  }

  if (node.choices && node.choices.length > 0) {
    const branches = node.choices.map((c) =>
      `<div class="branch-item">
        <div class="branch-line"></div>
        <div class="branch-label">${c.text}</div>
       </div>`
    ).join('');
    return `<div class="flow-connector branches">${branches}</div>`;
  }

  return '';
}

// ----------------------------------------------------------
// openNodeEditor — 展开指定节点的编辑区域
// ----------------------------------------------------------
function openNodeEditor(nodeId) {
  selectedNodeId = nodeId;
  const node = editorStory.nodes[nodeId];

  // 高亮选中节点
  document.querySelectorAll('.flow-node-item').forEach((el) => {
    el.classList.toggle('selected', el.dataset.nodeId === nodeId);
  });

  nodeEditorTitle.textContent = `编辑：${nodeId}`;
  subtitleInput.value = node.subtitle || '';

  // 视频状态
  const hasVideo = node.video && node.video !== '';
  videoStatus.textContent = hasVideo ? node.video : '未上传';
  videoStatus.className = 'video-status-text ' + (hasVideo ? 'has-video' : 'no-video');

  // 小窗视频预览
  if (hasVideo) {
    previewVideo.src = node.video;
    previewVideo.classList.remove('hidden');
  } else {
    previewVideo.src = '';
    previewVideo.classList.add('hidden');
  }

  // 节点类型
  let currentType = 'autoNext';
  if (node.isEnding) currentType = 'ending';
  else if (node.choices) currentType = 'choices';

  document.querySelectorAll('input[name="nodeType"]').forEach((radio) => {
    radio.checked = radio.value === currentType;
  });

  updateNodeTypeFields(currentType, node);
  nodeEditor.classList.remove('hidden');
}

// ----------------------------------------------------------
// updateNodeTypeFields — 根据节点类型显示/隐藏对应编辑字段
// ----------------------------------------------------------
function updateNodeTypeFields(type, node) {
  autoNextField.classList.toggle('hidden', type !== 'autoNext');
  choicesField.classList.toggle('hidden', type !== 'choices');
  endingField.classList.toggle('hidden', type !== 'ending');

  if (type === 'autoNext') {
    populateNodeSelect(autoNextSelect, node ? node.autoNext : '');
  }

  if (type === 'choices') {
    renderChoicesEditor(node ? (node.choices || []) : []);
  }

  if (type === 'ending') {
    endingTitleInput.value = node ? (node.endingTitle || '') : '';
    endingScoreInput.value = node ? (node.endingScore || '') : '';
  }
}

// ----------------------------------------------------------
// populateNodeSelect — 填充节点下拉列表
// ----------------------------------------------------------
function populateNodeSelect(selectEl, selectedValue) {
  selectEl.innerHTML = '';
  Object.keys(editorStory.nodes).forEach((id) => {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id;
    if (id === selectedValue) opt.selected = true;
    selectEl.appendChild(opt);
  });
}

// ----------------------------------------------------------
// renderChoicesEditor — 渲染选项编辑列表
// ----------------------------------------------------------
function renderChoicesEditor(choices) {
  choicesList.innerHTML = '';
  choices.forEach((choice, index) => {
    const row = createChoiceRow(choice.text, choice.next, index);
    choicesList.appendChild(row);
  });
}

// ----------------------------------------------------------
// createChoiceRow — 创建单个选项的编辑行
// ----------------------------------------------------------
function createChoiceRow(text, next, index) {
  const row = document.createElement('div');
  row.className = 'choice-editor-row';
  row.dataset.index = index;

  const textInput = document.createElement('input');
  textInput.type = 'text';
  textInput.className = 'editor-input choice-text-input';
  textInput.placeholder = '选项文字';
  textInput.value = text || '';

  const nextSelect = document.createElement('select');
  nextSelect.className = 'editor-select choice-next-select';
  Object.keys(editorStory.nodes).forEach((id) => {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id;
    if (id === next) opt.selected = true;
    nextSelect.appendChild(opt);
  });

  const removeBtn = document.createElement('button');
  removeBtn.className = 'icon-btn danger-icon-btn';
  removeBtn.textContent = '✕';
  removeBtn.title = '删除此选项';
  removeBtn.addEventListener('click', () => row.remove());

  row.appendChild(textInput);
  row.appendChild(nextSelect);
  row.appendChild(removeBtn);
  return row;
}

// ----------------------------------------------------------
// collectNodeEditorData — 从编辑表单收集当前节点数据
// ----------------------------------------------------------
function collectNodeEditorData() {
  const node = editorStory.nodes[selectedNodeId];
  node.subtitle = subtitleInput.value.trim();

  const type = document.querySelector('input[name="nodeType"]:checked')?.value || 'autoNext';

  // 清除旧字段
  delete node.autoNext;
  delete node.choices;
  delete node.isEnding;
  delete node.endingTitle;
  delete node.endingScore;

  if (type === 'autoNext') {
    node.autoNext = autoNextSelect.value;
  } else if (type === 'choices') {
    const rows = choicesList.querySelectorAll('.choice-editor-row');
    node.choices = Array.from(rows).map((row) => ({
      text: row.querySelector('.choice-text-input').value.trim(),
      next: row.querySelector('.choice-next-select').value
    })).filter((c) => c.text !== '');
  } else if (type === 'ending') {
    node.isEnding = true;
    node.endingTitle = endingTitleInput.value.trim() || 'ENDING';
    const score = endingScoreInput.value.trim();
    if (score) node.endingScore = score;
  }
}

// ----------------------------------------------------------
// bindEditorEvents — 绑定所有编辑器事件
// ----------------------------------------------------------
function bindEditorEvents() {

  // 折叠/展开面板
  togglePanelBtn.addEventListener('click', () => {
    isPanelCollapsed = !isPanelCollapsed;
    editorPanel.classList.toggle('collapsed', isPanelCollapsed);
    togglePanelBtn.textContent = isPanelCollapsed ? '›' : '‹';
    // 按钮跟随面板宽度移动
    togglePanelBtn.style.left = isPanelCollapsed ? '0px' : 'var(--panel-width)';
  });

  // 关闭节点编辑区
  closeNodeEditor.addEventListener('click', () => {
    nodeEditor.classList.add('hidden');
    selectedNodeId = null;
    document.querySelectorAll('.flow-node-item').forEach((el) => el.classList.remove('selected'));
  });

  // 节点类型切换
  document.querySelectorAll('input[name="nodeType"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!selectedNodeId) return;
      const node = editorStory.nodes[selectedNodeId];
      updateNodeTypeFields(radio.value, node);
    });
  });

  // 上传视频按钮 → 触发文件选择
  uploadVideoBtn.addEventListener('click', () => videoFileInput.click());

  // 文件选择后上传
  videoFileInput.addEventListener('change', () => {
    const file = videoFileInput.files[0];
    if (!file || !selectedNodeId) return;

    const node = editorStory.nodes[selectedNodeId];
    // 文件名：使用节点 ID 作为文件名（保持和 story.json 中的路径一致）
    const saveName = `${selectedNodeId}.mp4`;

    const formData = new FormData();
    formData.append('video', file, saveName);
    formData.append('filename', saveName);

    showStatus('正在上传视频...', 'info');
    uploadVideoBtn.disabled = true;

    fetch('/api/upload-video', { method: 'POST', body: formData })
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          node.video = data.path;
          videoStatus.textContent = data.path;
          videoStatus.className = 'video-status-text has-video';
          previewVideo.src = data.path + '?t=' + Date.now(); // 防缓存
          previewVideo.classList.remove('hidden');
          renderFlowTree();
          showStatus(`视频已上传：${data.filename}`, 'success');
        } else {
          showStatus('上传失败：' + data.error, 'error');
        }
      })
      .catch(() => showStatus('上传失败，请检查服务器', 'error'))
      .finally(() => {
        uploadVideoBtn.disabled = false;
        videoFileInput.value = '';
      });
  });

  // 添加选项按钮
  addChoiceBtn.addEventListener('click', () => {
    const firstNodeId = Object.keys(editorStory.nodes)[0] || '';
    const row = createChoiceRow('', firstNodeId, choicesList.children.length);
    choicesList.appendChild(row);
  });

  // 删除节点
  deleteNodeBtn.addEventListener('click', () => {
    if (!selectedNodeId) return;
    if (selectedNodeId === editorStory.startNode) {
      showStatus('不能删除起始节点', 'error');
      return;
    }
    const idToDelete = selectedNodeId;

    // 从所有节点的引用中清除被删节点
    Object.values(editorStory.nodes).forEach((node) => {
      if (node.autoNext === idToDelete) delete node.autoNext;
      if (node.choices) {
        node.choices = node.choices.filter((c) => c.next !== idToDelete);
      }
    });

    delete editorStory.nodes[idToDelete];
    selectedNodeId = null;
    nodeEditor.classList.add('hidden');
    renderFlowTree();
    showStatus(`节点 ${idToDelete} 已删除`, 'success');
  });

  // 打开添加节点对话框
  addNodeBtn.addEventListener('click', () => {
    newNodeId.value = '';
    addNodeDialog.classList.remove('hidden');
    newNodeId.focus();
  });

  // 确认添加节点
  confirmAddNode.addEventListener('click', () => {
    const id = newNodeId.value.trim().replace(/\s+/g, '_');
    if (!id) { showStatus('节点 ID 不能为空', 'error'); return; }
    if (editorStory.nodes[id]) { showStatus('节点 ID 已存在', 'error'); return; }

    const type = document.querySelector('input[name="newNodeType"]:checked')?.value || 'autoNext';
    const newNode = { video: '', subtitle: '' };
    const firstId = Object.keys(editorStory.nodes)[0] || '';

    if (type === 'autoNext') newNode.autoNext = firstId;
    else if (type === 'choices') newNode.choices = [{ text: '选项A', next: firstId }];
    else if (type === 'ending') { newNode.isEnding = true; newNode.endingTitle = 'ENDING'; }

    editorStory.nodes[id] = newNode;
    addNodeDialog.classList.add('hidden');
    renderFlowTree();
    openNodeEditor(id);
    showStatus(`节点 ${id} 已添加`, 'success');
  });

  // 取消添加
  cancelAddNode.addEventListener('click', () => addNodeDialog.classList.add('hidden'));

  // 点击遮罩关闭对话框
  addNodeDialog.addEventListener('click', (e) => {
    if (e.target === addNodeDialog) addNodeDialog.classList.add('hidden');
  });

  // 保存配置：先收集当前编辑节点数据，再发送到服务器
  saveStoryBtn.addEventListener('click', () => {
    if (selectedNodeId) collectNodeEditorData();

    saveStoryBtn.disabled = true;
    showStatus('正在保存...', 'info');

    fetch('/api/save-story', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editorStory)
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          showStatus('配置已保存到 story.json ✓', 'success');
          renderFlowTree();
        } else {
          showStatus('保存失败：' + data.error, 'error');
        }
      })
      .catch(() => showStatus('保存失败，请检查服务器', 'error'))
      .finally(() => { saveStoryBtn.disabled = false; });
  });

  // 开始游戏
  startGameBtn.addEventListener('click', () => {
    // 如果有未保存的当前节点编辑，先收集
    if (selectedNodeId) collectNodeEditorData();

    welcomeScreen.classList.add('hidden');
    gameContainer.classList.remove('hidden');
    startGameBtn.classList.add('hidden');
    stopGameBtn.classList.remove('hidden');

    // 用编辑器中最新的 editorStory 启动游戏
    startGame(editorStory);
  });

  // 停止游戏
  stopGameBtn.addEventListener('click', () => {
    stopGame();
    gameContainer.classList.add('hidden');
    welcomeScreen.classList.remove('hidden');
    startGameBtn.classList.remove('hidden');
    stopGameBtn.classList.add('hidden');
  });
}

// ----------------------------------------------------------
// showStatus — 在底部显示状态提示，3 秒后自动消失
// ----------------------------------------------------------
function showStatus(msg, type) {
  editorStatus.textContent = msg;
  editorStatus.className = `editor-status ${type}`;
  editorStatus.classList.remove('hidden');
  clearTimeout(editorStatus._timer);
  editorStatus._timer = setTimeout(() => {
    editorStatus.classList.add('hidden');
  }, 3000);
}

// ==========================================================
// 视频比例控制
// ==========================================================

const customRatioRow    = document.getElementById('customRatioRow');
const customRatioW      = document.getElementById('customRatioW');
const customRatioH      = document.getElementById('customRatioH');
const applyCustomRatio  = document.getElementById('applyCustomRatio');
const aspectRatioBar    = document.querySelector('.aspect-ratio-bar');
const aspectRatioToggle = document.getElementById('aspectRatioToggle');
const aspectRatioPanel  = document.getElementById('aspectRatioPanel');
const aspectCurrentLabel= document.getElementById('aspectRatioCurrent');

// 比例选项的显示名称
const RATIO_LABELS = {
  cover: '填充', contain: '适应',
  '4/3': '4:3', '16/9': '16:9', '21/9': '21:9'
};

// ----------------------------------------------------------
// applyAspectRatio — 将比例模式应用到 gameVideo 元素
// ratio: 'cover' | 'contain' | '4/3' | '16/9' | '21/9' | 'W/H'（自定义）
// ----------------------------------------------------------
function applyAspectRatio(ratio) {
  const video = document.getElementById('gameVideo');
  if (!video) return;

  // 重置所有比例相关的 class 和内联样式
  video.classList.remove('ratio-cover', 'ratio-fixed');
  video.style.aspectRatio = '';

  if (ratio === 'cover') {
    video.classList.add('ratio-cover');
  } else if (ratio === 'contain') {
    // contain：完整显示，object-fit:contain，无额外 class
  } else {
    // 固定宽高比（4/3、16/9、21/9 或自定义）
    video.classList.add('ratio-fixed');
    video.style.aspectRatio = ratio;
  }

  // 更新标题栏里的当前比例标签
  aspectCurrentLabel.textContent = RATIO_LABELS[ratio] || ratio.replace('/', ':');
}

// ----------------------------------------------------------
// 折叠/展开比例面板
// ----------------------------------------------------------
aspectRatioToggle.addEventListener('click', () => {
  const isOpen = !aspectRatioPanel.classList.contains('hidden');
  aspectRatioPanel.classList.toggle('hidden', isOpen);
  aspectRatioBar.classList.toggle('open', !isOpen);
});

// ----------------------------------------------------------
// 绑定比例按钮事件
// ----------------------------------------------------------
document.querySelectorAll('.aspect-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const ratio = btn.dataset.ratio;

    // 高亮当前按钮
    document.querySelectorAll('.aspect-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');

    if (ratio === 'custom') {
      // 显示自定义输入行，等待用户点应用
      customRatioRow.classList.remove('hidden');
    } else {
      customRatioRow.classList.add('hidden');
      applyAspectRatio(ratio);
    }
  });
});

// ----------------------------------------------------------
// 应用自定义比例
// ----------------------------------------------------------
applyCustomRatio.addEventListener('click', () => {
  const w = parseInt(customRatioW.value, 10);
  const h = parseInt(customRatioH.value, 10);
  if (!w || !h || w <= 0 || h <= 0) {
    showStatus('请输入有效的宽高比数值', 'error');
    return;
  }
  applyAspectRatio(`${w}/${h}`);
  showStatus(`比例已设为 ${w}:${h}`, 'success');
});

// ----------------------------------------------------------
// 初始化：默认 contain（适应）
// ----------------------------------------------------------
applyAspectRatio('contain');
