const $ = (sel) => document.querySelector(sel);

const CH = 'viewport-mount';
const RULE_ID_BASE = 9000;
const K_SESSION = 'vm.session';
const K_PENDING = 'vm.pending';
const K_PREFS = 'vm.prefs';
const K_CUSTOMS = 'vm.customs';

const SANDBOX = [
  'allow-scripts',
  'allow-same-origin',
  'allow-forms',
  'allow-popups',
  'allow-modals',
  'allow-downloads',
  'allow-pointer-lock',
  'allow-presentation'
].join(' ');

const HEAD_SPACE = 40;
const STAGE_PADDING = 48;

const stage = $('#stage');
const parts = new WeakMap();

const state = {
  tabId: null,
  url: '',
  devices: [],
  customs: [],
  scale: 'fit-h',
  sync: true,
  frames: new Set(),
  lastScrollRatio: null
};

let keySeq = 0;
let saveTimer = null;
let injectTimer = null;
let toastTimer = null;

init();

async function init() {
  try {
    const tab = await chrome.tabs.getCurrent();
    if (tab) state.tabId = tab.id;
  } catch (e) {
    /* 忽略 */
  }

  await cleanupStaleRules();
  await installFrameRule();

  const data = await chrome.storage.local.get([K_PENDING, K_SESSION, K_PREFS, K_CUSTOMS]);
  const pending = data[K_PENDING];
  const session = data[K_SESSION];
  const prefs = data[K_PREFS] || {};
  state.customs = Array.isArray(data[K_CUSTOMS]) ? data[K_CUSTOMS] : [];

  if (pending && Date.now() - (pending.ts || 0) < 120000) {
    state.url = pending.url || '';
    state.devices = (pending.devices || []).map(ensureKey);
    chrome.storage.local.remove(K_PENDING);
  } else if (session) {
    state.url = session.url || '';
    state.devices = (session.devices || []).map(ensureKey);
  }

  state.scale = prefs.scale || (session && session.scale) || 'fit-h';
  state.sync = typeof prefs.sync === 'boolean'
    ? prefs.sync
    : (session && typeof session.sync === 'boolean' ? session.sync : true);

  if (!state.devices.length) state.devices = defaultDevices();

  $('#url').value = state.url;
  $('#scale').value = state.scale;
  $('#sync').checked = state.sync;

  bind();
  render();

  new ResizeObserver(() => applyScale()).observe(stage);
}

function ensureKey(device) {
  if (device.key) return device;
  keySeq += 1;
  return Object.assign({}, device, { key: `k${Date.now().toString(36)}-${keySeq}` });
}

function defaultDevices() {
  return window.VM_DEFAULT_IDS.map((id) => window.VM_findDevice(id))
    .filter(Boolean)
    .map(ensureKey);
}

/* 允许把目标页面放进 iframe：仅对当前预览标签页生效 */
function frameRuleId() {
  return RULE_ID_BASE + (state.tabId % 1000000);
}

async function installFrameRule() {
  if (state.tabId == null) return;
  const ruleId = frameRuleId();
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [ruleId],
      addRules: [
        {
          id: ruleId,
          priority: 2,
          action: {
            type: 'modifyHeaders',
            responseHeaders: [
              { header: 'x-frame-options', operation: 'remove' },
              { header: 'frame-options', operation: 'remove' },
              { header: 'content-security-policy', operation: 'remove' },
              { header: 'content-security-policy-report-only', operation: 'remove' }
            ]
          },
          condition: { tabIds: [state.tabId], resourceTypes: ['sub_frame'] }
        }
      ]
    });
  } catch (e) {
    toast(`放行规则安装失败：${e.message || e}`);
  }
}

/* 没有 background worker，顺手清掉已关闭标签页遗留的放行规则 */
async function cleanupStaleRules() {
  try {
    const [rules, tabs] = await Promise.all([
      chrome.declarativeNetRequest.getSessionRules(),
      chrome.tabs.query({})
    ]);
    const alive = new Set((tabs || []).map((tab) => tab.id));
    const stale = rules
      .filter((rule) => rule.id >= RULE_ID_BASE && rule.id < RULE_ID_BASE + 1000000)
      .filter((rule) => !(rule.condition.tabIds || []).some((id) => alive.has(id)))
      .map((rule) => rule.id);
    if (stale.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: stale });
  } catch (e) {
    /* 忽略 */
  }
}

