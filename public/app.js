// 页面中会反复用到的数据，统一放在这里
const state = {
  auth: { loggedIn: false, user: null },
  options: { campuses: [], colleges: [], buildings: [], rooms: [], students: [], grades: [] },
  students: [],
  buildings: [],
  rooms: [],
  supervisors: [],
  repairs: [],
  transfers: [],
  bills: [],
  visitors: [],
  pages: {}
};

// 简单封装一下选择器，后面写起来方便一些
const $  = (s, p = document) => p.querySelector(s);
const $$ = (s, p = document) => Array.from(p.querySelectorAll(s));

// 页脚随机显示的文字
const footerQuotes = [
  '宿舍信息及时维护，数据查询才更准确。',
  '认真登记每一条住宿记录。',
  '宿舍管理的数据要清楚、完整、可追溯。',
  '按校区、楼栋和房间整理，后续查询会方便很多。',
  '数据库设计实验四：学生宿舍管理系统。'
];

// 右下角提示框
let toastTimer = null;

function toast(message, type = 'success') {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast ${type}`;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// 统一处理接口请求
async function api(path, options = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const data = await res.json();
  if (res.status === 401) throw new Error('请先登录');
  if (!res.ok) throw new Error(data.error || '请求失败');
  return data;
}

// 登录状态处理
async function checkSession() {
  try {
    const res = await fetch('/api/session');
    if (res.ok) {
      const data = await res.json();
      if (data.user) {
        state.auth.loggedIn = true;
        state.auth.user = data.user;
        showApp();
        return true;
      }
    }
  } catch { /* 未登录时直接显示登录页 */ }
  showLogin();
  return false;
}

function showLogin() {
  state.auth.loggedIn = false;
  state.auth.user = null;
  $('#loginPage')?.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function showApp() {
  $('#loginPage')?.classList.add('hidden');
  document.body.style.overflow = '';
  if (state.auth.user) {
    $('#loginName').textContent = state.auth.user.displayName || state.auth.user.username;
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const btn = $('#loginBtn');
  const errorEl = $('#loginError');

  btn.disabled = true;
  btn.querySelector('.btn-text').style.display = 'none';
  btn.querySelector('.btn-spinner').style.display = 'inline-block';
  errorEl.textContent = '';

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: form.elements.username.value.trim(),
        password: form.elements.password.value
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '登录失败');

    state.auth.loggedIn = true;
    state.auth.user = data.user;
    showApp();
    await refreshAll();
    toast('登录成功');
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.style.animation = 'none';
    errorEl.offsetHeight;
    errorEl.style.animation = 'shake 0.4s ease';
  } finally {
    btn.disabled = false;
    btn.querySelector('.btn-text').style.display = '';
    btn.querySelector('.btn-spinner').style.display = 'none';
  }
}

async function handleLogout() {
  try {
    await fetch('/api/logout', { method: 'POST' });
  } catch { /* 退出失败也回到登录页 */ }
  state.auth.loggedIn = false;
  state.auth.user = null;
  $('#loginName').textContent = '未登录';
  showLogin();
}

// 常用格式化方法
function badge(text) {
  const cls = ['未缴费','待处理','紧急','维修中','未分配','未离开'].includes(text) ? 'warn'
    : text === '停用' ? 'danger'
    : text === '处理中' ? 'blue'
    : '';
  return `<span class="badge ${cls}">${text || '-'}</span>`;
}

function money(v) {
  return Number(v || 0).toFixed(1);
}

// 首页数字滚动效果
function animateCounter(el, target, duration = 800) {
  const start = 0;
  const startTime = performance.now();

  function step(now) {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / duration, 1);
    // 让数字变化前快后慢一点
    const eased = 1 - Math.pow(1 - progress, 3);
    const current = Math.round(start + (target - start) * eased);
    el.textContent = current;
    if (progress < 1) requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
}

// 数据加载时的占位块
function showSkeleton(container, count = 4, height = '60px') {
  container.innerHTML = Array.from({ length: count }, () =>
    `<div class="skeleton" style="height:${height};margin-bottom:12px;border-radius:8px"></div>`
  ).join('');
}

// 日间和夜间模式
function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.body.classList.toggle('dark-mode', isDark);
}

function initTheme() {
  applyTheme(localStorage.getItem('theme') || 'light');
}

// 公告卡片
function announcementCard(item) {
  return `
    <article class="announcement-card">
      <div style="flex:1;min-width:0">
        <strong>${item.title}</strong>
        <p>${item.content}</p>
        <span class="announcement-meta">${item.publisher} · ${item.publishTime}</span>
      </div>
      <button class="small secondary" data-withdraw-announcement="${item.id}">撤回</button>
    </article>
  `;
}

// 表格分页
function pageState(key) {
  if (!state.pages[key]) state.pages[key] = { page: 1, pageSize: 12 };
  return state.pages[key];
}

function resetPage(key) {
  pageState(key).page = 1;
}

function ensurePager(tbodySelector, key) {
  const tbody = $(tbodySelector);
  if (!tbody) return null;
  const wrap = tbody.closest('.table-wrap');
  if (!wrap) return null;
  let pager = wrap.nextElementSibling;
  if (!pager || !pager.classList.contains('pagination')) {
    pager = document.createElement('div');
    pager.className = 'pagination';
    wrap.insertAdjacentElement('afterend', pager);
  }
  pager.dataset.pageKey = key;
  return pager;
}

function renderPaged(tbodySelector, key, rows, renderRow) {
  const ps = pageState(key);
  const totalPages = Math.max(1, Math.ceil(rows.length / ps.pageSize));
  ps.totalPages = totalPages;
  ps.page = Math.min(Math.max(1, ps.page), totalPages);
  const start = (ps.page - 1) * ps.pageSize;
  $(tbodySelector).innerHTML = rows.slice(start, start + ps.pageSize).map(renderRow).join('');

  const pager = ensurePager(tbodySelector, key);
  if (!pager) return;
  pager.innerHTML = `
    <button class="small secondary" data-page-action="prev" ${ps.page === 1 ? 'disabled' : ''}>‹ 上一页</button>
    <span>第</span>
    <input type="number" min="1" max="${totalPages}" value="${ps.page}" data-page-jump="${key}" />
    <span>页 / 共 ${totalPages} 页 · ${rows.length} 条</span>
    <button class="small secondary" data-page-action="next" ${ps.page === totalPages ? 'disabled' : ''}>下一页 ›</button>
    <button class="small secondary" data-page-action="last" ${ps.page === totalPages ? 'disabled' : ''}>末页</button>
  `;
}

// 下拉框支持输入筛选，学生和房间数量多时比较好用
function syncComboInput(select) {
  const input = select.parentElement?.querySelector(`input[data-combo-for="${select.dataset.comboId}"]`);
  if (!input) return;
  const option = Array.from(select.options).find(o => o.value === select.value);
  input.value = option ? option.textContent : '';
}

function findComboMatch(select, text, partial = true) {
  const val = text.trim();
  if (!val) return Array.from(select.options).find(o => o.value === '') || null;
  return Array.from(select.options).find(o => o.textContent === val || o.value === val)
    || (partial ? Array.from(select.options).find(o => o.textContent.includes(val) || o.value.includes(val)) : null);
}

function commitComboInput(input) {
  const select = $(`select[data-combo-id="${input.dataset.comboFor}"]`);
  if (!select) return;
  const val = input.value.trim();
  const matched = findComboMatch(select, val, true);
  if (matched) {
    select.value = matched.value;
    syncComboInput(select);
  } else if (!val) {
    select.value = '';
    syncComboInput(select);
  }
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function commitComboboxes(scope = document) {
  $$('.combo-input', scope).forEach(commitComboInput);
}

function comboOptions(select, keyword = '') {
  const text = keyword.trim();
  return Array.from(select.options)
    .filter(o => !text || o.textContent.includes(text) || o.value.includes(text))
    .slice(0, 24);
}

function closeComboMenus(except = null) {
  $$('.combo-menu.open').forEach(m => {
    if (m !== except) m.classList.remove('open');
  });
}

function renderComboMenu(select, keyword = '') {
  const menu = select.parentElement?.querySelector(`.combo-menu[data-combo-for="${select.dataset.comboId}"]`);
  if (!menu) return;
  const options = comboOptions(select, keyword);
  menu.innerHTML = options.length
    ? options.map(o => `<button type="button" data-value="${o.value}">${o.textContent}</button>`).join('')
    : '<span>无匹配选项</span>';
  menu.classList.add('open');
}

function enhanceCombobox(select) {
  if (!select || select.dataset.comboReady) return;
  select.dataset.comboReady = '1';
  select.dataset.comboId = `combo-${Math.random().toString(36).slice(2)}`;
  select.classList.add('native-select');

  const field = document.createElement('div');
  const input = document.createElement('input');
  const menu  = document.createElement('div');
  field.className = 'combo-field';
  input.className = 'combo-input';
  input.dataset.comboFor = select.dataset.comboId;
  menu.className = 'combo-menu';
  menu.dataset.comboFor = select.dataset.comboId;

  select.insertAdjacentElement('beforebegin', field);
  field.append(select, input, menu);

  input.addEventListener('input', () => {
    const val = input.value.trim();
    const matched = findComboMatch(select, val, true);
    select.value = matched ? matched.value : '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    renderComboMenu(select, val);
  });

  input.addEventListener('focus', () => {
    closeComboMenus(menu);
    input.select();
    renderComboMenu(select, '');
  });

  input.addEventListener('click', () => {
    closeComboMenus(menu);
    renderComboMenu(select, '');
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commitComboInput(input); menu.classList.remove('open'); }
    if (e.key === 'Escape') { menu.classList.remove('open'); syncComboInput(select); }
  });

  menu.addEventListener('mousedown', e => {
    const btn = e.target.closest('button[data-value]');
    if (!btn) return;
    e.preventDefault();
    select.value = btn.dataset.value;
    syncComboInput(select);
    select.dispatchEvent(new Event('change', { bubbles: true }));
    menu.classList.remove('open');
  });

  select.addEventListener('change', () => syncComboInput(select));
}

function refreshComboOptions(select) {
  enhanceCombobox(select);
  syncComboInput(select);
}

function refreshComboboxes() {
  $$('select').forEach(refreshComboOptions);
}

function fillSelect(select, items, placeholder, getValue = i => i.id, getLabel = i => i.name) {
  if (!select) return;
  select.innerHTML = placeholder ? `<option value="">${placeholder}</option>` : '';
  select.insertAdjacentHTML('beforeend', items.map(i => `<option value="${getValue(i)}">${getLabel(i)}</option>`).join(''));
  refreshComboOptions(select);
}

function formData(form) {
  commitComboboxes(form);
  const data = Object.fromEntries(new FormData(form).entries());
  const numericKeys = ['id','campusId','collegeId','buildingId','floor','capacity','studentId','roomId','targetRoomId','bedNo','reporterId'];
  const floatKeys = ['feePerSemester','acElectricityFee','lightingElectricityFee'];
  for (const [k, v] of Object.entries(data)) {
    if (numericKeys.includes(k)) data[k] = v === '' ? null : Number(v);
    if (floatKeys.includes(k))   data[k] = Number(v);
  }
  return data;
}

// 弹窗开关
function openModal(id) {
  const modal = $(`#${id}`);
  if (modal) {
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
  }
}

