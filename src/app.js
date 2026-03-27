// ==========================================================
// CyberDate — 游戏核心逻辑
// 通过 story.json 驱动剧情分支，控制视频、字幕、选项、结算
// ==========================================================

// 全局状态变量
let storyData = null;      // 从 story.json 加载的完整剧情数据
let currentNode = null;    // 当前播放的节点对象
let typingTimer = null;    // 打字机效果的定时器 ID，用于取消

// DOM 元素引用
const loadingScreen   = document.getElementById('loadingScreen');
const gameContainer   = document.getElementById('gameContainer');
const gameVideo       = document.getElementById('gameVideo');
const videoPlaceholder= document.getElementById('videoPlaceholder');
const subtitleArea    = document.getElementById('subtitleArea');
const subtitleText    = document.getElementById('subtitleText');
const choicesArea     = document.getElementById('choicesArea');
const endingScreen    = document.getElementById('endingScreen');
const endingTitle     = document.getElementById('endingTitle');
const endingScore     = document.getElementById('endingScore');
const endingSubtitle  = document.getElementById('endingSubtitle');
const restartBtn      = document.getElementById('restartBtn');

// ----------------------------------------------------------
// 入口：页面加载完成后启动游戏
// ----------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  loadStory();
});

// ----------------------------------------------------------
// loadStory — 通过 fetch 加载 story.json，解析后启动第一个节点
// ----------------------------------------------------------
function loadStory() {
  fetch('story.json')
    .then((response) => {
      if (!response.ok) {
        throw new Error('无法加载 story.json，请检查文件是否存在');
      }
      return response.json();
    })
    .then((data) => {
      storyData = data;
      // 加载画面最少显示 2 秒，提供加载动画时间
      setTimeout(() => {
        hideLoadingScreen();
        playNode(storyData.startNode);
      }, 2000);
    })
    .catch((error) => {
      console.error('剧情加载失败：', error);
      showLoadingError();
    });
}

// ----------------------------------------------------------
// hideLoadingScreen — 隐藏加载画面，显示游戏主体
// ----------------------------------------------------------
function hideLoadingScreen() {
  loadingScreen.classList.add('hidden');
  gameContainer.classList.remove('hidden');
}

// ----------------------------------------------------------
// showLoadingError — 加载失败时在加载画面显示错误提示
// ----------------------------------------------------------
function showLoadingError() {
  const loadingText = document.querySelector('.loading-text');
  if (loadingText) {
    loadingText.textContent = '[ 错误：story.json 加载失败，请用本地服务器运行 ]';
    loadingText.style.color = '#ff3366';
  }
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
    if (currentNode.isEnding) {
      // 结局节点：显示结算画面
      setTimeout(() => {
        showEnding(currentNode);
      }, 800);
    } else if (currentNode.autoNext) {
      // 自动跳转节点：延迟 1.2 秒后自动进入下一节点
      setTimeout(() => {
        playNode(currentNode.autoNext);
      }, 1200);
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

// --- 以下为界面显示/隐藏的辅助函数 ---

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
