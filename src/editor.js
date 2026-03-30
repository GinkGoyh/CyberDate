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


// 从 localStorage 获取当前选中角色的 ID
function getSelectedCharacterId() {
  const raw = localStorage.getItem('cyberdate_selected_character');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed.id || parsed;
  } catch (e) {
    return raw; // 如果不是 JSON，当作纯 ID 字符串
  }
}

// ----------------------------------------------------------
// DOM 元素引用
// ----------------------------------------------------------
const editorPanel      = document.getElementById('editorPanel');
const togglePanelBtn   = document.getElementById('togglePanelBtn');
const flowTree         = document.getElementById('flowTree');
const nodeEditor       = document.getElementById('nodeEditorModal');
const nodeEditorTitle  = document.getElementById('nodeEditorTitle');
const closeNodeEditor  = document.getElementById('closeNodeEditor');
const nodeEditorMini   = document.getElementById('nodeEditorMini');
const nodeEditorMiniTitle = document.getElementById('nodeEditorMiniTitle');

// 节点编辑字段
const videoPathInput   = document.getElementById('videoPathInput');
const uploadVideoBtn   = document.getElementById('uploadVideoBtn');
const removeVideoBtn   = document.getElementById('removeVideoBtn');
const videoFileInput   = document.getElementById('videoFileInput');
const previewVideo     = document.getElementById('previewVideo');
const videoPlaceholderTip = document.getElementById('videoPlaceholderTip');
const subtitleInput    = document.getElementById('subtitleInput');
const seedanceInput    = document.getElementById('seedanceInput');
const seedanceTransBtn = document.getElementById('seedanceTranslateBtn');
const seedanceTransDiv = document.getElementById('seedanceTranslation');
const autoNextField    = document.getElementById('autoNextField');
const autoNextSelect   = document.getElementById('autoNextSelect');
const choicesField     = document.getElementById('choicesField');
const endingField      = document.getElementById('endingField');
const endingTitleInput = document.getElementById('endingTitleInput');
const endingScoreInput = document.getElementById('endingScoreInput');
const deleteNodeBtn    = document.getElementById('deleteNodeBtn');

// 分支模式相关
const branchModeToggle = document.getElementById('branchModeToggle');
const branchModeLabel  = document.getElementById('branchModeLabel');
const fakeBranchPanel  = document.getElementById('fakeBranchPanel');
const realBranchPanel  = document.getElementById('realBranchPanel');
const fakeChoiceA      = document.getElementById('fakeChoiceA');
const fakeChoiceB      = document.getElementById('fakeChoiceB');
const fakeNextSelect   = document.getElementById('fakeNextSelect');
const realChoiceAText  = document.getElementById('realChoiceAText');
const realChoiceANext  = document.getElementById('realChoiceANext');
const realChoiceBText  = document.getElementById('realChoiceBText');
const realChoiceBNext  = document.getElementById('realChoiceBNext');
let currentBranchMode  = 'fake'; // 当前分支模式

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
const STORAGE_KEY = 'cyberdate_story';

