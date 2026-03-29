// ==========================================================
// CyberDate — 游戏核心逻辑（app.js）
// 负责：视频播放、打字机字幕、选项分支、结算画面
// 通过 startGame(storyData) / stopGame() 被 editor.js 控制
// ==========================================================

// 游戏内部状态
let storyData = null;      // 当前运行的剧情数据
let currentNode = null;    // 当前节点对象
let currentNodeId = null;  // 当前节点 ID（用于重播）
let typingTimer = null;    // 打字机定时器 ID
let autoPlayMode = false;  // 自动播放模式：true=自动跳转，false=需点击继续

// DOM 元素引用（游戏区内部元素）
const gameVideo        = document.getElementById('gameVideo');
const videoPlaceholder = document.getElementById('videoPlaceholder');
const subtitleArea     = document.getElementById('subtitleArea');
const subtitleText     = document.getElementById('subtitleText');
const choicesArea      = document.getElementById('choicesArea');
const endingScreen     = document.getElementById('endingScreen');
const endingTitle      = document.getElementById('endingTitle');
const endingScore      = document.getElementById('endingScore');
const endingSubtitle   = document.getElementById('endingSubtitle');
const restartBtn       = document.getElementById('restartBtn');
const replayBtn        = document.getElementById('replayBtn');

// ----------------------------------------------------------
// startGame — 由 editor.js 调用，传入剧情数据并启动游戏
// ----------------------------------------------------------
function startGame(story) {
  storyData = JSON.parse(JSON.stringify(story)); // 深拷贝，防止游戏修改影响编辑器
  resetGameUI();
  playNode(storyData.startNode);
}

// ----------------------------------------------------------
// stopGame — 由 editor.js 调用，停止游戏并重置状态
// ----------------------------------------------------------
function stopGame() {
  // 停止视频
  gameVideo.pause();
  gameVideo.src = '';
  gameVideo.removeEventListener('ended', onVideoEnd);

  // 清除打字机定时器
  if (typingTimer !== null) {
    clearTimeout(typingTimer);
    typingTimer = null;
  }

  resetGameUI();
  storyData = null;
  currentNode = null;
}

// ----------------------------------------------------------
// resetGameUI — 重置游戏界面到初始状态
// ----------------------------------------------------------
function resetGameUI() {
  hideSubtitle();
  hideChoices();
  hideEnding();
  subtitleText.classList.remove('typing-done');
  videoPlaceholder.classList.add('hidden');
  gameVideo.classList.remove('hidden');
}

// ----------------------------------------------------------
// playNode — 根据节点 ID 播放对应视频，视频结束后触发字幕
// ----------------------------------------------------------
function playNode(nodeId) {
  const node = storyData.nodes[nodeId];
  if (!node) {
    console.error('找不到节点：', nodeId);
    return;
  }

  currentNode = node;
  currentNodeId = nodeId;

  // 隐藏重播按钮
  replayBtn.classList.add('hidden');

  // 重置界面状态
  hideSubtitle();
  hideChoices();
  hideEnding();
  subtitleText.classList.remove('typing-done');

  // 尝试加载视频
  gameVideo.src = node.video;
  gameVideo.load();

  gameVideo.play().then(() => {
    // 视频成功播放，隐藏占位符
    videoPlaceholder.classList.add('hidden');
    gameVideo.classList.remove('hidden');
  }).catch(() => {
    // 视频文件不存在或加载失败，显示占位符，直接触发字幕
    gameVideo.classList.add('hidden');
    videoPlaceholder.classList.remove('hidden');
    onVideoEnd();
  });

  // 移除旧的 ended 监听，防止重复触发
  gameVideo.removeEventListener('ended', onVideoEnd);
  gameVideo.addEventListener('ended', onVideoEnd);
}

// ----------------------------------------------------------
// onVideoEnd — 视频播放结束时的回调：显示字幕并开始打字机效果
// ----------------------------------------------------------
function onVideoEnd() {
  showSubtitle();
  typewriterEffect(currentNode.subtitle, () => {
    // 打字机效果完成后，标记完成，根据节点类型决定下一步
    subtitleText.classList.add('typing-done');
    // 显示重播按钮（结局节点除外）
    if (!currentNode.isEnding) {
      replayBtn.classList.remove('hidden');
    }
    if (currentNode.isEnding) {
      // 结局节点：显示结算画面
      setTimeout(() => {
        showEnding(currentNode);
      }, 800);
    } else if (currentNode.autoNext) {
      if (autoPlayMode) {
        // 自动模式：延迟后自动跳转
        setTimeout(() => {
          playNode(currentNode.autoNext);
        }, 1200);
      } else {
        // 手动模式：显示"点击继续"按钮
        showContinueButton(currentNode.autoNext);
      }
    } else {
      // 普通节点：显示选项按钮
      showChoices(currentNode.choices);
    }
  });
}

