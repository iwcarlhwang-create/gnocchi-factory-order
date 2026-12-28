(function () {
  'use strict';

  // ============================================================
  // 설정
  // ============================================================
  // Apps Script 웹앱 /exec URL — 이 프로젝트(../src) 배포 "발주앱 v1"
  const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycby6lQukFsdOSpc0yARwp7nsZvHiU4RwECiu8Y3YM38t5TqwUiGkI1rC0txItAu13ZUvSA/exec';
  // 카카오톡 채널 1:1 채팅 (로그인 화면 문의 링크). 비우면 숨김.
  const KAKAO_CHAT_URL = 'https://pf.kakao.com/_MzxhnG/chat';
  const COURIER_NAME = '로젠택배';
  const TRACKING_URL = 'https://www.ilogen.com/web/personal/trace/';

  const TOKEN_KEY = 'gf_order_token';
  const USER_KEY = 'gf_order_user';
  const INSTALL_TIP_KEY = 'gf_order_install_tip_closed';

  const $ = function (id) { return document.getElementById(id); };

  // ============================================================
  // 저장소 (사생활 보호 모드 등에서 실패해도 동작하도록)
  // ============================================================
  function load(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function save(key, val) {
    try { if (val == null) localStorage.removeItem(key); else localStorage.setItem(key, val); } catch (e) { /* 무시 */ }
  }

  // ============================================================
  // API
  // ============================================================
  async function api(action, data) {
    const body = Object.assign({ action: action, token: load(TOKEN_KEY) }, data || {});
    let json;
    try {
      const res = await fetch(SCRIPT_URL, {
        method: 'POST',
        // text/plain → CORS preflight 회피 (Apps Script는 OPTIONS 미지원)
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        redirect: 'follow',
      });
      json = await res.json();
    } catch (e) {
      throw new Error('연결에 실패했습니다. 인터넷 연결을 확인하고 다시 시도해주세요.');
    }
    if (json.auth === false) {
      logout();
      throw new Error(json.error || '다시 로그인해주세요.');
    }
    if (!json.ok) throw new Error(json.error || '처리하지 못했습니다.');
    return json;
  }

  // ============================================================
  // 포맷
  // ============================================================
  const DAYS = ['일', '월', '화', '수', '목', '금', '토'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function won(n) { return Math.round(Number(n) || 0).toLocaleString('ko-KR') + '원'; }

  // 'yyyy-MM-dd' 또는 'yyyy-MM-dd HH:mm' → "10월 22일 (목)" / "10월 22일 (목) 14:31"
  function fmtDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}))?/.exec(s || '');
    if (!m) return s || '';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number(m[2]) + '월 ' + Number(m[3]) + '일 (' + DAYS[d.getDay()] + ')' + (m[4] ? ' ' + m[4] : '');
  }
  function ymd(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  function linesHtml(items) {
    return '<ul class="lines">' + (items || []).map(function (it) {
      return '<li><span>' + esc(it.name) + '</span><span class="qty">' + esc(it.qty) + '개</span></li>';
    }).join('') + '</ul>';
  }
  function moneyHtml(o) {
    return '<div class="money"><span>합계 <span class="vat">(VAT 포함)</span></span><span>' + won(o.total) + '</span></div>';
  }
  function badge(status, label) {
    return '<span class="badge badge-' + esc(status) + '">' + esc(label || status) + '</span>';
  }
  const SHIP_LABEL = { '직접': '직접 배송', '퀵': '퀵서비스', '고속버스': '고속버스' };
  function trackingHtml(o) {
    // 송장은 택배만 — 나머지는 방식 이름만 보여준다
    if (o.shipMethod && o.shipMethod !== '택배') return esc(SHIP_LABEL[o.shipMethod] || o.shipMethod);
    if (!o.trackingNo) return '';
    return esc(COURIER_NAME + ' ' + o.trackingNo) +
      '<a class="track-link" href="' + TRACKING_URL + encodeURIComponent(o.trackingNo) + '" target="_blank" rel="noopener">배송조회</a>';
  }

  let toastTimer = null;
  function toast(msg, warn) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast' + (warn ? ' warn' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, warn ? 6000 : 3000);
  }

  // ============================================================
  // 화면 전환 / 로그인
  // ============================================================
  function showView(name) {
    $('view-login').hidden = name !== 'login';
    $('view-partner').hidden = name !== 'partner';
    $('view-admin').hidden = name !== 'admin';
    $('topbar').hidden = name === 'login';
    $('order-bar').hidden = name !== 'partner' || $('tab-order').hidden;
  }

  function currentUser() {
    try { return JSON.parse(load(USER_KEY) || 'null'); } catch (e) { return null; }
  }

  function route() {
    const user = load(TOKEN_KEY) && currentUser();
    if (!user) { showView('login'); return; }
    $('who-name').textContent = user.role === '관리자' ? '관리자' : user.partner;
    if (user.role === '관리자') {
      showView('admin');
      window.GFAdmin.start();
    } else {
      showView('partner');
      switchTab('order');
      loadCatalog();
      showInstallTip();
    }
  }

  function logout() {
    save(TOKEN_KEY, null);
    save(USER_KEY, null);
    catalog = [];
    qty = {};
    $('catalog').innerHTML = '<div class="loading">품목을 불러오는 중…</div>';
    $('history-list').innerHTML = '';
    $('login-pw').value = '';
    showView('login');
  }

  async function onLogin(e) {
    e.preventDefault();
    const err = $('login-error');
    err.hidden = true;
    const id = $('login-id').value.trim();
    const pw = $('login-pw').value;
    if (!id || !pw) { err.textContent = '아이디와 비밀번호를 입력해주세요.'; err.hidden = false; return; }

    const btn = $('login-btn');
    btn.disabled = true;
    btn.textContent = '로그인 중…';
    try {
      const res = await api('app.login', { id: id, password: pw });
      save(TOKEN_KEY, res.token);
      save(USER_KEY, JSON.stringify(res.user));
      $('login-pw').value = '';
      route();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = '로그인';
    }
  }

  // ============================================================
  // 거래처 — 주문하기
  // ============================================================
  let catalog = [];   // [{ name, price, unit }]
  let qty = {};       // index → 수량
  let vatRate = 0.1;
  let payment = '후불';   // '선결제'면 주문 후 입금 안내가 뜬다
  let partnerName = '';
  let bankAccount = '';

  function switchTab(tab) {
    document.querySelectorAll('#partner-tabs button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    $('tab-order').hidden = tab !== 'order';
    $('tab-history').hidden = tab !== 'history';
    $('order-bar').hidden = tab !== 'order';
    if (tab === 'history') loadHistory();
  }

  async function loadCatalog() {
    try {
      const res = await api('app.catalog');
      catalog = res.items || [];
      vatRate = res.vatRate || 0.1;
      payment = res.payment === '선결제' ? '선결제' : '후불';
      partnerName = res.partner || '';
      bankAccount = res.bank || '';
      qty = {};
      renderCatalog();
    } catch (ex) {
      $('catalog').innerHTML = '<div class="empty">' + esc(ex.message) +
        '<br><br><button type="button" class="ghost" id="catalog-retry">다시 시도</button></div>';
      const retry = $('catalog-retry');
      if (retry) retry.addEventListener('click', loadCatalog);
    }
  }

  function renderCatalog() {
    if (!catalog.length) {
      $('catalog').innerHTML = '<div class="empty">주문 가능한 품목이 아직 등록되지 않았습니다.<br>뇨끼팩토리로 문의해주세요.</div>';
      $('order-extra').hidden = true;
      updateSummary();
      return;
    }
    $('catalog').innerHTML = '<div class="catalog">' + catalog.map(function (it, i) {
      const unit = unitOf(i);
      return '<div class="item-row" data-i="' + i + '">' +
        '<div class="item-info"><div class="item-name">' + esc(it.name) + '</div>' +
        '<div class="item-price">' + (it.price ? won(it.price) + ' <span class="hint">(VAT 별도)</span>' : '단가 협의') +
        (unit > 1 ? ' <span class="unit-tag">' + unit + '개 단위</span>' : '') + '</div></div>' +
        '<div class="stepper">' +
          '<button type="button" data-step="-1" aria-label="빼기">−</button>' +
          '<input type="number" inputmode="numeric" min="0" max="9999" step="' + unit + '" value="" placeholder="0" aria-label="' + esc(it.name) + ' 수량">' +
          '<button type="button" data-step="1" aria-label="더하기">+</button>' +
        '</div>' +
        '<div class="quick">' +
          '<button type="button" data-add="5">+' + (unit * 5) + '</button>' +
          '<button type="button" data-add="10">+' + (unit * 10) + '</button>' +
        '</div></div>';
    }).join('') + '</div>';
    $('order-extra').hidden = false;
    $('desired-date').min = ymd(new Date());
    updateSummary();
  }

  /** 품목의 주문단위 (품목마스터 `주문단위`, 서버가 내려줌). 없으면 1. */
  function unitOf(i) {
    const u = Math.floor(Number(catalog[i] && catalog[i].unit));
    return u > 0 ? u : 1;
  }

  /**
   * snap: 손으로 친 수량을 주문단위 배수로 맞춤(올림). 버튼으로 바꿀 땐 이미 배수라 그대로.
   * 입력 중에는 맞추지 않는다 — "1"을 치는 순간 10으로 튀면 "15"를 못 침.
   */
  function setQty(i, n, snap) {
    const unit = unitOf(i);
    n = Math.max(0, Math.min(9999, Math.floor(Number(n) || 0)));
    if (snap && unit > 1 && n % unit !== 0) n = Math.min(9999, Math.ceil(n / unit) * unit);
    if (n) qty[i] = n; else delete qty[i];
    const row = document.querySelector('.item-row[data-i="' + i + '"]');
    if (row) {
      const input = row.querySelector('input');
      if (document.activeElement !== input || Number(input.value) !== n) input.value = n || '';
      row.classList.toggle('has-qty', n > 0);
    }
    updateSummary();
  }

  function orderLines() {
    return Object.keys(qty).map(function (i) {
      return { name: catalog[i].name, qty: qty[i], price: catalog[i].price };
    });
  }

  function totals(lines) {
    const supply = lines.reduce(function (s, l) { return s + l.qty * l.price; }, 0);
    const vat = Math.round(supply * vatRate);
    return { supply: supply, vat: vat, total: supply + vat };
  }

  function updateSummary() {
    const lines = orderLines();
    const count = lines.reduce(function (s, l) { return s + l.qty; }, 0);
    $('sum-count').textContent = lines.length ? lines.length + '개 품목 · 총 ' + count + '개 · VAT 포함' : '품목을 선택해주세요';
    $('sum-total').textContent = won(totals(lines).total);
    $('review-btn').disabled = !lines.length;
  }

  function openReview() {
    const lines = orderLines();
    if (!lines.length) return;
    const t = totals(lines);
    const desired = $('desired-date').value;
    const note = $('order-note').value.trim();
    $('review-body').innerHTML = '<div class="card">' +
      '<ul class="lines" style="margin:0;padding:0;border:none">' + lines.map(function (l) {
        return '<li><span>' + esc(l.name) + '<br><span class="hint">' + won(l.price) + ' × ' + l.qty + '개</span></span>' +
          '<span class="qty">' + won(l.price * l.qty) + '</span></li>';
      }).join('') + '</ul>' +
      '<div class="meta" style="border-top:1px solid var(--border);padding-top:10px">' +
        '<div><span class="label">공급가</span>' + won(t.supply) + '</div>' +
        '<div><span class="label">부가세</span>' + won(t.vat) + '</div>' +
      '</div>' +
      moneyHtml(t) +
      (desired || note ? '<div class="meta">' +
        (desired ? '<div><span class="label">희망 수령일</span>' + esc(fmtDate(desired)) + '</div>' : '') +
        (note ? '<div class="note">' + esc(note) + '</div>' : '') + '</div>' : '') +
      '</div>' +
      // 주문하기를 누르기 전에 "돈을 먼저 보내야 한다"는 걸 알려 준다
      (payment === '선결제' ? '<p class="prepay-note">주문 후 안내되는 계좌로 입금해주시면 ' +
        '확인 후 발송해 드립니다.</p>' : '');
    $('submit-btn').textContent = payment === '선결제' ? '주문하고 입금 안내받기' : '주문하기';
    $('order-error').hidden = true;
    $('review-step').hidden = false;
    $('done-step').hidden = true;
    $('review').hidden = false;
  }

  function closeReview() { $('review').hidden = true; }

  async function submitOrder() {
    const btn = $('submit-btn');
    btn.disabled = true;
    btn.textContent = '주문 중…';
    $('order-error').hidden = true;
    try {
      const res = await api('app.placeOrder', {
        items: orderLines().map(function (l) { return { name: l.name, qty: l.qty }; }),
        desiredDate: $('desired-date').value,
        note: $('order-note').value.trim(),
      });
      $('done-no').textContent = res.orderNo;
      $('done-at').textContent = '접수 ' + fmtDate(res.createdAt);
      // 선결제 거래처 — 계좌·금액·입금자명을 완료 화면에 그대로 띄운다(문자도 같이 나감)
      $('done-deposit').hidden = !res.prepay;
      if (res.prepay) {
        $('done-amount').textContent = won(res.total);
        $('done-bank').textContent = res.bank || '계좌 정보가 등록되지 않았습니다 — 사장님께 문의해주세요';
        $('done-depositor').textContent = partnerName;
      }
      $('review-step').hidden = true;
      $('done-step').hidden = false;
      qty = {};
      $('desired-date').value = '';
      $('order-note').value = '';
      renderCatalog();
    } catch (ex) {
      $('order-error').textContent = ex.message;
      $('order-error').hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = payment === '선결제' ? '주문하고 입금 안내받기' : '주문하기';
    }
  }

  // ============================================================
  // 거래처 — 주문내역
  // ============================================================
  const PARTNER_STATUS = {
    '입금대기': '입금 대기', '접수': '접수됨', '확인': '주문 확인', '발송완료': '발송 완료',
  };

  /** 입금대기 주문 카드에 붙는 계좌 안내 — 완료 화면을 닫은 뒤에도 여기서 다시 본다 */
  function depositHtml(o) {
    return '<div class="deposit">' +
      '<div class="deposit-head">입금 후 발송됩니다</div><dl>' +
      '<div><dt>입금 금액</dt><dd>' + won(o.total) + '</dd></div>' +
      '<div><dt>입금 계좌</dt><dd>' + esc(bankAccount || '사장님께 문의해주세요') + '</dd></div>' +
      '<div><dt>입금자명</dt><dd>' + esc(o.partner || partnerName) + '</dd></div>' +
      '</dl></div>';
  }

  async function loadHistory() {
    const box = $('history-list');
    if (!box.innerHTML) box.innerHTML = '<div class="loading">주문내역을 불러오는 중…</div>';
    try {
      const res = await api('app.myOrders');
      box.innerHTML = res.orders.length ? res.orders.map(historyCard).join('') : '<div class="empty">아직 주문내역이 없습니다.</div>';
    } catch (ex) {
      box.innerHTML = '<div class="empty">' + esc(ex.message) + '</div>';
    }
  }

  function historyCard(o) {
    const meta = [];
    if (o.desiredDate) meta.push('<div><span class="label">희망 수령일</span>' + esc(fmtDate(o.desiredDate)) + '</div>');
    if (o.shipDate) meta.push('<div><span class="label">예상 배송일</span><strong>' + esc(fmtDate(o.shipDate)) + '</strong></div>');
    if (o.status === '발송완료') meta.push('<div><span class="label">배송</span>' + trackingHtml(o) + '</div>');
    return '<div class="card">' +
      '<div class="card-head"><div><div class="card-title">' + esc(fmtDate(o.createdAt)) + ' 주문</div>' +
      '<div class="card-sub">주문번호 ' + esc(o.orderNo) + '</div></div>' + badge(o.status, PARTNER_STATUS[o.status]) + '</div>' +
      linesHtml(o.items) + moneyHtml(o) +
      (o.status === '입금대기' ? depositHtml(o) : '') +
      (meta.length ? '<div class="meta">' + meta.join('') + '</div>' : '') +
      (o.note ? '<div class="note">' + esc(o.note) + '</div>' : '') +
      '</div>';
  }

  // ============================================================
  // 홈 화면 설치 안내
  // ============================================================
  let installEvent = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvent = e;
    showInstallTip();
  });

  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function showInstallTip() {
    if (isStandalone() || load(INSTALL_TIP_KEY) || $('view-partner').hidden) return;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (installEvent) {
      $('install-text').textContent = '홈 화면에 추가하면 앱처럼 바로 열 수 있어요.';
      $('install-btn').hidden = false;
    } else if (ios) {
      $('install-text').textContent = '사파리 아래 공유 버튼(□↑) → "홈 화면에 추가"를 누르면 앱처럼 쓸 수 있어요.';
      $('install-btn').hidden = true;
    } else {
      return;
    }
    $('install-tip').hidden = false;
  }

  // ============================================================
  // 초기화
  // ============================================================
  document.addEventListener('DOMContentLoaded', function () {
    $('login-form').addEventListener('submit', onLogin);
    $('logout-btn').addEventListener('click', logout);

    if (KAKAO_CHAT_URL) {
      $('kakao-chat').href = KAKAO_CHAT_URL;
      $('login-help').hidden = false;
    }

    $('partner-tabs').addEventListener('click', function (e) {
      const b = e.target.closest('button[data-tab]');
      if (b) switchTab(b.dataset.tab);
    });
    $('history-refresh').addEventListener('click', loadHistory);

    $('catalog').addEventListener('click', function (e) {
      const b = e.target.closest('button[data-step], button[data-add]');
      if (!b) return;
      const i = b.closest('.item-row').dataset.i;
      const unit = unitOf(i);
      const cur = qty[i] || 0;
      if (b.dataset.add) {
        setQty(i, cur + Number(b.dataset.add) * unit, true);
      } else {
        // 손으로 친 수량이 배수가 아니어도 버튼은 늘 배수 위에서 움직이게
        const base = unit > 1 ? Math.round(cur / unit) * unit : cur;
        setQty(i, base + Number(b.dataset.step) * unit);
      }
    });
    $('catalog').addEventListener('input', function (e) {
      if (e.target.tagName !== 'INPUT') return;
      setQty(e.target.closest('.item-row').dataset.i, e.target.value); // 치는 중엔 안 맞춤
    });
    $('catalog').addEventListener('change', function (e) {
      if (e.target.tagName !== 'INPUT') return;
      setQty(e.target.closest('.item-row').dataset.i, e.target.value, true); // 다 치면 배수로
    });

    $('review-btn').addEventListener('click', openReview);
    $('review-cancel').addEventListener('click', closeReview);
    $('submit-btn').addEventListener('click', submitOrder);
    $('done-btn').addEventListener('click', function () { closeReview(); switchTab('history'); });

    $('install-btn').addEventListener('click', function () {
      if (!installEvent) return;
      installEvent.prompt();
      installEvent = null;
      $('install-tip').hidden = true;
    });
    $('install-close').addEventListener('click', function () {
      save(INSTALL_TIP_KEY, '1');
      $('install-tip').hidden = true;
    });

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 설치 기능만 없어짐 */ });
    }

    route();
  });

  // admin.js와 공유
  window.GF = {
    api: api,
    esc: esc,
    won: won,
    fmtDate: fmtDate,
    ymd: ymd,
    toast: toast,
    linesHtml: linesHtml,
    moneyHtml: moneyHtml,
    badge: badge,
    trackingHtml: trackingHtml,
  };
})();
