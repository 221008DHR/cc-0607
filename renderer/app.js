// ── Pomodoro Timer App ────────────────────────────────────────────
// State, timer engine, task management, stats, and UI bindings.

// ═══════════════════════════════════════════════════════════════════
// DEFAULT SETTINGS
// ═══════════════════════════════════════════════════════════════════
const DEFAULT_SETTINGS = {
  workDuration: 25 * 60,
  shortBreakDuration: 5 * 60,
  longBreakDuration: 15 * 60,
  longBreakInterval: 4,
  autoStartBreak: true,
  autoStartPomodoro: false,
  soundEnabled: true,
  alwaysOnTop: false,
};

// ═══════════════════════════════════════════════════════════════════
// STATE
// ═══════════════════════════════════════════════════════════════════
const state = {
  mode: 'work',               // 'work' | 'shortBreak' | 'longBreak'
  timeLeft: DEFAULT_SETTINGS.workDuration,
  isRunning: false,
  sessionCount: 1,            // current work session number (1-based)
  totalPomodoros: 0,          // completed pomodoros today
  activeTaskId: null,
  settings: { ...DEFAULT_SETTINGS },
  tasks: [],
  stats: {},                  // { 'YYYY-MM-DD': { pomodoros, minutes } }
  timerInterval: null,
};

// ═══════════════════════════════════════════════════════════════════
// PERSISTENCE
// ═══════════════════════════════════════════════════════════════════
function loadData() {
  try {
    const saved = localStorage.getItem('pomodoro-state');
    if (saved) {
      const data = JSON.parse(saved);
      state.settings = { ...DEFAULT_SETTINGS, ...data.settings };
      state.tasks = data.tasks || [];
      state.stats = data.stats || {};
      state.alwaysOnTop = data.settings?.alwaysOnTop || false;
    }
  } catch (e) { /* ignore corrupt data */ }
}

function saveData() {
  try {
    localStorage.setItem('pomodoro-state', JSON.stringify({
      settings: state.settings,
      tasks: state.tasks,
      stats: state.stats,
    }));
  } catch (e) { /* ignore */ }
}

// ═══════════════════════════════════════════════════════════════════
// AUDIO — generate a pleasant chime with Web Audio API
// ═══════════════════════════════════════════════════════════════════
let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  return audioCtx;
}

function playChime() {
  if (!state.settings.soundEnabled) return;
  try {
    const ctx = getAudioContext();
    const now = ctx.currentTime;
    // Two-note chime: C5 → E5
    [523.25, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.3, now + i * 0.15);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.15 + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.15);
      osc.stop(now + i * 0.15 + 0.4);
    });
  } catch (e) { /* audio not available */ }
}

function playAlarm() {
  if (!state.settings.soundEnabled) return;
  try {
    const ctx = getAudioContext();
    const now = ctx.currentTime;
    // Three rapid notes: C5 → E5 → G5
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.4, now + i * 0.2);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.2 + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.2);
      osc.stop(now + i * 0.2 + 0.6);
    });
  } catch (e) { /* audio not available */ }
}

// ═══════════════════════════════════════════════════════════════════
// TIMER ENGINE
// ═══════════════════════════════════════════════════════════════════
function getModeDuration(mode) {
  switch (mode) {
    case 'work': return state.settings.workDuration;
    case 'shortBreak': return state.settings.shortBreakDuration;
    case 'longBreak': return state.settings.longBreakDuration;
    default: return state.settings.workDuration;
  }
}

function getModeLabel(mode) {
  switch (mode) {
    case 'work': return '工作中';
    case 'shortBreak': return '短休息';
    case 'longBreak': return '长休息';
    default: return '';
  }
}

function resetTimer() {
  stopTimer();
  state.timeLeft = getModeDuration(state.mode);
  updateTimerDisplay();
  updateProgressRing();
  updateTray();
}

function stopTimer() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  state.isRunning = false;
  updateToggleButton();
}

function startTimer() {
  if (state.isRunning) return;
  state.isRunning = true;
  updateToggleButton();
  updateTimerDisplay();

  state.timerInterval = setInterval(() => {
    state.timeLeft--;
    updateTimerDisplay();
    updateProgressRing();
    updateTray();

    if (state.timeLeft <= 0) {
      onTimerComplete();
    }
  }, 1000);
}

function toggleTimer() {
  if (state.isRunning) {
    pauseTimer();
  } else {
    startTimer();
  }
}

function pauseTimer() {
  stopTimer();
}