function render() {
  state.frames.clear();
  stage.textContent = '';
  for (const device of state.devices) stage.appendChild(buildDevice(device));
  applyScale();
  save();
  if (state.url) ensureInjected();
}

/* 新视口按宽度升序插入：落在第一个更大视口之前，保持从左到右由小到大 */
function insertDevice(device) {
  if (state.devices.some((item) => item.key === device.key)) return;
  let index = state.devices.findIndex((item) => item.width > device.width);
  if (index < 0) index = state.devices.length;

  const el = buildDevice(device);
  const before = index < state.devices.length
    ? stage.querySelector(`.device[data-key="${CSS.escape(state.devices[index].key)}"]`)
    : null;
  if (before) stage.insertBefore(el, before);
  else stage.appendChild(el);

  state.devices.splice(index, 0, device);
  applyScale();
  save();
  if (state.url) ensureInjected();
}

function removeDevice(key) {
  state.devices = state.devices.filter((item) => item.key !== key);
  const el = stage.querySelector(`.device[data-key="${CSS.escape(key)}"]`);
  if (el) {
    const part = parts.get(el);
    if (part && part.iframe.contentWindow) state.frames.delete(part.iframe.contentWindow);
    el.remove();
  }
  applyScale();
  save();
}

function buildDevice(device) {
  const el = document.createElement('section');
  el.className = 'device';
  el.dataset.key = device.key;

  const head = document.createElement('div');
  head.className = 'device-head';

  const dot = document.createElement('span');
  dot.className = 'device-dot';
  dot.dataset.state = 'idle';

  const name = document.createElement('span');
  name.className = 'device-name';
  name.textContent = device.name;

  const widthInput = sizeInput(device.width);
  const heightInput = sizeInput(device.height);

  const size = document.createElement('span');
  size.className = 'device-size';
  size.append(widthInput, document.createTextNode('×'), heightInput);

  const scaleTag = document.createElement('span');
  scaleTag.className = 'device-scale';

  const actions = document.createElement('span');
  actions.className = 'device-actions';
  actions.append(
    iconButton('rotate', '旋转 90°', '⟳'),
    iconButton('reload', '刷新', '↻'),
    iconButton('popup', '在真实窗口中打开', '⧉'),
    iconButton('remove', '移除', '✕')
  );

  head.append(dot, name, size, scaleTag, actions);

  const body = document.createElement('div');
  body.className = 'device-body';

  const progress = document.createElement('div');
  progress.className = 'device-progress';

  const scaler = document.createElement('div');
  scaler.className = 'scaler';

  const iframe = document.createElement('iframe');
  iframe.className = 'frame';
  iframe.setAttribute('sandbox', SANDBOX);
  iframe.setAttribute('referrerpolicy', 'no-referrer');
  iframe.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen');
  iframe.style.width = `${device.width}px`;
  iframe.style.height = `${device.height}px`;

  scaler.style.width = `${device.width}px`;
  scaler.style.height = `${device.height}px`;
  scaler.appendChild(iframe);
  body.append(progress, scaler);
  el.append(head, body);

  const part = {
    iframe,
    scaler,
    body,
    scaleTag,
    dot,
    loadState: 'idle',
    synced: false,
    attemptedInject: false,
    reloading: false,
    reloadTarget: ''
  };
  parts.set(el, part);

  if (state.url) {
    markLoading(el);
    iframe.src = state.url;
  } else {
    el.dataset.loading = '0';
    iframe.src = 'about:blank';
    updateFrameBadge(el);
  }

  const syncLabel = () => {
    name.title = `${device.name} · ${device.width}×${device.height} · DPR ${device.dpr || 1} · 按住拖拽可调整顺序`;
  };
  syncLabel();

  const resize = () => {
    iframe.style.width = `${device.width}px`;
    iframe.style.height = `${device.height}px`;
    scaler.style.width = `${device.width}px`;
    scaler.style.height = `${device.height}px`;
    syncLabel();
    applyScale();
    save();
  };

  widthInput.addEventListener('change', () => {
    device.width = clampSize(widthInput.value, device.width);
    widthInput.value = device.width;
    resize();
  });
  heightInput.addEventListener('change', () => {
    device.height = clampSize(heightInput.value, device.height);
    heightInput.value = device.height;
    resize();
  });

  actions.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const action = button.dataset.act;
    if (action === 'rotate') {
      const temp = device.width;
      device.width = device.height;
      device.height = temp;
      widthInput.value = device.width;
      heightInput.value = device.height;
      resize();
    } else if (action === 'reload') {
      reloadFrame(el);
    } else if (action === 'popup') {
      openWindow(device);
    } else if (action === 'remove') {
      removeDevice(device.key);
      if (!$('#picker').hidden) renderPicker();
    }
  });

  iframe.addEventListener('load', () => {
    if (part.reloading) {
      part.reloading = false;
      iframe.src = part.reloadTarget;
      return;
    }
    el.dataset.loading = '0';
    if (!state.url) {
      part.loadState = 'idle';
      part.synced = false;
      part.attemptedInject = false;
      updateFrameBadge(el);
      return;
    }
    if (iframe.contentWindow) state.frames.add(iframe.contentWindow);
    part.loadState = 'loaded';
    part.synced = false;
    part.attemptedInject = false;
    updateFrameBadge(el);
    ensureInjected();
  });

  return el;
}

