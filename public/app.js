const projectListEl = document.getElementById('project-list');
const messagesEl = document.getElementById('messages');
const promptEl = document.getElementById('prompt');
const sendBtn = document.getElementById('send-btn');
const statusLine = document.getElementById('status-line');
const sandboxStateEl = document.getElementById('sandbox-state');
const previewFrame = document.getElementById('preview-frame');
const newProjectBtn = document.getElementById('new-project');

const localKey = 'pdf-maker-chat-sessions';
let currentChatId = null;
let currentStreamAbort = null;
let lastPrompt = '';

function ensureChatId() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  if (parts[0] === 'c' && parts[1]) {
    currentChatId = parts[1];
  } else {
    currentChatId = crypto.randomUUID();
    window.history.replaceState({}, '', `/c/${currentChatId}`);
  }
}

function loadSessions() {
  try {
    const raw = localStorage.getItem(localKey);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveSessions(list) {
  try {
    localStorage.setItem(localKey, JSON.stringify(list.slice(0, 12)));
  } catch {
    // ignore
  }
}

function upsertSession(session) {
  const list = loadSessions();
  const idx = list.findIndex((s) => s.id === session.id);
  if (idx >= 0) list[idx] = { ...list[idx], ...session };
  else list.unshift(session);
  saveSessions(list);
  renderSessions();
}

function renderSessions() {
  const sessions = loadSessions();
  projectListEl.innerHTML = '';
  if (sessions.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'project-meta';
    empty.textContent = 'No recent chats yet.';
    projectListEl.appendChild(empty);
    return;
  }
  sessions.forEach((s) => {
    const item = document.createElement('div');
    item.className = 'project-card' + (s.id === currentChatId ? ' active' : '');
    item.innerHTML = `
      <div class="pill tiny">${s.status || 'idle'}</div>
      <div class="project-title">${(s.prompt || '').slice(0, 70) || 'Untitled chat'}</div>
      <div class="project-meta">${new Date(s.created_at || Date.now()).toLocaleString()}</div>
    `;
    item.onclick = () => {
      if (s.id === currentChatId) return;
      window.location.href = `/c/${s.id}`;
    };
    projectListEl.appendChild(item);
  });
}

function addMessage(role, text) {
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  div.innerHTML = `
    <div class="meta">${role === 'user' ? 'You' : 'Agent'}</div>
    <div class="body">${text}</div>
  `;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function parseEventChunk(chunk) {
  const lines = chunk.trim().split('\n');
  let event = 'message';
  let data = '';
  lines.forEach((line) => {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    if (line.startsWith('data:')) data += line.slice(5).trim();
  });
  handleEvent(event, data);
}

function handleEvent(event, data) {
  if (event === 'status') {
    try {
      const payload = JSON.parse(data);
      statusLine.textContent = payload.status ? `Status: ${payload.status}` : 'Idle';
    } catch {
      statusLine.textContent = data || 'Status';
    }
    return;
  }
  if (event === 'thinking') {
    addMessage('ai', data);
    statusLine.textContent = 'Thinking…';
    return;
  }
  if (event === 'log') {
    addMessage('ai', data);
    return;
  }
  if (event === 'done') {
    try {
      const payload = JSON.parse(data);
      statusLine.textContent = 'Done';
      if (payload.fileUrl) previewFrame.src = payload.fileUrl;
      upsertSession({ id: currentChatId, prompt: lastPrompt, status: 'done', fileUrl: payload.fileUrl, created_at: Date.now() });
    } catch {
      statusLine.textContent = 'Done';
    }
    sendBtn.disabled = false;
    return;
  }
  if (event === 'error') {
    addMessage('ai', `Error: ${data}`);
    statusLine.textContent = 'Error';
    sendBtn.disabled = false;
    return;
  }
}

async function startChat(prompt) {
  lastPrompt = prompt;
  sendBtn.disabled = true;
  statusLine.textContent = 'Connecting…';
  if (currentStreamAbort) currentStreamAbort.abort();
  currentStreamAbort = new AbortController();

  const res = await fetch(`/chat/${currentChatId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
    signal: currentStreamAbort.signal,
  });

  if (!res.ok || !res.body) {
    const errText = await res.text();
    addMessage('ai', `Error: ${errText || res.statusText}`);
    statusLine.textContent = 'Error';
    sendBtn.disabled = false;
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';
    parts.forEach(parseEventChunk);
  }
  sendBtn.disabled = false;
}

document.getElementById('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const prompt = promptEl.value.trim();
  if (!prompt) return;
  addMessage('user', prompt);
  promptEl.value = '';
  upsertSession({ id: currentChatId, prompt, status: 'running', created_at: Date.now() });
  startChat(prompt);
});

if (newProjectBtn) {
  newProjectBtn.addEventListener('click', () => {
    currentChatId = crypto.randomUUID();
    window.history.pushState({}, '', `/c/${currentChatId}`);
    messagesEl.innerHTML = '';
    promptEl.value = '';
    previewFrame.src = '';
    statusLine.textContent = 'Idle';
    sandboxStateEl.textContent = 'Sandbox: —';
  });
}

function init() {
  ensureChatId();
  renderSessions();
}

init();