function onTimerComplete() {
  stopTimer();
  playAlarm();

  if (state.mode === 'work') {
    // Record completed pomodoro
    state.totalPomodoros++;
    state.sessionCount++;
    recordPomodoro();

    // Update active task
    if (state.activeTaskId) {
      const task = state.tasks.find(t => t.id === state.activeTaskId);
      if (task) {
        task.completedPomodoros++;
        if (task.completedPomodoros >= task.estimatedPomodoros) {
          task.done = true;
        }
      }
    }

    // Notify
    window.pomodoroAPI.sendNotification('🍅 番茄钟', '工作时间结束！该休息一下了。');

    // Determine next mode
    if (state.sessionCount > state.settings.longBreakInterval) {
      state.sessionCount = 1;
      switchMode('longBreak');
    } else {
      switchMode('shortBreak');
    }

    // Auto-start break?
    if (state.settings.autoStartBreak) {
      setTimeout(() => startTimer(), 500);
    }
  } else {
    // Break complete
    const breakLabel = state.mode === 'longBreak' ? '长休息' : '短休息';
    window.pomodoroAPI.sendNotification('☕ 番茄钟', `${breakLabel}结束！开始新的番茄吧。`);
    switchMode('work');

    // Auto-start pomodoro?
    if (state.settings.autoStartPomodoro) {
      setTimeout(() => startTimer(), 500);
    }
  }

  saveData();
  renderTasks();
  renderStats();
  updateTray();
}

function switchMode(mode) {
  state.mode = mode;
  state.timeLeft = getModeDuration(mode);
  updateTimerDisplay();
  updateProgressRing();
  updateModeButtons();
  updateToggleButton();
  updateTray();
}

function skipSession() {
  stopTimer();
  if (state.mode === 'work') {
    state.sessionCount++;
  }
  const nextMode = state.mode === 'work'
    ? (state.sessionCount > state.settings.longBreakInterval ? 'longBreak' : 'shortBreak')
    : 'work';

  if (state.mode === 'work' && nextMode === 'longBreak') {
    state.sessionCount = 1;
  }

  switchMode(nextMode);
  showToast(`已跳过 → ${getModeLabel(nextMode)}`);
}

// ═══════════════════════════════════════════════════════════════════
// STATS
// ═══════════════════════════════════════════════════════════════════
function getTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function recordPomodoro() {
  const key = getTodayKey();
  if (!state.stats[key]) {
    state.stats[key] = { pomodoros: 0, minutes: 0 };
  }
  state.stats[key].pomodoros++;
  state.stats[key].minutes += Math.floor(state.settings.workDuration / 60);
}

function getTodayStats() {
  const key = getTodayKey();
  return state.stats[key] || { pomodoros: 0, minutes: 0 };
}

// ═══════════════════════════════════════════════════════════════════
// IPC HELPERS
// ═══════════════════════════════════════════════════════════════════
function updateTray() {
  const min = Math.floor(state.timeLeft / 60);
  const sec = String(state.timeLeft % 60).padStart(2, '0');
  const label = getModeLabel(state.mode);
  const text = `${label} ${min}:${sec}`;
  if (window.pomodoroAPI) {
    window.pomodoroAPI.updateTray(text);
  }
}

// ═══════════════════════════════════════════════════════════════════
// TOAST
// ═══════════════════════════════════════════════════════════════════
let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2000);
}

// ═══════════════════════════════════════════════════════════════════
// RENDER: Timer
// ═══════════════════════════════════════════════════════════════════
function updateTimerDisplay() {
  const min = Math.floor(state.timeLeft / 60);
  const sec = state.timeLeft % 60;
  document.getElementById('timer-minutes').textContent = String(min).padStart(2, '0');
  document.getElementById('timer-seconds').textContent = String(sec).padStart(2, '0');

  const display = document.getElementById('timer-display');
  display.classList.toggle('paused', !state.isRunning);
}

function updateProgressRing() {
  const total = getModeDuration(state.mode);
  const progress = 1 - (state.timeLeft / total);
  const circumference = 2 * Math.PI * 90; // r=90
  const offset = circumference * (1 - progress);

  const ring = document.getElementById('progress-ring-fill');
  ring.style.strokeDasharray = `${circumference} ${circumference}`;
  ring.style.strokeDashoffset = offset;

  // Color class
  ring.classList.remove('work', 'break', 'long-break');
  if (state.mode === 'work') ring.classList.add('work');
  else if (state.mode === 'shortBreak') ring.classList.add('break');
  else ring.classList.add('long-break');
}

