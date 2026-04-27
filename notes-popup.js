// ══ NOTES PRO — Core Logic ══

var notes = [];
var activeId = null;
var saveTimer = null;
var THEMES = ['dark','light','midnight'];
var themeIdx = 0;

function loadNotes() {
  try {
    chrome.storage.local.get('notes_data', function(r) {
      if (r && r.notes_data && r.notes_data.length) { notes = r.notes_data; }
      renderList(); updateStats();
    });
  } catch(e) {
    try { notes = JSON.parse(localStorage.getItem('notes_data') || '[]'); } catch(e2) { notes = []; }
    renderList(); updateStats();
  }
}

function saveNotes() {
  try { chrome.storage.local.set({ notes_data: notes }); } catch(e) {}
  try { localStorage.setItem('notes_data', JSON.stringify(notes)); } catch(e) {}
}

function loadTheme() {
  try {
    chrome.storage.local.get('notesTheme', function(r) {
      if (r && r.notesTheme) {
        document.body.setAttribute('data-theme', r.notesTheme);
        themeIdx = THEMES.indexOf(r.notesTheme);
        if (themeIdx < 0) themeIdx = 0;
      }
    });
  } catch(e) {}
}

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2,6); }

function showToast(msg, dur) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(function() { t.classList.remove('show'); }, dur || 2200);
}

function formatDate(ts) {
  var d = new Date(ts);
  return d.getDate().toString().padStart(2,'0') + '/' +
    (d.getMonth()+1).toString().padStart(2,'0') + ' ' +
    d.getHours().toString().padStart(2,'0') + ':' +
    d.getMinutes().toString().padStart(2,'0');
}

function getEditorHTML() {
  var ed = document.getElementById('noteEditor');
  return ed ? ed.innerHTML : '';
}

function getEditorText() {
  var ed = document.getElementById('noteEditor');
  return ed ? (ed.innerText || ed.textContent) : '';
}

function setEditorHTML(html) {
  var ed = document.getElementById('noteEditor');
  if (ed) ed.innerHTML = html || '';
}

function htmlToPlainText(html) {
  var tmp = document.createElement('div');
  tmp.innerHTML = html;
  tmp.querySelectorAll('br').forEach(function(br) { br.replaceWith('\n'); });
  tmp.querySelectorAll('p,div,h1,h2,h3,h4,li,blockquote').forEach(function(el) {
    el.insertAdjacentText('afterend', '\n');
  });
  return (tmp.textContent || tmp.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
}

function htmlToMarkdown(html) {
  return html
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '# $1\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '## $1\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '### $1\n')
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**')
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*')
    .replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '*$1*')
    .replace(/<u[^>]*>([\s\S]*?)<\/u>/gi, '_$1_')
    .replace(/<del[^>]*>([\s\S]*?)<\/del>/gi, '~~$1~~')
    .replace(/<s[^>]*>([\s\S]*?)<\/s>/gi, '~~$1~~')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, '> $1\n')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n')
    .replace(/<ul[^>]*>|<\/ul>|<ol[^>]*>|<\/ol>/gi, '')
    .replace(/<hr[^>]*>/gi, '\n---\n')
    .replace(/<br[^>]*>/gi, '\n')
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '$1\n')
    .replace(/<div[^>]*>([\s\S]*?)<\/div>/gi, '$1\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
    .replace(/&nbsp;/g,' ').replace(/\n{3,}/g, '\n\n').trim();
}

function getFilteredNotes() {
  var q = document.getElementById('searchInp').value.toLowerCase().trim();
  var tag = document.getElementById('tagFilter').value;
  return notes.filter(function(n) {
    var plain = htmlToPlainText(n.content || '').toLowerCase();
    var matchQ = !q || (n.title||'').toLowerCase().includes(q) || plain.includes(q);
    var matchTag = !tag || (n.tags && n.tags.includes(tag));
    return matchQ && matchTag;
  }).sort(function(a, b) {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    return b.updated - a.updated;
  });
}

