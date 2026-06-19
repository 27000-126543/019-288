const isElectron = typeof process !== 'undefined' && process.versions && process.versions.electron;
let ipcRenderer = null;
if (isElectron) {
  try {
    ipcRenderer = require('electron').ipcRenderer;
  } catch (e) { isElectron = false; }
}

const STORAGE_KEY = 'recall_evidence_organizer_data_v1';

const storageLayer = {
  async load() {
    if (isElectron && ipcRenderer) {
      return await ipcRenderer.invoke('load-data');
    } else {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : { clues: [], evidencePacks: [], riskNotes: [] };
      } catch (e) {
        console.error('读取本地存储失败:', e);
        return { clues: [], evidencePacks: [], riskNotes: [] };
      }
    }
  },
  async save(data) {
    if (isElectron && ipcRenderer) {
      return await ipcRenderer.invoke('save-data', data);
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        return { success: true };
      } catch (e) {
        console.error('保存本地存储失败:', e);
        return { success: false, error: e.message };
      }
    }
  },
  async selectFiles() {
    if (isElectron && ipcRenderer) {
      return await ipcRenderer.invoke('select-files');
    } else {
      return new Promise(resolve => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.style.display = 'none';
        document.body.appendChild(input);
        input.onchange = () => {
          const files = Array.from(input.files || []).map(f => ({
            name: f.name,
            size: f.size,
            type: f.type,
            lastModified: f.lastModified,
            _file: f
          }));
          document.body.removeChild(input);
          resolve(files);
        };
        input.click();
      });
    }
  },
  async copyFile(sourcePathOrFile) {
    if (isElectron && ipcRenderer) {
      return await ipcRenderer.invoke('copy-file-to-userdata', sourcePathOrFile);
    } else {
      const file = sourcePathOrFile._file;
      if (!file) return { success: false, error: '浏览器模式不支持路径' };
      return new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => {
          resolve({
            success: true,
            fileName: file.name,
            fileDataUrl: reader.result,
            size: file.size
          });
        };
        reader.onerror = () => resolve({ success: false, error: '文件读取失败' });
        reader.readAsDataURL(file);
      });
    }
  },
  async selectDirectory() {
    if (isElectron && ipcRenderer) {
      return await ipcRenderer.invoke('select-directory');
    } else {
      alert('浏览器模式下请使用右键→另存为导出内容');
      return null;
    }
  }
};

const state = {
  clues: [],
  evidencePacks: [],
  riskNotes: [],
  selectedClueId: null,
  selectedPackId: null,
  selectedNoteId: null,
  currentPackTab: 'toc',
  tempAttachments: [],
  deptTags: [],
  checkItems: [],
  addingClueToPack: null,
  saveTimer: null
};

const TAG_LABELS = {
  fact: '📌 事实投诉',
  media: '📰 媒体引用',
  rumor: '🔍 疑似谣言'
};

const STATUS_LABELS = {
  pending: '待处理',
  processing: '处理中',
  done: '已归档'
};

const PRIORITY_LABELS = {
  high: '🔴 紧急',
  medium: '🟡 重要',
  low: '🟢 一般'
};

const CATEGORY_LABELS = {
  statement: '💬 建议口径',
  confirm: '❓ 待确认问题',
  regulatory: '⚖️ 监管风险'
};

const SEVERITY_LABELS = {
  high: '🔴 高',
  medium: '🟡 中',
  low: '🟢 低'
};

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
}

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function formatDate(isoStr) {
  if (!isoStr) return '未设置';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return isoStr;
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatShortDate(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('zh-CN', {
    month: '2-digit',
    day: '2-digit'
  });
}

function setSaveStatus(type, text) {
  const el = document.getElementById('saveStatus');
  el.className = 'status-indicator' + (type ? ' ' + type : '');
  el.textContent = '● ' + text;
}

async function loadData() {
  setSaveStatus('saving', '加载数据中...');
  const data = await storageLayer.load();
  state.clues = data.clues || [];
  state.evidencePacks = data.evidencePacks || [];
  state.riskNotes = data.riskNotes || [];
  setSaveStatus('', isElectron ? '数据已加载' : '浏览器模式 (localStorage)');
  renderAll();
}

async function saveData() {
  if (state.saveTimer) clearTimeout(state.saveTimer);
  setSaveStatus('saving', '保存中...');
  state.saveTimer = setTimeout(async () => {
    const result = await storageLayer.save({
      clues: state.clues,
      evidencePacks: state.evidencePacks,
      riskNotes: state.riskNotes
    });
    if (result.success) {
      setSaveStatus('', '已保存 ' + new Date().toLocaleTimeString('zh-CN'));
    } else {
      setSaveStatus('error', '保存失败: ' + result.error);
    }
  }, 300);
}

function renderAll() {
  renderBadges();
  renderClueList();
  renderPackList();
  renderNoteList();
  renderRelatedOptions();
}

function renderBadges() {
  document.getElementById('clueCount').textContent = state.clues.length;
  document.getElementById('packCount').textContent = state.evidencePacks.length;
  document.getElementById('noteCount').textContent = state.riskNotes.length;
}

// =============== TAB 切换 ===============
document.querySelectorAll('.tab-item').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab-item').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
  });
});