// ----------------------------------------------------------
// typewriterEffect — 打字机效果：逐字显示文字，完成后执行回调
// ----------------------------------------------------------
function typewriterEffect(text, onComplete) {
  // 清除上一次的打字机定时器（防止重叠）
  if (typingTimer !== null) {
    clearTimeout(typingTimer);
    typingTimer = null;
  }

  subtitleText.textContent = '';
  let charIndex = 0;
  const typingSpeed = 60; // 毫秒/字，数值越小越快

  function typeNextChar() {
    if (charIndex < text.length) {
      subtitleText.textContent += text[charIndex];
      charIndex++;
      typingTimer = setTimeout(typeNextChar, typingSpeed);
    } else {
      // 所有字符显示完毕，执行回调
      typingTimer = null;
      if (typeof onComplete === 'function') {
        onComplete();
      }
    }
  }

  typeNextChar();
}

// ----------------------------------------------------------
// showContinueButton — 显示"点击继续"按钮，用于 autoNext 节点
// ----------------------------------------------------------
function showContinueButton(nextNodeId) {
  choicesArea.innerHTML = '';
  const btn = document.createElement('button');
  btn.classList.add('choice-btn', 'continue-btn');
  btn.textContent = '点击继续';
  btn.addEventListener('click', () => {
    playNode(nextNodeId);
  });
  choicesArea.appendChild(btn);
  choicesArea.classList.remove('hidden');
}

// ----------------------------------------------------------
// showChoices — 渲染选项按钮，每个按钮绑定跳转事件
// ----------------------------------------------------------
function showChoices(choices) {
  choicesArea.innerHTML = ''; // 清除旧按钮

  choices.forEach((choice, index) => {
    const btn = document.createElement('button');
    btn.classList.add('choice-btn');
    btn.textContent = choice.text;
    // 每个按钮延迟出现，营造依次弹出的效果
    btn.style.animationDelay = `${index * 0.15}s`;

    btn.addEventListener('click', () => {
      playNode(choice.next);
    });

    choicesArea.appendChild(btn);
  });

  choicesArea.classList.remove('hidden');
}

// ----------------------------------------------------------
// showEnding — 显示结算画面，填入结局标题、评分、字幕
// ----------------------------------------------------------
function showEnding(node) {
  endingTitle.textContent = node.endingTitle || 'ENDING';
  // 没有评分字段时隐藏评分行
  if (node.endingScore) {
    endingScore.textContent = node.endingScore;
    endingScore.classList.remove('hidden');
  } else {
    endingScore.classList.add('hidden');
  }
  endingSubtitle.textContent = node.subtitle || '';
  endingScreen.classList.remove('hidden');
}

// ----------------------------------------------------------
// restartGame — 重新开始游戏：回到第一个节点
// ----------------------------------------------------------
function restartGame() {
  hideEnding();
  hideSubtitle();
  hideChoices();
  subtitleText.classList.remove('typing-done');
  playNode(storyData.startNode);
}

// --- 界面显示/隐藏辅助函数 ---

function showSubtitle() {
  subtitleArea.classList.remove('hidden');
}

function hideSubtitle() {
  subtitleArea.classList.add('hidden');
  subtitleText.textContent = '';
}

function hideChoices() {
  choicesArea.classList.add('hidden');
  choicesArea.innerHTML = '';
}

function hideEnding() {
  endingScreen.classList.add('hidden');
}

// ----------------------------------------------------------
// 绑定重新开始按钮的点击事件
// ----------------------------------------------------------
restartBtn.addEventListener('click', restartGame);


// ----------------------------------------------------------
// replayCurrentNode — 重播当前片段（视频 + 字幕）
// ----------------------------------------------------------
function replayCurrentNode() {
  if (!currentNodeId || !storyData) return;
  playNode(currentNodeId);
}

// 重播按钮点击事件
replayBtn.addEventListener('click', replayCurrentNode);

// R 键快捷键触发重播（仅游戏运行时生效）
document.addEventListener('keydown', (e) => {
  // 忽略输入框内的按键
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if (e.key === 'r' || e.key === 'R') {
    // 仅在重播按钮可见时生效
    if (!replayBtn.classList.contains('hidden')) {
      replayCurrentNode();
    }
  }
});