function renderList() {
  var filtered = getFilteredNotes();
  var list = document.getElementById('noteList');
  if (!filtered.length) {
    list.innerHTML = '<div style="padding:12px 10px;font-size:10px;color:var(--t3);text-align:center;">Không có ghi chú</div>';
    updateTagFilter(); return;
  }
  list.innerHTML = filtered.map(function(n) {
    var plain = htmlToPlainText(n.content || '');
    var tagsHtml = (n.tags||[]).map(function(t) { return '<span class="tag-badge">'+t+'</span>'; }).join('');
    return '<div class="note-item' + (n.id===activeId?' active':'') + '" data-id="'+n.id+'">' +
      (n.pinned ? '<div class="note-pin-badge">📌</div>' : '') +
      '<div class="note-item-title">'+(n.title||'(Không tiêu đề)')+'</div>' +
      '<div class="note-item-preview">'+(plain.substring(0,45)||'Ghi chú trống')+'</div>' +
      tagsHtml +
      '<div class="note-item-date">'+formatDate(n.updated)+'</div></div>';
  }).join('');
  list.querySelectorAll('.note-item').forEach(function(el) {
    el.addEventListener('click', function() { openNote(this.dataset.id); });
  });
  updateTagFilter(); updateStats();
}

function updateTagFilter() {
  var allTags = [];
  notes.forEach(function(n) {
    (n.tags||[]).forEach(function(t) { if(t && !allTags.includes(t)) allTags.push(t); });
  });
  var sel = document.getElementById('tagFilter');
  var cur = sel.value;
  sel.innerHTML = '<option value="">Tất cả</option>' +
    allTags.map(function(t) { return '<option value="'+t+'">'+t+'</option>'; }).join('');
  if (cur) sel.value = cur;
}

function updateStats() {
  document.getElementById('noteCount').textContent = notes.length + ' ghi chú';
}

function openNote(id) {
  var note = notes.find(function(n) { return n.id === id; });
  if (!note) return;
  activeId = id;
  document.getElementById('emptyState').style.display = 'none';
  var ae = document.getElementById('activeEditor');
  ae.style.display = 'flex';
  document.getElementById('noteTitleInp').value = note.title || '';
  document.getElementById('noteTagsInp').value = (note.tags||[]).join(', ');
  setEditorHTML(note.content || '');
  updateWordCount();
  document.getElementById('lastSaved').textContent = '✅ ' + formatDate(note.updated);
  renderList();
  // Nếu đang xem preview thì cập nhật nội dung mới
  if (typeof previewOpen !== 'undefined' && previewOpen) { renderPreview(); }
}

function saveActive() {
  if (!activeId) return;
  var note = notes.find(function(n) { return n.id === activeId; });
  if (!note) return;
  note.title = document.getElementById('noteTitleInp').value.trim() || '(Không tiêu đề)';
  note.content = getEditorHTML();
  note.tags = document.getElementById('noteTagsInp').value.split(',').map(function(t){ return t.trim(); }).filter(Boolean);
  note.updated = Date.now();
  saveNotes(); renderList();
  document.getElementById('lastSaved').textContent = '✅ ' + formatDate(note.updated);
}

function autoSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveActive, 600);
}

function updateWordCount() {
  var txt = getEditorText();
  var words = txt.trim() ? txt.trim().split(/\s+/).length : 0;
  document.getElementById('wordCount').textContent = words + ' từ, ' + txt.length + ' ký tự';
}

// ── TOOLBAR execCommand ──
function fmt(cmd, val) {
  document.getElementById('noteEditor').focus();
  document.execCommand(cmd, false, val || null);
  autoSave(); updateWordCount();
}
function wrapBlock(tag) {
  document.getElementById('noteEditor').focus();
  document.execCommand('formatBlock', false, tag);
  autoSave();
}