// =============== 线索收件箱 ===============
function getFilteredClues() {
  const search = document.getElementById('clueSearch').value.toLowerCase().trim();
  const filterTag = document.getElementById('clueFilterTag').value;
  const filterStatus = document.getElementById('clueFilterStatus').value;

  return state.clues.filter(c => {
    if (filterTag && c.tag !== filterTag) return false;
    if (filterStatus && c.status !== filterStatus) return false;
    if (search) {
      const haystack = [c.title, c.content, c.batch, c.source, c.remark]
        .filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function renderClueList() {
  const list = document.getElementById('clueList');
  const clues = getFilteredClues();

  if (clues.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📥</div>
        <p>暂无线索，拖放文件或点击"新建线索"</p>
      </div>
    `;
    return;
  }

  list.innerHTML = clues.map(c => {
    const flags = [];
    if (c.hasInjury) flags.push('<span class="flag-icon">🩺 伤害</span>');
    if (c.hasExaggeration) flags.push('<span class="flag-icon flag-warning">⚠️ 不实</span>');
    return `
      <div class="list-item ${state.selectedClueId === c.id ? 'active' : ''}" data-id="${c.id}">
        <div class="list-item-header">
          <div class="list-item-title">${escapeHtml(c.title || '未命名线索')}</div>
          <span class="tag tag-${c.tag}">${TAG_LABELS[c.tag]?.split(' ')[1] || c.tag}</span>
        </div>
        <div class="list-item-meta">
          <span class="tag tag-${c.status}">${STATUS_LABELS[c.status] || c.status}</span>
          <span class="tag tag-${c.priority}">${PRIORITY_LABELS[c.priority]?.split(' ')[1] || c.priority}</span>
          ${flags.join('')}
        </div>
        ${c.batch ? `<div class="list-item-meta" style="margin-top:6px;"><span class="list-item-batch">批次: ${escapeHtml(c.batch)}</span></div>` : ''}
        <div class="list-item-meta" style="margin-top:6px;">
          <span class="list-item-date">🕒 ${formatShortDate(c.createdAt)}</span>
          ${c.source ? `<span class="list-item-batch">来源: ${escapeHtml(c.source)}</span>` : ''}
        </div>
      </div>
    `;
  }).join('');

  list.querySelectorAll('.list-item').forEach(item => {
    item.addEventListener('click', () => selectClue(item.dataset.id));
  });
}

function selectClue(id) {
  const clue = state.clues.find(c => c.id === id);
  if (!clue) return;
  state.selectedClueId = id;
  renderClueList();

  document.getElementById('clueEmptyState').style.display = 'none';
  document.getElementById('clueDetail').style.display = 'flex';

  document.getElementById('detailTitle').textContent = '线索详情';
  document.getElementById('clueTitle').value = clue.title || '';
  document.getElementById('clueTag').value = clue.tag || 'fact';
  document.getElementById('clueStatus').value = clue.status || 'pending';
  document.getElementById('clueBatch').value = clue.batch || '';
  document.getElementById('clueSource').value = clue.source || '';
  document.getElementById('clueInjury').checked = !!clue.hasInjury;
  document.getElementById('clueExaggeration').checked = !!clue.hasExaggeration;
  document.getElementById('clueUrl').value = clue.url || '';
  document.getElementById('cluePublishTime').value = clue.publishTime ? clue.publishTime.slice(0, 16) : '';
  document.getElementById('cluePriority').value = clue.priority || 'medium';
  document.getElementById('clueContent').value = clue.content || '';
  document.getElementById('clueRemark').value = clue.remark || '';

  state.tempAttachments = [...(clue.attachments || [])];
  renderAttachments();
}

function createNewClue(presetData = {}) {
  const now = new Date().toISOString();
  const newClue = {
    id: uid(),
    title: presetData.title || '',
    tag: presetData.tag || 'fact',
    status: 'pending',
    batch: presetData.batch || '',
    source: presetData.source || '',
    hasInjury: false,
    hasExaggeration: false,
    url: presetData.url || '',
    publishTime: presetData.publishTime || '',
    priority: 'medium',
    content: presetData.content || '',
    remark: '',
    attachments: presetData.attachments || [],
    createdAt: now,
    updatedAt: now
  };
  state.clues.unshift(newClue);
  state.selectedClueId = newClue.id;
  saveData();
  renderClueList();
  selectClue(newClue.id);
  document.getElementById('clueTitle').focus();
}

function saveCurrentClue() {
  if (!state.selectedClueId) return;
  const clue = state.clues.find(c => c.id === state.selectedClueId);
  if (!clue) return;

  clue.title = document.getElementById('clueTitle').value.trim();
  clue.tag = document.getElementById('clueTag').value;
  clue.status = document.getElementById('clueStatus').value;
  clue.batch = document.getElementById('clueBatch').value.trim();
  clue.source = document.getElementById('clueSource').value.trim();
  clue.hasInjury = document.getElementById('clueInjury').checked;
  clue.hasExaggeration = document.getElementById('clueExaggeration').checked;
  clue.url = document.getElementById('clueUrl').value.trim();
  const pub = document.getElementById('cluePublishTime').value;
  clue.publishTime = pub ? new Date(pub).toISOString() : '';
  clue.priority = document.getElementById('cluePriority').value;
  clue.content = document.getElementById('clueContent').value;
  clue.remark = document.getElementById('clueRemark').value;
  clue.attachments = [...state.tempAttachments];
  clue.updatedAt = new Date().toISOString();

  if (!clue.title) {
    clue.title = `线索-${new Date(clue.createdAt).toLocaleDateString('zh-CN')}`;
    document.getElementById('clueTitle').value = clue.title;
  }

  saveData();
  renderClueList();
  renderRelatedOptions();
}

function deleteCurrentClue() {
  if (!state.selectedClueId) return;
  if (!confirm('确定删除此线索吗？此操作不可撤销。')) return;
  state.clues = state.clues.filter(c => c.id !== state.selectedClueId);
  state.evidencePacks.forEach(p => {
    p.items = (p.items || []).filter(id => id !== state.selectedClueId);
  });
  state.selectedClueId = null;
  state.tempAttachments = [];
  saveData();
  renderClueList();
  renderPackList();
  renderNoteList();
  renderRelatedOptions();
  document.getElementById('clueEmptyState').style.display = 'flex';
  document.getElementById('clueDetail').style.display = 'none';
}

function renderAttachments() {
  const list = document.getElementById('attachmentList');
  if (state.tempAttachments.length === 0) {
    list.innerHTML = '<div style="text-align:center;padding:12px;color:var(--text-muted);font-size:12px;">暂无附件</div>';
    return;
  }
  list.innerHTML = state.tempAttachments.map((a, i) => `
    <div class="attachment-item">
      <div class="attachment-name">📎 ${escapeHtml(a.fileName || a.name || '附件')}</div>
      <div class="attachment-remove" data-index="${i}" title="移除">×</div>
    </div>
  `).join('');
  list.querySelectorAll('.attachment-remove').forEach(el => {
    el.addEventListener('click', () => {
      state.tempAttachments.splice(parseInt(el.dataset.index), 1);
      renderAttachments();
    });
  });
}

async function addAttachmentFromFile(fileOrPath) {
  const result = await storageLayer.copyFile(fileOrPath);
  if (result.success) {
    const attachment = {
      id: uid(),
      fileName: result.fileName,
      addedAt: new Date().toISOString()
    };
    if (result.filePath) attachment.filePath = result.filePath;
    if (result.fileDataUrl) attachment.fileDataUrl = result.fileDataUrl;
    state.tempAttachments.push(attachment);
    renderAttachments();
  } else {
    alert('添加附件失败: ' + result.error);
  }
}

// 拖放处理
const dropZone = document.getElementById('dropZone');

['dragenter', 'dragover'].forEach(evt => {
  dropZone.addEventListener(evt, (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropZone.classList.add('dragover');
  });
});

['dragleave', 'drop'].forEach(evt => {
  dropZone.addEventListener(evt, (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropZone.classList.remove('dragover');
  });
});

dropZone.addEventListener('drop', async (e) => {
  const files = e.dataTransfer.files;
  if (files && files.length > 0) {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const attachment = {
        id: uid(),
        fileName: file.name,
        addedAt: new Date().toISOString()
      };
      if (file.path) {
        attachment.filePath = file.path;
      } else {
        try {
          const dataUrl = await new Promise((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(r.result);
            r.onerror = rej;
            r.readAsDataURL(file);
          });
          attachment.fileDataUrl = dataUrl;
        } catch (err) {
          console.warn('文件读取失败:', err);
        }
      }
      createNewClue({
        title: file.name.replace(/\.[^.]+$/, ''),
        attachments: [attachment]
      });
    }
  }
});

// 文本粘贴（识别URL）
document.addEventListener('paste', async (e) => {
  if (state.selectedClueId) return;
  const text = (e.clipboardData || window.clipboardData).getData('text');
  if (text && /^https?:\/\//i.test(text.trim())) {
    e.preventDefault();
    createNewClue({
      url: text.trim(),
      title: '网页链接线索',
      source: '粘贴链接'
    });
  }
});

// 按钮绑定
document.getElementById('btnAddClue').addEventListener('click', () => createNewClue());
document.getElementById('btnSaveClue').addEventListener('click', saveCurrentClue);
document.getElementById('btnDeleteClue').addEventListener('click', deleteCurrentClue);

document.getElementById('btnImportFile').addEventListener('click', async () => {
  const files = await storageLayer.selectFiles();
  if (files && files.length > 0) {
    for (const f of files) {
      const fileName = f.name || (typeof f === 'string' ? f.split(/[\\/]/).pop() : 'file');
      const attachment = {
        id: uid(),
        fileName: fileName,
        addedAt: new Date().toISOString()
      };
      if (typeof f === 'string') {
        attachment.filePath = f;
      } else if (f._file) {
        try {
          const dataUrl = await new Promise((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(r.result);
            r.onerror = rej;
            r.readAsDataURL(f._file);
          });
          attachment.fileDataUrl = dataUrl;
        } catch (e) { console.warn(e); }
      }
      createNewClue({
        title: fileName.replace(/\.[^.]+$/, ''),
        attachments: [attachment]
      });
    }
  }
});

document.getElementById('btnAddAttachment').addEventListener('click', async () => {
  if (!state.selectedClueId) {
    alert('请先选择或新建一条线索');
    return;
  }
  const files = await storageLayer.selectFiles();
  if (files) {
    for (const f of files) await addAttachmentFromFile(f);
  }
});

document.getElementById('clueSearch').addEventListener('input', renderClueList);
document.getElementById('clueFilterTag').addEventListener('change', renderClueList);
document.getElementById('clueFilterStatus').addEventListener('change', renderClueList);

// =============== 加入证据包对话框 ===============
document.getElementById('btnAddToPack').addEventListener('click', () => {
  if (!state.selectedClueId) {
    alert('请先选择一条线索');
    return;
  }
  saveCurrentClue();
  state.addingClueToPack = state.selectedClueId;
  openPackModal();
});

function openPackModal() {
  const sel = document.getElementById('packSelect');
  sel.innerHTML = state.evidencePacks.length === 0
    ? '<option value="" disabled>（尚无证据包，请先新建）</option>'
    : state.evidencePacks.map(p => `<option value="${p.id}">${escapeHtml(p.name)} (${(p.items || []).length}项)</option>`).join('');
  document.getElementById('addToPackModal').style.display = 'flex';
}

document.getElementById('closePackModal').addEventListener('click', () => {
  document.getElementById('addToPackModal').style.display = 'none';
});
document.getElementById('cancelPackModal').addEventListener('click', () => {
  document.getElementById('addToPackModal').style.display = 'none';
});
document.querySelector('#addToPackModal .modal-overlay').addEventListener('click', () => {
  document.getElementById('addToPackModal').style.display = 'none';
});

document.getElementById('confirmPackModal').addEventListener('click', () => {
  const packId = document.getElementById('packSelect').value;
  if (!packId) {
    alert('请选择证据包');
    return;
  }
  const pack = state.evidencePacks.find(p => p.id === packId);
  if (!pack) return;
  if (!pack.items) pack.items = [];
  if (!pack.items.includes(state.addingClueToPack)) {
    pack.items.push(state.addingClueToPack);
    pack.updatedAt = new Date().toISOString();
    saveData();
    renderPackList();
    if (state.selectedPackId === packId) renderPackDetail();
  }
  document.getElementById('addToPackModal').style.display = 'none';
  alert('已加入证据包');
});

document.getElementById('btnCreateNewPackFromModal').addEventListener('click', () => {
  const name = prompt('请输入证据包名称：', `证据包-${new Date().toLocaleDateString('zh-CN')}`);
  if (!name) return;
  const now = new Date().toISOString();
  const pack = {
    id: uid(),
    name: name,
    event: '',
    dateStart: '',
    dateEnd: '',
    items: state.addingClueToPack ? [state.addingClueToPack] : [],
    notes: '',
    createdAt: now,
    updatedAt: now
  };
  state.evidencePacks.unshift(pack);
  saveData();
  renderPackList();
  openPackModal();
});

// =============== 证据包 ===============
function getFilteredPacks() {
  const search = document.getElementById('packSearch').value.toLowerCase().trim();
  const sort = document.getElementById('packSort').value;

  let packs = state.evidencePacks.filter(p => {
    if (search) {
      return [p.name, p.event].filter(Boolean).join(' ').toLowerCase().includes(search);
    }
    return true;
  });

  packs.sort((a, b) => {
    if (sort === 'name') return (a.name || '').localeCompare(b.name || '', 'zh-CN');
    if (sort === 'date_asc') return new Date(a.createdAt) - new Date(b.createdAt);
    return new Date(b.createdAt) - new Date(a.createdAt);
  });

  return packs;
}

function analyzeGapsForClue(clue) {
  const gaps = [];
  if (!clue.url) gaps.push({ level: 'danger', text: '缺少原始链接' });
  if (!clue.publishTime) gaps.push({ level: 'danger', text: '缺少发布时间' });
  if (!clue.source) gaps.push({ level: 'warn', text: '缺少来源渠道' });
  if (!clue.batch) gaps.push({ level: 'warn', text: '缺少产品批次' });
  if (!clue.content || clue.content.trim().length < 5) gaps.push({ level: 'warn', text: '内容描述较少' });
  if (!clue.attachments || clue.attachments.length === 0) gaps.push({ level: 'warn', text: '无附件证据' });
  return gaps;
}

function analyzePackGaps(pack) {
  const clues = (pack.items || []).map(id => state.clues.find(c => c.id === id)).filter(Boolean);
  const issues = [];
  clues.forEach(c => {
    const gaps = analyzeGapsForClue(c);
    if (gaps.length > 0) {
      issues.push({ clue: c, gaps });
    }
  });
  if (!pack.dateStart || !pack.dateEnd) {
    issues.push({ packLevel: true, gaps: [{ level: 'warn', text: '证据包未设置日期范围' }] });
  }
  if (!pack.event) {
    issues.push({ packLevel: true, gaps: [{ level: 'warn', text: '证据包未关联事件节点' }] });
  }
  return issues;
}

function renderPackList() {
  const list = document.getElementById('packList');
  const packs = getFilteredPacks();

  if (packs.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📁</div>
        <p>暂无证据包，点击"新建证据包"</p>
      </div>
    `;
    return;
  }

  list.innerHTML = packs.map(p => {
    const gapIssues = analyzePackGaps(p);
    const dangerCount = gapIssues.reduce((s, i) => s + i.gaps.filter(g => g.level === 'danger').length, 0);
    const warnCount = gapIssues.reduce((s, i) => s + i.gaps.filter(g => g.level === 'warn').length, 0);
    const dateText = (p.dateStart && p.dateEnd)
      ? `${formatShortDate(p.dateStart)} ~ ${formatShortDate(p.dateEnd)}`
      : '日期未设置';

    return `
      <div class="list-item ${state.selectedPackId === p.id ? 'active' : ''}" data-id="${p.id}">
        <div class="list-item-header">
          <div class="list-item-title">${escapeHtml(p.name || '未命名')}</div>
        </div>
        <div class="pack-card-meta">
          <div class="meta-item">📦 ${(p.items || []).length} 条证据</div>
          <div class="meta-item">📅 ${dateText}</div>
        </div>
        <div class="pack-card-stats">
          <span class="stat-pill">更新 ${formatShortDate(p.updatedAt)}</span>
          ${dangerCount > 0 ? `<span class="stat-pill gaps">❌ ${dangerCount} 严重缺口</span>` : ''}
          ${warnCount > 0 ? `<span class="stat-pill" style="background:#fef3c7;color:#92400e;">⚠️ ${warnCount} 待补充</span>` : ''}
        </div>
      </div>
    `;
  }).join('');

  list.querySelectorAll('.list-item').forEach(item => {
    item.addEventListener('click', () => selectPack(item.dataset.id));
  });
}

function selectPack(id) {
  state.selectedPackId = id;
  renderPackList();
  renderPackDetail();
}

function createNewPack() {
  const name = prompt('请输入证据包名称：', `证据包-${new Date().toLocaleDateString('zh-CN')}`);
  if (!name) return;
  const now = new Date().toISOString();
  const pack = {
    id: uid(),
    name: name,
    event: '',
    dateStart: '',
    dateEnd: '',
    items: [],
    notes: '',
    createdAt: now,
    updatedAt: now
  };
  state.evidencePacks.unshift(pack);
  state.selectedPackId = pack.id;
  saveData();
  renderPackList();
  renderRelatedOptions();
  renderPackDetail();
}

function renderPackDetail() {
  const pack = state.evidencePacks.find(p => p.id === state.selectedPackId);
  if (!pack) {
    document.getElementById('packEmptyState').style.display = 'flex';
    document.getElementById('packDetail').style.display = 'none';
    return;
  }

  document.getElementById('packEmptyState').style.display = 'none';
  document.getElementById('packDetail').style.display = 'flex';
  document.getElementById('packTitle').textContent = pack.name || '未命名证据包';
  document.getElementById('packNameInput').value = pack.name || '';
  document.getElementById('packEvent').value = pack.event || '';
  document.getElementById('packDateStart').value = pack.dateStart ? pack.dateStart.slice(0, 10) : '';
  document.getElementById('packDateEnd').value = pack.dateEnd ? pack.dateEnd.slice(0, 10) : '';

  const gapIssues = analyzePackGaps(pack);
  const dangerCount = gapIssues.reduce((s, i) => s + i.gaps.filter(g => g.level === 'danger').length, 0);
  const warnCount = gapIssues.reduce((s, i) => s + i.gaps.filter(g => g.level === 'warn').length, 0);

  const gapAlert = document.getElementById('gapAlert');
  if (dangerCount + warnCount === 0) {
    gapAlert.style.display = 'none';
  } else {
    gapAlert.style.display = 'block';
    gapAlert.className = 'gap-alert' + (dangerCount > 0 ? ' gap-alert-danger' : '');
    gapAlert.innerHTML = `
      <h4>⚠️ 检测到 ${dangerCount + warnCount} 项缺口提示（${dangerCount} 严重 / ${warnCount} 建议补充）</h4>
      <ul>
        ${dangerCount > 0 ? `<li>${dangerCount} 项证据缺少原始链接或发布时间</li>` : ''}
        ${warnCount > 0 ? `<li>${warnCount} 项建议补充来源、批次或附件</li>` : ''}
        <li>切换到"❌ 缺口提示"标签查看详情</li>
      </ul>
    `;
  }

  renderPackTabContent();
}

document.querySelectorAll('.pack-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.pack-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    state.currentPackTab = tab.dataset.packTab;
    renderPackTabContent();
  });
});

function renderPackTabContent() {
  const pack = state.evidencePacks.find(p => p.id === state.selectedPackId);
  if (!pack) return;
  const container = document.getElementById('packTabContent');
  const clues = (pack.items || []).map(id => state.clues.find(c => c.id === id)).filter(Boolean);
  const factClues = clues.filter(c => c.tag === 'fact');
  const mediaClues = clues.filter(c => c.tag === 'media');
  const rumorClues = clues.filter(c => c.tag === 'rumor');
  const gapIssues = analyzePackGaps(pack);
  const dangerCount = gapIssues.reduce((s, i) => s + i.gaps.filter(g => g.level === 'danger').length, 0);
  const warnCount = gapIssues.reduce((s, i) => s + i.gaps.filter(g => g.level === 'warn').length, 0);

  if (state.currentPackTab === 'toc') {
    container.innerHTML = `
      <div class="toc-summary">
        <div class="summary-card">
          <div class="label">证据总数</div>
          <div class="value">${clues.length}</div>
        </div>
        <div class="summary-card success">
          <div class="label">完整项</div>
          <div class="value">${clues.length - gapIssues.filter(i => !i.packLevel).length}</div>
        </div>
        <div class="summary-card danger">
          <div class="label">严重缺口</div>
          <div class="value">${dangerCount}</div>
        </div>
        <div class="summary-card warning">
          <div class="label">建议补充</div>
          <div class="value">${warnCount}</div>
        </div>
      </div>
      <div class="toc-section">
        <div class="toc-section-header">📌 事实投诉 <span class="count">${factClues.length} 项</span></div>
        ${factClues.length === 0 ? '<div style="padding:16px;text-align:center;color:var(--text-muted);font-size:12px;">暂无</div>' :
          factClues.map((c, idx) => {
            const gaps = analyzeGapsForClue(c);
            return `
              <div class="toc-item">
                <div class="toc-index">A${String(idx + 1).padStart(2, '0')}</div>
                <div class="toc-main">
                  <div class="title">${escapeHtml(c.title)}</div>
                  <div class="meta">
                    <span>📅 ${formatShortDate(c.publishTime || c.createdAt)}</span>
                    ${c.batch ? `<span>🏷️ 批次: ${escapeHtml(c.batch)}</span>` : ''}
                    ${c.source ? `<span>📰 来源: ${escapeHtml(c.source)}</span>` : ''}
                    ${c.attachments?.length ? `<span>📎 ${c.attachments.length}个附件</span>` : ''}
                  </div>
                </div>
                <div class="toc-gaps">
                  ${gaps.map(g => `<span class="gap-pill ${g.level === 'warn' ? 'warn' : ''}">${g.text}</span>`).join('')}
                </div>
              </div>
            `;
          }).join('')
        }
      </div>
      <div style="height:12px;"></div>
      <div class="toc-section">
        <div class="toc-section-header">📰 媒体引用 <span class="count">${mediaClues.length} 项</span></div>
        ${mediaClues.length === 0 ? '<div style="padding:16px;text-align:center;color:var(--text-muted);font-size:12px;">暂无</div>' :
          mediaClues.map((c, idx) => {
            const gaps = analyzeGapsForClue(c);
            return `
              <div class="toc-item">
                <div class="toc-index">B${String(idx + 1).padStart(2, '0')}</div>
                <div class="toc-main">
                  <div class="title">${escapeHtml(c.title)}</div>
                  <div class="meta">
                    <span>📅 ${formatShortDate(c.publishTime || c.createdAt)}</span>
                    ${c.batch ? `<span>🏷️ 批次: ${escapeHtml(c.batch)}</span>` : ''}
                    ${c.source ? `<span>📰 来源: ${escapeHtml(c.source)}</span>` : ''}
                    ${c.attachments?.length ? `<span>📎 ${c.attachments.length}个附件</span>` : ''}
                  </div>
                </div>
                <div class="toc-gaps">
                  ${gaps.map(g => `<span class="gap-pill ${g.level === 'warn' ? 'warn' : ''}">${g.text}</span>`).join('')}
                </div>
              </div>
            `;
          }).join('')
        }
      </div>
      <div style="height:12px;"></div>
      <div class="toc-section">
        <div class="toc-section-header">🔍 疑似谣言 <span class="count">${rumorClues.length} 项</span></div>
        ${rumorClues.length === 0 ? '<div style="padding:16px;text-align:center;color:var(--text-muted);font-size:12px;">暂无</div>' :
          rumorClues.map((c, idx) => {
            const gaps = analyzeGapsForClue(c);
            return `
              <div class="toc-item">
                <div class="toc-index">C${String(idx + 1).padStart(2, '0')}</div>
                <div class="toc-main">
                  <div class="title">${escapeHtml(c.title)}</div>
                  <div class="meta">
                    <span>📅 ${formatShortDate(c.publishTime || c.createdAt)}</span>
                    ${c.batch ? `<span>🏷️ 批次: ${escapeHtml(c.batch)}</span>` : ''}
                    ${c.source ? `<span>📰 来源: ${escapeHtml(c.source)}</span>` : ''}
                    ${c.attachments?.length ? `<span>📎 ${c.attachments.length}个附件</span>` : ''}
                  </div>
                </div>
                <div class="toc-gaps">
                  ${gaps.map(g => `<span class="gap-pill ${g.level === 'warn' ? 'warn' : ''}">${g.text}</span>`).join('')}
                </div>
              </div>
            `;
          }).join('')
        }
      </div>
    `;
  } else if (state.currentPackTab === 'items') {
    container.innerHTML = clues.length === 0 ? `
      <div class="pack-empty-list">
        <div class="empty-icon">📦</div>
        <p>证据包为空</p>
        <p style="font-size:12px;color:var(--text-muted);margin-top:4px;">在线索详情中点击"加入证据包"</p>
        <button class="btn btn-primary btn-sm" onclick="document.querySelector('.tab-item[data-tab=inbox]').click()">前往线索收件箱</button>
      </div>
    ` : `
      <div class="evidence-table">
        <table>
          <thead>
            <tr>
              <th style="width:40px;">#</th>
              <th>标题</th>
              <th style="width:90px;">类型</th>
              <th style="width:120px;">批次</th>
              <th style="width:100px;">发布时间</th>
              <th style="width:60px;">伤害</th>
              <th style="width:60px;">不实</th>
              <th style="width:80px;">完整性</th>
              <th style="width:40px;"></th>
            </tr>
          </thead>
          <tbody>
            ${clues.map((c, idx) => {
              const gaps = analyzeGapsForClue(c);
              const gapDanger = gaps.filter(g => g.level === 'danger').length;
              const gapWarn = gaps.filter(g => g.level === 'warn').length;
              return `
                <tr>
                  <td>${idx + 1}</td>
                  <td>
                    <div style="font-weight:500;">${escapeHtml(c.title)}</div>
                    ${c.url ? `<div style="font-size:11px;color:var(--primary-light);word-break:break-all;">${escapeHtml(c.url)}</div>` : ''}
                  </td>
                  <td class="cell-tag"><span class="tag tag-${c.tag}">${TAG_LABELS[c.tag]?.split(' ')[1]}</span></td>
                  <td style="font-size:12px;">${escapeHtml(c.batch || '-')}</td>
                  <td style="font-size:12px;">${formatShortDate(c.publishTime) || '-'}</td>
                  <td style="text-align:center;">${c.hasInjury ? '✅' : '-'}</td>
                  <td style="text-align:center;">${c.hasExaggeration ? '✅' : '-'}</td>
                  <td>
                    ${gapDanger > 0 ? `<span class="gap-pill">缺${gapDanger}</span>` : ''}
                    ${gapWarn > 0 ? `<span class="gap-pill warn">补${gapWarn}</span>` : ''}
                    ${gapDanger === 0 && gapWarn === 0 ? '<span class="gap-pill" style="background:#d1fae5;color:#065f46;">✓完整</span>' : ''}
                  </td>
                  <td><button class="remove-btn" data-remove="${c.id}" title="移出">×</button></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
    container.querySelectorAll('[data-remove]').forEach(btn => {
      btn.addEventListener('click', () => {
        const clueId = btn.dataset.remove;
        if (!confirm('将此线索从证据包中移出？')) return;
        pack.items = pack.items.filter(id => id !== clueId);
        pack.updatedAt = new Date().toISOString();
        saveData();
        renderPackList();
        renderPackDetail();
      });
    });
  } else if (state.currentPackTab === 'gaps') {
    const items = gapIssues.filter(i => !i.packLevel);
    container.innerHTML = `
      <div class="toc-summary">
        <div class="summary-card">
          <div class="label">已检查证据</div>
          <div class="value">${clues.length}</div>
        </div>
        <div class="summary-card success">
          <div class="label">无缺口</div>
          <div class="value">${clues.length - items.length}</div>
        </div>
        <div class="summary-card danger">
          <div class="label">严重缺项</div>
          <div class="value">${dangerCount}</div>
        </div>
        <div class="summary-card warning">
          <div class="label">待完善项</div>
          <div class="value">${warnCount}</div>
        </div>
      </div>
      ${items.length === 0 ? `
        <div class="pack-empty-list">
          <div class="empty-icon">✅</div>
          <p>所有证据项信息完整，无缺口</p>
        </div>
      ` : `
        ${items.map((item, idx) => {
          const hasDanger = item.gaps.some(g => g.level === 'danger');
          return `
            <div class="gap-item ${hasDanger ? '' : 'warn'}">
              <div class="gap-item-title">
                <div class="name">${idx + 1}. ${escapeHtml(item.clue.title)}</div>
                <span class="tag tag-${item.clue.tag}" style="margin-left:8px;">${TAG_LABELS[item.clue.tag]?.split(' ')[1]}</span>
              </div>
              <div class="gap-item-missing">
                ${item.gaps.map(g => `<span class="gap-pill ${g.level === 'warn' ? 'warn' : ''}">${g.text}</span>`).join('')}
              </div>
              <div style="margin-top:8px;">
                <button class="btn btn-secondary btn-sm" onclick="document.querySelector('.tab-item[data-tab=inbox]').click(); setTimeout(() => { const ev = new CustomEvent('fillClue', {detail:'${item.clue.id}'}); document.dispatchEvent(ev); }, 200);">编辑此线索</button>
              </div>
            </div>
          `;
        }).join('')}
      `}
    `;
  }
}

document.addEventListener('fillClue', (e) => {
  if (e.detail) selectClue(e.detail);
});

document.getElementById('btnAddPack').addEventListener('click', createNewPack);
document.getElementById('btnDeletePack').addEventListener('click', () => {
  if (!state.selectedPackId) return;
  if (!confirm('确定删除此证据包吗？（线索本身不会被删除）')) return;
  state.evidencePacks = state.evidencePacks.filter(p => p.id !== state.selectedPackId);
  state.selectedPackId = null;
  saveData();
  renderPackList();
  renderNoteList();
  renderRelatedOptions();
  document.getElementById('packEmptyState').style.display = 'flex';
  document.getElementById('packDetail').style.display = 'none';
});

document.getElementById('btnSavePackMeta').addEventListener('click', () => {
  const pack = state.evidencePacks.find(p => p.id === state.selectedPackId);
  if (!pack) return;
  pack.name = document.getElementById('packNameInput').value.trim() || pack.name;
  pack.event = document.getElementById('packEvent').value.trim();
  const ds = document.getElementById('packDateStart').value;
  const de = document.getElementById('packDateEnd').value;
  pack.dateStart = ds ? new Date(ds).toISOString() : '';
  pack.dateEnd = de ? new Date(de + 'T23:59:59').toISOString() : '';
  pack.updatedAt = new Date().toISOString();
  saveData();
  renderPackList();
  renderPackDetail();
  renderRelatedOptions();
  alert('已保存');
});

document.getElementById('packSearch').addEventListener('input', renderPackList);
document.getElementById('packSort').addEventListener('change', renderPackList);

// =============== 风险备注 ===============
function getFilteredNotes() {
  const search = document.getElementById('noteSearch').value.toLowerCase().trim();
  const filterCategory = document.getElementById('noteFilterCategory').value;
  const filterSeverity = document.getElementById('noteFilterSeverity').value;

  return state.riskNotes.filter(n => {
    if (filterCategory && n.category !== filterCategory) return false;
    if (filterSeverity && n.severity !== filterSeverity) return false;
    if (search) {
      const haystack = [n.title, n.description, n.statement, n.followUp, (n.departments || []).join(' ')]
        .filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  }).sort((a, b) => {
    const sevOrder = { high: 0, medium: 1, low: 2 };
    if (sevOrder[a.severity] !== sevOrder[b.severity]) return sevOrder[a.severity] - sevOrder[b.severity];
    return new Date(b.createdAt) - new Date(a.createdAt);
  });
}

function renderNoteList() {
  const list = document.getElementById('noteList');
  const notes = getFilteredNotes();

  if (notes.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <p>暂无风险备注，点击"新建备注"</p>
      </div>
    `;
    return;
  }

  list.innerHTML = notes.map(n => {
    const deptCount = (n.departments || []).length;
    const checkedCount = (n.checklist || []).filter(c => c.checked).length;
    const totalCheck = (n.checklist || []).length;
    const flags = [];
    if (n.regulatoryFlag) flags.push('<span class="flag-icon">⚖️ 监管</span>');
    if (n.deadline && new Date(n.deadline) < new Date() && !n.resolved) flags.push('<span class="flag-icon">⏰ 逾期</span>');
    return `
      <div class="list-item ${state.selectedNoteId === n.id ? 'active' : ''} ${n.resolved ? 'resolved' : ''}" data-id="${n.id}">
        <div class="list-item-header" style="display:flex;align-items:stretch;">
          <div class="severity-bar severity-${n.severity}"></div>
          <div class="list-item-title" style="flex:1;">${escapeHtml(n.title || '未命名')}</div>
        </div>
        <div class="note-meta-row">
          <span class="tag tag-${n.category}">${CATEGORY_LABELS[n.category]?.split(' ')[1] || n.category}</span>
          <span class="tag tag-${n.severity}">${SEVERITY_LABELS[n.severity]?.split(' ')[1] || n.severity}</span>
          ${flags.join('')}
        </div>
        <div class="note-meta-row">
          ${deptCount > 0 ? `<span class="list-item-batch">👥 ${deptCount}个部门</span>` : ''}
          ${totalCheck > 0 ? `<span class="list-item-batch">✅ ${checkedCount}/${totalCheck}</span>` : ''}
          ${n.owner ? `<span class="list-item-date">👤 ${escapeHtml(n.owner)}</span>` : ''}
        </div>
        <div class="note-meta-row">
          <span class="list-item-date">🕒 ${formatShortDate(n.createdAt)}</span>
          ${n.resolved ? '<span class="tag tag-done">已关闭</span>' : ''}
        </div>
      </div>
    `;
  }).join('');

  list.querySelectorAll('.list-item').forEach(item => {
    item.addEventListener('click', () => selectNote(item.dataset.id));
  });
}

function selectNote(id) {
  const note = state.riskNotes.find(n => n.id === id);
  if (!note) return;
  state.selectedNoteId = id;
  renderNoteList();

  document.getElementById('noteEmptyState').style.display = 'none';
  document.getElementById('noteDetail').style.display = 'flex';

  document.getElementById('noteTitle').textContent = note.resolved ? '✅ ' + (note.title || '备注') : (note.title || '备注');
  document.getElementById('noteTitleInput').value = note.title || '';
  document.getElementById('noteCategory').value = note.category || 'statement';
  document.getElementById('noteSeverity').value = note.severity || 'medium';
  document.getElementById('noteRelated').value = note.relatedId || '';
  document.getElementById('noteRegulatoryFlag').checked = !!note.regulatoryFlag;
  document.getElementById('noteDescription').value = note.description || '';
  document.getElementById('noteStatement').value = note.statement || '';
  document.getElementById('noteFollowUp').value = note.followUp || '';
  document.getElementById('noteOwner').value = note.owner || '';
  document.getElementById('noteDeadline').value = note.deadline ? note.deadline.slice(0, 10) : '';
  document.getElementById('noteResolved').checked = !!note.resolved;

  state.deptTags = [...(note.departments || [])];
  state.checkItems = JSON.parse(JSON.stringify(note.checklist || []));
  renderDeptTags();
  renderChecklist();
}

function createNewNote() {
  const now = new Date().toISOString();
  const note = {
    id: uid(),
    title: '',
    category: 'statement',
    severity: 'medium',
    relatedId: '',
    departments: [],
    regulatoryFlag: false,
    description: '',
    statement: '',
    checklist: [],
    followUp: '',
    owner: '',
    deadline: '',
    resolved: false,
    createdAt: now,
    updatedAt: now
  };
  state.riskNotes.unshift(note);
  state.selectedNoteId = note.id;
  saveData();
  renderNoteList();
  selectNote(note.id);
  document.getElementById('noteTitleInput').focus();
}

function saveCurrentNote() {
  if (!state.selectedNoteId) return;
  const note = state.riskNotes.find(n => n.id === state.selectedNoteId);
  if (!note) return;

  note.title = document.getElementById('noteTitleInput').value.trim();
  note.category = document.getElementById('noteCategory').value;
  note.severity = document.getElementById('noteSeverity').value;
  note.relatedId = document.getElementById('noteRelated').value;
  note.regulatoryFlag = document.getElementById('noteRegulatoryFlag').checked;
  note.description = document.getElementById('noteDescription').value;
  note.statement = document.getElementById('noteStatement').value;
  note.followUp = document.getElementById('noteFollowUp').value;
  note.owner = document.getElementById('noteOwner').value.trim();
  const dl = document.getElementById('noteDeadline').value;
  note.deadline = dl ? new Date(dl).toISOString() : '';
  note.resolved = document.getElementById('noteResolved').checked;
  note.departments = [...state.deptTags];
  note.checklist = JSON.parse(JSON.stringify(state.checkItems));
  note.updatedAt = new Date().toISOString();

  if (!note.title) {
    note.title = `备注-${new Date(note.createdAt).toLocaleDateString('zh-CN')}`;
    document.getElementById('noteTitleInput').value = note.title;
  }

  saveData();
  renderNoteList();
}

function deleteCurrentNote() {
  if (!state.selectedNoteId) return;
  if (!confirm('确定删除此备注吗？')) return;
  state.riskNotes = state.riskNotes.filter(n => n.id !== state.selectedNoteId);
  state.selectedNoteId = null;
  state.deptTags = [];
  state.checkItems = [];
  saveData();
  renderNoteList();
  document.getElementById('noteEmptyState').style.display = 'flex';
  document.getElementById('noteDetail').style.display = 'none';
}

function renderDeptTags() {
  const container = document.getElementById('deptTags');
  container.innerHTML = state.deptTags.map((d, i) => `
    <span class="dept-tag">${escapeHtml(d)}<span data-idx="${i}">×</span></span>
  `).join('');
  container.querySelectorAll('.dept-tag span').forEach(s => {
    s.addEventListener('click', () => {
      state.deptTags.splice(parseInt(s.dataset.idx), 1);
      renderDeptTags();
    });
  });
}

const deptInput = document.getElementById('deptInput');
deptInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    const v = deptInput.value.trim();
    if (v && !state.deptTags.includes(v)) {
      state.deptTags.push(v);
      renderDeptTags();
    }
    deptInput.value = '';
  } else if (e.key === 'Backspace' && !deptInput.value && state.deptTags.length > 0) {
    state.deptTags.pop();
    renderDeptTags();
  }
});

function renderChecklist() {
  const container = document.getElementById('checklist');
  if (state.checkItems.length === 0) {
    container.innerHTML = '<div style="text-align:center;padding:12px;color:var(--text-muted);font-size:12px;">暂无确认项，点击下方按钮添加</div>';
    return;
  }
  container.innerHTML = state.checkItems.map((item, idx) => `
    <div class="check-item">
      <input type="checkbox" ${item.checked ? 'checked' : ''} data-check="${idx}">
      <textarea class="check-item-input ${item.checked ? 'done' : ''}" data-input="${idx}" rows="1">${escapeHtml(item.text || '')}</textarea>
      <div class="check-item-remove" data-remove="${idx}" title="删除">×</div>
    </div>
  `).join('');
  container.querySelectorAll('[data-check]').forEach(cb => {
    cb.addEventListener('change', () => {
      state.checkItems[parseInt(cb.dataset.check)].checked = cb.checked;
      renderChecklist();
    });
  });
  container.querySelectorAll('[data-input]').forEach(inp => {
    inp.addEventListener('input', () => {
      state.checkItems[parseInt(inp.dataset.input)].text = inp.value;
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        state.checkItems[parseInt(inp.dataset.input) + 1] = state.checkItems[parseInt(inp.dataset.input) + 1] || {};
        state.checkItems.splice(parseInt(inp.dataset.input) + 1, 0, { text: '', checked: false });
        renderChecklist();
      }
    });
  });
  container.querySelectorAll('[data-remove]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.checkItems.splice(parseInt(btn.dataset.remove), 1);
      renderChecklist();
    });
  });
}

document.getElementById('btnAddCheckItem').addEventListener('click', () => {
  state.checkItems.push({ text: '', checked: false });
  renderChecklist();
  setTimeout(() => {
    const inputs = document.querySelectorAll('[data-input]');
    if (inputs.length > 0) inputs[inputs.length - 1].focus();
  }, 50);
});

function renderRelatedOptions() {
  const clueGroup = document.getElementById('relatedCluesGroup');
  const packGroup = document.getElementById('relatedPacksGroup');
  clueGroup.innerHTML = state.clues.map(c => `<option value="clue:${c.id}">📎 ${escapeHtml(c.title)}</option>`).join('');
  packGroup.innerHTML = state.evidencePacks.map(p => `<option value="pack:${p.id}">📁 ${escapeHtml(p.name)}</option>`).join('');
}

document.getElementById('btnAddNote').addEventListener('click', createNewNote);
document.getElementById('btnSaveNote').addEventListener('click', saveCurrentNote);
document.getElementById('btnDeleteNote').addEventListener('click', deleteCurrentNote);
document.getElementById('noteSearch').addEventListener('input', renderNoteList);
document.getElementById('noteFilterCategory').addEventListener('change', renderNoteList);
document.getElementById('noteFilterSeverity').addEventListener('change', renderNoteList);

// =============== 导出功能 ===============
function buildReportMd() {
  let md = `# 召回舆情证据整理报告\n\n导出时间：${new Date().toLocaleString('zh-CN')}\n\n`;
  md += `## 数据概览\n\n- 线索总数：${state.clues.length}\n- 证据包数：${state.evidencePacks.length}\n- 风险备注数：${state.riskNotes.length}\n\n`;

  md += `## 证据包目录\n\n`;
  state.evidencePacks.forEach(p => {
    const clues = (p.items || []).map(id => state.clues.find(c => c.id === id)).filter(Boolean);
    md += `### 📁 ${p.name}\n\n`;
    if (p.event) md += `事件节点：${p.event}\n\n`;
    if (p.dateStart && p.dateEnd) md += `日期范围：${formatShortDate(p.dateStart)} ~ ${formatShortDate(p.dateEnd)}\n\n`;
    md += `包含证据：${clues.length} 项\n\n`;
    const gaps = analyzePackGaps(p).filter(i => !i.packLevel);
    if (gaps.length > 0) md += `⚠️ 缺口项：${gaps.length} 条证据存在信息不完整\n\n`;
    md += `| # | 类型 | 标题 | 批次 | 发布时间 | 完整性 |\n`;
    md += `|---|---|---|---|---|---|\n`;
    clues.forEach((c, i) => {
      const gapList = analyzeGapsForClue(c);
      const complete = gapList.length === 0 ? '✓完整' : `缺${gapList.length}项`;
      md += `| ${i + 1} | ${TAG_LABELS[c.tag] || c.tag} | ${c.title || ''} | ${c.batch || ''} | ${formatShortDate(c.publishTime) || ''} | ${complete} |\n`;
    });
    md += '\n';
  });

  md += `## 风险备注摘要\n\n`;
  state.riskNotes.forEach(n => {
    md += `### ${n.resolved ? '✅' : '⚠️'} ${SEVERITY_LABELS[n.severity] || n.severity} ${n.title || '未命名'}\n\n`;
    md += `- 类别：${CATEGORY_LABELS[n.category] || n.category}\n`;
    if (n.regulatoryFlag) md += `- ⚖️ **涉及监管关注**\n`;
    if (n.departments?.length) md += `- 涉及部门：${n.departments.join('、')}\n`;
    if (n.owner) md += `- 负责人：${n.owner}\n`;
    if (n.deadline) md += `- 截止：${formatShortDate(n.deadline)}\n`;
    md += `\n`;
    if (n.description) md += `**问题描述**\n\n${n.description}\n\n`;
    if (n.statement) md += `**建议口径**\n\n> ${n.statement.split('\n').join('\n> ')}\n\n`;
    if (n.checklist?.length) {
      md += `**待确认事项**\n\n`;
      n.checklist.forEach(c => {
        md += `- ${c.checked ? '✅' : '⬜'} ${c.text || ''}\n`;
      });
      md += '\n';
    }
    if (n.followUp) md += `**后续跟进**\n\n${n.followUp}\n\n`;
  });
  return md;
}

function downloadBlob(filename, content, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 100);
}

document.getElementById('exportBtn').addEventListener('click', async () => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const summary = {
    exportTime: new Date().toISOString(),
    cluesCount: state.clues.length,
    packsCount: state.evidencePacks.length,
    notesCount: state.riskNotes.length,
    clues: state.clues,
    evidencePacks: state.evidencePacks,
    riskNotes: state.riskNotes
  };
  const md = buildReportMd();

  if (!isElectron) {
    downloadBlob(`证据摘要_${timestamp}.json`, JSON.stringify(summary, null, 2), 'application/json');
    setTimeout(() => {
      downloadBlob(`证据报告_${timestamp}.md`, md, 'text/markdown;charset=utf-8');
    }, 500);
    alert(`导出完成！\n\n已下载 2 个文件：\n- 证据摘要_${timestamp}.json\n- 证据报告_${timestamp}.md`);
    return;
  }

  const dirs = await storageLayer.selectDirectory();
  if (!dirs || dirs.length === 0) return;
  const fs = require('fs');
  const path = require('path');
  const exportDir = path.join(dirs[0], `证据导出_${timestamp}`);
  fs.mkdirSync(exportDir, { recursive: true });
  fs.writeFileSync(path.join(exportDir, '数据摘要.json'), JSON.stringify(summary, null, 2), 'utf-8');
  fs.writeFileSync(path.join(exportDir, '证据报告.md'), md, 'utf-8');

  const filesDir = path.join(exportDir, '附件');
  fs.mkdirSync(filesDir, { recursive: true });
  let copiedCount = 0;
  state.clues.forEach(c => {
    (c.attachments || []).forEach(a => {
      const safeName = `${c.id}_${a.fileName}`.replace(/[\\/:*?"<>|]/g, '_');
      try {
        if (a.filePath && fs.existsSync(a.filePath)) {
          fs.copyFileSync(a.filePath, path.join(filesDir, safeName));
          copiedCount++;
        } else if (a.fileDataUrl) {
          const base64 = a.fileDataUrl.split(',')[1];
          fs.writeFileSync(path.join(filesDir, safeName), Buffer.from(base64, 'base64'));
          copiedCount++;
        }
      } catch (e) {
        console.warn('复制附件失败:', e);
      }
    });
  });

  alert(`导出完成！\n\n目录：${exportDir}\n附件复制：${copiedCount} 个文件`);
});

// =============== 初始化 ===============
window.addEventListener('DOMContentLoaded', () => {
  loadData();
});

setInterval(saveData, 30000);