function loadEditorStory() {
  // 优先从 localStorage 读取
  const cached = localStorage.getItem(STORAGE_KEY);
  if (cached) {
    try {
      editorStory = JSON.parse(cached);
      renderFlowTree();
      showStatus('已从本地缓存加载配置', 'info');
      return;
    } catch (e) {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  // 否则从服务器加载
  fetch('/api/story')
    .then((res) => {
      if (!res.ok) throw new Error('加载失败');
      return res.json();
    })
    .then((data) => {
      editorStory = JSON.parse(JSON.stringify(data));
      renderFlowTree();
    })
    .catch(() => {
      showStatus('无法连接服务器，请运行 python3 server.py', 'error');
    });
}

// ----------------------------------------------------------
// renderFlowTree — 根据 editorStory 渲染左侧流程树（递归树形布局）
// ----------------------------------------------------------
function renderFlowTree() {
  flowTree.innerHTML = '';
  if (!editorStory || !editorStory.nodes) return;

  const visited = new Set();
  const container = document.createElement('div');
  container.className = 'flow-tree-root';

  function renderSubtree(nodeId) {
    if (!nodeId || visited.has(nodeId) || !editorStory.nodes[nodeId]) return null;
    visited.add(nodeId);

    const node = editorStory.nodes[nodeId];

    // 创建节点卡片
    const item = document.createElement('div');
    item.className = 'flow-node-item';
    item.dataset.nodeId = nodeId;
    if (nodeId === selectedNodeId) item.classList.add('selected');

    const hasVideo = node.video && node.video !== '';
    const videoIcon = hasVideo ? '🎬' : '📹';
    const videoClass = hasVideo ? 'has-video' : 'no-video';
    const subtitlePreview = (node.subtitle || '').slice(0, 40) + ((node.subtitle || '').length > 40 ? '…' : '');
    const hasSeedance = node.seedance_prompt && node.seedance_prompt.trim().length > 0;
    const seedanceIcon = hasSeedance ? '<span class="flow-node-seedance-icon" title="已有 Seedance 提示词">✏️</span>' : '';

    let typeTag = '';
    if (node.isEnding) typeTag = '<span class="node-tag ending-tag">结局</span>';
    else if (node.autoNext) typeTag = '<span class="node-tag auto-tag">自动</span>';
    else if (node.choices) {
      const bMode = node.branchMode || 'fake';
      const bLabel = bMode === 'real' ? '真分支' : '假分支';
      const bClass = bMode === 'real' ? 'real-branch-tag' : 'choice-tag';
      typeTag = `<span class="node-tag ${bClass}">${bLabel}</span>`;
    }

    item.innerHTML = `
      <div class="flow-node-box ${videoClass}">
        <div class="flow-node-top">
          <span class="flow-node-id">${nodeId}</span>
          <span class="flow-node-video-icon">${videoIcon}</span>
          ${seedanceIcon}
          ${typeTag}
        </div>
        <div class="flow-node-subtitle">${subtitlePreview || '（无字幕）'}</div>
      </div>
    `;
    item.querySelector('.flow-node-box').addEventListener('click', () => openNodeEditor(nodeId));

    // 结局节点 — 无后续
    if (node.isEnding) return item;

    // autoNext — 线性连接
    if (node.autoNext) {
      const connector = document.createElement('div');
      connector.className = 'flow-connector';
      connector.innerHTML = '<div class="connector-line"></div><div class="connector-arrow">▼</div>';
      item.appendChild(connector);

      const child = renderSubtree(node.autoNext);
      if (child) item.appendChild(child);
      return item;
    }

    // 分支节点
    if (node.choices && node.choices.length > 0) {
      const isRealBranch = (node.branchMode === 'real');

      if (isRealBranch) {
        // 真分支 — 分叉树形布局
        const branchConnector = document.createElement('div');
        branchConnector.className = 'flow-branch-fork';
        branchConnector.innerHTML = `
          <div class="fork-stem"></div>
          <div class="fork-horizontal"></div>
        `;
        item.appendChild(branchConnector);

        const branchRow = document.createElement('div');
        branchRow.className = 'flow-branch-row';

        node.choices.forEach((c, i) => {
          const col = document.createElement('div');
          col.className = 'flow-branch-col';

          const label = document.createElement('div');
          label.className = 'branch-choice-label';
          label.textContent = c.text || `选项${i + 1}`;

          const dropLine = document.createElement('div');
          dropLine.className = 'flow-connector';
          dropLine.innerHTML = '<div class="connector-line"></div><div class="connector-arrow">▼</div>';

          col.appendChild(label);
          col.appendChild(dropLine);

          const child = renderSubtree(c.next);
          if (child) col.appendChild(child);

          branchRow.appendChild(col);
        });

        item.appendChild(branchRow);
      } else {
        // 假分支 — 显示选项标签然后线性继续
        const branchLabels = document.createElement('div');
        branchLabels.className = 'flow-connector branches';
        branchLabels.innerHTML = node.choices.map(c =>
          `<div class="branch-item"><div class="branch-line"></div><div class="branch-label">「${c.text}」</div></div>`
        ).join('');
        item.appendChild(branchLabels);

        // 假分支所有选项指向同一个 next — 取第一个有效的
        const nextId = node.choices.find(c => c.next)?.next;
        if (nextId) {
          const connector = document.createElement('div');
          connector.className = 'flow-connector';
          connector.innerHTML = '<div class="connector-line"></div><div class="connector-arrow">▼</div>';
          item.appendChild(connector);
          const child = renderSubtree(nextId);
          if (child) item.appendChild(child);
        }
      }
      return item;
    }

    return item;
  }

  const tree = renderSubtree(editorStory.startNode);
  if (tree) container.appendChild(tree);

  // 孤立节点
  Object.keys(editorStory.nodes).forEach(id => {
    if (!visited.has(id)) {
      const orphan = renderSubtree(id);
      if (orphan) {
        const sep = document.createElement('div');
        sep.className = 'flow-orphan-sep';
        sep.textContent = '— 未连接节点 —';
        container.appendChild(sep);
        container.appendChild(orphan);
      }
    }
  });

  flowTree.appendChild(container);
}

// getNodeOrder — 保留用于其他地方可能的引用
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
    if (node.choices) node.choices.forEach(c => queue.push(c.next));
  }
  Object.keys(story.nodes).forEach(id => { if (!visited.has(id)) order.push(id); });
  return order;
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

  nodeEditorTitle.textContent = `📋 编辑节点：${nodeId}`;
  subtitleInput.value = node.subtitle || '';
  if (seedanceInput) {
    seedanceInput.value = node.seedance_prompt || '';
  }
  if (seedanceTransDiv) {
    seedanceTransDiv.classList.add('hidden');
    seedanceTransDiv.innerHTML = '';
  }
  // 加载参考素材
  if (window._loadSeedanceRefs) window._loadSeedanceRefs(node);

  // 视频状态
  const hasVideo = node.video && node.video !== '';
  updateVideoUI(hasVideo, node.video);

  // 节点类型
  let currentType = 'autoNext';
  if (node.isEnding) currentType = 'ending';
  else if (node.choices) currentType = 'choices';

  document.querySelectorAll('input[name="nodeType"]').forEach((radio) => {
    radio.checked = radio.value === currentType;
  });

  updateNodeTypeFields(currentType, node);
  nodeEditor.classList.remove('hidden');
  // 同步 mini 触发区
  if (nodeEditorMini) {
    nodeEditorMini.classList.remove('hidden');
    nodeEditorMiniTitle.textContent = '// ' + nodeId;
  }
  // 默认显示第一个 tab
  _switchNodeTab('tab-basic');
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
    renderBranchEditor(node);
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
// renderBranchEditor — 根据节点数据渲染分支编辑面板
// ----------------------------------------------------------
function renderBranchEditor(node) {
  const choices = node ? (node.choices || []) : [];
  const mode = node ? (node.branchMode || 'fake') : 'fake';

  // 判断模式：如果没有 branchMode 字段，通过 choices 推断
  // 所有 next 相同 → fake，否则 → real
  let detectedMode = mode;
  if (!node || !node.branchMode) {
    if (choices.length >= 2 && choices[0].next !== choices[1].next) {
      detectedMode = 'real';
    } else {
      detectedMode = 'fake';
    }
  }

  setBranchMode(detectedMode);

  // 填充假分支面板
  fakeChoiceA.value = choices[0] ? choices[0].text : '';
  fakeChoiceB.value = choices[1] ? choices[1].text : '';
  populateNodeSelect(fakeNextSelect, choices[0] ? choices[0].next : '');

  // 填充真分支面板
  realChoiceAText.value = choices[0] ? choices[0].text : '';
  populateNodeSelect(realChoiceANext, choices[0] ? choices[0].next : '');
  realChoiceBText.value = choices[1] ? choices[1].text : '';
  populateNodeSelect(realChoiceBNext, choices[1] ? choices[1].next : '');
}

// ----------------------------------------------------------
// updateVideoUI — 更新视频状态文字、预览、移除按钮
// ----------------------------------------------------------
function updateVideoUI(hasVideo, videoPath) {
  videoPathInput.value = hasVideo ? videoPath : '';
  removeVideoBtn.classList.toggle('hidden', !hasVideo);
  if (hasVideo) {
    previewVideo.src = videoPath + '?t=' + Date.now();
    previewVideo.classList.remove('hidden');
    videoPlaceholderTip.classList.add('hidden');
  } else {
    previewVideo.pause();
    previewVideo.src = '';
    previewVideo.classList.add('hidden');
    videoPlaceholderTip.classList.remove('hidden');
  }
}

// ----------------------------------------------------------
// setBranchMode — 切换分支模式 UI 状态
// ----------------------------------------------------------
function setBranchMode(mode) {
  currentBranchMode = mode;

  branchModeToggle.dataset.mode = mode;
  branchModeToggle.classList.toggle('fake', mode === 'fake');
  branchModeToggle.classList.toggle('real', mode === 'real');

  branchModeLabel.textContent = mode === 'fake' ? '假分支' : '真分支';
  branchModeLabel.className = 'branch-mode-label ' + (mode === 'fake' ? 'fake-label' : 'real-label');

  fakeBranchPanel.classList.toggle('hidden', mode !== 'fake');
  realBranchPanel.classList.toggle('hidden', mode !== 'real');
}

// ----------------------------------------------------------
// collectNodeEditorData — 从编辑表单收集当前节点数据
// ----------------------------------------------------------
function collectNodeEditorData() {
  const node = editorStory.nodes[selectedNodeId];
  node.subtitle = subtitleInput.value.trim();
  if (seedanceInput) {
    node.seedance_prompt = seedanceInput.value.trim();
  }
  // 保存参考素材引用
  if (window._collectSeedanceRefs) {
    const refs = window._collectSeedanceRefs();
    if (Object.keys(refs).length > 0) {
      node.seedance_refs = {};
      for (const [slot, data] of Object.entries(refs)) {
        node.seedance_refs[slot] = { url: data.url || '' };
      }
    }
  }

  const type = document.querySelector('input[name="nodeType"]:checked')?.value || 'autoNext';

  // 清除旧字段
  delete node.autoNext;
  delete node.choices;
  delete node.branchMode;
  delete node.isEnding;
  delete node.endingTitle;
  delete node.endingScore;

  if (type === 'autoNext') {
    node.autoNext = autoNextSelect.value;
  } else if (type === 'choices') {
    node.branchMode = currentBranchMode;
    if (currentBranchMode === 'fake') {
      const textA = fakeChoiceA.value.trim() || '选项A';
      const textB = fakeChoiceB.value.trim() || '选项B';
      const next = fakeNextSelect.value;
      node.choices = [
        { text: textA, next: next },
        { text: textB, next: next }
      ];
    } else {
      node.choices = [
        { text: realChoiceAText.value.trim() || '选项A', next: realChoiceANext.value },
        { text: realChoiceBText.value.trim() || '选项B', next: realChoiceBNext.value }
      ];
    }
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
    togglePanelBtn.style.left = isPanelCollapsed ? '0px' : 'var(--panel-width)';
  });

  // ─── 拖拽调宽 ───
  (function initPanelResize() {
    const handle = document.getElementById('panelResizeHandle');
    if (!handle) return;

    const MIN_WIDTH = 240;
    const MAX_WIDTH = 700;
    let isDragging = false;
    let overlay = null;

    handle.addEventListener('mousedown', (e) => {
      if (isPanelCollapsed) return;
      e.preventDefault();
      isDragging = true;
      handle.classList.add('active');

      // 创建全屏覆盖层防止 iframe/video 吞掉 mousemove
      overlay = document.createElement('div');
      overlay.className = 'resize-overlay';
      document.body.appendChild(overlay);

      // 关闭面板 transition 避免拖拽延迟
      editorPanel.style.transition = 'none';
      togglePanelBtn.style.transition = 'none';

      const onMouseMove = (e) => {
        if (!isDragging) return;
        let w = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, e.clientX));
        document.documentElement.style.setProperty('--panel-width', w + 'px');
        togglePanelBtn.style.left = w + 'px';
      };

      const onMouseUp = () => {
        isDragging = false;
        handle.classList.remove('active');
        if (overlay) { overlay.remove(); overlay = null; }
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        // 恢复 transition
        editorPanel.style.transition = '';
        togglePanelBtn.style.transition = '';
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });
  })();

  // 截图工具按钮：附带当前视频路径
  // 优先级：1) 编辑器选中节点的视频 2) 游戏正在播放的视频
  document.getElementById('framesnapLink').addEventListener('click', () => {
    let url = 'tools/framesnap/index.html';
    let videoPath = '';

    // 优先用编辑器选中节点的视频
    if (selectedNodeId && editorStory && editorStory.nodes[selectedNodeId]) {
      videoPath = editorStory.nodes[selectedNodeId].video || '';
    }

    // 没有的话，检查游戏是否正在播放（currentNode 定义在 app.js 中）
    if (!videoPath && typeof currentNode !== 'undefined' && currentNode && currentNode.video) {
      videoPath = currentNode.video;
    }

    if (videoPath) {
      url += '?video=' + encodeURIComponent(videoPath) + '&seek=end';
    }

    window.open(url, '_blank');
  });

  // 关闭节点编辑区
  closeNodeEditor.addEventListener('click', () => {
    if (typeof collectNodeEditorData === 'function') collectNodeEditorData();
    nodeEditor.classList.add('hidden');
    if (nodeEditorMini) nodeEditorMini.classList.add('hidden');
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

  // 视频路径输入框：实时更新节点数据和预览
  videoPathInput.addEventListener('change', () => {
    if (!selectedNodeId) return;
    const node = editorStory.nodes[selectedNodeId];
    const newPath = videoPathInput.value.trim();
    node.video = newPath;
    if (newPath) {
      removeVideoBtn.classList.remove('hidden');
      previewVideo.src = newPath + '?t=' + Date.now();
      previewVideo.classList.remove('hidden');
      videoPlaceholderTip.classList.add('hidden');
    } else {
      removeVideoBtn.classList.add('hidden');
      previewVideo.pause();
      previewVideo.src = '';
      previewVideo.classList.add('hidden');
      videoPlaceholderTip.classList.remove('hidden');
    }
    renderFlowTree();
  });

  // 移除视频按钮
  removeVideoBtn.addEventListener('click', () => {
    if (!selectedNodeId) return;
    const node = editorStory.nodes[selectedNodeId];
    node.video = '';
    updateVideoUI(false, '');
    renderFlowTree();
  });

  // 文件选择后上传
  videoFileInput.addEventListener('change', () => {
    const file = videoFileInput.files[0];
    if (!file || !selectedNodeId) return;

    const node = editorStory.nodes[selectedNodeId];
    // 文件名：使用节点 ID 作为文件名（保持和 story.json 中的路径一致）
    // 保留原始文件扩展名（支持 .mp4 和 .mov）
    const ext = file.name.split('.').pop().toLowerCase() || 'mp4';
    const saveName = `${selectedNodeId}.${ext}`;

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
          updateVideoUI(true, data.path + '?t=' + Date.now());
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

  // 分支模式切换按钮
  branchModeToggle.addEventListener('click', () => {
    const newMode = currentBranchMode === 'fake' ? 'real' : 'fake';
    // 切换时同步数据到另一个面板
    if (newMode === 'real') {
      realChoiceAText.value = fakeChoiceA.value;
      realChoiceBText.value = fakeChoiceB.value;
      populateNodeSelect(realChoiceANext, fakeNextSelect.value);
      populateNodeSelect(realChoiceBNext, fakeNextSelect.value);
    } else {
      fakeChoiceA.value = realChoiceAText.value;
      fakeChoiceB.value = realChoiceBText.value;
      populateNodeSelect(fakeNextSelect, realChoiceANext.value);
    }
    setBranchMode(newMode);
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
    if (nodeEditorMini) nodeEditorMini.classList.add('hidden');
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
    const newNode = { video: '', subtitle: '', seedance_prompt: '', seedance_refs: {} };
    const firstId = Object.keys(editorStory.nodes)[0] || '';

    if (type === 'autoNext') newNode.autoNext = firstId;
    else if (type === 'choices') {
      newNode.branchMode = 'fake';
      newNode.choices = [{ text: '选项A', next: firstId }, { text: '选项B', next: firstId }];
    }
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

  // 保存配置：收集数据 → localStorage + 服务器
  saveStoryBtn.addEventListener('click', () => {
    if (selectedNodeId) collectNodeEditorData();

    // 写入 localStorage
    localStorage.setItem(STORAGE_KEY, JSON.stringify(editorStory));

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
          showStatus('已保存到本地 + story.json ✓', 'success');
          renderFlowTree();
        } else {
          showStatus('本地已保存，服务器写入失败：' + data.error, 'error');
        }
      })
      .catch(() => showStatus('本地已保存，服务器不可用', 'error'))
      .finally(() => { saveStoryBtn.disabled = false; });
  });

  // 重置配置：清除 localStorage，从服务器重新加载
  document.getElementById('resetStoryBtn').addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEY);
    selectedNodeId = null;
    nodeEditor.classList.add('hidden');
    if (nodeEditorMini) nodeEditorMini.classList.add('hidden');
    fetch('/api/story')
      .then((res) => res.json())
      .then((data) => {
        editorStory = JSON.parse(JSON.stringify(data));
        renderFlowTree();
        showStatus('已恢复原始配置', 'success');
      })
      .catch(() => showStatus('重置失败，无法连接服务器', 'error'));
  });

  // 自动/手动播放开关
  const autoplayToggle = document.getElementById('autoplayToggle');
  const autoplayLabel = document.getElementById('autoplayLabel');

  autoplayToggle.addEventListener('click', () => {
    autoPlayMode = !autoPlayMode;
    autoplayToggle.classList.toggle('manual', !autoPlayMode);
    autoplayToggle.classList.toggle('auto', autoPlayMode);
    autoplayLabel.textContent = autoPlayMode ? '自动' : '手动';
    autoplayLabel.className = 'autoplay-label ' + (autoPlayMode ? 'auto-label' : '');
  });

  // 开始游戏（提取为函数，工具栏按钮和欢迎画面按钮共用）
  const handleStartGame = () => {
    if (selectedNodeId) collectNodeEditorData();
    welcomeScreen.classList.add('hidden');
    gameContainer.classList.remove('hidden');
    startGameBtn.classList.add('hidden');
    stopGameBtn.classList.remove('hidden');
    startGame(editorStory);
  };

  startGameBtn.addEventListener('click', handleStartGame);
  document.getElementById('welcomeStartBtn').addEventListener('click', handleStartGame);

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

