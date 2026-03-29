// ===== DOM 元素引用 =====
const uploadZone = document.getElementById('uploadZone');
const fileInput = document.getElementById('fileInput');
const fileSwitch = document.getElementById('fileSwitch');
const playerZone = document.getElementById('playerZone');
const video = document.getElementById('video');
const progressContainer = document.getElementById('progressContainer');
const progressFill = document.getElementById('progressFill');
const progressInput = document.getElementById('progressInput');
const timeDisplay = document.getElementById('timeDisplay');
const btnPlay = document.getElementById('btnPlay');
const btnPrevFrame = document.getElementById('btnPrevFrame');
const btnNextFrame = document.getElementById('btnNextFrame');
const btnLastFrame = document.getElementById('btnLastFrame');
const btnCapture = document.getElementById('btnCapture');
const historyZone = document.getElementById('historyZone');
const historyGrid = document.getElementById('historyGrid');
const captureCanvas = document.getElementById('captureCanvas');

// ===== 常量 =====
const FRAME_DURATION = 1 / 30; // 每帧时长（约30fps）

// ===== 截图历史记录 =====
const captureHistory = [];

// ===== 视频加载相关 =====

/** 从 File 对象加载视频到播放器 */
const loadVideo = (file) => {
  // 释放之前的 ObjectURL，避免内存泄漏
  if (video.src && video.src.startsWith('blob:')) {
    URL.revokeObjectURL(video.src);
  }
  const url = URL.createObjectURL(file);
  video.src = url;
  video.load();

  // 视频元数据加载完成后，显示播放器区域
  video.addEventListener('loadedmetadata', () => {
    uploadZone.classList.add('hidden');
    playerZone.classList.remove('hidden');
    updateTimeDisplay();
  }, { once: true });
};

/** 处理文件选择（从 input 或拖拽） */
const handleFileSelect = (file) => {
  if (file && file.type.startsWith('video/')) {
    loadVideo(file);
  }
};

// 点击选择视频按钮
fileInput.addEventListener('change', (e) => {
  handleFileSelect(e.target.files[0]);
});

// 切换视频按钮
fileSwitch.addEventListener('change', (e) => {
  handleFileSelect(e.target.files[0]);
  e.target.value = ''; // 重置 input，允许重复选择同一文件
});

// ===== 拖拽上传 =====

/** 阻止默认行为并添加拖拽高亮 */
const handleDragOver = (e) => {
  e.preventDefault();
  e.stopPropagation();
  uploadZone.classList.add('drag-over');
};

const handleDragLeave = (e) => {
  e.preventDefault();
  e.stopPropagation();
  uploadZone.classList.remove('drag-over');
};

/** 拖拽放下时获取文件 */
const handleDrop = (e) => {
  e.preventDefault();
  e.stopPropagation();
  uploadZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  handleFileSelect(file);
};

// 拖拽事件绑定到整个页面，不仅是上传区域
document.body.addEventListener('dragover', handleDragOver);
document.body.addEventListener('dragleave', handleDragLeave);
document.body.addEventListener('drop', handleDrop);

// ===== 通过 URL 参数加载视频 =====

/** 从 URL 路径直接加载视频（用于编辑器跳转） */
const loadVideoFromUrl = (videoPath, seekToEnd) => {
  // 相对于 framesnap 目录，视频在 ../../videos/xxx.mp4
  const resolvedPath = '../../' + videoPath;
  video.src = resolvedPath;
  video.load();

  video.addEventListener('loadedmetadata', () => {
    uploadZone.classList.add('hidden');
    playerZone.classList.remove('hidden');
    updateTimeDisplay();

    if (seekToEnd) {
      // 跳到最后一帧（减去一帧的时长，确保不超出）
      video.currentTime = Math.max(video.duration - FRAME_DURATION, 0);
      video.pause();
    }
  }, { once: true });

  video.addEventListener('error', () => {
    console.error('无法加载视频：', resolvedPath);
  }, { once: true });
};

/** 检查 URL 参数并自动加载视频 */
(() => {
  const params = new URLSearchParams(window.location.search);
  const videoParam = params.get('video');
  if (videoParam) {
    const seekToEnd = params.get('seek') === 'end';
    loadVideoFromUrl(videoParam, seekToEnd);
  }
})();

// ===== 跳到末帧 =====

/** 跳转到视频最后一帧 */
const seekToLastFrame = () => {
  if (!video.duration) return;
  video.pause();
  video.currentTime = Math.max(video.duration - FRAME_DURATION, 0);
  updateProgress();
};

btnLastFrame.addEventListener('click', seekToLastFrame);

// ===== 时间格式化 =====

/** 将秒数格式化为 mm:ss.mmm */
const formatTime = (seconds) => {
  if (isNaN(seconds) || seconds < 0) return '00:00.000';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
};

/** 更新时间显示 */
const updateTimeDisplay = () => {
  const current = formatTime(video.currentTime);
  const total = formatTime(video.duration);
  timeDisplay.textContent = `${current} / ${total}`;
};