function closeModal(id) {
  const modal = $(`#${id}`);
  if (modal) {
    modal.classList.remove('open');
    document.body.style.overflow = '';
  }
}

// 下拉框显示文本
function collegeLabel(c)  { return c.name; }
function buildingLabel(b) { return `${b.campusName}-${b.name}-${b.genderLimit}生`; }

function refreshRoomBuildingFilter() {
  const campusId = Number($('#roomCampusFilter')?.value || 0);
  const buildings = campusId
    ? state.options.buildings.filter(b => b.campusId === campusId)
    : state.options.buildings;
  fillSelect($('#roomBuildingFilter'), buildings, '全部宿舍楼', b => b.id, buildingLabel);
}

function renderCheckInPreview() {
  const form = $('#checkInForm');
  if (!form) return;
  const student = state.options.students.find(s => String(s.id) === form.elements.studentId?.value);
  const room    = state.options.rooms.find(r => String(r.id) === form.elements.roomId?.value);
  const el = $('#checkInPreview');
  if (!el) return;
  el.innerHTML = [
    ['学生电话', student?.phone || '-'],
    ['学院专业', student ? `${student.collegeName} / ${student.major}` : '-'],
    ['年级性别', student ? `${student.grade} / ${student.gender}` : '-'],
    ['房间位置', room ? `${room.campusName} ${room.buildingName} ${room.roomNo}` : '-'],
    ['房间容量', room ? `${room.capacity} 人间` : '-'],
    ['房间状态', room?.status || '-']
  ].map(([label, value]) => `<span><em>${label}</em><strong>${value}</strong></span>`).join('');
}