// ----------------------------------------------------------
// 已选角色显示 — 从 URL 参数 / localStorage 读取
// ----------------------------------------------------------
(function initSelectedCharacter() {
  const bar       = document.getElementById('selectedCharBar');
  const thumb     = document.getElementById('selectedCharThumb');
  const nameEl    = document.getElementById('selectedCharName');
  const clearBtn  = document.getElementById('clearCharBtn');
  if (!bar) return;

  // 优先从 URL 参数读取，然后 fallback localStorage
  const params = new URLSearchParams(window.location.search);
  const charIdFromUrl = params.get('character');

  let charInfo = null;
  const storedRaw = localStorage.getItem('cyberdate_selected_character');
  if (storedRaw) {
    try { charInfo = JSON.parse(storedRaw); } catch(e) {}
  }

  // 如果 URL 有 character 参数但 localStorage 没有或不匹配，尝试从 API 加载
  if (charIdFromUrl && (!charInfo || charInfo.id !== charIdFromUrl)) {
    fetch('/api/characters')
      .then(r => r.json())
      .then(data => {
        const chars = data.characters || [];
        const match = chars.find(c => c.id === charIdFromUrl);
        if (match) {
          charInfo = {
            id: match.id,
            name: match.name || match.id,
            scene_style: match.scene_style || '',
            reference_images: match.reference_images || [],
            timestamp: Date.now()
          };
          localStorage.setItem('cyberdate_selected_character', JSON.stringify(charInfo));
          renderCharBar(charInfo);
        }
      })
      .catch(() => {});
  }

  if (charInfo) {
    renderCharBar(charInfo);
  }

  function renderCharBar(info) {
    bar.classList.remove('hidden');
    nameEl.textContent = info.name + (info.scene_style ? ` · ${info.scene_style}` : '');
    // 显示第一张参考图作为缩略图
    if (info.reference_images && info.reference_images.length > 0) {
      thumb.src = '/' + info.reference_images[0];
      thumb.style.display = 'block';
    } else {
      thumb.style.display = 'none';
    }
  }

  // 清除按钮
  clearBtn?.addEventListener('click', () => {
    localStorage.removeItem('cyberdate_selected_character');
    bar.classList.add('hidden');
    // 清除 URL 中的 character 参数
    const url = new URL(window.location);
    url.searchParams.delete('character');
    window.history.replaceState({}, '', url);
  });

  // 清除 URL 中的 character 参数（避免刷新时重复处理，但保留 localStorage）
  if (charIdFromUrl) {
    const url = new URL(window.location);
    url.searchParams.delete('character');
    window.history.replaceState({}, '', url);
  }
})();

// ----------------------------------------------------------
// 强制刷新按钮 — 清除缓存并重新加载页面
// ----------------------------------------------------------
document.getElementById('hardRefreshBtn')?.addEventListener('click', () => {
  // 清除 localStorage 中的剧情配置缓存
  localStorage.removeItem('storyConfig');
  // 带时间戳参数强制刷新，绕过浏览器缓存
  window.location.href = window.location.pathname + '?t=' + Date.now();
});

// ==========================================================
// AI 剧情生成 — 前端逻辑
// ==========================================================