function sizeInput(value) {
  const input = document.createElement('input');
  input.type = 'number';
  input.min = '120';
  input.max = '9999';
  input.value = value;
  return input;
}

function iconButton(act, title, glyph) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.act = act;
  button.title = title;
  button.textContent = glyph;
  return button;
}

function clampSize(value, fallback) {
  if (value === '' || value == null) return fallback;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(9999, Math.max(120, n));
}

function applyScale() {
  const availH = Math.max(160, stage.clientHeight - HEAD_SPACE - STAGE_PADDING - 8);
  const availW = Math.max(200, stage.clientWidth - STAGE_PADDING);

  for (const el of stage.querySelectorAll('.device')) {
    const device = state.devices.find((item) => item.key === el.dataset.key);
    const part = parts.get(el);
    if (!device || !part) continue;

    let scale;
    if (state.scale === 'fit-h') scale = Math.min(1, availH / device.height);
    else if (state.scale === 'fit-w') scale = Math.min(1, availW / device.width);
    else scale = Number(state.scale) || 1;
    scale = Math.max(0.05, scale);

    part.scaler.style.transform = `scale(${scale})`;
    part.body.style.width = `${Math.round(device.width * scale)}px`;
    part.body.style.height = `${Math.round(device.height * scale)}px`;
    part.scaleTag.textContent = `${Math.round(scale * 100)}%`;
  }
}

function markLoading(el) {
  const part = parts.get(el);
  if (!part) return;
  part.loadState = 'loading';
  part.synced = false;
  part.attemptedInject = false;
  el.dataset.loading = '1';
  updateFrameBadge(el);
}

function updateFrameBadge(el) {
  const part = parts.get(el);
  if (!part || !part.dot) return;
  if (part.loadState === 'loading') {
    part.dot.dataset.state = 'loading';
    part.dot.title = '正在加载…';
  } else if (part.loadState === 'loaded') {
    if (state.sync) {
      if (part.synced) {
        part.dot.dataset.state = 'synced';
        part.dot.title = '已加载 · 同步滚动就绪';
      } else if (part.attemptedInject) {
        part.dot.dataset.state = 'nosync';
        part.dot.title = '已加载 · 无法接入同步滚动（可能被页面限制）';
      } else {
        part.dot.dataset.state = 'ready';
        part.dot.title = '已加载 · 正在接入同步滚动…';
      }
    } else {
      part.dot.dataset.state = 'ready';
      part.dot.title = '已加载';
    }
  } else {
    part.dot.dataset.state = 'idle';
    part.dot.title = '未加载';
  }
}