// 表格操作按钮
function repairActions(row) {
  if (row.status === '已完成') return '-';
  if (row.status === '处理中') return `<button class="small" data-repair-status="${row.id}" data-status="已完成">完成</button>`;
  return `
    <div class="row-actions">
      <button class="small secondary" data-repair-status="${row.id}" data-status="处理中">处理中</button>
      <button class="small" data-repair-status="${row.id}" data-status="已完成">完成</button>
    </div>`;
}

function transferActions(row) {
  if (row.status === '已通过' || row.status === '已拒绝') return '-';
  return `
    <div class="row-actions">
      ${row.status === '待处理' ? `<button class="small secondary" data-transfer-status="${row.id}" data-status="处理中">处理中</button>` : ''}
      <button class="small" data-transfer-status="${row.id}" data-status="已通过">通过</button>
      <button class="small danger" data-transfer-status="${row.id}" data-status="已拒绝">拒绝</button>
    </div>`;
}

// 页面数据加载
async function refreshOptions() {
  state.options = await api('/api/options');

  fillSelect($('#campusFilter'), state.options.campuses, '全部校区');
  fillSelect($('#buildingCampusFilter'), state.options.campuses, '全部校区');
  fillSelect($('#roomCampusFilter'), state.options.campuses, '全部校区');
  refreshRoomBuildingFilter();
  fillSelect($('#collegeFilter'), state.options.colleges, '全部学院', i => i.id, collegeLabel);
  fillSelect($('#gradeFilter'), state.options.grades.map(n => ({ name: n })), '全部年级', i => i.name, i => i.name);

  $$('select[name="campusId"]').forEach(s => fillSelect(s, state.options.campuses, '请选择校区'));
  $$('select[name="collegeId"]').forEach(s => fillSelect(s, state.options.colleges, '请选择学院', i => i.id, collegeLabel));
  $$('select[name="buildingId"]').forEach(s => fillSelect(s, state.options.buildings, '请选择宿舍楼', i => i.id, buildingLabel));
  $$('select[name="supervisorId"]').forEach(s => fillSelect(s, state.options.supervisors, '暂不分配', i => i.id, i => `${i.name} ${i.phone}`));
  $$('select[name="roomId"]').forEach(s => fillSelect(s, state.options.rooms, '请选择房间', i => i.id, i => i.label));
  $$('select[name="studentId"]').forEach(s => fillSelect(s, state.options.students, '请选择学生', i => i.id, i => `${i.studentNo} ${i.name}`));
  $$('select[name="reporterId"]').forEach(s => fillSelect(s, state.options.students, '可不选择', i => i.id, i => `${i.studentNo} ${i.name}`));
  refreshComboboxes();
  renderCheckInPreview();
}