(function initAIStoryGenerator() {
  const aiBtn = document.getElementById('aiGenerateBtn');
  const aiDialog = document.getElementById('aiStoryDialog');
  const closeBtn = document.getElementById('closeAiDialog');
  const cancelBtn = document.getElementById('cancelAiGenerate');
  const confirmBtn = document.getElementById('confirmAiGenerate');
  const aiCharName = document.getElementById('aiCharName');
  const providerSelect = document.getElementById('aiProviderSelect');
  const providerStatus = document.getElementById('aiProviderStatus');
  const customPlot = document.getElementById('aiCustomPlot');
  const genBtnText = document.getElementById('aiGenBtnText');
  const genBtnLoading = document.getElementById('aiGenBtnLoading');
  const genStatus = document.getElementById('aiGenerateStatus');
  const previewSection = document.getElementById('aiPreviewSection');
  const previewTabs = document.getElementById('aiPreviewTabs');
  const previewContent = document.getElementById('aiPreviewContent');
  const applyBtn = document.getElementById('aiApplyBtn');
  const regenBtn = document.getElementById('aiRegenBtn');

  if (!aiBtn || !aiDialog) return;

  let selectedMood = 'romantic';
  let selectedDuration = 'medium';
  let selectedCount = 1;
  let isGenerating = false;
  let generatedVersions = []; // { story, provider, node_count, error? }
  let activeVersionIdx = 0;

  // ─── 一致性检查选项 ───
  const aiAutoCheck     = document.getElementById('aiAutoCheck');
  const aiCheckOptions  = document.getElementById('aiCheckOptions');
  const aiCheckProvider = document.getElementById('aiCheckProvider');
  const aiAutoFix       = document.getElementById('aiAutoFix');
  const aiTimeEstimate  = document.getElementById('aiTimeEstimate');
  let selectedRounds = 1;

  // 勾选框展开/收起
  if (aiAutoCheck) {
    aiAutoCheck.addEventListener('change', () => {
      aiCheckOptions.classList.toggle('hidden', !aiAutoCheck.checked);
      if (aiAutoCheck.checked) {
        // 填充 provider 下拉
        populateCheckProviders();
        updateTimeEstimate();
      }
    });
  }

  // 轮数按钮
  document.querySelectorAll('.ai-round-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.ai-round-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedRounds = parseInt(btn.dataset.rounds);
      updateTimeEstimate();
    });
  });

  function populateCheckProviders() {
    if (!aiCheckProvider) return;
    fetch('/api/ai-providers').then(r => r.json()).then(data => {
      if (!data.providers) return;
      aiCheckProvider.innerHTML = '<option value="_same">同生成模型</option>';
      data.providers.forEach(p => {
        if (p.available) {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.textContent = `${p.name} (${p.model})`;
          aiCheckProvider.appendChild(opt);
        }
      });
    }).catch(() => {});
  }

  function updateTimeEstimate() {
    if (!aiTimeEstimate) return;
    const rounds = selectedRounds;
    const autoFix = aiAutoFix ? aiAutoFix.checked : true;
    const perRound = autoFix ? 50 : 30; // 秒
    const lo = Math.round(rounds * perRound * 0.6);
    const hi = Math.round(rounds * perRound * 1.4);
    aiTimeEstimate.textContent = `⏱ 预计额外耗时：约 ${lo}-${hi} 秒（${rounds} 轮${autoFix ? ' + 自动修正' : ''}）`;
  }
  if (aiAutoFix) aiAutoFix.addEventListener('change', updateTimeEstimate);

  // --- 打开对话框 ---
  aiBtn.addEventListener('click', async () => {
    const charId = getSelectedCharacterId();
    if (!charId) {
      showStatus('请先在角色库中选择一个角色', 'error');
      return;
    }

    try {
      const resp = await fetch(`/api/character/${charId}.json`);
      const charData = await resp.json();
      aiCharName.textContent = `${charData.name || charId} · ${charData.scene_style || ''}`;
    } catch (e) {
      aiCharName.textContent = charId;
    }

    try {
      const resp = await fetch('/api/ai-providers');
      const data = await resp.json();
      providerSelect.innerHTML = '';
      for (const p of data.providers) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = `${p.name}${p.available ? '' : ' (未配置)'}`;
        opt.disabled = !p.available;
        providerSelect.appendChild(opt);
      }
      updateProviderStatus();
    } catch (e) {}

    // 重置状态
    genStatus.classList.add('hidden');
    genStatus.textContent = '';
    previewSection.classList.add('hidden');
    aiDialog.querySelector('.ai-story-dialog').classList.remove('has-preview');
    generatedVersions = [];
    activeVersionIdx = 0;
    aiDialog.classList.remove('hidden');
  });

  // --- 关闭 ---
  function closeDialog() {
    if (!isGenerating) aiDialog.classList.add('hidden');
  }
  closeBtn.addEventListener('click', closeDialog);
  cancelBtn.addEventListener('click', closeDialog);
  aiDialog.addEventListener('click', (e) => {
    if (e.target === aiDialog) closeDialog();
  });

  // --- Provider ---
  providerSelect.addEventListener('change', updateProviderStatus);
  function updateProviderStatus() {
    const opt = providerSelect.selectedOptions[0];
    if (opt && opt.disabled) {
      providerStatus.textContent = '⚠️ 该模型未配置';
      providerStatus.className = 'ai-provider-status error';
    } else {
      providerStatus.textContent = '✅ 已就绪';
      providerStatus.className = 'ai-provider-status ok';
    }
  }

  // --- 氛围 ---
  document.querySelectorAll('.ai-mood-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.ai-mood-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedMood = btn.dataset.mood;
    });
  });

  // --- 时长 ---
  document.querySelectorAll('.ai-duration-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.ai-duration-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedDuration = btn.dataset.duration;
    });
  });

  // --- 生成数量 ---
  document.querySelectorAll('.ai-count-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.ai-count-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedCount = parseInt(btn.dataset.count);
    });
  });

  // --- 生成剧本（不直接应用，先预览） ---
  confirmBtn.addEventListener('click', async () => {
    if (isGenerating) return;
    const charId = getSelectedCharacterId();
    if (!charId) {
      genStatus.textContent = '❌ 请先选择角色';
      genStatus.className = 'ai-generate-status error';
      genStatus.classList.remove('hidden');
      return;
    }

    isGenerating = true;
    genBtnText.classList.add('hidden');
    genBtnLoading.classList.remove('hidden');
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    genStatus.classList.remove('hidden');

    const count = selectedCount;
    generatedVersions = new Array(count).fill(null);
    activeVersionIdx = 0;

    // 显示预览区
    previewSection.classList.remove('hidden');
    aiDialog.querySelector('.ai-story-dialog').classList.add('has-preview');

    // 创建 tabs
    renderPreviewTabs();

    // 并行/串行生成多个版本
    genStatus.textContent = `正在生成 ${count} 个版本...`;
    genStatus.className = 'ai-generate-status';

    const promises = [];
    for (let i = 0; i < count; i++) {
      promises.push(generateOneVersion(charId, i));
    }

    await Promise.allSettled(promises);

    // 完成
    const successCount = generatedVersions.filter(v => v && !v.error).length;
    if (successCount > 0) {
      genStatus.textContent = `✅ 已生成 ${successCount}/${count} 个版本，请预览后选择`;
      genStatus.className = 'ai-generate-status success';
      // 自动选中第一个成功的
      const firstOk = generatedVersions.findIndex(v => v && !v.error);
      if (firstOk >= 0) switchPreviewTab(firstOk);
    } else {
      genStatus.textContent = '❌ 所有版本生成失败';
      genStatus.className = 'ai-generate-status error';
    }

    isGenerating = false;
    genBtnText.classList.remove('hidden');
    genBtnLoading.classList.add('hidden');
    confirmBtn.disabled = false;
    cancelBtn.disabled = false;
  });

  async function generateOneVersion(charId, idx) {
    try {
      const resp = await fetch('/api/generate-story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          character_id: charId,
          provider: providerSelect.value,
          mood: selectedMood,
          duration: selectedDuration,
          custom_plot: customPlot.value.trim(),
          prompt_lang: window._getSeedanceLang ? window._getSeedanceLang() : 'zh'
        })
      });

      const data = await resp.json();
      if (!resp.ok || !data.success) throw new Error(data.error || '生成失败');

      generatedVersions[idx] = {
        story: data.story,
        provider: data.provider,
        node_count: data.node_count
      };
    } catch (e) {
      generatedVersions[idx] = { error: e.message };
    }
    // 更新 tab 状态
    renderPreviewTabs();
    if (idx === activeVersionIdx) renderPreviewContent(idx);
  }

  // --- Tab 渲染 ---
  function renderPreviewTabs() {
    previewTabs.innerHTML = '';
    generatedVersions.forEach((v, i) => {
      const tab = document.createElement('button');
      tab.className = 'ai-preview-tab' + (i === activeVersionIdx ? ' active' : '');
      let statusClass = 'loading';
      let statusLabel = '';
      if (v && !v.error) {
        statusClass = 'done';
        statusLabel = ` · ${v.node_count}节点`;
      } else if (v && v.error) {
        statusClass = 'error';
      }
      tab.innerHTML = `版本${i + 1}${statusLabel} <span class="tab-status ${statusClass}"></span>`;
      tab.addEventListener('click', () => switchPreviewTab(i));
      previewTabs.appendChild(tab);
    });
  }

  function switchPreviewTab(idx) {
    activeVersionIdx = idx;
    renderPreviewTabs();
    renderPreviewContent(idx);
  }

  // --- 预览内容渲染 ---
  function renderPreviewContent(idx) {
    const v = generatedVersions[idx];
    if (!v) {
      previewContent.innerHTML = '<div style="color:#888;padding:20px;text-align:center;">⏳ 生成中...</div>';
      return;
    }
    if (v.error) {
      previewContent.innerHTML = `<div style="color:#ff5252;padding:20px;">❌ ${escHtml(v.error)}</div>`;
      return;
    }

    const story = v.story;
    const nodes = story.nodes || {};
    const order = getNodeOrder(story);

    let html = '';
    order.forEach(nodeId => {
      const node = nodes[nodeId];
      if (!node) return;

      let typeLabel = '';
      if (node.isEnding) typeLabel = `<span class="preview-ending">🏁 结局: ${escHtml(node.endingTitle || '')}</span>`;
      else if (node.autoNext) typeLabel = `<span class="preview-node-meta">→ ${node.autoNext}</span>`;

      let choicesHtml = '';
      if (node.choices && node.choices.length > 0) {
        choicesHtml = '<div class="preview-choices">' +
          node.choices.map(c => `<span class="preview-choice">「${escHtml(c.text || '')}」→ ${c.next || '?'}</span>`).join('') +
          '</div>';
      }

      html += `
        <div class="preview-node">
          <div class="preview-node-id">${escHtml(nodeId)}</div>
          <div class="preview-node-subtitle">${escHtml(node.subtitle || '（无字幕）')}</div>
          ${node.seedance_prompt ? `<div class="preview-node-prompt">🎬 ${escHtml(node.seedance_prompt).slice(0, 100)}...</div>` : ''}
          ${choicesHtml}
          ${typeLabel}
        </div>
      `;
    });

    previewContent.innerHTML = html || '<div style="color:#888">（空剧情）</div>';
  }

  function escHtml(str) {
    if (!str) return '';
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  // --- 采用按钮（含可选自动检查+修正） ---
  applyBtn.addEventListener('click', async () => {
    const v = generatedVersions[activeVersionIdx];
    if (!v || v.error) {
      alert('当前版本不可用，请选择其他版本');
      return;
    }

    let story = JSON.parse(JSON.stringify(v.story)); // 深拷贝
    const charId = getSelectedCharacterId();

    // ─── 如果勾选了自动检查 ───
    const doCheck = aiAutoCheck && aiAutoCheck.checked;
    if (doCheck && charId) {
      const rounds = selectedRounds;
      const doFix = aiAutoFix ? aiAutoFix.checked : true;
      const checkProv = (aiCheckProvider && aiCheckProvider.value !== '_same')
        ? aiCheckProvider.value
        : providerSelect.value;

      // 禁用按钮
      applyBtn.disabled = true;
      applyBtn.textContent = '⏳ 检查中...';

      // 创建进度区
      let progressDiv = previewSection.querySelector('.ai-check-progress');
      if (!progressDiv) {
        progressDiv = document.createElement('div');
        progressDiv.className = 'ai-check-progress';
        previewSection.appendChild(progressDiv);
      }

      let logEntries = [];
      function updateProgress(round, totalRounds, step, text, cls) {
        const pct = Math.round(((round - 1) / totalRounds + (step / 3) / totalRounds) * 100);
        logEntries.push({ text, cls });
        progressDiv.innerHTML = `
          <div class="ai-check-progress-title">🔍 一致性检查 — 第 ${round}/${totalRounds} 轮</div>
          <div class="ai-check-progress-bar"><div class="ai-check-progress-fill" style="width:${pct}%"></div></div>
          <div class="ai-check-progress-text">${text}</div>
          <div class="ai-check-progress-log">${logEntries.map(e => '<div class="log-item ' + (e.cls||'') + '">' + escHtml(e.text) + '</div>').join('')}</div>
        `;
      }

      try {
        for (let round = 1; round <= rounds; round++) {
          // Step 1: 检查
          updateProgress(round, rounds, 1, '正在进行一致性检查...', '');
          const checkResp = await fetch('/api/consistency-check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              character_id: charId,
              provider: checkProv,
              story: story,
              mode: 'text'
            })
          });
          const checkResult = await checkResp.json();
          if (!checkResult.success) throw new Error(checkResult.error || '检查失败');

          const report = checkResult.report;
          const score = report.overall_score || 0;
          const errors = (report.issues || []).filter(i => i.severity === 'error').length;
          const warnings = (report.issues || []).filter(i => i.severity === 'warning').length;

          updateProgress(round, rounds, 2,
            `评分 ${score}/100 · ${errors} 错误 · ${warnings} 警告`,
            score >= 80 ? 'log-ok' : score >= 60 ? 'log-warn' : 'log-err'
          );

          // 如果评分 >= 90 且无 error，视为通过
          if (score >= 90 && errors === 0) {
            updateProgress(round, rounds, 3, `✅ 第 ${round} 轮通过，评分 ${score}`, 'log-ok');
            break;
          }

          // Step 2: 修正（如果勾选了自动修正）
          if (doFix && (errors > 0 || warnings > 0)) {
            updateProgress(round, rounds, 2.5, '正在 AI 自动修正...', '');
            const fixResp = await fetch('/api/fix-story', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                character_id: charId,
                provider: checkProv,
                story: story,
                report: report
              })
            });
            const fixResult = await fixResp.json();
            if (fixResult.success && fixResult.fixed_story) {
              story = fixResult.fixed_story;
              const changeCount = (fixResult.changes || []).length;
              updateProgress(round, rounds, 3, `🔧 已修正 ${changeCount} 处`, 'log-ok');
              // 更新预览中的版本数据
              v.story = story;
              v.node_count = Object.keys(story.nodes || {}).length;
              renderPreviewContent(activeVersionIdx);
            } else {
              updateProgress(round, rounds, 3, `⚠️ 修正失败: ${fixResult.error || '未知'}`, 'log-warn');
            }
          } else {
            updateProgress(round, rounds, 3,
              doFix ? `第 ${round} 轮完成，无需修正` : `第 ${round} 轮检查完成`,
              'log-ok'
            );
          }
        }

        updateProgress(rounds, rounds, 3, '✅ 检查流程完成', 'log-ok');
      } catch (e) {
        logEntries.push({ text: '❌ ' + e.message, cls: 'log-err' });
        progressDiv.querySelector('.ai-check-progress-text').textContent = '❌ 检查流程中断: ' + e.message;
      }

      applyBtn.disabled = false;
      applyBtn.textContent = '✅ 采用此版本';

      // 等待用户看完结果
      await new Promise(r => setTimeout(r, 1500));
    }

    // ─── 备份 & 应用 ───
    const hasExisting = editorStory && Object.keys(editorStory.nodes || {}).length > 0;
    if (hasExisting) {
      try {
        await fetch('/api/story-slot/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slot_id: '_auto_backup',
            name: '🔄 AI生成前自动备份',
            story: JSON.parse(JSON.stringify(editorStory)),
            is_auto: true,
          })
        });
      } catch(e) {}

      const ok = confirm('当前已有剧情配置，AI 生成的新剧情将覆盖现有配置。\n\n（已自动创建备份存档，可在「存档管理」中恢复）\n\n确定要替换吗？');
      if (!ok) return;
    }

    // 应用（可能经过检查修正后的版本）
    editorStory = story;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(story));
    renderFlowTree();

    const checkNote = doCheck ? '（已通过一致性检查）' : '';
    showStatus(`AI 剧情已加载：${Object.keys(story.nodes||{}).length} 个节点（版本${activeVersionIdx + 1}）${checkNote}`, 'success');

    // 关闭对话框
    aiDialog.classList.add('hidden');

    // 打开一致性检查面板（方便手动复查）
    setTimeout(() => {
      const aside = document.getElementById('consistencyAside');
      if (aside && !aside.classList.contains('open')) {
        aside.classList.add('open', 'has-interacted');
      }
    }, 500);
  });

  // --- 重新生成 ---
  regenBtn.addEventListener('click', () => {
    if (isGenerating) return;
    // 重置预览
    previewSection.classList.add('hidden');
    aiDialog.querySelector('.ai-story-dialog').classList.remove('has-preview');
    generatedVersions = [];
    genStatus.classList.add('hidden');
    // 触发重新生成
    confirmBtn.click();
  });
})();

