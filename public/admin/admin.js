/* Admin panel SPA */
let TOKEN = sessionStorage.getItem('adminToken') || null;
const $ = (id) => document.getElementById(id);

async function api(path, opts = {}) {
  const res = await fetch('/api/admin' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') { logout(); throw new Error('Session expired'); }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { data });
  return data;
}

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast align-items-center text-bg-${type} border-0 show mb-2`;
  el.innerHTML = `<div class="d-flex"><div class="toast-body">${msg}</div></div>`;
  $('toastContainer').appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt8 = (n) => Number(n || 0).toFixed(8);

// ---------------- Login ----------------
$('loginBtn').addEventListener('click', login);
$('loginPass').addEventListener('keydown', (e) => e.key === 'Enter' && login());
$('loginTotp').addEventListener('keydown', (e) => e.key === 'Enter' && login());

async function login() {
  $('loginError').classList.add('d-none');
  try {
    const data = await api('/login', {
      body: {
        username: $('loginUser').value.trim(),
        password: $('loginPass').value,
        totp: $('loginTotp').value.trim() || undefined
      }
    });
    TOKEN = data.token;
    sessionStorage.setItem('adminToken', TOKEN);
    sessionStorage.setItem('adminName', data.username);
    showPanel();
  } catch (err) {
    if (err.data && err.data.needTotp) $('loginTotp').classList.remove('d-none');
    $('loginError').textContent = err.message;
    $('loginError').classList.remove('d-none');
  }
}

function logout() {
  TOKEN = null;
  sessionStorage.removeItem('adminToken');
  location.reload();
}
$('logoutBtn').addEventListener('click', logout);

function showPanel() {
  $('loginScreen').classList.add('d-none');
  $('panel').classList.remove('d-none');
  $('adminName').textContent = sessionStorage.getItem('adminName') || '';
  $('postbackExample').textContent = location.origin + '/postback/offerwall/<provider>';
  showView('dashboard');
}

// ---------------- Navigation ----------------
document.querySelectorAll('.side-item').forEach((btn) => {
  btn.addEventListener('click', () => showView(btn.dataset.view));
});

const viewLoaders = {
  dashboard: loadDashboard, users: () => loadUsers(1), payments: () => loadPayments(1),
  ptc: () => loadCrud('ptc'), shortlinks: () => loadCrud('shortlinks'),
  offerwalls: () => loadCrud('offerwalls'), ads: () => loadCrud('ads'),
  settings: loadSettings, logs: () => loadLogs('fraud'), security: () => {}, broadcast: () => {}
};

function showView(view) {
  document.querySelectorAll('.view').forEach((v) => v.classList.add('d-none'));
  $('view-' + view).classList.remove('d-none');
  document.querySelectorAll('.side-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  if (viewLoaders[view]) viewLoaders[view]();
}

// ---------------- Dashboard ----------------
async function loadDashboard() {
  try {
    const d = await api('/dashboard');
    const fp = d.faucetpay.connected
      ? `<span class="text-success">● Connected</span><div class="small">${d.faucetpay.balance} ${d.faucetpay.currency}</div>`
      : `<span class="text-danger">● Offline</span><div class="small">${esc(d.faucetpay.message || '')}</div>`;
    const cards = [
      ['Total Users', d.totalUsers, 'bi-people'],
      ['Online Users', d.onlineUsers, 'bi-wifi'],
      ["Today's Earnings", `${fmt8(d.todayEarnings.amount)} (${d.todayEarnings.count})`, 'bi-graph-up'],
      ["Today's Payments", `${fmt8(d.todayPayments.amount)} (${d.todayPayments.count})`, 'bi-cash'],
      ['Pending Payments', `${fmt8(d.pendingPayments.amount)} (${d.pendingPayments.count})`, 'bi-hourglass'],
      ['Active Ads', d.activeAds, 'bi-badge-ad']
    ];
    $('dashCards').innerHTML = cards.map(([lbl, num, icon]) => `
      <div class="col-6 col-lg-4 col-xl-2"><div class="card stat-card"><div class="card-body">
        <i class="bi ${icon} text-primary"></i>
        <div class="num">${num}</div><div class="lbl">${lbl}</div>
      </div></div></div>`).join('') +
      `<div class="col-6 col-lg-4 col-xl-2"><div class="card stat-card"><div class="card-body">
        <i class="bi bi-bank text-primary"></i>
        <div class="num" style="font-size:1rem">${fp}</div><div class="lbl">FaucetPay Status</div>
      </div></div></div>`;

    const max = Math.max(...d.revenue7d.map(r => Number(r.earned)), 1e-9);
    $('revChart').innerHTML = d.revenue7d.map(r => `
      <div class="rev-bar" style="height:${Math.max(3, Number(r.earned) / max * 100)}%" title="${fmt8(r.earned)}">
        <span class="lbl">${String(r.d).slice(5, 10)}</span></div>`).join('') ||
      '<span class="text-muted small">No data yet</span>';
  } catch (e) { toast(e.message, 'danger'); }
}

// ---------------- Users ----------------
$('userSearchBtn').addEventListener('click', () => loadUsers(1));
$('userSearch').addEventListener('keydown', (e) => e.key === 'Enter' && loadUsers(1));

async function loadUsers(page) {
  try {
    const q = encodeURIComponent($('userSearch').value.trim());
    const d = await api(`/users?page=${page}&search=${q}`);
    $('usersTable').innerHTML = d.users.map(u => `
      <tr>
        <td>${u.id}</td>
        <td>${esc(u.first_name || u.username || '')}<div class="small text-muted">TG ${u.telegram_id}</div></td>
        <td class="small">${esc(u.faucetpay_email || '—')}</td>
        <td>${fmt8(u.balance)}</td>
        <td>${fmt8(u.total_earned)}</td>
        <td>${fmt8(u.total_withdrawn)}</td>
        <td class="small">${esc(u.last_ip || '')}</td>
        <td>${u.is_banned ? `<span class="badge text-bg-danger" title="${esc(u.ban_reason || '')}">banned</span>` : '<span class="badge text-bg-success">active</span>'}</td>
        <td class="text-nowrap">
          <button class="btn btn-sm btn-outline-warning" onclick="adjustUser(${u.id})" title="Adjust balance"><i class="bi bi-plus-slash-minus"></i></button>
          <button class="btn btn-sm btn-outline-${u.is_banned ? 'success' : 'danger'}" onclick="banUser(${u.id}, ${u.is_banned ? 0 : 1})">
            <i class="bi bi-${u.is_banned ? 'unlock' : 'ban'}"></i></button>
        </td>
      </tr>`).join('');
    pager('usersPager', page, Math.ceil(d.total / 25), loadUsers);
  } catch (e) { toast(e.message, 'danger'); }
}

window.banUser = async (id, ban) => {
  const reason = ban ? prompt('Ban reason:', 'Fraud') : '';
  if (ban && reason === null) return;
  await api(`/users/${id}/ban`, { body: { banned: !!ban, reason } });
  toast(ban ? 'User banned' : 'User unbanned');
  loadUsers(1);
};
window.adjustUser = async (id) => {
  const amount = prompt('Amount to add (negative to deduct):', '0.00000100');
  if (amount === null) return;
  await api(`/users/${id}/adjust`, { body: { amount: Number(amount) } });
  toast('Balance adjusted');
  loadUsers(1);
};

// ---------------- Payments ----------------
$('payFilter').addEventListener('change', () => loadPayments(1));

async function loadPayments(page) {
  try {
    const d = await api(`/payments?page=${page}&status=${$('payFilter').value}`);
    const badge = { paid: 'success', pending: 'warning', processing: 'info', failed: 'danger', cancelled: 'secondary' };
    $('paymentsTable').innerHTML = d.payments.map(p => `
      <tr>
        <td>${p.id}</td>
        <td>${esc(p.username || '')} <span class="text-muted small">#${p.user_id}</span></td>
        <td class="small">${esc(p.faucetpay_email)}</td>
        <td>${fmt8(p.amount)} ${p.currency}</td>
        <td><span class="badge text-bg-${badge[p.status] || 'secondary'}" title="${esc((p.fp_response || '').slice(0, 300))}">${p.status}</span></td>
        <td class="small">${esc(p.payout_id || '—')}</td>
        <td>${p.attempts}</td>
        <td class="small">${new Date(p.created_at).toLocaleString()}</td>
        <td>${p.status !== 'paid' ? `<button class="btn btn-sm btn-outline-primary" onclick="retryPay(${p.id})"><i class="bi bi-arrow-repeat"></i></button>` : ''}</td>
      </tr>`).join('');
    pager('paymentsPager', page, Math.ceil(d.total / 25), loadPayments);
  } catch (e) { toast(e.message, 'danger'); }
}
window.retryPay = async (id) => {
  await api(`/payments/${id}/retry`, { body: {} });
  toast('Payment queued for retry');
  loadPayments(1);
};

function pager(elId, page, pages, fn) {
  const el = $(elId);
  el.innerHTML = '';
  for (let i = 1; i <= Math.min(pages, 15); i++) {
    const li = document.createElement('li');
    li.className = 'page-item' + (i === page ? ' active' : '');
    li.innerHTML = `<button class="page-link">${i}</button>`;
    li.querySelector('button').addEventListener('click', () => fn(i));
    el.appendChild(li);
  }
}

// ---------------- Generic CRUD ----------------
const CRUD_FIELDS = {
  ptc: [
    ['title', 'text', 'Title'], ['url', 'text', 'URL to visit'], ['description', 'text', 'Description'],
    ['reward', 'number', 'Reward (coins)'], ['duration_seconds', 'number', 'Stay timer (seconds)'],
    ['max_views', 'number', 'Max views (0 = unlimited)'], ['is_active', 'checkbox', 'Active']
  ],
  shortlinks: [
    ['name', 'text', 'Provider name'], ['url_template', 'text', 'URL template ({url} = callback)'],
    ['reward', 'number', 'Reward (coins)'], ['daily_limit', 'number', 'Daily limit per user'],
    ['min_seconds', 'number', 'Minimum seconds to complete'], ['is_active', 'checkbox', 'Active']
  ],
  offerwalls: [
    ['name', 'text', 'Provider key (monlix, bitlabs, timewall, cpx, adgem, ayet, lootably, custom...)'],
    ['display_name', 'text', 'Display name'], ['iframe_url', 'text', 'Iframe URL ({userId} placeholder)'],
    ['postback_secret', 'text', 'Postback secret (auto-generated if empty)'],
    ['rate', 'number', 'Rate multiplier'], ['logo', 'text', 'Logo URL'], ['is_active', 'checkbox', 'Active']
  ],
  ads: [
    ['name', 'text', 'Name'],
    ['type', 'select', 'Type', ['banner', 'popup', 'native', 'reward', 'sponsor', 'html', 'js', 'image', 'gif']],
    ['placement', 'select', 'Placement', ['home', 'faucet', 'before_claim', 'after_claim', 'ptc', 'shortlink', 'offerwall', 'sticky_bottom']],
    ['content', 'textarea', 'HTML / JS content'], ['image_url', 'text', 'Image / GIF URL'],
    ['target_url', 'text', 'Target URL (on click)'], ['reward', 'number', 'Reward (reward-type ads)'],
    ['is_active', 'checkbox', 'Active']
  ]
};
const CRUD_COLS = {
  ptc: ['id', 'title', 'reward', 'duration_seconds', 'total_views', 'is_active'],
  shortlinks: ['id', 'name', 'reward', 'daily_limit', 'is_active'],
  offerwalls: ['id', 'name', 'display_name', 'rate', 'is_active'],
  ads: ['id', 'name', 'type', 'placement', 'impressions', 'clicks', 'is_active']
};

let editCtx = null;

async function loadCrud(kind) {
  try {
    const { items } = await api('/' + kind);
    const cols = CRUD_COLS[kind];
    $(kind + 'Table').innerHTML = `
      <div class="table-responsive"><table class="table table-sm table-hover align-middle">
        <thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}<th></th></tr></thead>
        <tbody>${items.map(item => `
          <tr>${cols.map(c => `<td>${c === 'is_active'
            ? (item[c] ? '<span class="badge text-bg-success">on</span>' : '<span class="badge text-bg-secondary">off</span>')
            : esc(String(item[c] ?? ''))}</td>`).join('')}
            <td class="text-nowrap">
              <button class="btn btn-sm btn-outline-primary" onclick='openEdit("${kind}", ${JSON.stringify(JSON.stringify(item))})'><i class="bi bi-pencil"></i></button>
              <button class="btn btn-sm btn-outline-danger" onclick="delItem('${kind}', ${item.id})"><i class="bi bi-trash"></i></button>
            </td>
          </tr>`).join('')}</tbody>
      </table></div>`;
  } catch (e) { toast(e.message, 'danger'); }
}

document.querySelectorAll('[data-new]').forEach((btn) => {
  btn.addEventListener('click', () => openEdit(btn.dataset.new, null));
});

window.openEdit = (kind, itemJson) => {
  const item = itemJson ? JSON.parse(itemJson) : {};
  editCtx = { kind, id: item.id || null };
  $('editTitle').textContent = (item.id ? 'Edit ' : 'New ') + kind;
  $('editBody').innerHTML = CRUD_FIELDS[kind].map(([field, type, label, options]) => {
    const val = item[field] ?? '';
    if (type === 'checkbox') {
      return `<div class="form-check mb-2"><input type="checkbox" class="form-check-input" id="f_${field}" ${val || item.id === undefined ? 'checked' : ''}>
        <label class="form-check-label small" for="f_${field}">${label}</label></div>`;
    }
    if (type === 'select') {
      return `<div class="mb-2"><label class="form-label small">${label}</label>
        <select class="form-select form-select-sm" id="f_${field}">${options.map(o => `<option ${o === val ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
    }
    if (type === 'textarea') {
      return `<div class="mb-2"><label class="form-label small">${label}</label>
        <textarea class="form-control form-control-sm" id="f_${field}" rows="4">${esc(val)}</textarea></div>`;
    }
    return `<div class="mb-2"><label class="form-label small">${label}</label>
      <input type="${type}" step="any" class="form-control form-control-sm" id="f_${field}" value="${esc(val)}"></div>`;
  }).join('');
  new bootstrap.Modal($('editModal')).show();
};

$('editSaveBtn').addEventListener('click', async () => {
  const { kind, id } = editCtx;
  const body = {};
  for (const [field, type] of CRUD_FIELDS[kind]) {
    const el = $('f_' + field);
    body[field] = type === 'checkbox' ? (el.checked ? 1 : 0) : (type === 'number' ? Number(el.value) : el.value);
  }
  try {
    await api('/' + kind + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body });
    bootstrap.Modal.getInstance($('editModal')).hide();
    toast('Saved');
    loadCrud(kind);
  } catch (e) { toast(e.message, 'danger'); }
});

window.delItem = async (kind, id) => {
  if (!confirm('Delete #' + id + '?')) return;
  await api(`/${kind}/${id}`, { method: 'DELETE' });
  toast('Deleted');
  loadCrud(kind);
};

// ---------------- Settings ----------------
const SETTING_GROUPS = {
  'Site': ['site_name', 'announcement', 'maintenance_mode'],
  'Faucet': ['faucet_reward', 'faucet_interval_minutes', 'faucet_daily_limit'],
  'FaucetPay': ['faucetpay_api_key', 'currency', 'currencies_enabled', 'payout_mode', 'min_payout'],
  'Referrals': ['referral_commission_pct', 'referral_level2_pct'],
  'Bonuses': ['daily_bonus_base', 'daily_bonus_streak_step', 'daily_bonus_max_streak', 'wheel_enabled', 'wheel_spins_per_day', 'wheel_segments'],
  'Limits & Anti-fraud': ['daily_earn_limit', 'shortlink_daily_limit', 'block_vpn', 'proxycheck_api_key', 'max_accounts_per_ip', 'turnstile_site_key', 'turnstile_secret'],
  'Telegram Bot': ['bot_notifications', 'admin_chat_id'],
  'Email Templates': ['email_template_welcome', 'email_template_payout']
};

async function loadSettings() {
  try {
    const { settings } = await api('/settings');
    $('settingsForm').innerHTML = Object.entries(SETTING_GROUPS).map(([group, keys]) => `
      <div class="col-lg-6"><div class="card h-100"><div class="card-body">
        <h6>${group}</h6>
        ${keys.map(k => `
          <div class="mb-2"><label class="form-label small text-muted">${k}</label>
          ${k === 'wheel_segments' || k.startsWith('email_template')
            ? `<textarea class="form-control form-control-sm setting-input" data-key="${k}" rows="3">${esc(settings[k] ?? '')}</textarea>`
            : `<input class="form-control form-control-sm setting-input" data-key="${k}" value="${esc(settings[k] ?? '')}">`}
          </div>`).join('')}
      </div></div></div>`).join('');
  } catch (e) { toast(e.message, 'danger'); }
}

$('saveSettingsBtn').addEventListener('click', async () => {
  const updates = {};
  document.querySelectorAll('.setting-input').forEach((el) => { updates[el.dataset.key] = el.value; });
  try {
    await api('/settings', { body: { settings: updates } });
    $('settingsSaved').classList.remove('d-none');
    setTimeout(() => $('settingsSaved').classList.add('d-none'), 2000);
    toast('Settings saved');
  } catch (e) { toast(e.message, 'danger'); }
});

// ---------------- Broadcast ----------------
$('sendNotifBtn').addEventListener('click', async () => {
  try {
    await api('/notify', {
      body: {
        userId: $('notifUserId').value ? Number($('notifUserId').value) : null,
        title: $('notifTitle').value,
        body: $('notifBody').value,
        viaBot: $('notifViaBot').checked
      }
    });
    toast('Notification sent');
    $('notifTitle').value = ''; $('notifBody').value = '';
  } catch (e) { toast(e.message, 'danger'); }
});

// ---------------- Logs ----------------
document.querySelectorAll('[data-log]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-log]').forEach(b => b.classList.toggle('active', b === btn));
    loadLogs(btn.dataset.log);
  });
});

async function loadLogs(kind) {
  try {
    const { items } = await api(`/logs/${kind}`);
    if (!items.length) { $('logsTable').innerHTML = '<p class="text-muted small">No entries</p>'; return; }
    const cols = Object.keys(items[0]);
    $('logsTable').innerHTML = `<table class="table table-sm table-hover">
      <thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead>
      <tbody>${items.map(row => `<tr>${cols.map(c => `<td class="small">${esc(String(row[c] ?? '')).slice(0, 120)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>`;
  } catch (e) { toast(e.message, 'danger'); }
}

// ---------------- Security ----------------
$('pwBtn').addEventListener('click', async () => {
  try {
    await api('/password', { body: { current: $('pwCurrent').value, next: $('pwNew').value } });
    toast('Password updated');
    $('pwCurrent').value = ''; $('pwNew').value = '';
  } catch (e) { toast(e.message, 'danger'); }
});
$('totpSetupBtn').addEventListener('click', async () => {
  try {
    const d = await api('/2fa/setup', { body: {} });
    $('totpSecret').textContent = d.secret;
    $('totpSecretBox').classList.remove('d-none');
  } catch (e) { toast(e.message, 'danger'); }
});
$('totpEnableBtn').addEventListener('click', async () => {
  try {
    await api('/2fa/enable', { body: { code: $('totpCode').value.trim() } });
    toast('2FA enabled');
    $('totpSecretBox').classList.add('d-none');
    $('totpDisableBtn').classList.remove('d-none');
  } catch (e) { toast(e.message, 'danger'); }
});
$('totpDisableBtn').addEventListener('click', async () => {
  try {
    await api('/2fa/disable', { body: {} });
    toast('2FA disabled');
    $('totpDisableBtn').classList.add('d-none');
  } catch (e) { toast(e.message, 'danger'); }
});

// ---------------- Boot ----------------
if (TOKEN) showPanel();