function updateAllBadges() {
  for (const el of stage.querySelectorAll('.device')) updateFrameBadge(el);
}

function reloadFrame(el) {
  const part = parts.get(el);
  if (!part) return;
  const target = state.url || part.iframe.src;
  if (!target || target === 'about:blank') return;
  markLoading(el);
  if (target.includes('#')) {
    part.reloading = true;
    part.reloadTarget = target;
    part.iframe.src = 'about:blank';
  } else {
    part.iframe.src = target;
  }
}

function openWindow(device) {
  const url = state.url || normalizeUrl($('#url').value);
  if (!url) {
    toast('请先输入网址');
    return;
  }
  chrome.windows.create({
    url,
    type: 'popup',
    width: device.width + 16,
    height: device.height + 48
  });
}

function bind() {
  /* 先绑定历史记录下拉，Enter 选中建议时会拦截事件，避免再触发一次加载 */
  if (window.VMHistory) {
    window.VMHistory.attach($('#url'), {
      panel: $('#urlHistory'),
      onPick: () => loadUrl()
    });
  }

  $('#load').addEventListener('click', loadUrl);
  $('#url').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') loadUrl();
  });

  $('#scale').addEventListener('change', () => {
    state.scale = $('#scale').value;
    applyScale();
    savePrefs();
    save();
  });

  $('#sync').addEventListener('change', () => {
    state.sync = $('#sync').checked;
    if (state.sync) {
      ensureInjected();
      toast('同步滚动已开启');
    }
    updateAllBadges();
    savePrefs();
    save();
  });

  $('#refreshAll').addEventListener('click', () => {
    for (const el of stage.querySelectorAll('.device')) reloadFrame(el);
  });

  $('#openAll').addEventListener('click', () => {
    for (const device of state.devices) openWindow(device);
  });

  $('#add').addEventListener('click', () => togglePicker());
  $('#pickerClose').addEventListener('click', () => togglePicker(false));
  $('#padd').addEventListener('click', addCustomFromPicker);

  document.addEventListener('click', (event) => {
    if ($('#picker').hidden) return;
    if (event.target.closest('#picker') || event.target.closest('#add')) return;
    togglePicker(false);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') togglePicker(false);
  });

  bindPanning();
  bindReordering();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[K_CUSTOMS]) return;
    state.customs = Array.isArray(changes[K_CUSTOMS].newValue) ? changes[K_CUSTOMS].newValue : [];
    if (!$('#picker').hidden) renderPicker();
  });

  window.addEventListener('message', onFrameMessage);

  window.addEventListener('pagehide', () => {
    if (state.tabId == null) return;
    chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [frameRuleId()] }).catch(() => {});
  });
}

/* 按住视口标题栏即可拖拽排序，松开时按 DOM 顺序同步 state.devices */
function bindReordering() {
  let drag = null;

  const endDrag = () => {
    if (!drag) return;
    const { el } = drag;
    drag = null;
    document.body.classList.remove('reordering');
    el.classList.remove('dragging');
    const order = Array.from(stage.querySelectorAll('.device')).map((node) => node.dataset.key);
    state.devices.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    save();
  };

  stage.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const el = event.target.closest('.device');
    if (!el || !stage.contains(el)) return;
    if (!event.target.closest('.device-head') || event.target.closest('input, button')) return;
    event.preventDefault();
    drag = { el, startX: event.clientX, startY: event.clientY };
  });

  window.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const el = drag.el;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!el.classList.contains('dragging')) {
      if (Math.hypot(dx, dy) < 5) return;
      el.classList.add('dragging');
      document.body.classList.add('reordering');
      stage.classList.remove('pan-ready', 'panning');
    }

    /* 指针进入某个“已缩放”视口块时，让位给这个块 */
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const target = hit && hit.closest('.device');
    if (!target || target === el || !stage.contains(target)) return;
    const rect = target.getBoundingClientRect();
    const after = event.clientX > rect.left + rect.width / 2;
    stage.insertBefore(el, after ? target.nextSibling : target);
  });

  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
}