// ==========================================================
// 存档管理系统
// ==========================================================
(function initSlotManager() {
  const slotsBtn = document.getElementById('storySlotsBtn');
  const slotsDialog = document.getElementById('slotsDialog');
  const slotsList = document.getElementById('slotsList');
  const slotNameInput = document.getElementById('slotNameInput');
  const slotSaveBtn = document.getElementById('slotSaveBtn');
  const slotsCloseBtn = document.getElementById('slotsCloseBtn');

  if (!slotsBtn || !slotsDialog) return;

  slotsBtn.addEventListener('click', () => {
    slotsDialog.classList.remove('hidden');
    loadSlotsList();
  });

  slotsCloseBtn.addEventListener('click', () => {
    slotsDialog.classList.add('hidden');
  });
  slotsDialog.addEventListener('click', (e) => {
    if (e.target === slotsDialog) slotsDialog.classList.add('hidden');
  });

  slotSaveBtn.addEventListener('click', async () => {
    if (typeof collectNodeEditorData === 'function' && selectedNodeId) {
      collectNodeEditorData();
    }
    if (!editorStory || !editorStory.nodes || Object.keys(editorStory.nodes).length === 0) {
      alert('当前没有可保存的剧情数据');
      return;
    }
    let name = slotNameInput.value.trim();
    if (!name) {
      const now = new Date();
      name = '存档_' + (now.getMonth()+1) + String(now.getDate()).padStart(2,'0') + '_' + String(now.getHours()).padStart(2,'0') + String(now.getMinutes()).padStart(2,'0');
    }
    const slotId = 'save_' + Date.now();
    slotSaveBtn.disabled = true;
    slotSaveBtn.textContent = '保存中...';
    try {
      const res = await fetch('/api/story-slot/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slot_id: slotId,
          name: name,
          story: JSON.parse(JSON.stringify(editorStory)),
          is_auto: false,
        })
      });
      const data = await res.json();
      if (data.success) {
        slotNameInput.value = '';
        showStatus('存档「' + name + '」已保存', 'success');
        loadSlotsList();
      } else {
        alert('保存失败: ' + (data.error || '未知错误'));
      }
    } catch(e) {
      alert('保存失败: ' + e.message);
    } finally {
      slotSaveBtn.disabled = false;
      slotSaveBtn.textContent = '保存当前';
    }
  });

  async function loadSlotsList() {
    slotsList.innerHTML = '<div class="slots-loading">加载中...</div>';
    try {
      const res = await fetch('/api/story-slots');
      const data = await res.json();
      if (!data.success || !data.slots || data.slots.length === 0) {
        slotsList.innerHTML = '<div class="slots-empty">暂无存档，点击「保存当前」创建第一个存档</div>';
        return;
      }
      const slots = data.slots.sort((a, b) => (b.saved_at || '').localeCompare(a.saved_at || ''));
      slotsList.innerHTML = slots.map(function(s) {
        var autoClass = s.is_auto ? ' auto-backup' : '';
        var autoTag = s.is_auto ? '<span style="color:#ffa500;">自动</span>' : '';
        return '<div class="slot-item' + autoClass + '" data-slot-id="' + s.id + '">'
          + '<div class="slot-info">'
          + '<div class="slot-name">' + escapeHtml(s.name) + '</div>'
          + '<div class="slot-meta">'
          + autoTag
          + '<span>' + s.node_count + ' 个节点</span>'
          + '<span>' + (s.saved_at || '未知时间') + '</span>'
          + '</div></div>'
          + '<div class="slot-actions">'
          + '<button class="slot-load-btn" data-action="load" data-slot-id="' + s.id + '" data-slot-name="' + escapeHtml(s.name) + '">加载</button>'
          + '<button class="slot-rename-btn" data-action="rename" data-slot-id="' + s.id + '" data-slot-name="' + escapeHtml(s.name) + '">改名</button>'
          + '<button class="slot-del-btn" data-action="delete" data-slot-id="' + s.id + '" data-slot-name="' + escapeHtml(s.name) + '">删除</button>'
          + '</div></div>';
      }).join('');

      slotsList.querySelectorAll('button[data-action]').forEach(function(btn) {
        btn.addEventListener('click', handleSlotAction);
      });
    } catch(e) {
      slotsList.innerHTML = '<div class="slots-empty">加载失败: ' + e.message + '</div>';
    }
  }

  async function handleSlotAction(e) {
    var action = e.target.dataset.action;
    var slotId = e.target.dataset.slotId;
    var slotName = e.target.dataset.slotName;

    if (action === 'load') {
      if (!confirm('确定加载存档「' + slotName + '」？\n\n当前编辑中的内容将被替换。')) return;
      try {
        var res = await fetch('/api/story-slot/load', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slot_id: slotId })
        });
        var data = await res.json();
        if (data.success && data.story) {
          editorStory = data.story;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(editorStory));
          selectedNodeId = null;
          document.getElementById('nodeEditorModal').classList.add('hidden');
          renderFlowTree();
          showStatus('已加载存档「' + slotName + '」', 'success');
          slotsDialog.classList.add('hidden');
        } else {
          alert('加载失败: ' + (data.error || '未知错误'));
        }
      } catch(e2) {
        alert('加载失败: ' + e2.message);
      }
    }

    if (action === 'delete') {
      if (!confirm('确定删除存档「' + slotName + '」？此操作不可恢复。')) return;
      try {
        var res = await fetch('/api/story-slot/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slot_id: slotId })
        });
        var data = await res.json();
        if (data.success) {
          showStatus('存档「' + slotName + '」已删除', 'success');
          loadSlotsList();
        } else {
          alert('删除失败: ' + (data.error || '未知错误'));
        }
      } catch(e2) {
        alert('删除失败: ' + e2.message);
      }
    }

    if (action === 'rename') {
      var newName = prompt('输入新的存档名称：', slotName);
      if (!newName || newName.trim() === '' || newName.trim() === slotName) return;
      try {
        var res = await fetch('/api/story-slot/rename', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slot_id: slotId, name: newName.trim() })
        });
        var data = await res.json();
        if (data.success) {
          showStatus('存档已重命名为「' + newName.trim() + '」', 'success');
          loadSlotsList();
        } else {
          alert('重命名失败: ' + (data.error || '未知错误'));
        }
      } catch(e2) {
        alert('重命名失败: ' + e2.message);
      }
    }
  }

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
})();