function updateToggleButton() {
  const btn = document.getElementById('btn-toggle');
  const icon = btn.querySelector('.btn-icon');
  if (state.isRunning) {
    icon.textContent = '⏸';
    btn.innerHTML = '<span class="btn-icon">⏸</span> 暂停';
    btn.classList.add('pause-state');
  } else {
    btn.innerHTML = '<span class="btn-icon">▶</span> 开始';
    btn.classList.remove('pause-state');
  }

  // Also update mode button active states for current mode if paused
  updateModeButtons();
}

function updateModeButtons() {
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.remove('active', 'break-mode', 'long-break-mode');
    if (btn.dataset.mode === state.mode) {
      btn.classList.add('active');
      if (state.mode === 'shortBreak') btn.classList.add('break-mode');
      if (state.mode === 'longBreak') btn.classList.add('long-break-mode');
    }
  });
}

// ═══════════════════════════════════════════════════════════════════
// RENDER: Tasks
// ═══════════════════════════════════════════════════════════════════
function renderTasks() {
  const list = document.getElementById('task-list');
  const countEl = document.getElementById('task-count');

  const activeTasks = state.tasks.filter(t => !t.done);
  const doneTasks = state.tasks.filter(t => t.done);

  countEl.textContent = `${state.tasks.length} 个任务`;

  list.innerHTML = [
    ...activeTasks.map(t => taskHTML(t)),
    ...doneTasks.map(t => taskHTML(t)),
  ].join('');

  // Attach event listeners
  list.querySelectorAll('.task-checkbox').forEach(el => {
    el.addEventListener('click', () => toggleTaskDone(el.dataset.id));
  });
  list.querySelectorAll('.task-delete').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteTask(el.dataset.id);
    });
  });
  list.querySelectorAll('.task-item').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('task-checkbox') || e.target.classList.contains('task-delete')) return;
      setActiveTask(el.dataset.id);
    });
  });
}

function taskHTML(task) {
  const isActive = task.id === state.activeTaskId;
  const doneClass = task.done ? ' done' : '';
  const activeClass = isActive && !task.done ? ' active' : '';
  return `
    <div class="task-item${doneClass}${activeClass}" data-id="${task.id}">
      <button class="task-checkbox" data-id="${task.id}" title="${task.done ? '取消完成' : '标记完成'}"></button>
      <div class="task-content">
        <div class="task-title">${escapeHTML(task.title)}</div>
        <div class="task-pomos">
          🍅 <span>${task.completedPomodoros}</span> / ${task.estimatedPomodoros}
        </div>
      </div>
      <button class="task-delete" data-id="${task.id}" title="删除">✕</button>
    </div>
  `;
}

function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function addTask() {
  const input = document.getElementById('task-input');
  const pomosInput = document.getElementById('task-pomos');
  const title = input.value.trim();
  if (!title) return;

  const estimatedPomodoros = Math.max(1, Math.min(20, parseInt(pomosInput.value) || 1));

  state.tasks.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title,
    estimatedPomodoros,
    completedPomodoros: 0,
    done: false,
    createdAt: Date.now(),
  });

  input.value = '';
  pomosInput.value = '1';
  saveData();
  renderTasks();
}

function toggleTaskDone(id) {
  const task = state.tasks.find(t => t.id === id);
  if (task) {
    task.done = !task.done;
    if (task.done && state.activeTaskId === id) {
      state.activeTaskId = null;
    }
    saveData();
    renderTasks();
  }
}

function deleteTask(id) {
  state.tasks = state.tasks.filter(t => t.id !== id);
  if (state.activeTaskId === id) {
    state.activeTaskId = null;
  }
  saveData();
  renderTasks();
}

function setActiveTask(id) {
  const task = state.tasks.find(t => t.id === id);
  if (task && task.done) return;
  state.activeTaskId = (state.activeTaskId === id) ? null : id;
  renderTasks();
}

// ═══════════════════════════════════════════════════════════════════
// RENDER: Stats
// ═══════════════════════════════════════════════════════════════════
function renderStats() {
  const today = getTodayStats();
  document.getElementById('stat-pomodoros').textContent = today.pomodoros;
  document.getElementById('stat-minutes').textContent = today.minutes;
  document.getElementById('stat-sessions').textContent = today.pomodoros;
  document.getElementById('stats-date').textContent = getTodayKey();
}

