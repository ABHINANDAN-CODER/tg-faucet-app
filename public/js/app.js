/* Telegram Faucet Mini App - frontend */
const tg = window.Telegram && window.Telegram.WebApp;
let TOKEN = null;
let ME = null;
let SETTINGS = {};
let wheelSegments = [];
let socket = null;

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n || 0).toFixed(8).replace(/\.?0+$/, (m) => (m.startsWith('.') ? '' : m)) || '0';
const fmt8 = (n) => Number(n || 0).toFixed(8);

// ---------------- API helper ----------------
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: {
      'Content-Type': 'application/json',
      ...(TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {})
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status, data });
  return data;
}

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast align-items-center text-bg-${type} border-0 show mb-2`;
  el.innerHTML = `<div class="d-flex"><div class="toast-body">${msg}</div></div>`;
  $('toastContainer').appendChild(el);
  setTimeout(() => el.remove(), 3500);
  if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred(type === 'success' ? 'success' : 'error');
}

// Simple browser fingerprint (canvas + UA + screen)
function fingerprint() {
  try {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    ctx.textBaseline = 'top'; ctx.font = '14px Arial';
    ctx.fillText('fp🔒' + navigator.userAgent, 2, 2);
    const src = c.toDataURL() + navigator.userAgent + screen.width + 'x' + screen.height + navigator.language;
    let h = 0;
    for (let i = 0; i < src.length; i++) { h = (h * 31 + src.charCodeAt(i)) >>> 0; }
    return 'fp' + h.toString(16);
  } catch { return null; }
}

// ---------------- Boot ----------------
async function boot() {
  applyI18n();
  $('langSelect').value = currentLang;

  if (tg) {
    tg.ready();
    tg.expand();
    if (tg.colorScheme === 'dark') setTheme('dark');
  }
  if (localStorage.getItem('theme')) setTheme(localStorage.getItem('theme'));

  try {
    const initData = tg ? tg.initData : '';
    const auth = await api('/auth/telegram', { body: { initData, fingerprint: fingerprint() } });
    TOKEN = auth.token;
    ME = auth.user;
    SETTINGS = auth.settings || {};
    if (ME.language && I18N[ME.language]) { setLang(ME.language); $('langSelect').value = ME.language; }

    $('loader').classList.add('d-none');
    if (auth.needsEmail) {
      $('emailScreen').classList.remove('d-none');
    } else {
      startApp();
    }
  } catch (err) {
    $('loader').classList.add('d-none');
    $('errorScreen').classList.remove('d-none');
    $('errorText').textContent = err.message;
  }
}

$('emailSaveBtn').addEventListener('click', async () => {
  const email = $('emailInput').value.trim();
  $('emailError').textContent = '';
  try {
    await api('/auth/email', { body: { email } });
    ME.faucetpayEmail = email;
    $('emailScreen').classList.add('d-none');
    startApp();
  } catch (err) {
    $('emailError').textContent = err.message;
  }
});

function startApp() {
  $('app').classList.remove('d-none');
  $('siteName').textContent = SETTINGS.siteName || 'Faucet';
  if (SETTINGS.announcement) {
    $('announceBar').textContent = SETTINGS.announcement;
    $('announceBar').classList.remove('d-none');
  }
  renderProfileBits();
  initNav();
  initSocket();
  loadHome();
  loadAds('home');
  loadAds('sticky_bottom');
  maybePopupAd();
  refreshNotifications();
  // Shortlink return flags (?sl=done|fast|expired)
  const sl = new URLSearchParams(location.search).get('sl');
  if (sl === 'done') toast('✅ ' + t('reward_sent'));
  else if (sl) toast(t('wheel_lose'), 'danger');
}

function renderProfileBits() {
  $('homeBalance').textContent = fmt8(ME.balance);
  $('homeCurrency').textContent = ME.currency;
  $('homeEmail').textContent = ME.faucetpayEmail || '';
  $('statEarned').textContent = fmt(ME.totalEarned);
  $('statWithdrawn').textContent = fmt(ME.totalWithdrawn);
  $('statToday').textContent = fmt(ME.earnedToday);
  $('statClaims').textContent = ME.totalClaims;
}

async function refreshMe() {
  try {
    const data = await api('/user/me');
    ME = data.user;
    renderProfileBits();
  } catch { /* ignore */ }
}

// ---------------- Theme & language ----------------
function setTheme(mode) {
  document.documentElement.setAttribute('data-bs-theme', mode);
  localStorage.setItem('theme', mode);
  $('themeBtn').innerHTML = mode === 'dark' ? '<i class="bi bi-sun"></i>' : '<i class="bi bi-moon"></i>';
}
$('themeBtn').addEventListener('click', () => {
  setTheme(document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark');
});
$('langSelect').addEventListener('change', (e) => {
  setLang(e.target.value);
  api('/user/language', { body: { language: e.target.value } }).catch(() => {});
});

// ---------------- Navigation ----------------
function initNav() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => showPage(btn.dataset.page));
  });
}

const pageLoaders = { home: loadHome, faucet: loadFaucet, ptc: loadPtc, links: loadLinks, offers: loadOffers, profile: loadProfile };
const adPlacementByPage = { home: 'home', faucet: 'faucet', ptc: 'ptc', links: 'shortlink', offers: 'offerwall' };

function showPage(page) {
  document.querySelectorAll('.page').forEach((p) => p.classList.add('d-none'));
  $('page-' + page).classList.remove('d-none');
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  if (pageLoaders[page]) pageLoaders[page]();
  if (adPlacementByPage[page]) loadAds(adPlacementByPage[page]);
  window.scrollTo(0, 0);
}

// ---------------- Ads ----------------
async function loadAds(placement) {
  try {
    const { ads } = await api('/user/ads?placement=' + placement);
    const slot = $('ads-' + placement);
    if (!slot) return;
    slot.innerHTML = '';
    if (placement === 'sticky_bottom') slot.classList.toggle('d-none', !ads.length);
    ads.filter(a => a.type !== 'popup').forEach((ad) => slot.appendChild(renderAd(ad)));
  } catch { /* ignore */ }
}

function renderAd(ad) {
  const wrap = document.createElement('div');
  wrap.className = ad.type === 'native' ? 'ad-native' : 'ad-item';
  if (ad.type === 'image' || ad.type === 'gif' || ad.type === 'banner') {
    if (ad.image_url) {
      const link = document.createElement('a');
      link.href = ad.target_url || '#';
      link.target = '_blank';
      link.addEventListener('click', () => api(`/user/ads/${ad.id}/click`, { body: {} }).catch(() => {}));
      link.innerHTML = `<img class="ad-img" src="${ad.image_url}" alt="ad">`;
      wrap.appendChild(link);
    } else if (ad.content) {
      wrap.innerHTML = ad.content;
    }
  } else if (ad.type === 'reward') {
    wrap.className = 'ad-native';
    wrap.innerHTML = `<div class="d-flex justify-content-between align-items-center">
      <div>${ad.content || 'Sponsored'}<div class="small text-success fw-bold">+${fmt(ad.reward)}</div></div>
      <button class="btn btn-sm btn-warning">GO</button></div>`;
    wrap.querySelector('button').addEventListener('click', async () => {
      if (ad.target_url) window.open(ad.target_url, '_blank');
      api(`/user/ads/${ad.id}/click`, { body: {} }).catch(() => {});
      try {
        const r = await api(`/user/ads/${ad.id}/reward`, { body: {} });
        toast(`+${fmt(r.reward)} ${t('reward_sent')}`);
        refreshMe();
      } catch (e) { toast(e.message, 'danger'); }
    });
  } else {
    // html / js / sponsor / native custom code
    wrap.innerHTML = ad.content || '';
    wrap.querySelectorAll('script').forEach((old) => {
      const s = document.createElement('script');
      if (old.src) s.src = old.src; else s.textContent = old.textContent;
      old.replaceWith(s);
    });
  }
  return wrap;
}

async function maybePopupAd() {
  try {
    const { ads } = await api('/user/ads?placement=home');
    const popup = ads.find(a => a.type === 'popup');
    if (!popup || sessionStorage.getItem('popupShown')) return;
    sessionStorage.setItem('popupShown', '1');
    $('popupAdBody').innerHTML = '';
    $('popupAdBody').appendChild(renderAd({ ...popup, type: popup.image_url ? 'image' : 'html' }));
    new bootstrap.Modal($('popupAdModal')).show();
  } catch { /* ignore */ }
}

// ---------------- HOME ----------------
let lbMode = 'earn';
async function loadHome() {
  refreshMe();
  loadBonusStatus();
  loadLeaderboard();
}

async function loadBonusStatus() {
  try {
    const s = await api('/bonus/status');
    $('bonusStreak').textContent = s.daily.streak;
    const btn = $('dailyBonusBtn');
    if (s.daily.claimedToday) {
      btn.disabled = true; btn.textContent = t('claimed');
    } else {
      btn.disabled = false; btn.textContent = `${t('claim')} +${fmt(s.daily.nextAmount)}`;
    }
    $('wheelCard').classList.toggle('d-none', !s.wheel.enabled);
    $('spinsLeft').textContent = s.wheel.spinsLeft;
    $('spinBtn').disabled = s.wheel.spinsLeft <= 0;
    wheelSegments = s.wheel.segments || [];
    drawWheel(0);
  } catch { /* ignore */ }
}

$('dailyBonusBtn').addEventListener('click', async () => {
  try {
    const r = await api('/bonus/daily', { body: {} });
    toast(`🎁 +${fmt(r.amount)} ${r.currency} · ${t('streak')} ${r.streak}🔥`);
    loadBonusStatus(); refreshMe();
  } catch (e) { toast(e.message, 'danger'); }
});

// ---- Lucky wheel ----
const WHEEL_COLORS = ['#4e8cff', '#7a5cff', '#21b573', '#ffb347', '#e94057', '#00bcd4', '#8bc34a', '#ff7043'];
let wheelAngle = 0;

function drawWheel(angle) {
  const canvas = $('wheelCanvas');
  if (!canvas || !wheelSegments.length) return;
  const ctx = canvas.getContext('2d');
  const cx = 130, cy = 130, r = 125;
  const per = (2 * Math.PI) / wheelSegments.length;
  ctx.clearRect(0, 0, 260, 260);
  wheelSegments.forEach((seg, i) => {
    const start = angle + i * per - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, start, start + per);
    ctx.fillStyle = WHEEL_COLORS[i % WHEEL_COLORS.length];
    ctx.fill();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(start + per / 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(seg.label, r - 10, 4);
    ctx.restore();
  });
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
}

$('spinBtn').addEventListener('click', async () => {
  const btn = $('spinBtn');
  btn.disabled = true;
  try {
    const r = await api('/bonus/spin', { body: {} });
    const per = (2 * Math.PI) / wheelSegments.length;
    // land the winning segment's center under the top pointer
    const target = 2 * Math.PI * 6 - (r.segmentIndex * per + per / 2);
    const start = wheelAngle;
    const t0 = performance.now();
    const dur = 4000;
    (function anim(now) {
      const p = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - p, 3);
      wheelAngle = start + (target - start) * ease;
      drawWheel(wheelAngle % (2 * Math.PI));
      if (p < 1) requestAnimationFrame(anim);
      else {
        if (r.amount > 0) toast(`🎉 ${t('wheel_win')} ${fmt(r.amount)} ${r.currency}!`);
        else toast(t('wheel_lose'), 'warning');
        $('spinsLeft').textContent = r.spinsLeft;
        btn.disabled = r.spinsLeft <= 0;
        refreshMe();
      }
    })(t0);
  } catch (e) {
    toast(e.message, 'danger');
    loadBonusStatus();
  }
});

// ---- Leaderboard ----
$('lbEarnBtn').addEventListener('click', () => { lbMode = 'earn'; toggleLb(); });
$('lbRefBtn').addEventListener('click', () => { lbMode = 'ref'; toggleLb(); });
function toggleLb() {
  $('lbEarnBtn').classList.toggle('active', lbMode === 'earn');
  $('lbRefBtn').classList.toggle('active', lbMode === 'ref');
  loadLeaderboard();
}
async function loadLeaderboard() {
  try {
    const data = await api('/user/leaderboard');
    const rows = lbMode === 'earn' ? data.topEarners : data.topReferrers;
    $('leaderboardList').innerHTML = rows.slice(0, 10).map((r) => `
      <div class="lb-row"><span><span class="rank">#${r.rank}</span>${r.name}</span>
      <b>${lbMode === 'earn' ? fmt(r.earned) : r.referrals + ' refs'}</b></div>`).join('') ||
      '<div class="text-muted small">—</div>';
  } catch { /* ignore */ }
}

// ---------------- FAUCET ----------------
let countdownTimer = null;
let currentChallenge = null;

async function loadFaucet() {
  try {
    const s = await api('/faucet/status');
    $('faucetReward').textContent = fmt(s.reward);
    document.querySelectorAll('.faucet-cur').forEach(el => el.textContent = ME.currency);
    $('claimsToday').textContent = s.claimsToday;
    $('claimsLimit').textContent = s.dailyLimit;
    if (s.nextClaimIn > 0 || s.claimsToday >= s.dailyLimit) {
      showCountdown(s.nextClaimIn);
    } else {
      $('faucetCountdown').classList.add('d-none');
      $('faucetClaimBox').classList.remove('d-none');
      prepareChallenge();
    }
  } catch (e) { toast(e.message, 'danger'); }
}

async function prepareChallenge() {
  if (SETTINGS.turnstileSiteKey) {
    $('mathQuestion').parentElement.classList.add('d-none');
    if (!$('turnstileBox').hasChildNodes() && window.turnstile === undefined) {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
      s.onload = () => window.turnstile.render('#turnstileBox', { sitekey: SETTINGS.turnstileSiteKey });
      document.head.appendChild(s);
    } else if (window.turnstile) {
      $('turnstileBox').innerHTML = '';
      window.turnstile.render('#turnstileBox', { sitekey: SETTINGS.turnstileSiteKey });
    }
    return;
  }
  try {
    const ch = await api('/faucet/challenge');
    currentChallenge = ch;
    $('mathQuestion').textContent = '🤖 ' + ch.question;
    $('mathAnswer').value = '';
  } catch { /* ignore */ }
}

function showCountdown(seconds) {
  $('faucetClaimBox').classList.add('d-none');
  $('faucetCountdown').classList.remove('d-none');
  clearInterval(countdownTimer);
  let left = seconds;
  const tick = () => {
    if (left <= 0) { clearInterval(countdownTimer); loadFaucet(); return; }
    const m = String(Math.floor(left / 60)).padStart(2, '0');
    const s = String(left % 60).padStart(2, '0');
    $('countdownTime').textContent = `${m}:${s}`;
    left--;
  };
  tick();
  countdownTimer = setInterval(tick, 1000);
}

$('claimBtn').addEventListener('click', async () => {
  const btn = $('claimBtn');
  btn.disabled = true;
  try {
    const body = {};
    if (SETTINGS.turnstileSiteKey && window.turnstile) {
      body.turnstileToken = window.turnstile.getResponse();
    } else if (currentChallenge) {
      body.challengeId = currentChallenge.id;
      body.answer = Number($('mathAnswer').value);
    }
    const r = await api('/faucet/claim', { body });
    toast(`💧 +${fmt(r.reward)} ${r.currency} ${t('reward_sent')}`);
    refreshMe();
    loadAds('after_claim');
    showCountdown(r.nextClaimIn);
    $('claimsToday').textContent = r.claimsToday;
  } catch (e) {
    toast(e.message, 'danger');
    if (e.data && e.data.nextClaimIn) showCountdown(e.data.nextClaimIn);
    else prepareChallenge();
  } finally {
    btn.disabled = false;
  }
});

// ---------------- PTC ----------------
let ptcSession = null;
let ptcInterval = null;

async function loadPtc() {
  try {
    const { ads } = await api('/ptc');
    $('ptcList').innerHTML = ads.length ? '' : `<div class="feature-card text-center text-muted">${t('no_ads')}</div>`;
    ads.forEach((ad) => {
      const el = document.createElement('div');
      el.className = 'task-card';
      el.innerHTML = `
        <div class="task-info">
          <div class="task-title">${escapeHtml(ad.title)}</div>
          <div class="task-sub">${escapeHtml(ad.description || '')} · ⏱ ${ad.duration_seconds}s</div>
        </div>
        <div class="text-end">
          <div class="task-reward">+${fmt(ad.reward)}</div>
          <button class="btn btn-sm btn-primary mt-1">${t('watch')}</button>
        </div>`;
      el.querySelector('button').addEventListener('click', () => startPtc(ad));
      $('ptcList').appendChild(el);
    });
  } catch (e) { toast(e.message, 'danger'); }
}

async function startPtc(ad) {
  try {
    const s = await api(`/ptc/${ad.id}/start`, { body: {} });
    ptcSession = s;
    $('ptcModalTitle').textContent = ad.title;
    $('ptcFrame').src = s.url;
    $('ptcDoneBtn').disabled = true;
    let left = s.duration;
    $('ptcTimer').textContent = left + 's';
    clearInterval(ptcInterval);
    ptcInterval = setInterval(() => {
      left--;
      $('ptcTimer').textContent = Math.max(0, left) + 's';
      if (left <= 0) {
        clearInterval(ptcInterval);
        $('ptcDoneBtn').disabled = false;
        $('ptcTimer').textContent = '✓';
      }
    }, 1000);
    new bootstrap.Modal($('ptcModal')).show();
  } catch (e) { toast(e.message, 'danger'); }
}

$('ptcDoneBtn').addEventListener('click', async () => {
  try {
    const r = await api('/ptc/complete', { body: { token: ptcSession.token } });
    toast(`📺 +${fmt(r.reward)} ${r.currency} ${t('reward_sent')}`);
    bootstrap.Modal.getInstance($('ptcModal')).hide();
    $('ptcFrame').src = 'about:blank';
    refreshMe(); loadPtc();
  } catch (e) { toast(e.message, 'danger'); }
});
$('ptcCancelBtn').addEventListener('click', () => {
  clearInterval(ptcInterval);
  bootstrap.Modal.getInstance($('ptcModal')).hide();
  $('ptcFrame').src = 'about:blank';
});

// ---------------- SHORTLINKS ----------------
async function loadLinks() {
  try {
    const data = await api('/shortlinks');
    $('slDone').textContent = data.completedToday;
    $('slLimit').textContent = data.globalDailyLimit;
    $('shortlinkList').innerHTML = data.links.length ? '' : `<div class="feature-card text-center text-muted">${t('no_links')}</div>`;
    data.links.forEach((l) => {
      const el = document.createElement('div');
      el.className = 'task-card';
      el.innerHTML = `
        <div class="task-info">
          <div class="task-title">🔗 ${escapeHtml(l.name)}</div>
          <div class="task-sub">${l.done_today}/${l.daily_limit} ${t('done_today')}</div>
        </div>
        <div class="text-end">
          <div class="task-reward">+${fmt(l.reward)}</div>
          <button class="btn btn-sm btn-primary mt-1" ${l.remaining <= 0 ? 'disabled' : ''}>${t('visit')}</button>
        </div>`;
      el.querySelector('button').addEventListener('click', async () => {
        try {
          const s = await api(`/shortlinks/${l.id}/start`, { body: {} });
          if (tg) tg.openLink(s.url); else window.open(s.url, '_blank');
          pollShortlink(s.token);
        } catch (e) { toast(e.message, 'danger'); }
      });
      $('shortlinkList').appendChild(el);
    });
  } catch (e) { toast(e.message, 'danger'); }
}

let slPoll = null;
function pollShortlink(token) {
  clearInterval(slPoll);
  let tries = 0;
  slPoll = setInterval(async () => {
    tries++;
    if (tries > 120) return clearInterval(slPoll);
    try {
      const r = await api('/shortlinks/verify', { body: { token } });
      if (r.status === 'completed') {
        clearInterval(slPoll);
        toast('🔗 ' + t('reward_sent'));
        refreshMe(); loadLinks();
      } else if (r.status === 'expired') {
        clearInterval(slPoll);
      }
    } catch { /* keep polling */ }
  }, 5000);
}

// ---------------- OFFERWALLS ----------------
async function loadOffers() {
  try {
    const data = await api('/offerwalls');
    $('owEarned').textContent = fmt(data.totalEarned) + ' ' + ME.currency;
    $('offerwallList').innerHTML = data.offerwalls.length ? '' : `<div class="feature-card text-center text-muted w-100">${t('no_offers')}</div>`;
    data.offerwalls.forEach((w) => {
      const col = document.createElement('div');
      col.className = 'col-4';
      col.innerHTML = `<div class="ow-card">
        ${w.logo ? `<img src="${w.logo}" alt="">` : '<div class="ow-emoji">🧱</div>'}
        <div class="ow-name">${escapeHtml(w.displayName)}</div></div>`;
      col.querySelector('.ow-card').addEventListener('click', () => {
        $('owModalTitle').textContent = w.displayName;
        $('owFrame').src = w.url;
        new bootstrap.Modal($('owModal')).show();
      });
      $('offerwallList').appendChild(col);
    });
  } catch (e) { toast(e.message, 'danger'); }
}
$('owModal').addEventListener('hidden.bs.modal', () => { $('owFrame').src = 'about:blank'; refreshMe(); });

// ---------------- PROFILE ----------------
let histMode = 'pay';
async function loadProfile() {
  try {
    const data = await api('/user/me');
    ME = data.user;
    renderProfileBits();
    $('avatarLetter').textContent = (ME.firstName || ME.username || 'U')[0].toUpperCase();
    $('profileName').textContent = ME.firstName || ME.username || 'User';
    $('profileEmail').textContent = ME.faucetpayEmail || '';
    $('profileStats').innerHTML = [
      ['FaucetPay Email', ME.faucetpayEmail],
      [t('total_earned'), fmt8(ME.totalEarned) + ' ' + ME.currency],
      [t('total_withdrawn'), fmt8(ME.totalWithdrawn) + ' ' + ME.currency],
      [t('earned_today'), fmt8(ME.earnedToday) + ' ' + ME.currency],
      [t('total_claims'), ME.totalClaims],
      ['PTC', ME.ptcCompleted],
      [t('shortlinks'), ME.shortlinksCompleted],
      [t('offerwalls'), fmt(ME.offerwallEarned)],
      [t('referrals'), fmt(ME.referralEarned)]
    ].map(([k, v]) => `<tr><td class="text-muted">${k}</td><td class="text-end">${v}</td></tr>`).join('');

    $('badgeList').innerHTML = data.badges.length
      ? data.badges.map(b => `<div class="badge-tile" title="${escapeHtml(b.description)}"><div class="icon">${b.icon}</div>${escapeHtml(b.name)}</div>`).join('')
      : '<span class="text-muted small">—</span>';

    const ref = await api('/user/referrals');
    $('refPct').textContent = ref.commissionPct;
    $('refLink').value = ref.link || ref.code;
    $('refTotal').textContent = ref.total;
    $('refToday').textContent = ref.today;
    $('refEarned').textContent = fmt(ref.earned);

    loadHistory();
  } catch (e) { toast(e.message, 'danger'); }
}

$('copyRefBtn').addEventListener('click', () => {
  navigator.clipboard.writeText($('refLink').value).then(() => toast(t('copied')));
});
$('shareRefBtn').addEventListener('click', () => {
  const url = $('refLink').value;
  const text = '💰 Earn free crypto with me!';
  if (tg) tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
  else window.open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
});
$('changeEmailBtn').addEventListener('click', () => {
  $('app').classList.add('d-none');
  $('emailScreen').classList.remove('d-none');
  $('emailInput').value = ME.faucetpayEmail || '';
});

$('histPayBtn').addEventListener('click', () => { histMode = 'pay'; toggleHist(); });
$('histEarnBtn').addEventListener('click', () => { histMode = 'earn'; toggleHist(); });
function toggleHist() {
  $('histPayBtn').classList.toggle('active', histMode === 'pay');
  $('histEarnBtn').classList.toggle('active', histMode === 'earn');
  loadHistory();
}
async function loadHistory() {
  try {
    if (histMode === 'pay') {
      const { payments } = await api('/user/payments');
      $('historyList').innerHTML = payments.map(p => `
        <div class="hist-row">
          <div>${statusIcon(p.status)} ${fmt8(p.amount)} ${p.currency}
            <div class="text-muted" style="font-size:.7rem">${new Date(p.created_at).toLocaleString()} ${p.payout_id ? '· TX ' + p.payout_id : ''}</div>
          </div>
          <span class="badge ${badgeClass(p.status)}">${p.status}</span>
        </div>`).join('') || '<div class="text-muted small py-2">—</div>';
    } else {
      const { earnings } = await api('/user/earnings');
      $('historyList').innerHTML = earnings.map(e => `
        <div class="hist-row">
          <div>${typeIcon(e.type)} +${fmt8(e.amount)} ${e.currency}
            <div class="text-muted" style="font-size:.7rem">${new Date(e.created_at).toLocaleString()}</div>
          </div>
          <span class="text-muted">${e.type}</span>
        </div>`).join('') || '<div class="text-muted small py-2">—</div>';
    }
  } catch { /* ignore */ }
}
const statusIcon = (s) => ({ paid: '✅', pending: '⏳', processing: '🔄', failed: '❌', cancelled: '🚫' }[s] || '');
const badgeClass = (s) => ({ paid: 'text-bg-success', pending: 'text-bg-warning', processing: 'text-bg-info', failed: 'text-bg-danger' }[s] || 'text-bg-secondary');
const typeIcon = (tp) => ({ faucet: '💧', ptc: '📺', shortlink: '🔗', offerwall: '🧱', referral: '🤝', daily_bonus: '🎁', wheel: '🎡', achievement: '🏅', admin: '⭐' }[tp] || '💰');

// ---------------- Notifications ----------------
async function refreshNotifications() {
  try {
    const { notifications } = await api('/user/notifications');
    const unread = notifications.some(n => !n.is_read && n.user_id);
    $('notifDot').classList.toggle('d-none', !unread);
    $('notifList').innerHTML = notifications.map(n => `
      <div class="feature-card mb-2"><strong class="small">${escapeHtml(n.title)}</strong>
      <div class="small text-muted">${escapeHtml(n.body)}</div>
      <div style="font-size:.68rem" class="text-muted mt-1">${new Date(n.created_at).toLocaleString()}</div></div>`).join('') ||
      '<div class="text-muted small">—</div>';
  } catch { /* ignore */ }
}
$('notifBtn').addEventListener('click', () => {
  new bootstrap.Offcanvas($('notifPanel')).show();
  api('/user/notifications/read', { body: {} }).then(() => $('notifDot').classList.add('d-none')).catch(() => {});
});

// ---------------- Socket.IO real-time ----------------
function initSocket() {
  try {
    socket = io();
    socket.on('online', (n) => { $('onlineCount').textContent = n; });
    socket.on('stats', (s) => { $('onlineCount').textContent = s.online; });
    socket.on('earning', (e) => addTicker(`💰 ${e.user} earned ${fmt(e.amount)} ${e.currency}`));
    socket.on('payout', (p) => addTicker(`✅ ${fmt(p.amount)} ${p.currency} paid out`));
  } catch { /* socket optional */ }
}
function addTicker(text) {
  const el = document.createElement('div');
  el.textContent = `${new Date().toLocaleTimeString()} · ${text}`;
  const ticker = $('liveTicker');
  ticker.prepend(el);
  while (ticker.children.length > 6) ticker.lastChild.remove();
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

boot();