// ==========================================================
// 角色一致性检查模块
// ==========================================================
(function initConsistencyChecker() {
  const footerBtn = document.getElementById('consistencyCheckBtn');
  const aside = document.getElementById('consistencyAside');
  const toggleBtn = document.getElementById('consistencyToggleBtn');
  const startBtn = document.getElementById('startConsistencyCheck');
  const modeSelect = document.getElementById('consistencyMode');
  const frameOptions = document.getElementById('frameOptions');
  const providerSelect = document.getElementById('consistencyProvider');

  if (!aside || !footerBtn) return;

  // ─── 面板开关 ───
  function openPanel() {
    aside.classList.add('open', 'has-interacted');
  }
  function closePanel() {
    aside.classList.remove('open');
    if (toggleBtn) toggleBtn.style.right = '';
  }
  function togglePanel() {
    if (aside.classList.contains('open')) closePanel();
    else openPanel();
  }

  // 底部按钮 — 切换面板
  footerBtn.addEventListener('click', () => {
    aside.classList.add('has-interacted');
    togglePanel();
  });

  // 折叠把手
  if (toggleBtn) toggleBtn.addEventListener('click', togglePanel);

  // ─── 右面板拖拽调宽 ───
  (function initConsistencyResize() {
    const handle = document.getElementById('consistencyResizeHandle');
    if (!handle) return;

    const MIN_WIDTH = 280;
    const MAX_WIDTH = 700;
    let isDragging = false;
    let overlay = null;

    handle.addEventListener('mousedown', (e) => {
      if (!aside.classList.contains('open')) return;
      e.preventDefault();
      isDragging = true;
      handle.classList.add('active');

      // 全屏覆盖层防止 iframe/video 吞掉 mousemove
      overlay = document.createElement('div');
      overlay.className = 'resize-overlay';
      document.body.appendChild(overlay);

      // 关闭 transition 避免拖拽延迟
      aside.style.transition = 'none';
      toggleBtn.style.transition = 'none';
      const inner = aside.querySelector('.consistency-aside-inner');
      if (inner) inner.style.transition = 'none';

      const onMouseMove = (e) => {
        if (!isDragging) return;
        let w = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, window.innerWidth - e.clientX));
        document.documentElement.style.setProperty('--consistency-width', w + 'px');
        toggleBtn.style.right = w + 'px';
      };

      const onMouseUp = () => {
        isDragging = false;
        handle.classList.remove('active');
        if (overlay) { overlay.remove(); overlay = null; }
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        // 恢复 transition
        aside.style.transition = '';
        toggleBtn.style.transition = '';
        const inner = aside.querySelector('.consistency-aside-inner');
        if (inner) inner.style.transition = '';
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });
  })();


  // ─── Provider 动态加载 ───
  fetch('/api/ai-providers')
    .then(r => r.json())
    .then(data => {
      if (!data.providers) return;
      providerSelect.innerHTML = '';
      data.providers.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = `${p.name} (${p.model})`;
        opt.disabled = !p.available;
        providerSelect.appendChild(opt);
      });
      // 默认选 gemini（多模态首选）
      const gemOpt = providerSelect.querySelector('option[value="gemini"]');
      if (gemOpt && !gemOpt.disabled) gemOpt.selected = true;
    })
    .catch(() => {});

  // ─── 模式切换 ───
  modeSelect.addEventListener('change', () => {
    frameOptions.classList.toggle('hidden', modeSelect.value !== 'visual');
  });

  // ─── 帧数预设按钮 ───
  document.querySelectorAll('.cc-frame-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cc-frame-preset').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const ci = document.getElementById('customFrameCount');
      if (ci) ci.value = '';
    });
  });
  const customInput = document.getElementById('customFrameCount');
  if (customInput) {
    customInput.addEventListener('input', () => {
      if (customInput.value) {
        document.querySelectorAll('.cc-frame-preset').forEach(b => b.classList.remove('active'));
      }
    });
  }

  // ─── 获取帧数 ───
  function getFrameCount() {
    const ci = document.getElementById('customFrameCount');
    if (ci && ci.value && parseInt(ci.value) > 0) return parseInt(ci.value);
    const active = document.querySelector('.cc-frame-preset.active');
    return active ? parseInt(active.dataset.count) : 3;
  }

  // ─── 视频截帧（Canvas API） ───
  function extractFramesFromVideo(videoUrl, count, sampling) {
    return new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.preload = 'auto';

      video.onloadedmetadata = () => {
        const duration = video.duration;
        if (!duration || duration < 0.5) {
          resolve([]);
          return;
        }

        const times = [];
        if (sampling === 'random') {
          for (let i = 0; i < count; i++) {
            times.push(Math.random() * duration * 0.95 + duration * 0.025);
          }
          times.sort((a, b) => a - b);
        } else {
          // even
          const step = duration / (count + 1);
          for (let i = 1; i <= count; i++) {
            times.push(step * i);
          }
        }

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const frames = [];
        let idx = 0;

        function captureNext() {
          if (idx >= times.length) {
            video.remove();
            resolve(frames);
            return;
          }
          video.currentTime = times[idx];
        }

        video.onseeked = () => {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          const base64 = dataUrl.split(',')[1];
          frames.push({
            frame_index: idx,
            data: base64,
            mime_type: 'image/jpeg',
            time: times[idx].toFixed(2)
          });
          idx++;
          captureNext();
        };

        captureNext();
      };

      video.onerror = () => {
        resolve([]); // Skip failed videos silently
      };

      video.src = videoUrl;
    });
  }

  // ─── 开始检查 ───
  startBtn.addEventListener('click', async () => {
    const characterId = getSelectedCharacterId();
    if (!characterId) {
      alert('请先选择一个角色');
      return;
    }
    if (!editorStory || !editorStory.nodes || Object.keys(editorStory.nodes).length === 0) {
      alert('当前没有剧情数据');
      return;
    }

    const mode = modeSelect.value;
    const provider = providerSelect.value;
    const frameCount = getFrameCount();
    const frameSampling = (document.getElementById('frameSampling') || {}).value || 'even';

    // 隐藏上一次的修正面板
    if (window._storyFixerHide) window._storyFixerHide();

    // 显示 loading
    const resultsDiv = document.getElementById('consistencyResults');
    const issuesDiv = document.getElementById('consistencyIssues');
    const passedDiv = document.getElementById('consistencyPassed');
    resultsDiv.classList.remove('hidden');
    resultsDiv.innerHTML = '<div class="consistency-loading"><div class="spinner"></div><span>正在检查中...</span></div>';
    issuesDiv.innerHTML = '';
    passedDiv.innerHTML = '';

    // 禁用开始按钮
    startBtn.disabled = true;
    startBtn.textContent = '⏳ 检查中...';

    try {
      let frames = [];

      // 视觉模式：提取视频帧
      if (mode === 'visual') {
        resultsDiv.innerHTML = '<div class="consistency-loading"><div class="spinner"></div><span>正在截取视频帧...</span></div>';

        const nodes = editorStory.nodes;
        for (const [nodeId, node] of Object.entries(nodes)) {
          if (!node.video) continue;
          const videoUrl = '/' + node.video;
          try {
            const nodeFrames = await extractFramesFromVideo(videoUrl, frameCount, frameSampling);
            nodeFrames.forEach(f => {
              f.node_id = nodeId;
            });
            frames = frames.concat(nodeFrames);
          } catch (e) {
            console.warn(`截帧失败 [${nodeId}]:`, e);
          }
        }

        if (frames.length === 0) {
          resultsDiv.innerHTML = '<div class="consistency-loading"><span>⚠️ 未能截取到任何视频帧。请确保节点已配置视频文件。</span></div>';
          startBtn.disabled = false;
          startBtn.textContent = '▶ 开始检查';
          return;
        }

        resultsDiv.innerHTML = `<div class="consistency-loading"><div class="spinner"></div><span>已截取 ${frames.length} 帧，正在 AI 分析中...</span></div>`;
      }

      // 发送请求
      const body = {
        character_id: characterId,
        provider: provider,
        story: editorStory,
        mode: mode,
        frame_count: frameCount,
        frame_sampling: frameSampling
      };
      if (mode === 'visual' && frames.length > 0) {
        body.frames = frames;
      }

      const resp = await fetch('/api/consistency-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      const result = await resp.json();
      if (!result.success) throw new Error(result.error || '检查失败');

      renderReport(result.report);

    } catch (e) {
      resultsDiv.innerHTML = '';
      resultsDiv.classList.add('hidden');
      issuesDiv.innerHTML = `<div class="issue-item severity-error"><div class="issue-detail">❌ ${escapeHtml(e.message)}</div></div>`;
    } finally {
      startBtn.disabled = false;
      startBtn.textContent = '▶ 开始检查';
    }
  });

  // ─── 渲染报告 ───
  function renderReport(report) {
    const resultsDiv = document.getElementById('consistencyResults');
    resultsDiv.classList.remove('hidden');

    const score = report.overall_score || 0;
    const scoreClass = score >= 80 ? 'high' : score >= 60 ? 'mid' : 'low';
    const fillColor = score >= 80 ? '#69f0ae' : score >= 60 ? '#ffab40' : '#ff5252';
    const stats = report.stats || {};
    const modeLabel = stats.mode === 'visual' ? '🎬 视觉检查' : '📝 文本检查';

    resultsDiv.innerHTML = `
      <div class="consistency-score-bar"><div class="score-fill" id="scoreFill"></div></div>
      <div class="consistency-score">一致性评分：<span class="score-num ${scoreClass}">${score}</span> / 100</div>
      <div class="consistency-summary">${escapeHtml(report.summary || '')}</div>
      <div class="consistency-stats">
        <span class="stat-item stat-error">错误 ${stats.errors || 0}</span>
        <span class="stat-item stat-warning">警告 ${stats.warnings || 0}</span>
        <span class="stat-item stat-info">建议 ${stats.infos || 0}</span>
        <span class="stat-item stat-passed">通过 ${(report.passed_checks || []).length}</span>
      </div>
      <div style="font-size:0.72rem;color:#666;margin-bottom:4px;">
        ${modeLabel} · 检查节点：${stats.nodes_checked || 0}
        ${stats.frames_checked ? ' · 分析帧数：' + stats.frames_checked : ''}
      </div>
    `;

    // Animate score bar
    requestAnimationFrame(() => {
      const fill = document.getElementById('scoreFill');
      if (fill) {
        fill.style.background = fillColor;
        fill.style.width = score + '%';
      }
    });

    // 问题列表
    const issues = report.issues || [];
    const issuesDiv = document.getElementById('consistencyIssues');
    const categoryLabels = { appearance: '外观', personality: '性格', background: '背景', continuity: '连贯' };

    if (issues.length > 0) {
      issuesDiv.innerHTML = issues.map(issue => {
        const sev = issue.severity || 'info';
        const sevLabel = { error: 'ERROR', warning: 'WARNING', info: 'INFO' }[sev] || sev;
        return `
          <div class="issue-item severity-${sev}">
            <div class="issue-badges">
              <span class="issue-badge severity severity-${sev}">${sevLabel}</span>
              <span class="issue-badge node-id">${escapeHtml(issue.node_id || '—')}</span>
              <span class="issue-badge category">${categoryLabels[issue.category] || issue.category || ''}</span>
            </div>
            <div class="issue-detail">${escapeHtml(issue.detail || '')}</div>
            ${issue.suggestion ? `<div class="issue-suggestion">💡 ${escapeHtml(issue.suggestion)}</div>` : ''}
          </div>
        `;
      }).join('');
    } else {
      issuesDiv.innerHTML = '';
    }

    // 通过项
    const passed = report.passed_checks || [];
    const passedDiv = document.getElementById('consistencyPassed');
    if (passed.length > 0) {
      passedDiv.innerHTML = `
        <h4 style="font-size:0.82rem;color:#69f0ae;margin:10px 0 6px;">✅ 通过的检查项</h4>
        ${passed.map(p => `<div class="passed-item">${escapeHtml(p)}</div>`).join('')}
      `;
    } else {
      passedDiv.innerHTML = '';
    }

    // 通知修正模块显示按钮
    if (window._storyFixerShowButton) {
      window._storyFixerShowButton(report);
    }
  }

  function escapeHtml(str) {
    if (!str) return '';
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
})();