document.addEventListener('DOMContentLoaded', function() {
  document.getElementById('tb-bold').addEventListener('click', function() { fmt('bold'); });
  document.getElementById('tb-italic').addEventListener('click', function() { fmt('italic'); });
  document.getElementById('tb-underline').addEventListener('click', function() { fmt('underline'); });
  document.getElementById('tb-strike').addEventListener('click', function() { fmt('strikeThrough'); });
  document.getElementById('tb-h1').addEventListener('click', function() { wrapBlock('h1'); });
  document.getElementById('tb-h2').addEventListener('click', function() { wrapBlock('h2'); });
  document.getElementById('tb-h3').addEventListener('click', function() { wrapBlock('h3'); });
  document.getElementById('tb-p').addEventListener('click', function() { wrapBlock('p'); });
  document.getElementById('tb-ul').addEventListener('click', function() { fmt('insertUnorderedList'); });
  document.getElementById('tb-ol').addEventListener('click', function() { fmt('insertOrderedList'); });
  document.getElementById('tb-quote').addEventListener('click', function() { wrapBlock('blockquote'); });
  document.getElementById('tb-hr').addEventListener('click', function() { fmt('insertHorizontalRule'); });
  document.getElementById('tb-link').addEventListener('click', function() {
    var url = prompt('Nhập URL:', 'https://');
    if (url) fmt('createLink', url);
  });
  document.getElementById('tb-color').addEventListener('input', function() { fmt('foreColor', this.value); });
  document.getElementById('tb-highlight').addEventListener('input', function() { fmt('hiliteColor', this.value); });
  document.getElementById('tb-align-l').addEventListener('click', function() { fmt('justifyLeft'); });
  document.getElementById('tb-align-c').addEventListener('click', function() { fmt('justifyCenter'); });
  document.getElementById('tb-align-r').addEventListener('click', function() { fmt('justifyRight'); });
  document.getElementById('tb-clear').addEventListener('click', function() {
    document.getElementById('noteEditor').focus();
    document.execCommand('removeFormat', false, null);
    autoSave();
  });

  var editor = document.getElementById('noteEditor');
  editor.addEventListener('input', function() { autoSave(); updateWordCount(); });
  editor.addEventListener('keydown', function(e) {
    if (e.ctrlKey || e.metaKey) {
      if (e.key==='b') { e.preventDefault(); fmt('bold'); }
      if (e.key==='i') { e.preventDefault(); fmt('italic'); }
      if (e.key==='u') { e.preventDefault(); fmt('underline'); }
      if (e.key==='s') { e.preventDefault(); saveActive(); showToast('✅ Đã lưu!'); }
    }
  });
  editor.addEventListener('paste', function(e) {
    e.preventDefault();
    var text = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, text);
  });

  document.getElementById('noteTitleInp').addEventListener('input', autoSave);
  document.getElementById('noteTagsInp').addEventListener('input', autoSave);
  document.getElementById('addNoteBtn').addEventListener('click', function() {
    var note = { id: uid(), title: '', content: '', tags: [], pinned: false, created: Date.now(), updated: Date.now() };
    notes.unshift(note); saveNotes(); openNote(note.id);
    document.getElementById('noteTitleInp').focus();
    showToast('✅ Đã tạo ghi chú mới!');
  });

  document.getElementById('pinNoteBtn').addEventListener('click', function() {
    if (!activeId) return;
    var note = notes.find(function(n) { return n.id === activeId; });
    if (!note) return;
    note.pinned = !note.pinned; saveNotes(); renderList();
    showToast(note.pinned ? '📌 Đã ghim!' : '📌 Đã bỏ ghim!');
  });

  // ── PREVIEW OVERLAY ──
  // Preview thay thế editor: ẩn toolbar + inputs + editor, hiện preview-overlay
  var previewOpen = false;

  function renderPreview() {
    var scroll = document.getElementById('previewScroll');
    var pvTitle = document.getElementById('pvNoteTitle');
    if (!activeId) {
      scroll.innerHTML = '<div class="pv-empty">Chọn một ghi chú để preview</div>';
      pvTitle.textContent = '';
      return;
    }
    var note = notes.find(function(n) { return n.id === activeId; });
    if (!note) { scroll.innerHTML = '<div class="pv-empty">Không tìm thấy ghi chú</div>'; return; }

    pvTitle.textContent = note.title || '(Không tiêu đề)';

    var tagsHtml = '';
    if (note.tags && note.tags.length) {
      tagsHtml = '<div class="pv-tags">' +
        note.tags.map(function(t){ return '<span class="pv-tag">#'+t+'</span>'; }).join('') +
        '</div>';
    }
    var titleHtml = note.title
      ? '<div class="pv-title">' + note.title.replace(/</g,'&lt;').replace(/>/g,'&gt;') + '</div>'
      : '';

    scroll.innerHTML = titleHtml + tagsHtml +
      '<div class="pv-content">' + (note.content || '<span style="color:var(--t3)">Ghi chú trống</span>') + '</div>';
  }

  function openPreview() {
    if (!activeId) { showToast('Chọn một ghi chú trước!'); return; }
    previewOpen = true;
    // Ẩn toàn bộ activeEditor (toolbar + inputs + editor)
    document.getElementById('activeEditor').style.display = 'none';
    // Hiện overlay
    document.getElementById('previewOverlay').classList.add('active');
    // Cập nhật icon button
    var btn = document.getElementById('previewBtn');
    btn.textContent = '👁';
    btn.style.color = 'var(--brand)';
    renderPreview();
  }

  function closePreview() {
    previewOpen = false;
    document.getElementById('previewOverlay').classList.remove('active');
    // Hiện lại editor nếu có note đang chọn
    if (activeId) {
      document.getElementById('activeEditor').style.display = 'flex';
    }
    var btn = document.getElementById('previewBtn');
    btn.style.color = '';
  }

  document.getElementById('previewBtn').addEventListener('click', function() {
    if (previewOpen) closePreview(); else openPreview();
  });

  document.getElementById('previewExit').addEventListener('click', closePreview);

  document.getElementById('deleteNoteBtn').addEventListener('click', function() {
    if (!activeId) { showToast('⚠️ Chưa chọn ghi chú!'); return; }
    if (!confirm('Xóa ghi chú này?')) return;
    notes = notes.filter(function(n) { return n.id !== activeId; });
    activeId = null; saveNotes();
    document.getElementById('emptyState').style.display = 'flex';
    document.getElementById('activeEditor').style.display = 'none';
    renderList(); showToast('🗑 Đã xóa!');
  });

  document.getElementById('searchInp').addEventListener('input', renderList);
  document.getElementById('tagFilter').addEventListener('change', renderList);

  document.getElementById('themeBtn').addEventListener('click', function() {
    themeIdx = (themeIdx + 1) % THEMES.length;
    var t = THEMES[themeIdx];
    document.body.setAttribute('data-theme', t);
    try { chrome.storage.local.set({ notesTheme: t }); } catch(e) {}
  });

  // ── EXPORT ──
  document.getElementById('exportBtn').addEventListener('click', function() {
    document.getElementById('exportModal').classList.add('show');
  });
  document.getElementById('closeExportModal').addEventListener('click', function() {
    document.getElementById('exportModal').classList.remove('show');
  });

  document.getElementById('exp-md').addEventListener('click', function() {
    if (!activeId) { showToast('⚠️ Chưa chọn ghi chú!'); return; }
    var note = notes.find(function(n) { return n.id === activeId; });
    if (!note) return;
    var md = '# ' + (note.title||'Ghi chú') + '\n\n' + htmlToMarkdown(note.content||'');
    downloadBlob(new Blob(['\uFEFF'+md], {type:'text/markdown;charset=utf-8'}), (note.title||'note')+'.md');
    document.getElementById('exportModal').classList.remove('show');
    showToast('✅ Đã xuất Markdown!');
  });

  document.getElementById('exp-txt').addEventListener('click', function() {
    if (!activeId) { showToast('⚠️ Chưa chọn ghi chú!'); return; }
    var note = notes.find(function(n) { return n.id === activeId; });
    if (!note) return;
    var plain = (note.title||'Ghi chú') + '\n' + '='.repeat(40) + '\n\n' + htmlToPlainText(note.content||'');
    // UTF-8 BOM để Windows/Notepad hiển thị đúng tiếng Việt
    downloadBlob(new Blob(['\uFEFF'+plain], {type:'text/plain;charset=utf-8'}), (note.title||'note')+'.txt');
    document.getElementById('exportModal').classList.remove('show');
    showToast('✅ Đã xuất TXT (UTF-8)!');
  });

  document.getElementById('exp-word').addEventListener('click', function() {
    if (!activeId) { showToast('⚠️ Chưa chọn ghi chú!'); return; }
    var note = notes.find(function(n) { return n.id === activeId; });
    if (!note) return;
    var wordHtml = [
      '<!DOCTYPE html>',
      '<html xmlns:o="urn:schemas-microsoft-com:office:office"',
      '  xmlns:w="urn:schemas-microsoft-com:office:word"',
      '  xmlns="http://www.w3.org/TR/REC-html40">',
      '<head><meta charset="UTF-8">',
      '<meta name=ProgId content=Word.Document>',
      '<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View>',
      '<w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->',
      '<style>',
      '@page { margin: 2.5cm; }',
      'body { font-family: "Times New Roman",serif; font-size: 13pt; line-height: 1.8; color:#000; }',
      'h1 { font-size:18pt; font-weight:bold; margin:16pt 0 8pt; }',
      'h2 { font-size:15pt; font-weight:bold; margin:14pt 0 6pt; }',
      'h3 { font-size:13pt; font-weight:bold; margin:12pt 0 5pt; }',
      'p { margin:0 0 8pt; }',
      'blockquote { border-left:3pt solid #888; padding-left:12pt; color:#444; margin:8pt 0; }',
      'code { font-family:"Courier New",monospace; background:#f4f4f4; padding:1pt 3pt; }',
      'ul,ol { margin:6pt 0; padding-left:20pt; }',
      'li { margin:3pt 0; }',
      'hr { border:none; border-top:1pt solid #ccc; margin:12pt 0; }',
      'a { color:#0563C1; }',
      '</style></head><body>',
      '<h1>' + (note.title||'Ghi chú') + '</h1>',
      '<p style="color:#888;font-size:10pt;font-style:italic;">Ngày tạo: ' + new Date(note.created||note.updated).toLocaleString('vi-VN') + '</p>',
      '<hr>',
      note.content || '',
      '</body></html>'
    ].join('\n');
    downloadBlob(new Blob([wordHtml], {type:'application/msword;charset=utf-8'}), (note.title||'note')+'.doc');
    document.getElementById('exportModal').classList.remove('show');
    showToast('✅ Đã xuất Word (.doc)!');
  });

  document.getElementById('exp-json').addEventListener('click', function() {
    downloadBlob(new Blob(['\uFEFF'+JSON.stringify(notes,null,2)], {type:'application/json;charset=utf-8'}), 'notes-backup-'+Date.now()+'.json');
    document.getElementById('exportModal').classList.remove('show');
    showToast('✅ Đã xuất '+notes.length+' ghi chú!');
  });

  document.getElementById('imp-json').addEventListener('click', function() {
    document.getElementById('imp-file').click();
  });
  document.getElementById('imp-file').addEventListener('change', function(e) {
    var file = e.target.files[0]; if (!file) return;
    var reader = new FileReader();
    reader.onload = function(ev) {
      try {
        var text = ev.target.result.replace(/^\uFEFF/, '');
        var imported = JSON.parse(text);
        if (!Array.isArray(imported)) throw new Error('Định dạng không hợp lệ');
        var count = 0;
        imported.forEach(function(n) {
          if (n.id && !notes.find(function(x){ return x.id===n.id; })) { notes.push(n); count++; }
        });
        saveNotes(); renderList();
        document.getElementById('exportModal').classList.remove('show');
        showToast('✅ Đã nhập '+count+' ghi chú!');
      } catch(err) { showToast('❌ File không hợp lệ!'); }
    };
    reader.readAsText(file, 'utf-8');
    this.value = '';
  });

  // ── CLOUD ──
  document.getElementById('cloudBtn').addEventListener('click', function() {
    document.getElementById('cloudModal').classList.add('show');
    document.getElementById('cloud-msg').textContent = '';
    try {
      chrome.storage.local.get('notes_cloud_uid', function(r) {
        if (r && r.notes_cloud_uid) document.getElementById('cloud-uid').value = r.notes_cloud_uid;
      });
    } catch(e) {}
    document.getElementById('cs-count').textContent = notes.length;
    if (notes.length) {
      var maxTs = Math.max.apply(null, notes.map(function(n){ return n.updated||0; }));
      document.getElementById('cs-updated').textContent = formatDate(maxTs);
    } else { document.getElementById('cs-updated').textContent = '—'; }
  });
  document.getElementById('closeCloudModal').addEventListener('click', function() {
    document.getElementById('cloudModal').classList.remove('show');
  });
  document.getElementById('cloud-backup-btn').addEventListener('click', async function() {
    var uid = document.getElementById('cloud-uid').value.trim();
    var pin = document.getElementById('cloud-pin').value.trim();
    var msg = document.getElementById('cloud-msg');
    if (!uid) { msg.textContent = '⚠️ Vui lòng nhập User ID!'; return; }
    msg.textContent = '⏳ Đang backup...';
    try {
      try { chrome.storage.local.set({ notes_cloud_uid: uid }); } catch(e) {}
      await NotesCloudSync.backup(uid, notes, pin||null);
      msg.textContent = '✅ Backup thành công! (' + notes.length + ' ghi chú)';
      showToast('✅ Backup cloud thành công!');
    } catch(e) { msg.textContent = '❌ ' + (e.message||'Lỗi không xác định'); }
  });
  document.getElementById('cloud-restore-btn').addEventListener('click', async function() {
    var uid = document.getElementById('cloud-uid').value.trim();
    var pin = document.getElementById('cloud-pin').value.trim();
    var msg = document.getElementById('cloud-msg');
    if (!uid) { msg.textContent = '⚠️ Vui lòng nhập User ID!'; return; }
    msg.textContent = '⏳ Đang restore...';
    try {
      var result = await NotesCloudSync.restore(uid, pin||null);
      if (!result.notes || !result.notes.length) { msg.textContent = '⚠️ Không có dữ liệu cloud.'; return; }
      var added = 0;
      result.notes.forEach(function(n) {
        if (!notes.find(function(x){ return x.id===n.id; })) { notes.push(n); added++; }
      });
      saveNotes(); renderList();
      msg.textContent = '✅ Restore ' + result.notes.length + ' ghi chú (' + added + ' mới)';
      showToast('✅ Restore cloud thành công!');
    } catch(e) {
      msg.textContent = e.message==='NEED_PIN' ? '🔒 Dữ liệu mã hoá — nhập PIN!' : '❌ '+(e.message||'Lỗi');
    }
  });

  // INIT
  loadTheme();
  loadNotes();
});

function downloadBlob(blob, filename) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(function() { URL.revokeObjectURL(url); document.body.removeChild(a); }, 1000);
}