async function loadDashboard() {
  const data = await api('/api/dashboard');
  const s = data.summary;

  // 渲染顶部统计卡片
  const statItems = [
    ['校区数量', s.campusCount, '🏫'],
    ['学院数量', s.collegeCount, '🎓'],
    ['在校学生', s.studentCount, '👥'],
    ['宿舍楼', s.buildingCount, '🏢'],
    ['房间数量', s.roomCount, '🚪'],
    ['床位使用', `${s.occupiedBeds}/${s.totalBeds}`, '🛏️'],
    ['待处理调宿', s.openTransfers, '🔄'],
    ['未分配学生', s.unassignedStudents, '❗'],
    ['未分配宿舍楼', s.unassignedBuildings, '🏗️'],
    ['在职宿管', s.activeSupervisors, '👨‍💼']
  ];

  $('#statsGrid').innerHTML = statItems.map(([label, value, icon]) => `
    <article class="stat-card">
      <div class="stat-icon">${icon}</div>
      <span>${label}</span>
      <strong class="stat-value">${value}</strong>
    </article>
  `).join('');

  // 纯数字统计项加一个简单动画
  $$('.stat-value').forEach(el => {
    const num = Number(el.textContent);
    if (!Number.isNaN(num) && num > 0) {
      animateCounter(el, num, 1000);
    }
  });

  // 校区概况
  $('#campusStats').innerHTML = data.campusStats.length
    ? data.campusStats.map(item => `
      <div class="campus-item" style="animation: fadeInUp ${0.3 + Math.random() * 0.3}s var(--ease-out) both">
        <strong>${item.campusName}</strong>
        <span>${item.buildingCount} 栋楼 · ${item.roomCount} 间房 · ${item.studentCount} 名学生</span>
      </div>`).join('')
    : '<p class="empty-note">暂无校区数据</p>';

  // 入住率进度条
  $('#occupancyList').innerHTML = data.occupancy.length
    ? data.occupancy.map(item => {
        const rate = item.occupancyRate || 0;
        const color = rate > 90 ? 'var(--red)' : rate > 70 ? 'var(--amber)' : 'var(--green)';
        return `
          <div class="occupancy-item">
            <div class="occupancy-meta">
              <strong>${item.campusName} ${item.buildingName}（${item.genderLimit}）</strong>
              <span>${item.usedBeds}/${item.totalBeds} 床 · ${rate}%</span>
            </div>
            <div class="bar"><span style="width:${Math.min(rate, 100)}%;background:${color}"></span></div>
          </div>`;
      }).join('')
    : '<p class="empty-note">暂无入住数据</p>';

  // 公告列表
  $('#announcementList').innerHTML = data.announcements?.length
    ? data.announcements.map(announcementCard).join('')
    : '<p class="empty-note">暂无公告</p>';
}

// 这里补一段列表进入动画
const fadeInUpStyle = document.createElement('style');
fadeInUpStyle.textContent = `
  @keyframes fadeInUp {
    from { opacity: 0; transform: translateY(12px); }
    to   { opacity: 1; transform: translateY(0); }
  }
`;
document.head.appendChild(fadeInUpStyle);

// 各个表格的数据渲染
async function loadStudents() {
  const params = new URLSearchParams({
    keyword: ($('#studentKeyword')?.value || '').trim(),
    campusId: $('#campusFilter')?.value || '',
    collegeId: $('#collegeFilter')?.value || '',
    grade: $('#gradeFilter')?.value || ''
  });
  state.students = await api(`/api/students?${params}`);
  renderPaged('#studentsTable', 'students', state.students, row => `
    <tr>
      <td><strong>${row.studentNo}</strong></td>
      <td>${row.name}<br><span class="muted">${row.gender} · ${row.phone}</span></td>
      <td>${row.collegeName}<br><span class="muted">${row.major} ${row.className}</span></td>
      <td>${row.campusName}</td>
      <td>${row.buildingName ? `${row.buildingName} ${row.roomNo} · ${row.bedNo}床` : badge('未入住')}</td>
      <td>${row.checkInDate || '-'}</td>
      <td>${row.checkOutDate || '-'}</td>
      <td>${badge(row.assignmentStatus)}</td>
      <td>
        <div class="row-actions">
          <button class="small secondary" data-edit-student="${row.id}">编辑</button>
          <button class="small danger" data-delete-student="${row.id}">删除</button>
        </div>
      </td>
    </tr>`);
}