function bindPanning() {
  let spacePan = false;
  let dragPan = null;

  const endPan = (releaseSpace) => {
    if (releaseSpace) {
      spacePan = false;
      stage.classList.remove('pan-ready');
    }
    dragPan = null;
    stage.classList.remove('panning');
  };

  stage.addEventListener(
    'wheel',
    (event) => {
      if (!event.shiftKey) return;
      const raw = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      if (!raw) return;
      const delta = event.deltaMode === 1 ? raw * 32 : event.deltaMode === 2 ? raw * stage.clientHeight : raw;
      event.preventDefault();
      stage.scrollLeft += delta;
    },
    { passive: false }
  );

  document.addEventListener('keydown', (event) => {
    if (event.code !== 'Space') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (!$('#picker').hidden) return;
    const target = event.target;
    if (
      target &&
      (target.matches('input, textarea, select, [contenteditable="true"]') || target.isContentEditable)
    ) {
      return;
    }
    event.preventDefault();
    if (!spacePan) {
      spacePan = true;
      stage.classList.add('pan-ready');
    }
  });

  document.addEventListener('keyup', (event) => {
    if (event.code === 'Space') endPan(true);
  });

  window.addEventListener('blur', () => endPan(true));

  stage.addEventListener('mousedown', (event) => {
    if (!((spacePan && event.button === 0) || event.button === 1)) return;
    event.preventDefault();
    dragPan = {
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: stage.scrollLeft,
      scrollTop: stage.scrollTop
    };
    stage.classList.add('panning');
  });

  window.addEventListener('mousemove', (event) => {
    if (!dragPan) return;
    stage.scrollLeft = dragPan.scrollLeft - (event.clientX - dragPan.startX);
    stage.scrollTop = dragPan.scrollTop - (event.clientY - dragPan.startY);
  });

  window.addEventListener('mouseup', () => {
    if (dragPan) endPan(false);
  });
}

function loadUrl() {
  const url = normalizeUrl($('#url').value);
  if (!url) {
    toast('请输入要预览的网址');
    return;
  }
  state.url = url;
  state.lastScrollRatio = null;
  $('#url').value = url;
  if (window.VMHistory) window.VMHistory.add(url);
  for (const el of stage.querySelectorAll('.device')) {
    const part = parts.get(el);
    if (part) {
      markLoading(el);
      part.iframe.src = url;
    }
  }
  save();
  toast('已加载到全部视口');
}

function normalizeUrl(raw) {
  const value = (raw || '').trim();
  if (!value) return '';
  if (/^(https?|file|about|data|chrome-extension|blob):/i.test(value)) return value;
  if (/^localhost([:/]|$)/i.test(value) || /^\d{1,3}(\.\d{1,3}){3}([:/]|$)/.test(value)) {
    return `http://${value}`;
  }
  return `https://${value}`;
}

function onFrameMessage(event) {
  const data = event.data;
  if (!data || data.ch !== CH) return;

  if (data.type === 'ready') {
    state.frames.add(event.source);
    for (const el of stage.querySelectorAll('.device')) {
      const part = parts.get(el);
      if (part && part.iframe.contentWindow === event.source) {
        part.synced = true;
        part.attemptedInject = true;
        updateFrameBadge(el);
        break;
      }
    }
    if (state.sync && state.lastScrollRatio != null) {
      try {
        event.source.postMessage({ ch: CH, type: 'scroll', ratio: state.lastScrollRatio }, '*');
      } catch (e) {
        /* 忽略 */
      }
    }
    return;
  }

  if (data.type === 'pan-x') {
    if (!state.frames.has(event.source)) return;
    if (Number.isFinite(data.delta)) stage.scrollLeft += data.delta;
    return;
  }

  if (data.type !== 'scroll') return;
  if (!state.sync) return;
  if (!state.frames.has(event.source)) return;
  state.lastScrollRatio = data.ratio;
  for (const win of state.frames) {
    if (win === event.source) continue;
    try {
      win.postMessage(data, '*');
    } catch (e) {
      /* 忽略 */
    }
  }
}