// ===== 进度条 =====

/** 更新进度条填充宽度 */
const updateProgress = () => {
  if (video.duration > 0) {
    const percent = (video.currentTime / video.duration) * 100;
    progressFill.style.width = `${percent}%`;
    progressInput.value = (video.currentTime / video.duration) * 1000;
  }
  updateTimeDisplay();
};

// 视频播放时持续更新进度条
video.addEventListener('timeupdate', updateProgress);

/** 拖动进度条时跳转到对应时间 */
progressInput.addEventListener('input', (e) => {
  if (video.duration > 0) {
    const ratio = e.target.value / 1000;
    video.currentTime = ratio * video.duration;
    updateProgress();
  }
});

// ===== 播放控制 =====

/** 切换播放/暂停状态 */
const togglePlay = () => {
  if (video.paused) {
    video.play();
  } else {
    video.pause();
  }
};

/** 更新播放按钮图标 */
const updatePlayButton = () => {
  btnPlay.textContent = video.paused ? '\u25B6' : '\u275A\u275A';
};

video.addEventListener('play', updatePlayButton);
video.addEventListener('pause', updatePlayButton);

btnPlay.addEventListener('click', togglePlay);

// ===== 逐帧控制 =====

/** 前进一帧（约1/30秒） */
const nextFrame = () => {
  video.pause();
  video.currentTime = Math.min(video.currentTime + FRAME_DURATION, video.duration);
  updateProgress();
};

/** 后退一帧（约1/30秒） */
const prevFrame = () => {
  video.pause();
  video.currentTime = Math.max(video.currentTime - FRAME_DURATION, 0);
  updateProgress();
};

btnNextFrame.addEventListener('click', nextFrame);
btnPrevFrame.addEventListener('click', prevFrame);

// ===== 截图功能 =====

/** 生成截图文件名：frame_时分秒毫秒.png */
const generateFilename = () => {
  const t = video.currentTime;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  const ms = Math.floor((t % 1) * 1000);
  return `frame_${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}${String(s).padStart(2, '0')}${String(ms).padStart(3, '0')}.png`;
};

/** 用 Canvas 抓取当前帧并导出为 PNG */
const captureFrame = () => {
  if (!video.src || video.readyState < 2) return; // 视频未就绪则跳过

  // 暂停视频
  video.pause();

  // 以视频原始分辨率设置 Canvas 尺寸
  captureCanvas.width = video.videoWidth;
  captureCanvas.height = video.videoHeight;

  // 绘制当前帧到 Canvas
  const ctx = captureCanvas.getContext('2d');
  ctx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);

  // 导出为 PNG 数据
  const dataURL = captureCanvas.toDataURL('image/png');
  const filename = generateFilename();

  // 自动下载
  downloadImage(dataURL, filename);

  // 添加到截图历史
  addToHistory(dataURL, filename);

  // 截图按钮闪光动画
  btnCapture.classList.add('flash');
  setTimeout(() => btnCapture.classList.remove('flash'), 300);
};

/** 触发图片下载 */
const downloadImage = (dataURL, filename) => {
  const link = document.createElement('a');
  link.href = dataURL;
  link.download = filename;
  link.click();
};

/** 将截图添加到历史记录区域 */
const addToHistory = (dataURL, filename) => {
  captureHistory.push({ dataURL, filename });

  // 显示历史区域
  historyZone.classList.remove('hidden');

  // 创建缩略图卡片
  const item = document.createElement('div');
  item.className = 'history-item';
  item.title = `点击重新下载：${filename}`;
  item.innerHTML = `
    <img src="${dataURL}" alt="${filename}">
    <div class="history-item-info">${filename}</div>
  `;

  // 点击缩略图重新下载
  item.addEventListener('click', () => {
    downloadImage(dataURL, filename);
  });

  // 新截图插入到最前面
  historyGrid.insertBefore(item, historyGrid.firstChild);
};

btnCapture.addEventListener('click', captureFrame);

// ===== 键盘快捷键 =====

document.addEventListener('keydown', (e) => {
  // 如果视频未加载，忽略快捷键
  if (playerZone.classList.contains('hidden')) return;

  // 防止在输入框中触发快捷键
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;

  switch (e.code) {
    case 'Space': // 空格：播放/暂停
      e.preventDefault();
      togglePlay();
      break;
    case 'ArrowLeft': // 左箭头：后退1帧
      e.preventDefault();
      prevFrame();
      break;
    case 'ArrowRight': // 右箭头：前进1帧
      e.preventDefault();
      nextFrame();
      break;
    case 'KeyS': // S键：截图
      e.preventDefault();
      captureFrame();
      break;
    case 'End': // End键：跳到末帧
      e.preventDefault();
      seekToLastFrame();
      break;
  }
});

// ===== 点击上传区域也能触发文件选择 =====
uploadZone.addEventListener('click', (e) => {
  if (e.target !== fileInput && !e.target.closest('.upload-btn')) {
    fileInput.click();
  }
});