async function loadBuildings() {
  const params = new URLSearchParams({ campusId: $('#buildingCampusFilter')?.value || '' });
  state.buildings = await api(`/api/buildings?${params}`);
  renderPaged('#buildingsTable', 'buildings', state.buildings, row => `
    <tr>
      <td>${row.campusName}</td>
      <td><strong>${row.name}</strong></td>
      <td>${row.genderLimit}生宿舍</td>
      <td>${row.floors} 层</td>
      <td>${row.supervisorName || '<span class="muted">未分配</span>'}<br><span class="muted">${row.supervisorPhone || '-'}</span></td>
      <td>${badge(row.assignmentStatus)}</td>
      <td>${row.roomCount} 间 · ${row.usedBeds}/${row.totalBeds} 床</td>
      <td><button class="small secondary" data-edit-building="${row.id}">分配宿管</button></td>
    </tr>`);
}

async function loadRooms() {
  const params = new URLSearchParams({
    keyword: ($('#roomKeyword')?.value || '').trim(),
    campusId: $('#roomCampusFilter')?.value || '',
    buildingId: $('#roomBuildingFilter')?.value || ''
  });
  state.rooms = await api(`/api/rooms?${params}`);
  renderPaged('#roomsTable', 'rooms', state.rooms, row => `
    <tr>
      <td>${row.campusName}</td>
      <td>${row.buildingName}<br><span class="muted">${row.genderLimit}生宿舍</span></td>
      <td><strong>${row.roomNo}</strong></td>
      <td>${row.floor} 层</td>
      <td>${row.roomType}</td>
      <td>${row.usedBeds}/${row.capacity}，空 ${row.emptyBeds}</td>
      <td>¥${money(row.feePerSemester)}</td>
      <td>${row.supervisorName || '<span class="muted">未分配</span>'}</td>
      <td>${badge(row.status)}</td>
    </tr>`);
}

async function loadSupervisors() {
  state.supervisors = await api('/api/supervisors');
  renderPaged('#supervisorsTable', 'supervisors', state.supervisors, row => `
    <tr>
      <td><strong>${row.name}</strong></td>
      <td>${row.gender}</td>
      <td>${row.phone}</td>
      <td>${row.hireDate}</td>
      <td>${badge(row.status)}</td>
      <td>${row.buildingCount} 栋</td>
      <td>
        <div class="row-actions">
          <button class="small secondary" data-edit-supervisor="${row.id}">编辑</button>
          <button class="small danger" data-delete-supervisor="${row.id}">删除</button>
        </div>
      </td>
    </tr>`);
}

async function loadRepairs() {
  state.repairs = await api('/api/repairs');
  renderPaged('#repairsTable', 'repairs', state.repairs, row => `
    <tr>
      <td>${row.campusName} ${row.buildingName} ${row.roomNo}</td>
      <td>${row.reporterName || '-'}</td>
      <td>${row.itemName}</td>
      <td>${row.description}</td>
      <td>${badge(row.priority)}</td>
      <td>${badge(row.status)}</td>
      <td>${row.reportTime || '-'}</td>
      <td>${row.finishTime || '<span class="muted">未完成</span>'}</td>
      <td>${repairActions(row)}</td>
    </tr>`);
}

async function loadTransfers() {
  state.transfers = await api('/api/transfers');
  renderPaged('#transfersTable', 'transfers', state.transfers, row => `
    <tr>
      <td><strong>${row.studentName}</strong><br><span class="muted">${row.studentNo} · ${row.studentPhone || '-'}</span></td>
      <td>${row.collegeName}<br><span class="muted">${row.major}</span></td>
      <td>${row.currentRoomNo ? `${row.currentCampusName} ${row.currentBuildingName} ${row.currentRoomNo}` : '-'}</td>
      <td>${row.targetCampusName} ${row.targetBuildingName} ${row.targetRoomNo}</td>
      <td>${row.reason}${row.handlerNote ? `<br><span class="muted">${row.handlerNote}</span>` : ''}</td>
      <td>${badge(row.status)}</td>
      <td>${row.applyTime || '-'}</td>
      <td>${row.handleTime || '<span class="muted">未处理</span>'}</td>
      <td>${transferActions(row)}</td>
    </tr>`);
}

async function loadBills() {
  state.bills = await api('/api/bills');
  renderPaged('#billsTable', 'bills', state.bills, row => `
    <tr>
      <td>${row.campusName} ${row.buildingName} ${row.roomNo}</td>
      <td>${row.billMonth}</td>
      <td>¥${money(row.acElectricityFee)}</td>
      <td>¥${money(row.lightingElectricityFee)}</td>
      <td><strong>¥${money(row.totalFee)}</strong></td>
      <td>${badge(row.status)}</td>
      <td>${row.status === '未缴费'
        ? `<button class="small" data-pay-bill="${row.id}">确认缴费</button>`
        : row.paidAt || '-'}</td>
    </tr>`);
}

async function loadVisitors() {
  state.visitors = await api('/api/visitors');
  renderPaged('#visitorsTable', 'visitors', state.visitors, row => `
    <tr>
      <td><strong>${row.studentName}</strong><br><span class="muted">${row.studentNo}</span></td>
      <td>${row.collegeName}</td>
      <td>${row.visitorName}</td>
      <td>${row.relation}</td>
      <td>${row.visitorPhone}</td>
      <td>${row.visitTime}</td>
      <td>${row.leaveTime || badge('未离开')}</td>
      <td>${row.leaveTime ? '-' : `<button class="small" data-leave-visitor="${row.id}">登记离开</button>`}</td>
    </tr>`);
}