/* 按需把同步滚动脚本逐帧注入到各 iframe（避免单个失败页面阻塞其他视口） */
function ensureInjected() {
  if (state.tabId == null) return;
  clearTimeout(injectTimer);
  injectTimer = setTimeout(async () => {
    try {
      const frames = await chrome.webNavigation.getAllFrames({ tabId: state.tabId });
      const frameIds = (frames || [])
        .filter((frame) => frame.parentFrameId === 0)
        .filter((frame) => frame.url && frame.url !== 'about:blank')
        .map((frame) => frame.frameId);
      if (frameIds.length) {
        await Promise.allSettled(
          frameIds.map((frameId) =>
            chrome.scripting.executeScript({
              target: { tabId: state.tabId, frameIds: [frameId] },
              files: ['content.js']
            })
          )
        );
      }
    } catch (e) {
      /* 忽略 */
    }
    setTimeout(() => {
      for (const el of stage.querySelectorAll('.device')) {
        const part = parts.get(el);
        if (part && part.loadState === 'loaded') part.attemptedInject = true;
      }
      updateAllBadges();
    }, 80);
  }, 250);
}

function togglePicker(show) {
  const picker = $('#picker');
  const next = typeof show === 'boolean' ? show : picker.hidden;
  if (next) renderPicker();
  picker.hidden = !next;
}

function renderPicker() {
  const box = $('#pickerGroups');
  box.textContent = '';
  const present = new Set(state.devices.map((device) => device.id));

  for (const group of window.VM_PRESETS) {
    box.appendChild(buildPickerGroup(group.label, group.devices, false, present));
  }
  if (state.customs.length) {
    box.appendChild(buildPickerGroup('自定义', state.customs, true, present));
  }
}

function buildPickerGroup(label, devices, removable, present) {
  const section = document.createElement('section');
  section.className = 'pgroup';

  const title = document.createElement('h4');
  title.textContent = label;
  section.appendChild(title);

  const chips = document.createElement('div');
  chips.className = 'pchips';
  for (const device of devices) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (present.has(device.id) ? ' on' : '');

    const name = document.createElement('span');
    name.textContent = device.name;
    const size = document.createElement('em');
    size.textContent = `${device.width}×${device.height}`;

    chip.append(name, size);
    if (removable) {
      const remove = document.createElement('span');
      remove.className = 'chip-x';
      remove.textContent = '✕';
      remove.title = '删除该自定义设备';
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        removeCustomDevice(device.id);
      });
      chip.appendChild(remove);
    }
    chip.addEventListener('click', () => togglePreset(device));
    chips.appendChild(chip);
  }

  section.appendChild(chips);
  return section;
}

function removeCustomDevice(id) {
  state.customs = state.customs.filter((item) => item.id !== id);
  chrome.storage.local.set({ [K_CUSTOMS]: state.customs });
  renderPicker();
}

function togglePreset(device) {
  const existing = state.devices.filter((item) => item.id === device.id);
  if (existing.length) {
    for (const item of existing) removeDevice(item.key);
  } else {
    const created = ensureKey(device);
    state.devices.push(created);
    appendDevice(created);
  }
  renderPicker();
}

function addCustomFromPicker() {
  const width = clampSize($('#pw').value, 0);
  const height = clampSize($('#ph').value, 0);
  if (!width || !height) {
    toast('请输入有效的宽高（120 - 9999）');
    return;
  }
  const id = `custom-${width}x${height}`;
  let customDevice = state.customs.find((item) => item.id === id) || window.VM_findDevice(id);
  if (!customDevice) {
    customDevice = { id, name: '自定义', width, height, dpr: 1, mobile: width < 768 };
    state.customs.push(customDevice);
    chrome.storage.local.set({ [K_CUSTOMS]: state.customs });
  }
  const created = ensureKey(customDevice);
  state.devices.push(created);
  appendDevice(created);
  renderPicker();
}

function savePrefs() {
  chrome.storage.local.set({
    [K_PREFS]: {
      scale: state.scale,
      sync: state.sync
    }
  });
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    chrome.storage.local.set({
      [K_SESSION]: {
        url: state.url,
        devices: state.devices,
        scale: state.scale,
        sync: state.sync
      },
      [K_PREFS]: {
        scale: state.scale,
        sync: state.sync
      }
    });
  }, 300);
}

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2400);
}