// ==========================================================
// AI 剧本自动修正 & Diff 对比模块
// ==========================================================
(function initStoryFixer() {
  const fixBtnArea    = document.getElementById('fixButtonArea');
  const autoFixBtn    = document.getElementById('autoFixBtn');
  const diffPanel     = document.getElementById('diffPanel');
  const diffSummary   = document.getElementById('diffSummary');
  const diffList      = document.getElementById('diffList');
  const applyAllBtn   = document.getElementById('applyAllFixes');
  const discardBtn    = document.getElementById('discardFixes');

  if (!fixBtnArea || !autoFixBtn) return;

  // 缓存当前检查结果和修正结果
  let lastReport = null;
  let lastFixResult = null;  // { fixed_story, changes }

  // ─── 暴露接口给一致性检查模块，当检查完成时调用 ───
  window._storyFixerShowButton = function(report) {
    lastReport = report;
    lastFixResult = null;
    diffPanel.classList.add('hidden');
    diffList.innerHTML = '';

    // 只有当存在 error 或 warning 时才显示修正按钮
    const issues = report.issues || [];
    const hasFixable = issues.some(i => i.severity === 'error' || i.severity === 'warning');
    if (hasFixable) {
      fixBtnArea.classList.remove('hidden');
    } else {
      fixBtnArea.classList.add('hidden');
    }
  };

  window._storyFixerHide = function() {
    fixBtnArea.classList.add('hidden');
    diffPanel.classList.add('hidden');
    lastReport = null;
    lastFixResult = null;
  };

  // ─── AI 自动修正 ───
  autoFixBtn.addEventListener('click', async () => {
    if (!lastReport || !editorStory) return;

    const characterId = getSelectedCharacterId();
    if (!characterId) {
      alert('请先选择一个角色');
      return;
    }

    // 获取一致性检查使用的 provider
    const providerSelect = document.getElementById('consistencyProvider');
    const provider = providerSelect ? providerSelect.value : 'claude';

    autoFixBtn.disabled = true;
    autoFixBtn.textContent = '⏳ AI 修正中...';

    try {
      const resp = await fetch('/api/fix-story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          character_id: characterId,
          provider: provider,
          story: editorStory,
          report: lastReport
        })
      });

      const result = await resp.json();
      if (!result.success) throw new Error(result.error || '修正失败');

      lastFixResult = {
        fixed_story: result.fixed_story,
        changes: result.changes || []
      };

      renderDiffPanel(lastFixResult);

    } catch (e) {
      alert('AI 修正失败：' + e.message);
    } finally {
      autoFixBtn.disabled = false;
      autoFixBtn.textContent = '🔧 AI 自动修正';
    }
  });

  // ─── 渲染 Diff 对比面板 ───
  function renderDiffPanel(fixResult) {
    const changes = fixResult.changes || [];
    if (changes.length === 0) {
      diffSummary.textContent = 'AI 认为当前剧本无需修改。';
      diffList.innerHTML = '';
      diffPanel.classList.remove('hidden');
      return;
    }

    // 统计
    const errorCount = changes.filter(c => c.severity === 'error').length;
    const warnCount  = changes.filter(c => c.severity === 'warning').length;
    const infoCount  = changes.filter(c => c.severity === 'info').length;
    diffSummary.innerHTML = `共 <strong>${changes.length}</strong> 处修改` +
      (errorCount ? ` · <span style="color:#ff5252">错误修正 ${errorCount}</span>` : '') +
      (warnCount  ? ` · <span style="color:#ffab40">警告修正 ${warnCount}</span>` : '') +
      (infoCount  ? ` · <span style="color:#69f0ae">建议优化 ${infoCount}</span>` : '') +
      ` — 可逐项接受/拒绝，或全部应用`;

    diffList.innerHTML = changes.map((change, idx) => {
      const sevLabel = { error: 'ERROR', warning: 'WARNING', info: 'INFO' }[change.severity] || 'INFO';
      return `
        <div class="diff-item" data-idx="${idx}">
          <div class="diff-item-header">
            <span class="diff-badge node-badge">${_esc(change.node_id || '—')}</span>
            <span class="diff-badge field-badge">${_esc(change.field || '—')}</span>
            <span class="diff-badge severity-${change.severity || 'info'}">${sevLabel}</span>
          </div>
          <div class="diff-reason">${_esc(change.reason || '')}</div>
          <div class="diff-content">
            <div class="diff-row">
              <span class="diff-label original">旧</span>
              <span class="diff-text original-text">${_esc(change.original || '（空）')}</span>
            </div>
            <div class="diff-row">
              <span class="diff-label fixed">新</span>
              <span class="diff-text fixed-text">${_esc(change.fixed || '（空）')}</span>
            </div>
          </div>
          <div class="diff-item-actions">
            <button class="diff-accept-btn" data-idx="${idx}">✅ 接受</button>
            <button class="diff-reject-btn" data-idx="${idx}">❌ 拒绝</button>
          </div>
          <div class="diff-item-status"></div>
        </div>
      `;
    }).join('');

    diffPanel.classList.remove('hidden');

    // 绑定逐项按钮
    diffList.querySelectorAll('.diff-accept-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.idx);
        const item = diffList.querySelector(`.diff-item[data-idx="${idx}"]`);
        item.classList.remove('rejected');
        item.classList.add('accepted');
        item.querySelector('.diff-item-status').textContent = '✅ 已接受';
      });
    });
    diffList.querySelectorAll('.diff-reject-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.idx);
        const item = diffList.querySelector(`.diff-item[data-idx="${idx}"]`);
        item.classList.remove('accepted');
        item.classList.add('rejected');
        item.querySelector('.diff-item-status').textContent = '❌ 已拒绝';
      });
    });
  }

  // ─── 全部应用 ───
  applyAllBtn.addEventListener('click', () => {
    if (!lastFixResult || !lastFixResult.changes) return;

    const changes = lastFixResult.changes;
    let appliedCount = 0;

    changes.forEach((change, idx) => {
      const item = diffList.querySelector(`.diff-item[data-idx="${idx}"]`);
      // 跳过已明确拒绝的
      if (item && item.classList.contains('rejected')) return;

      // 应用修改到 editorStory
      const applied = applyChange(change);
      if (applied) {
        appliedCount++;
        if (item) {
          item.classList.add('accepted');
          item.querySelector('.diff-item-status').textContent = '✅ 已应用';
        }
      }
    });

    // 刷新流程树
    renderFlowTree();

    // 标记为已修改
    showStatus(`已应用 ${appliedCount} 处修正，记得保存！`, 'success');

    // 更新按钮
    applyAllBtn.textContent = `✅ 已应用 ${appliedCount} 处`;
    applyAllBtn.disabled = true;
    setTimeout(() => {
      applyAllBtn.textContent = '✅ 全部应用';
      applyAllBtn.disabled = false;
    }, 3000);
  });

  // ─── 放弃修正 ───
  discardBtn.addEventListener('click', () => {
    if (!confirm('确定放弃所有修正吗？')) return;
    diffPanel.classList.add('hidden');
    diffList.innerHTML = '';
    lastFixResult = null;
    showStatus('已放弃修正', 'info');
  });

  // ─── 应用单条修改 ───
  function applyChange(change) {
    if (!editorStory || !editorStory.nodes) return false;

    const nodeId = change.node_id;
    const field = change.field;
    const fixedVal = change.fixed;

    if (!nodeId || !editorStory.nodes[nodeId]) return false;

    const node = editorStory.nodes[nodeId];

    // 处理 choices[N].text 格式
    const choiceMatch = field.match(/^choices\[(\d+)\]\.text$/);
    if (choiceMatch) {
      const choiceIdx = parseInt(choiceMatch[1]);
      if (node.choices && node.choices[choiceIdx]) {
        node.choices[choiceIdx].text = fixedVal;
        return true;
      }
      return false;
    }

    // 普通字段
    if (field in node || ['subtitle', 'seedance_prompt', 'endingTitle', 'endingScore'].includes(field)) {
      node[field] = fixedVal;
      return true;
    }

    return false;
  }

  // ─── 工具函数 ───
  function _esc(str) {
    if (!str) return '';
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
})();

