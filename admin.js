(function () {
  'use strict';

  // 관리자(사장님) 화면 — 접수 → [주문확인] → 확인 → [발송완료] → 발송완료
  // 공용 함수는 app.js의 window.GF 사용.
  const G = window.GF;
  // src/config.js APP_SHIP_METHODS와 같은 순서 — 마스터 주문입력 G열 검증 목록과도 같다
  const SHIP_METHODS = ['택배', '직접', '퀵', '고속버스'];
  const $ = function (id) { return document.getElementById(id); };

  let status = '접수';
  let started = false;
  let requestSeq = 0;

  function start() {
    if (!started) {
      bind();
      started = true;
    }
    selectStatus(status);
  }

  function bind() {
    $('admin-tabs').addEventListener('click', function (e) {
      const b = e.target.closest('button[data-status]');
      if (b) selectStatus(b.dataset.status);
    });
    $('admin-refresh').addEventListener('click', load);
    $('admin-list').addEventListener('click', onAction);
  }

  function selectStatus(s) {
    status = s;
    document.querySelectorAll('#admin-tabs button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.status === s);
    });
    $('admin-list').innerHTML = '<div class="loading">불러오는 중…</div>';
    load();
  }

  async function load() {
    const seq = ++requestSeq;
    try {
      const res = await G.api('app.admin.orders', { status: status });
      if (seq !== requestSeq) return; // 그 사이 다른 탭을 눌렀으면 버림
      document.querySelectorAll('#admin-tabs [data-count]').forEach(function (el) {
        // 첫 탭은 입금대기도 같이 보여 주므로 두 상태를 합쳐 센다
        let n = res.counts[el.dataset.count] || 0;
        if (el.dataset.count === '접수') n += res.counts['입금대기'] || 0;
        el.textContent = n;
        el.hidden = n === 0;
      });
      $('admin-list').innerHTML = res.orders.length
        ? res.orders.map(card).join('')
        : '<div class="empty">' + G.esc(status) + ' 상태인 주문이 없습니다.</div>';
    } catch (ex) {
      if (seq !== requestSeq) return;
      $('admin-list').innerHTML = '<div class="empty">' + G.esc(ex.message) + '</div>';
    }
  }

  /**
   * 예상 배송일 기본값 = 다음날(발송하면 다음날 도착). 거래처 희망일이 그보다 뒤면 희망일을 따름.
   * 사장님은 보통 그대로 누르면 되고, 바꿔야 할 때만 [날짜 바꾸기]로 펼친다.
   */
  function defaultShipDate(o) {
    const tomorrow = G.ymd(new Date(Date.now() + 86400000));
    if (o.desiredDate && o.desiredDate > tomorrow) return o.desiredDate;
    return tomorrow;
  }

  function card(o) {
    const esc = G.esc;
    const meta = [];
    if (o.desiredDate) meta.push('<div><span class="label">희망 수령일</span>' + esc(G.fmtDate(o.desiredDate)) + '</div>');
    if (o.shipDate) meta.push('<div><span class="label">예상 배송일</span><strong>' + esc(G.fmtDate(o.shipDate)) + '</strong> · ' + esc(o.shipMethod) + '</div>');
    if (o.status === '발송완료') {
      meta.push('<div><span class="label">배송</span>' + G.trackingHtml(o) + '</div>');
      if (o.shippedAt) meta.push('<div><span class="label">발송 처리</span>' + esc(G.fmtDate(o.shippedAt)) + '</div>');
    }

    let actions = '';
    if (o.status === '접수' || o.status === '입금대기') {
      const awaiting = o.status === '입금대기';
      const method = o.defaultShipMethod || '택배';
      const ship = defaultShipDate(o);
      const auto = ship === G.ymd(new Date(Date.now() + 86400000));
      actions = '<div class="admin-actions">' +
        // 선결제 건 — 은행 입금 알림의 금액·보낸사람과 눈으로 맞춰 보는 줄
        (awaiting ? '<div class="pay-check">' +
          '<div><span class="label">받을 금액</span><strong>' + esc(G.won(o.total)) + '</strong></div>' +
          '<div><span class="label">입금자명</span><strong>' + esc(o.partner) + '</strong></div>' +
          '</div>' : '') +
        '<div class="auto-date">' +
          '<span class="label">예상 배송일</span>' +
          '<strong>' + esc(G.fmtDate(ship)) + '</strong>' +
          '<span class="hint">' + (auto ? '자동 · 다음날' : '거래처 희망일') + '</span>' +
          '<button type="button" class="link-btn" data-act="editdate">날짜 바꾸기</button>' +
        '</div>' +
        '<div class="row" data-box="date" hidden>' +
          '<div><label>예상 배송일</label><input type="date" data-field="shipDate" value="' + esc(ship) + '"></div>' +
          '<div><label>배송방식</label><select data-field="shipMethod">' +
            SHIP_METHODS.map(function (m) {
              return '<option' + (m === method ? ' selected' : '') + '>' + m + '</option>';
            }).join('') +
          '</select></div>' +
        '</div>' +
        '<button type="button" class="primary" data-act="confirm">' +
          (awaiting ? '입금확인 · 거래처 알림' : '주문확인 · 거래처 알림') + '</button>' +
        '<p class="warn">' + (awaiting ? '통장에 입금이 찍힌 걸 보고 눌러주세요. ' : '') +
        '확인하면 통합재고관리 주문입력에 추가됩니다. 이후 배송일을 바꾸려면 주문입력에서 직접 고쳐주세요.</p>' +
        '</div>';
    } else if (o.status === '확인') {
      actions = '<div class="admin-actions">' +
        // 송장번호는 택배만 — 직접·퀵·고속버스는 송장이 없다
        (o.shipMethod !== '택배'
          ? '<button type="button" class="primary" data-act="ship">' +
            esc(o.shipMethod) + ' 완료 · 거래처 알림</button>'
          : '<div class="row"><div><label>송장번호 (' + esc('로젠택배') + ')</label>' +
            '<input type="tel" inputmode="numeric" data-field="trackingNo" placeholder="숫자만 입력"></div></div>' +
            '<button type="button" class="primary" data-act="ship">발송완료 · 거래처 알림</button>') +
        '</div>';
    }

    return '<div class="card" data-no="' + esc(o.orderNo) + '">' +
      '<div class="card-head"><div><div class="card-title">' + esc(o.partner) + '</div>' +
      '<div class="card-sub">' + esc(G.fmtDate(o.createdAt)) + ' 주문 · ' + esc(o.orderNo) + '</div></div>' +
      G.badge(o.status) + '</div>' +
      G.linesHtml(o.items) + G.moneyHtml(o) +
      (meta.length ? '<div class="meta">' + meta.join('') + '</div>' : '') +
      (o.note ? '<div class="note">' + esc(o.note) + '</div>' : '') +
      actions +
      '</div>';
  }

  async function onAction(e) {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const box = btn.closest('.card');
    const field = function (name) {
      const el = box.querySelector('[data-field="' + name + '"]');
      return el ? el.value.trim() : '';
    };
    const act = btn.dataset.act;
    if (act === 'editdate') {           // 날짜·배송방식 칸 펼치기
      box.querySelector('[data-box="date"]').hidden = false;
      box.querySelector('.auto-date').hidden = true;
      return;
    }
    const payload = { orderNo: box.dataset.no };

    if (act === 'confirm') {
      payload.shipDate = field('shipDate');
      payload.shipMethod = field('shipMethod');
      if (!payload.shipDate) { G.toast('예상 배송일을 입력해주세요.', true); return; }
    } else {
      payload.trackingNo = field('trackingNo');
      if (box.querySelector('[data-field="trackingNo"]') && !payload.trackingNo) {
        G.toast('송장번호를 입력해주세요.', true);
        return;
      }
    }

    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = '처리 중…';
    try {
      const res = await G.api(act === 'confirm' ? 'app.admin.confirm' : 'app.admin.ship', payload);
      const done = act === 'confirm' ? '주문확인 완료 (주문입력 반영)' : '발송완료 처리';
      if (res.notify && res.notify.ok) {
        G.toast(done + ' · 거래처에 ' + res.notify.channel + ' 발송');
      } else {
        G.toast(done + ' · ⚠ 거래처 알림 실패: ' + (res.notify ? res.notify.message : ''), true);
      }
      load();
    } catch (ex) {
      G.toast(ex.message, true);
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  window.GFAdmin = { start: start };
})();