// ═══════════════════════════════════════════════════════════════════
// SETTINGS
// ═══════════════════════════════════════════════════════════════════
function openSettings() {
  document.getElementById('set-work').value = Math.floor(state.settings.workDuration / 60);
  document.getElementById('set-short-break').value = Math.floor(state.settings.shortBreakDuration / 60);
  document.getElementById('set-long-break').value = Math.floor(state.settings.longBreakDuration / 60);
  document.getElementById('set-interval').value = state.settings.longBreakInterval;
  document.getElementById('set-auto-break').checked = state.settings.autoStartBreak;
  document.getElementById('set-auto-pomodoro').checked = state.settings.autoStartPomodoro;
  document.getElementById('set-sound').checked = state.settings.soundEnabled;
  document.getElementById('settings-overlay').classList.remove('hidden');
}

function closeSettings() {
  document.getElementById('settings-overlay').classList.add('hidden');
}

function saveSettings() {
  state.settings.workDuration = parseInt(document.getElementById('set-work').value) * 60;
  state.settings.shortBreakDuration = parseInt(document.getElementById('set-short-break').value) * 60;
  state.settings.longBreakDuration = parseInt(document.getElementById('set-long-break').value) * 60;
  state.settings.longBreakInterval = parseInt(document.getElementById('set-interval').value);
  state.settings.autoStartBreak = document.getElementById('set-auto-break').checked;
  state.settings.autoStartPomodoro = document.getElementById('set-auto-pomodoro').checked;
  state.settings.soundEnabled = document.getElementById('set-sound').checked;

  // Reset timer with new durations
  stopTimer();
  state.timeLeft = getModeDuration(state.mode);
  updateTimerDisplay();
  updateProgressRing();
  updateTray();
  saveData();

  closeSettings();
  showToast('设置已保存 ✓');
}

function toggleAlwaysOnTop() {
  state.settings.alwaysOnTop = !state.settings.alwaysOnTop;
  if (window.pomodoroAPI) {
    window.pomodoroAPI.setAlwaysOnTop(state.settings.alwaysOnTop);
  }
  const btn = document.getElementById('btn-pin');
  btn.classList.toggle('pinned', state.settings.alwaysOnTop);
  saveData();
}

// ═══════════════════════════════════════════════════════════════════
// EVENT BINDINGS
// ═══════════════════════════════════════════════════════════════════
function bindEvents() {
  // Timer controls
  document.getElementById('btn-toggle').addEventListener('click', toggleTimer);
  document.getElementById('btn-reset').addEventListener('click', resetTimer);
  document.getElementById('btn-skip').addEventListener('click', skipSession);

  // Mode buttons
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      stopTimer();
      switchMode(btn.dataset.mode);
    });
  });

  // Task
  document.getElementById('btn-add-task').addEventListener('click', addTask);
  document.getElementById('task-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addTask();
  });

  // Settings
  document.getElementById('btn-settings').addEventListener('click', openSettings);
  document.getElementById('btn-close-settings').addEventListener('click', closeSettings);
  document.getElementById('settings-overlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeSettings();
  });
  document.getElementById('btn-save-settings').addEventListener('click', saveSettings);

  // Title bar
  document.getElementById('btn-pin').addEventListener('click', toggleAlwaysOnTop);
  document.getElementById('btn-minimize').addEventListener('click', () => {
    if (window.pomodoroAPI) window.pomodoroAPI.minimizeWindow();
  });
  document.getElementById('btn-close').addEventListener('click', () => {
    if (window.pomodoroAPI) window.pomodoroAPI.closeWindow();
  });

  // Global shortcuts from main process
  if (window.pomodoroAPI) {
    window.pomodoroAPI.onGlobalShortcut((action) => {
      if (action === 'toggle') toggleTimer();
    });
  }

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    // Don't trigger shortcuts when typing in inputs
    if (e.target.tagName === 'INPUT') return;

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        toggleTimer();
        break;
      case 'KeyR':
        resetTimer();
        break;
      case 'KeyS':
        skipSession();
        break;
    }
  });
}

// ═══════════════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════════════
function init() {
  loadData();
  updateTimerDisplay();
  updateProgressRing();
  updateModeButtons();
  updateToggleButton();
  updateTray();
  renderTasks();
  renderStats();

  // Restore always-on-top state
  if (state.settings.alwaysOnTop && window.pomodoroAPI) {
    window.pomodoroAPI.setAlwaysOnTop(true);
    document.getElementById('btn-pin').classList.add('pinned');
  }

  bindEvents();
}

document.addEventListener('DOMContentLoaded', init);