// 刷新页面上所有数据
async function refreshAll() {
  try {
    await refreshOptions();
    await Promise.all([
      loadDashboard(), loadStudents(), loadSupervisors(),
      loadBuildings(), loadRooms(), loadRepairs(),
      loadTransfers(), loadBills(), loadVisitors()
    ]);
  } catch (error) {
    if (error.message === '请先登录') {
      showLogin();
    } else {
      toast(error.message, 'error');
    }
  }
}

// 左侧导航切换
function switchView(viewName) {
  // 更新导航选中状态
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === viewName));
  // 切换到对应模块
  const current = $('.view.active');
  const next = $(`#${viewName}`);
  if (current === next) return;

  if (current) {
    current.style.animation = 'viewOut 150ms cubic-bezier(0.16, 1, 0.3, 1) forwards';
    current.addEventListener('animationend', function handler() {
      current.removeEventListener('animationend', handler);
      current.classList.remove('active');
      current.style.animation = '';
      if (next) {
        next.classList.add('active');
      }
    }, { once: true });
  } else if (next) {
    next.classList.add('active');
  }
}

// 切换模块时的淡出动画
const viewOutStyle = document.createElement('style');
viewOutStyle.textContent = `
  @keyframes viewOut {
    from { opacity: 1; transform: translateY(0); }
    to   { opacity: 0; transform: translateY(-10px); }
  }
`;
document.head.appendChild(viewOutStyle);

function bindNavigation() {
  $('#sidebarToggle').addEventListener('click', () => {
    document.body.classList.toggle('sidebar-collapsed');
    const collapsed = document.body.classList.contains('sidebar-collapsed');
    const toggle = $('#sidebarToggle');
    toggle.setAttribute('aria-label', collapsed ? '展开导航' : '收起导航');
    toggle.querySelector('svg')?.remove();
    toggle.insertAdjacentHTML('afterbegin',
      collapsed
        ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>'
        : '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>'
    );
  });

  $('#themeToggle')?.addEventListener('click', () => {
    const next = document.body.classList.contains('dark-mode') ? 'light' : 'dark';
    localStorage.setItem('theme', next);
    applyTheme(next);
  });

  // 右上角用户菜单
  const profile = $('#userProfile');
  profile?.addEventListener('click', e => {
    e.stopPropagation();
    profile.classList.toggle('open');
  });

  $('#logoutBtn')?.addEventListener('click', e => {
    e.stopPropagation();
    profile?.classList.remove('open');
    handleLogout();
  });

  document.addEventListener('click', () => profile?.classList.remove('open'));

  // 绑定左侧菜单
  $$('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
}

function setRandomFooterQuote() {
  const footer = $('#quoteFooter');
  if (footer) {
    footer.textContent = footerQuotes[Math.floor(Math.random() * footerQuotes.length)];
  }
}

// 表单提交和按钮事件
function bindForms() {
  // 查询按钮
  $('#studentSearchBtn')?.addEventListener('click', () => { commitComboboxes($('#students')); resetPage('students'); loadStudents(); });
  $('#buildingSearchBtn')?.addEventListener('click', () => { commitComboboxes($('#buildings')); resetPage('buildings'); loadBuildings(); });
  $('#roomSearchBtn')?.addEventListener('click', () => { commitComboboxes($('#rooms')); resetPage('rooms'); loadRooms(); });
  $('#roomCampusFilter')?.addEventListener('change', refreshRoomBuildingFilter);

  // 新增按钮
  $('#addStudentBtn')?.addEventListener('click', () => {
    const f = $('#studentForm');
    f.reset(); f.elements.id.value = '';
    $('#studentModalTitle').textContent = '新增学生';
    refreshComboboxes(); openModal('studentModal');
  });

  $('#addSupervisorBtn')?.addEventListener('click', () => {
    const f = $('#supervisorForm');
    f.reset(); f.elements.id.value = '';
    f.elements.hireDate.value = new Date().toISOString().slice(0, 10);
    $('#supervisorModalTitle').textContent = '新增宿管';
    refreshComboboxes(); openModal('supervisorModal');
  });

  // 入住登记预览信息
  const ciStudent = $('#checkInForm')?.elements?.studentId;
  const ciRoom    = $('#checkInForm')?.elements?.roomId;
  ciStudent?.addEventListener('change', renderCheckInPreview);
  ciRoom?.addEventListener('change', renderCheckInPreview);

  // 学生表单
  $('#studentForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const data = formData(e.currentTarget);
    try {
      await api('/api/students', { method: data.id ? 'PUT' : 'POST', body: JSON.stringify(data) });
      e.currentTarget.reset();
      closeModal('studentModal');
      toast('学生信息已保存');
      await refreshAll();
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#resetStudentBtn')?.addEventListener('click', () => $('#studentForm')?.reset());

  // 宿管表单
  $('#supervisorForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const data = formData(e.currentTarget);
    try {
      await api('/api/supervisors', { method: data.id ? 'PUT' : 'POST', body: JSON.stringify(data) });
      e.currentTarget.reset();
      closeModal('supervisorModal');
      toast('宿管信息已保存');
      await refreshAll();
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#resetSupervisorBtn')?.addEventListener('click', () => $('#supervisorForm')?.reset());

  // 宿舍楼表单
  $('#buildingForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('/api/buildings', { method: 'POST', body: JSON.stringify(formData(e.currentTarget)) });
      e.currentTarget.reset();
      toast('宿舍楼已保存');
      await refreshAll();
    } catch (err) { toast(err.message, 'error'); }
  });

  // 宿管分配表单
  $('#assignmentForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const data = formData(e.currentTarget);
    data.id = data.id || data.buildingId;
    try {
      await api('/api/buildings/assignment', { method: 'PUT', body: JSON.stringify(data) });
      e.currentTarget.reset();
      closeModal('assignmentModal');
      toast('宿管分配已更新');
      await refreshAll();
    } catch (err) { toast(err.message, 'error'); }
  });

  // 入住登记表单
  $('#checkInForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('/api/check-ins', { method: 'POST', body: JSON.stringify(formData(e.currentTarget)) });
      e.currentTarget.reset();
      toast('入住登记成功');
      await refreshAll();
    } catch (err) { toast(err.message, 'error'); }
  });

  // 公告表单
  $('#announcementForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('/api/announcements', { method: 'POST', body: JSON.stringify(formData(e.currentTarget)) });
      e.currentTarget.reset();
      toast('公告已发布');
      await loadDashboard();
    } catch (err) { toast(err.message, 'error'); }
  });

  // 房间表单
  $('#roomForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('/api/rooms', { method: 'POST', body: JSON.stringify(formData(e.currentTarget)) });
      e.currentTarget.reset();
      toast('房间已保存');
      await refreshAll();
    } catch (err) { toast(err.message, 'error'); }
  });

  // 维修表单
  $('#repairForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('/api/repairs', { method: 'POST', body: JSON.stringify(formData(e.currentTarget)) });
      e.currentTarget.reset();
      toast('维修单已提交');
      await refreshAll();
    } catch (err) { toast(err.message, 'error'); }
  });

  // 调宿表单
  $('#transferForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('/api/transfers', { method: 'POST', body: JSON.stringify(formData(e.currentTarget)) });
      e.currentTarget.reset();
      toast('调宿申请已提交');
      await refreshAll();
    } catch (err) { toast(err.message, 'error'); }
  });

  // 电费表单
  $('#billForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('/api/bills', { method: 'POST', body: JSON.stringify(formData(e.currentTarget)) });
      e.currentTarget.reset();
      toast('账单已生成');
      await refreshAll();
    } catch (err) { toast(err.message, 'error'); }
  });

  // 访客表单
  $('#visitorForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('/api/visitors', { method: 'POST', body: JSON.stringify(formData(e.currentTarget)) });
      e.currentTarget.reset();
      toast('访客已登记');
      await refreshAll();
    } catch (err) { toast(err.message, 'error'); }
  });
}