// ==========================================================
// Seedance 提示词翻译模块
// ==========================================================
(function initSeedanceTranslator() {
  const input    = document.getElementById('seedanceInput');
  const btn      = document.getElementById('seedanceTranslateBtn');
  const transDiv = document.getElementById('seedanceTranslation');

  if (!btn || !input || !transDiv) return;

  // 翻译缓存（避免重复调 API）
  const cache = {};

  btn.addEventListener('click', async () => {
    const text = input.value.trim();
    if (!text) {
      transDiv.innerHTML = '<span class="translate-label">📝 请先输入英文提示词</span>';
      transDiv.classList.remove('hidden');
      return;
    }

    // 如果已展开且内容未变，切换折叠
    if (!transDiv.classList.contains('hidden') && transDiv.dataset.srcText === text) {
      transDiv.classList.add('hidden');
      return;
    }

    // 检查缓存
    if (cache[text]) {
      showTranslation(cache[text], text);
      return;
    }

    // 调用翻译 API
    btn.disabled = true;
    btn.textContent = '⏳ 翻译中...';
    transDiv.innerHTML = '<span class="translate-label">🔄 正在翻译...</span>';
    transDiv.classList.remove('hidden');

    try {
      // 优先用 gemini，快且便宜
      const providerSelect = document.getElementById('aiProviderSelect') || document.getElementById('consistencyProvider');
      let provider = 'gemini';
      if (providerSelect) {
        // 检查 gemini 是否可用
        const opt = providerSelect.querySelector('option[value="gemini"]');
        if (opt && opt.disabled) provider = providerSelect.value;
      }

      // 根据当前语言决定翻译方向
      const promptLang = window._getSeedanceLang ? window._getSeedanceLang() : 'zh';
      const targetLang = promptLang === 'zh' ? 'en' : 'zh';
      const resp = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, provider, target_lang: targetLang })
      });

      const result = await resp.json();
      if (!result.success) throw new Error(result.error || '翻译失败');

      cache[text] = result.translation;
      showTranslation(result.translation, text);

    } catch (e) {
      transDiv.innerHTML = `<span class="translate-label">❌ ${e.message}</span>`;
    } finally {
      btn.disabled = false;
      const lang = window._getSeedanceLang ? window._getSeedanceLang() : 'zh';
      btn.innerHTML = '🌐 <span id="translateBtnText">' + (lang === 'zh' ? '查看英文翻译' : '查看中文翻译') + '</span>';
    }
  });

  function showTranslation(translation, srcText) {
    transDiv.dataset.srcText = srcText;
    const targetLang2 = window._getSeedanceLang ? (window._getSeedanceLang() === 'zh' ? 'en' : 'zh') : 'zh';
    const flagLabel = targetLang2 === 'zh' ? '🇨🇳 中文翻译' : '🇬🇧 English Translation';
    transDiv.innerHTML = `<span class="translate-label">${flagLabel}</span>${escHtml(translation)}`;
    transDiv.classList.remove('hidden');
  }

  function escHtml(str) {
    if (!str) return '';
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }
})();

// ==========================================================
// Seedance 提示词语言切换 + 参考素材管理
// ==========================================================
(function initSeedanceEnhancements() {
  // ─── 语言切换 ───
  const langToggle = document.getElementById('seedanceLangToggle');
  const seedanceInput = document.getElementById('seedanceInput');
  const translateBtn = document.getElementById('seedanceTranslateBtn');
  const translateBtnText = document.getElementById('translateBtnText');
  
  if (!langToggle || !seedanceInput) return;

  // 从 localStorage 读取偏好，默认中文
  let currentLang = localStorage.getItem('seedance_prompt_lang') || 'zh';
  applyLang(currentLang);

  langToggle.addEventListener('click', () => {
    currentLang = currentLang === 'zh' ? 'en' : 'zh';
    localStorage.setItem('seedance_prompt_lang', currentLang);
    applyLang(currentLang);
  });

  function applyLang(lang) {
    langToggle.dataset.lang = lang;
    // 高亮当前选项
    langToggle.querySelectorAll('.lang-opt').forEach(opt => {
      opt.classList.toggle('active', opt.dataset.val === lang);
    });
    // 更新 placeholder
    if (lang === 'zh') {
      seedanceInput.placeholder = '第一人称视角推门进入赛博朋克酒吧。@角色参考图 一个金发女性身穿红黑束身裙转过身来，语气温柔带着一丝害羞："指挥官……没想到你会来。" 声音：温柔的女中音，轻柔的，略带紧张的气息。';
      if (translateBtnText) translateBtnText.textContent = '查看英文翻译';
    } else {
      seedanceInput.placeholder = 'First-person POV entering a cyberpunk bar. @character_ref A woman with golden hair in a red-black corset dress turns around, voice soft and shy: "Commander... I didn\'t expect you here." Voice: warm alto, gentle, slightly breathless.';
      if (translateBtnText) translateBtnText.textContent = '查看中文翻译';
    }
  }

  // 公开获取当前语言的函数
  window._getSeedanceLang = () => localStorage.getItem('seedance_prompt_lang') || 'zh';

  // ─── 参考素材面板 ───
  const refsToggle = document.getElementById('seedanceRefsToggle');
  const refsBody = document.getElementById('seedanceRefsBody');

  if (refsToggle && refsBody) {
    refsToggle.addEventListener('click', () => {
      const hidden = refsBody.classList.toggle('hidden');
      refsToggle.textContent = hidden ? '展开' : '收起';
    });
  }

  // 素材槽位数据存储（per-node）
  // 结构: { character: { file: File|null, url: '' }, scene: {...}, firstframe: {...} }
  window._seedanceRefs = {};

  // 初始化每个槽位
  document.querySelectorAll('.ref-slot-drop').forEach(dropZone => {
    const slot = dropZone.dataset.slot;
    const fileInput = dropZone.querySelector('.ref-file-input');
    const preview = dropZone.querySelector('.ref-slot-preview');
    const placeholder = dropZone.querySelector('.ref-slot-placeholder');

    // 点击触发文件选择
    dropZone.addEventListener('click', (e) => {
      if (e.target.closest('.ref-remove-btn')) return;
      fileInput.click();
    });

    // 拖拽
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-over'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
      if (e.dataTransfer.files.length) handleRefFile(slot, e.dataTransfer.files[0]);
    });

    // 文件选择
    fileInput.addEventListener('change', (e) => {
      if (e.target.files.length) handleRefFile(slot, e.target.files[0]);
      fileInput.value = ''; // reset
    });
  });

  function handleRefFile(slot, file) {
    if (!file || !file.type.startsWith('image/')) return;
    
    if (!window._seedanceRefs) window._seedanceRefs = {};
    window._seedanceRefs[slot] = { file, url: '' };

    const dropZone = document.querySelector(`.ref-slot-drop[data-slot="${slot}"]`);
    const preview = dropZone.querySelector('.ref-slot-preview');
    const placeholder = dropZone.querySelector('.ref-slot-placeholder');

    const reader = new FileReader();
    reader.onload = (e) => {
      preview.innerHTML = `
        <img src="${e.target.result}" class="ref-thumb" />
        <span class="ref-file-name">${file.name}</span>
        <button class="ref-remove-btn" data-slot="${slot}" title="移除">✕</button>
      `;
      preview.classList.remove('hidden');
      placeholder.classList.add('hidden');

      // 绑定移除
      preview.querySelector('.ref-remove-btn').addEventListener('click', (ev) => {
        ev.stopPropagation();
        removeRef(slot);
      });
    };
    reader.readAsDataURL(file);
  }

  function removeRef(slot) {
    if (window._seedanceRefs) delete window._seedanceRefs[slot];
    const dropZone = document.querySelector(`.ref-slot-drop[data-slot="${slot}"]`);
    const preview = dropZone.querySelector('.ref-slot-preview');
    const placeholder = dropZone.querySelector('.ref-slot-placeholder');
    preview.innerHTML = '';
    preview.classList.add('hidden');
    placeholder.classList.remove('hidden');
  }

  // 加载已有节点的参考素材（从 node.seedance_refs）
  window._loadSeedanceRefs = function(node) {
    // 清空所有槽位
    ['character', 'scene', 'firstframe'].forEach(removeRef);
    window._seedanceRefs = {};

    const refs = node.seedance_refs || {};
    for (const [slot, data] of Object.entries(refs)) {
      if (data && data.url) {
        window._seedanceRefs[slot] = { file: null, url: data.url };
        const dropZone = document.querySelector(`.ref-slot-drop[data-slot="${slot}"]`);
        if (!dropZone) continue;
        const preview = dropZone.querySelector('.ref-slot-preview');
        const placeholder = dropZone.querySelector('.ref-slot-placeholder');
        preview.innerHTML = `
          <img src="/${data.url}" class="ref-thumb" />
          <span class="ref-file-name">${data.url.split('/').pop()}</span>
          <button class="ref-remove-btn" data-slot="${slot}" title="移除">✕</button>
        `;
        preview.classList.remove('hidden');
        placeholder.classList.add('hidden');
        preview.querySelector('.ref-remove-btn').addEventListener('click', (ev) => {
          ev.stopPropagation();
          removeRef(slot);
        });
      }
    }
  };

  // 收集参考素材数据（保存时调用）
  window._collectSeedanceRefs = function() {
    const result = {};
    for (const [slot, data] of Object.entries(window._seedanceRefs || {})) {
      if (data.file || data.url) {
        result[slot] = { file: data.file, url: data.url };
      }
    }
    return result;
  };

})();


// ==========================================================
// 节点编辑弹窗 — Tab 切换 + 关闭逻辑
// ==========================================================
(function initNodeEditorModal() {
  // Tab 切换
  document.querySelectorAll('.node-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      _switchNodeTab(tab.dataset.tab);
    });
  });

  // 关闭按钮（取消）— 保存数据后仅关闭弹窗，保留节点选中状态
  const cancelBtn = document.getElementById('closeNodeEditorCancel');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      if (typeof collectNodeEditorData === 'function') collectNodeEditorData();
      const modal = document.getElementById('nodeEditorModal');
      if (modal) modal.classList.add('hidden');
    });
  }

  // 点击 overlay 外部关闭
  const modal = document.getElementById('nodeEditorModal');
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        // 先保存数据再关闭
        if (typeof collectNodeEditorData === 'function') collectNodeEditorData();
        modal.classList.add('hidden');
      }
    });
  }

  // Mini 触发区的编辑按钮
  const openBtn = document.getElementById('openNodeEditorModal');
  if (openBtn) {
    openBtn.addEventListener('click', () => {
      const modal = document.getElementById('nodeEditorModal');
      if (modal) modal.classList.remove('hidden');
      _switchNodeTab('tab-basic');
    });
  }
})();

window._switchNodeTab = function(tabId) {
  // 切换前自动保存当前 tab 的数据
  if (typeof collectNodeEditorData === 'function') collectNodeEditorData();

  document.querySelectorAll('.node-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === tabId);
  });
  document.querySelectorAll('.node-tab-panel').forEach(p => {
    p.classList.toggle('active', p.id === tabId);
  });
};
