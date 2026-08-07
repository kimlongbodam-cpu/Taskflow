/* TeamFlow AI — Prototype interactions */

/* ===== Screen navigation ===== */
const navItems = document.querySelectorAll('.nav-item');
function go(name) {
  navItems.forEach(b => b.classList.toggle('active', b.dataset.screen === name));
  document.querySelectorAll('.screen').forEach(s => {
    const on = s.id === 'screen-' + name;
    s.classList.toggle('active', on);
    if (on && name === 'chat') s.classList.add('flex-screen');
  });
  document.getElementById('content').classList.toggle('no-scroll', name === 'chat');
  if (name === 'projects') backToProjects();
}
navItems.forEach(b => b.addEventListener('click', () => go(b.dataset.screen)));

/* ===== Toast ===== */
let toastTimer;
function toast(msg, kind) {
  const t = document.getElementById('toast');
  t.innerHTML = (kind === 'ai' ? '<span class="t-ai">&#10022;</span> ' : '') + msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ===== Modal ===== */
function openModal() { document.getElementById('modalBack').classList.add('open'); }
function closeModal() { document.getElementById('modalBack').classList.remove('open'); }
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); closeProjModal(); }
  if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey && !/input|textarea|select/i.test(document.activeElement.tagName)) openModal();
});
function selChip(el) {
  el.classList.toggle('sel');
}
function applyReminderSuggest() {
  toast('Đã áp dụng lịch nhắc theo policy cá nhân', 'ai');
}
function createTask() {
  closeModal();
  toast('Đã tạo task, gửi thông báo cho người nhận và xếp lịch nhắc');
}

/* ===== Kanban drag & drop ===== */
let dragged = null;
document.querySelectorAll('.task').forEach(t => {
  t.addEventListener('dragstart', () => { dragged = t; setTimeout(() => t.classList.add('dragging'), 0); });
  t.addEventListener('dragend', () => { t.classList.remove('dragging'); updateCounts(); });
});
document.querySelectorAll('.col').forEach(col => {
  col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drag-over'); });
  col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
  col.addEventListener('drop', e => {
    e.preventDefault();
    col.classList.remove('drag-over');
    if (!dragged) return;
    const addBtn = col.querySelector('.add-task');
    col.insertBefore(dragged, addBtn || null);
    const colName = col.querySelector('.col-head').textContent.trim();
    if (col.dataset.col === 'done') {
      dragged.querySelectorAll('.progress i').forEach(p => { p.style.width = '100%'; p.classList.add('done'); });
    }
    toast('Đã chuyển sang cột "' + colName.replace(/[0-9]/g, '').trim() + '" — lịch nhắc đã được đánh giá lại', 'ai');
  });
});
function updateCounts() {
  document.querySelectorAll('.col').forEach(col => {
    const n = col.querySelectorAll('.task').length;
    const c = col.querySelector('.count');
    if (c) c.textContent = n;
  });
}

/* ===== Chat ===== */
function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  })[char]);
}
function sendMsg() {
  const input = document.getElementById('chatInput');
  const text = input.value.trim();
  if (!text) return;
  appendMsg('mine', 'MN', '#0EA5E9', 'Minh Nguyễn', escapeHtml(text));
  input.value = '';
  if (text.toLowerCase().includes('@ai') && text.toLowerCase().includes('tạo task')) {
    setTimeout(() => {
      appendMsg('from-ai', 'AI', '', 'AI Assistant',
        'Đã tạo task nháp từ lệnh của anh. Task chưa có hiệu lực cho đến khi được duyệt:' +
        '<div class="ai-task-card">' +
          '<div class="at-title">Gửi báo giá khách Hoàng Gia <span class="badge b-p2">P2</span></div>' +
          '<div class="at-row">&#128100; Người nhận: <b>Quốc Bảo</b> · Người giao: Minh Nguyễn</div>' +
          '<div class="at-row">&#9202; Deadline: 17:00 · Thứ 6, 07/08/2026</div>' +
          '<div class="at-row">&#128276; Nhắc lịch: trước 1 ngày + trước 2 giờ</div>' +
          '<div class="at-actions">' +
            '<button class="btn btn-ai sm" onclick="approveTask(this)">&#10003; Duyệt &amp; tạo task</button>' +
            '<button class="btn btn-ghost sm" onclick="toast(\'Mở chỉnh sửa task nháp (demo)\')">Chỉnh sửa</button>' +
            '<button class="btn btn-ghost sm" onclick="toast(\'Đã từ chối task nháp\')">Từ chối</button>' +
          '</div>' +
        '</div>',
        true);
    }, 700);
  }
}
function appendMsg(cls, initials, bg, name, html, aiBadge) {
  const box = document.getElementById('msgs');
  const time = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const div = document.createElement('div');
  div.className = 'msg ' + cls;
  div.innerHTML =
    '<div class="av' + (cls === 'from-ai' ? ' av-ai' : '') + '"' + (bg ? ' style="background:' + bg + '"' : '') + '>' + initials + '</div>' +
    '<div class="m-body"><div class="m-head">' +
    (cls === 'mine'
      ? '<span class="m-time">' + time + '</span><span class="m-name">' + name + '</span>'
      : '<span class="m-name">' + name + '</span>' + (aiBadge ? '<span class="badge b-ai">&#10022; AI</span>' : '') + '<span class="m-time">' + time + '</span>') +
    '</div><div class="m-text">' + html + '</div></div>';
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

/* ===== AI drafts & follow-up settings ===== */
function approveTask(btn) {
  const card = btn.closest('.ai-task-card');
  card.querySelector('.at-actions').innerHTML =
    '<span class="badge b-green">&#10003; Đã duyệt &amp; tạo task — reminder đã được xếp lịch</span>';
  toast('Đã tạo task cho Quốc Bảo từ bản nháp AI', 'ai');
}
function draftReport() {
  document.getElementById('reportDraft').scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast('AI đã soạn báo cáo nháp từ 24 task và 3 dự án', 'ai');
}
function approveReport(btn) {
  btn.closest('.i-actions').innerHTML =
    '<span class="badge b-green">&#10003; Đã duyệt &amp; gửi báo cáo — audit log đã được ghi</span>';
  toast('Đã duyệt và gửi báo cáo tuần', 'ai');
}
function toggleAI(el, name) {
  el.classList.toggle('on');
  const on = el.classList.contains('on');
  const badge = el.closest('.agent-card').querySelector('.badge');
  badge.className = 'badge ' + (on ? 'b-green' : 'b-gray');
  badge.textContent = on ? 'Đang bật' : 'Đã tắt';
  toast((on ? 'Đã bật ' : 'Đã tắt ') + name, 'ai');
}

/* ===== Projects ===== */
function openProject() {
  document.getElementById('projList').style.display = 'none';
  document.getElementById('projDetail').style.display = 'block';
}
function backToProjects() {
  const list = document.getElementById('projList');
  const detail = document.getElementById('projDetail');
  if (!list || !detail) return;
  detail.style.display = 'none';
  list.style.display = 'block';
}
function tabToggle(el) {
  el.parentElement.querySelectorAll('button').forEach(b => b.classList.remove('active'));
  el.classList.add('active');
}
function openProjModal() { document.getElementById('projModalBack').classList.add('open'); }
function closeProjModal() { document.getElementById('projModalBack').classList.remove('open'); }
function createProject() {
  closeProjModal();
  toast('Đã tạo dự án — bạn có thể thêm milestone và task');
}