// 表格里的按钮统一在这里处理
function bindTableActions() {
  // 点击空白处关闭下拉筛选框
  document.addEventListener('mousedown', e => {
    if (!e.target.closest('.combo-menu') && !e.target.closest('.combo-input')) {
      commitComboboxes();
      closeComboMenus();
    }
  });

  // 表格操作按钮事件委托
  document.body.addEventListener('click', async e => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;

    // 分页按钮
    const pageBtn = t.closest('[data-page-action]');
    if (pageBtn) {
      const pager = pageBtn.closest('.pagination');
      const key = pager?.dataset.pageKey;
      if (!key) return;
      const ps = pageState(key);
      if (pageBtn.dataset.pageAction === 'last') ps.page = ps.totalPages || 1;
      else ps.page += pageBtn.dataset.pageAction === 'next' ? 1 : -1;
      renderCurrentPage(key);
      return;
    }

    // 编辑学生
    const editId = t.dataset.editStudent;
    if (editId) {
      const row = state.students.find(s => String(s.id) === editId);
      if (!row) return;
      const f = $('#studentForm');
      $('#studentModalTitle').textContent = '编辑学生';
      f.elements.id.value       = row.id;
      f.elements.collegeId.value = row.collegeId;
      f.elements.studentNo.value = row.studentNo;
      f.elements.name.value      = row.name;
      f.elements.gender.value    = row.gender;
      f.elements.major.value     = row.major;
      f.elements.grade.value     = row.grade;
      f.elements.className.value = row.className;
      f.elements.phone.value     = row.phone;
      f.elements.status.value    = row.status;
      if (f.elements.assignmentStatus) f.elements.assignmentStatus.value = row.assignmentStatus;
      refreshComboboxes();
      openModal('studentModal');
      return;
    }

    // 编辑宿管
    const supEditId = t.dataset.editSupervisor;
    if (supEditId) {
      const row = state.supervisors.find(s => String(s.id) === supEditId);
      if (!row) return;
      const f = $('#supervisorForm');
      $('#supervisorModalTitle').textContent = '编辑宿管';
      f.elements.id.value       = row.id;
      f.elements.name.value     = row.name;
      f.elements.gender.value   = row.gender;
      f.elements.phone.value    = row.phone;
      f.elements.hireDate.value = row.hireDate;
      f.elements.status.value   = row.status;
      refreshComboboxes();
      openModal('supervisorModal');
      return;
    }

    // 关闭弹窗
    const modalClose = t.dataset.closeModal;
    if (modalClose) { closeModal(modalClose); return; }
    if (t.classList.contains('modal')) { t.classList.remove('open'); document.body.style.overflow = ''; return; }

    // 删除宿管
    const supDelId = t.dataset.deleteSupervisor;
    if (supDelId) {
      if (!confirm('确定删除该宿管吗？相关宿舍楼会变为未分配。')) return;
      try { await api(`/api/supervisors?id=${supDelId}`, { method: 'DELETE' }); toast('宿管已删除'); await refreshAll(); }
      catch (err) { toast(err.message, 'error'); }
      return;
    }

    // 删除学生
    const delId = t.dataset.deleteStudent;
    if (delId) {
      if (!confirm('确定删除该学生及其相关住宿记录吗？')) return;
      try { await api(`/api/students?id=${delId}`, { method: 'DELETE' }); toast('学生已删除'); await refreshAll(); }
      catch (err) { toast(err.message, 'error'); }
      return;
    }

    // 修改宿管分配
    const bldId = t.dataset.editBuilding;
    if (bldId) {
      const bld = state.buildings.find(b => String(b.id) === bldId);
      if (!bld) return;
      const f = $('#assignmentForm');
      f.elements.id.value           = bld.id;
      f.elements.buildingId.value   = bld.id;
      f.elements.supervisorId.value = bld.supervisorId || '';
      $('#assignmentModalTitle').textContent = `宿管分配 — ${bld.campusName} ${bld.name}`;
      refreshComboboxes();
      openModal('assignmentModal');
      return;
    }

    // 修改维修状态
    const repairId = t.dataset.repairStatus;
    if (repairId) {
      try {
        await api('/api/repairs/status', { method: 'PUT', body: JSON.stringify({ id: Number(repairId), status: t.dataset.status }) });
        toast('维修状态已更新');
        await refreshAll();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }

    // 撤回公告
    const annId = t.dataset.withdrawAnnouncement;
    if (annId) {
      if (!confirm('确定撤回这条公告吗？')) return;
      try {
        await api('/api/announcements/withdraw', { method: 'PUT', body: JSON.stringify({ id: Number(annId) }) });
        toast('公告已撤回');
        await loadDashboard();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }

    // 修改调宿状态
    const tfId = t.dataset.transferStatus;
    if (tfId) {
      const status = t.dataset.status;
      const note = status === '已通过' ? '管理员已审核通过'
        : status === '已拒绝' ? '管理员已审核拒绝'
        : '管理员正在核实宿舍资源';
      try {
        await api('/api/transfers/status', { method: 'PUT', body: JSON.stringify({ id: Number(tfId), status, handlerNote: note }) });
        toast('调宿申请状态已更新');
        await refreshAll();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }

    // 确认缴费
    const billId = t.dataset.payBill;
    if (billId) {
      try {
        await api('/api/bills/pay', { method: 'PUT', body: JSON.stringify({ id: Number(billId) }) });
        toast('缴费状态已更新');
        await refreshAll();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }

    // 登记访客离开
    const visId = t.dataset.leaveVisitor;
    if (visId) {
      try {
        await api('/api/visitors/leave', { method: 'PUT', body: JSON.stringify({ id: Number(visId) }) });
        toast('离开时间已登记');
        await refreshAll();
      } catch (err) { toast(err.message, 'error'); }
    }
  });

  // 输入页码后跳转
  document.body.addEventListener('change', e => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || !t.dataset.pageJump) return;
    pageState(t.dataset.pageJump).page = Number(t.value) || 1;
    renderCurrentPage(t.dataset.pageJump);
  });
}

function renderCurrentPage(key) {
  const renderers = {
    students: loadStudents, buildings: loadBuildings, rooms: loadRooms,
    supervisors: loadSupervisors, repairs: loadRepairs, transfers: loadTransfers,
    bills: loadBills, visitors: loadVisitors
  };
  renderers[key]?.();
}

// 页面初始化
initTheme();
bindNavigation();
bindForms();
bindTableActions();

// 绑定登录表单
$('#loginForm')?.addEventListener('submit', handleLogin);

// 登录失败时的抖动动画
const shakeStyle = document.createElement('style');
shakeStyle.textContent = `
  @keyframes shake {
    0%,100% { transform: translateX(0); }
    25%     { transform: translateX(-6px); }
    50%     { transform: translateX(6px); }
    75%     { transform: translateX(-4px); }
  }
`;
document.head.appendChild(shakeStyle);

// 默认先显示登录页
$('#loginPage')?.classList.remove('hidden');
document.body.style.overflow = 'hidden';

// 如果已经登录，就直接进入系统
checkSession().then(loggedIn => {
  if (loggedIn) {
    setRandomFooterQuote();
    refreshAll();
  }
});
