'use strict';

(() => {
  const api = window.phOffline;
  let db = null;
  let appInfo = { version: '1.0.0', dataDir: '', backupCount: 0 };
  let activeTab = 'pos';
  let saveTimer = null;

  // POS runtime state
  let posType = 'all'; // all | product | service
  let posCategory = 'All';
  let posSearch = '';
  let cart = [];
  let cartCustomerId = 'CUST-WALKIN';
  let cartExtrasOpen = false;
  let cartDiscount = 0;
  let cartDesign = 0;
  let cartDelivery = 0;
  let cartInstall = 0;
  let cartGst = false;
  let cartRoundOff = true;
  let cartCreateOrder = true;
  let pay1Mode = 'Cash';
  let pay1Amt = 0;
  let pay1UserEdited = false;
  let pay2Mode = 'UPI';
  let payRef = '';

  // Filters
  let invSearch = '';
  let invFilter = 'all';
  let ordSearch = '';
  let prodSearch = '';
  let srvSearch = '';
  let custSearch = '';
  let flexDrafts = [];

  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
    );
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const round2 = (v) => Math.round(num(v) * 100) / 100;
  const rupee = (v) =>
    '₹' + round2(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rupee0 = (v) => '₹' + Math.round(num(v)).toLocaleString('en-IN');
  const uid = (p) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const fmtDate = (iso) => {
    if (!iso) return '-';
    try {
      return new Date(iso).toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
      });
    } catch { return String(iso); }
  };

  const TABS = [
    { id: 'pos', label: 'POS Billing', icon: '🧾' },
    { id: 'invoices', label: 'Bills / Invoices', icon: '📄' },
    { id: 'orders', label: 'Print Orders', icon: '🖨' },
    { id: 'flex', label: 'Flex Sq.ft Calc', icon: '📐' },
    { id: 'products', label: 'Products & Stock', icon: '📦' },
    { id: 'services', label: 'Services & Rates', icon: '⚙' },
    { id: 'customers', label: 'Customers & Khata', icon: '👥' },
    { id: 'expenses', label: 'Expenses & Day Book', icon: '💸' },
    { id: 'settings', label: 'Settings & Backup', icon: '🛠' },
  ];

  const ORDER_STATUSES = ['New Order', 'Designing', 'Printing', 'Ready', 'Delivered', 'Cancelled'];
  const PAY_MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Due (Khata)'];
  const EXP_CATS = ['Shop Rent', 'Electricity', 'Paper & Ink', 'Salary', 'Machine Repair', 'Transport', 'Tea & Food', 'Packaging', 'Internet', 'Misc'];

  function toast(msg, tone = 'ok') {
    const wrap = document.getElementById('toastWrap');
    const el = document.createElement('div');
    el.className = `toast ${tone === 'err' ? 'err' : tone === 'warn' ? 'warn' : ''}`;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function persist(immediate = false) {
    if (!db) return;
    if (saveTimer) clearTimeout(saveTimer);
    const run = async () => {
      try {
        const res = await api.saveDb(db);
        if (!res?.ok) toast(`Save error: ${res?.error || 'unknown'}`, 'err');
      } catch (e) {
        toast(`Save failed: ${e.message}`, 'err');
      }
    };
    if (immediate) return run();
    saveTimer = setTimeout(run, 180);
  }

  // Indian Amount in Words (for Classic Corporate Invoice)
  function amountToWords(amount) {
    const n = Math.round(Math.max(0, num(amount)));
    if (n === 0) return 'Zero Rupees Only';
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
      'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const two = (x) => (x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? ' ' + ones[x % 10] : ''}`);
    const three = (x) => {
      const h = Math.floor(x / 100);
      const r = x % 100;
      return `${h ? ones[h] + ' Hundred' : ''}${h && r ? ' ' : ''}${r ? two(r) : ''}`;
    };
    const parts = [];
    let rem = n;
    const crore = Math.floor(rem / 10000000); rem %= 10000000;
    const lakh = Math.floor(rem / 100000); rem %= 100000;
    const thousand = Math.floor(rem / 1000); rem %= 1000;
    if (crore) parts.push(`${two(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (rem) parts.push(three(rem));
    return `Rupees ${parts.join(' ')} Only`;
  }

  function applyAppearance() {
    const s = db?.settings || {};
    document.documentElement.classList.toggle('dark', s.theme === 'dark');
    document.documentElement.setAttribute('data-accent', s.accent || 'ivory');
    const sb = document.getElementById('sidebar');
    if (sb) sb.classList.toggle('sidebar-dark', s.sidebarStyle === 'dark');
    const sn = document.getElementById('sideShopName');
    if (sn) sn.textContent = s.shopName || 'PRINT HUB';
    document.querySelectorAll('.swatch').forEach((el) => {
      const active = el.dataset.accentSet === (s.accent || 'ivory');
      el.classList.toggle('active', active);
      el.innerHTML = active ? '<span style="color:#fff">✓</span>' : '';
    });
  }

  function getLowStockThreshold() {
    return Math.max(1, num(db?.settings?.lowStockThreshold) || 5);
  }

  function getLowStockProducts() {
    const th = getLowStockThreshold();
    return (db?.products || []).filter((p) => p.active !== false && (num(p.stock) < th || (num(p.minStock) > 0 && num(p.stock) <= num(p.minStock))));
  }

  function getCustomerById(id) {
    return (db?.customers || []).find((c) => c.id === id) || { id: 'CUST-WALKIN', name: 'Walk-in Customer', mobile: '', address: '' };
  }

  function getCustomerStats(custId) {
    const bills = (db?.invoices || []).filter((b) => b.customerId === custId);
    const billed = bills.reduce((s, b) => s + num(b.grandTotal), 0);
    const paidBills = bills.reduce((s, b) => s + num(b.paidTotal), 0);
    const khata = (db?.khataPayments || []).filter((k) => k.customerId === custId).reduce((s, k) => s + num(k.amount), 0);
    const due = Math.max(0, billed - paidBills - khata);
    return { count: bills.length, billed: round2(billed), paid: round2(paidBills + khata), due: round2(due) };
  }

  function calcCartTotals() {
    const subtotal = round2(cart.reduce((s, it) => s + num(it.total), 0));
    const extras = round2(num(cartDesign) + num(cartDelivery) + num(cartInstall));
    const disc = Math.max(0, Math.min(subtotal + extras, num(cartDiscount)));
    const taxable = Math.max(0, round2(subtotal + extras - disc));
    const gstRate = cartGst ? Math.max(0, num(db?.settings?.gstRate) || 18) : 0;
    const tax = round2((taxable * gstRate) / 100);
    const rawGrand = taxable + tax;
    const grand = cartRoundOff ? Math.round(rawGrand) : round2(rawGrand);
    const roundDiff = round2(grand - rawGrand);
    return { subtotal, extras, disc, taxable, gstRate, tax, roundDiff, grand };
  }

  function renderNav() {
    const lowCount = getLowStockProducts().length;
    const pendOrders = (db?.orders || []).filter((o) => o.status !== 'Delivered' && o.status !== 'Cancelled').length;
    document.getElementById('navList').innerHTML = TABS.map((t) => {
      let badge = '';
      if (t.id === 'products' && lowCount > 0) badge = `<span class="nav-badge">${lowCount}</span>`;
      if (t.id === 'orders' && pendOrders > 0) badge = `<span class="nav-badge" style="background:var(--accent)">${pendOrders}</span>`;
      return `<button class="nav-btn ${activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">
        <span class="nav-ico">${t.icon}</span>
        <span>${esc(t.label)}</span>
        ${badge}
      </button>`;
    }).join('');
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
  }

  function switchTab(tab) {
    activeTab = tab;
    const meta = TABS.find((t) => t.id === tab);
    document.getElementById('pageTitle').textContent = meta ? meta.label : 'PRINT HUB Offline';
    const main = document.getElementById('mainView');
    main.classList.toggle('pos-mode', tab === 'pos');
    renderNav();
    renderTab();
  }

  function renderTab() {
    const main = document.getElementById('mainView');
    if (activeTab === 'pos') renderPos(main);
    else if (activeTab === 'invoices') renderInvoices(main);
    else if (activeTab === 'orders') renderOrders(main);
    else if (activeTab === 'flex') renderFlex(main);
    else if (activeTab === 'products') renderProducts(main);
    else if (activeTab === 'services') renderServices(main);
    else if (activeTab === 'customers') renderCustomers(main);
    else if (activeTab === 'expenses') renderExpenses(main);
    else if (activeTab === 'settings') renderSettings(main);
  }

  // ---------- Modal Helpers (zero alert/confirm/prompt) ----------
  function openModal({ title, bodyHtml, footHtml = '', large = false, onMount }) {
    const root = document.getElementById('modalRoot');
    root.innerHTML = `<div class="modal-backdrop" id="activeBackdrop">
      <div class="modal ${large ? 'lg' : ''}">
        <div class="modal-head"><h3>${esc(title)}</h3><button class="btn btn-sm" id="modalCloseBtn">✕ Close</button></div>
        <div class="modal-body">${bodyHtml}</div>
        ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}
      </div>
    </div>`;
    document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
    document.getElementById('activeBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'activeBackdrop') closeModal();
    });
    if (onMount) onMount(root);
  }

  function closeModal() {
    document.getElementById('modalRoot').innerHTML = '';
  }

  function confirmModal(title, message, onConfirm, dangerText = 'Delete') {
    openModal({
      title,
      bodyHtml: `<p style="line-height:1.55;color:var(--ink-muted);">${esc(message)}</p>`,
      footHtml: `<button class="btn" id="cCancel">Cancel</button><button class="btn btn-danger" id="cOk">${esc(dangerText)}</button>`,
      onMount: () => {
        document.getElementById('cCancel').onclick = closeModal;
        document.getElementById('cOk').onclick = () => { closeModal(); onConfirm(); };
      },
    });
  }

  // ---------- Tab 1: POS Billing Counter ----------
  function renderPos(main) {
    const th = getLowStockThreshold();
    const prods = (db.products || []).filter((p) => p.active !== false).map((p) => ({
      kind: 'product', id: p.id, name: p.name, category: p.category || 'Retail', unit: p.unit || 'pc',
      price: num(p.sellingPrice), stock: num(p.stock), minStock: num(p.minStock), sku: p.sku || '', isArea: false,
    }));
    const srvs = (db.services || []).map((s) => ({
      kind: 'service', id: s.id, name: s.name, category: s.category || 'Printing', unit: s.unit || 'pc',
      price: num(s.price), isArea: Boolean(s.isArea), minCharge: num(s.minCharge),
    }));
    let pool = posType === 'product' ? prods : posType === 'service' ? srvs : [...prods, ...srvs];
    const cats = ['All', ...Array.from(new Set(pool.map((x) => x.category)))];
    if (!cats.includes(posCategory)) posCategory = 'All';
    if (posCategory !== 'All') pool = pool.filter((x) => x.category === posCategory);
    if (posSearch.trim()) {
      const q = posSearch.trim().toLowerCase();
      pool = pool.filter((x) => x.name.toLowerCase().includes(q) || x.category.toLowerCase().includes(q) || (x.sku || '').toLowerCase().includes(q));
    }

    const totals = calcCartTotals();
    if (!pay1UserEdited) pay1Amt = totals.grand;
    const clampedPay1 = Math.max(0, Math.min(totals.grand, num(pay1Amt)));
    const remaining = round2(Math.max(0, totals.grand - clampedPay1));
    const showSplit = totals.grand > 0 && remaining > 0.009;
    const secondOptions = PAY_MODES.filter((m) => m !== pay1Mode);
    if (!secondOptions.includes(pay2Mode)) pay2Mode = secondOptions[0];

    const custOptions = db.customers.map((c) =>
      `<option value="${esc(c.id)}" ${c.id === cartCustomerId ? 'selected' : ''}>${esc(c.name)}${c.mobile ? ' · ' + esc(c.mobile) : ''}</option>`
    ).join('');

    main.innerHTML = `<div class="pos-split">
      <div class="pos-left">
        <div class="card" style="padding:9px 10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;flex-shrink:0;">
          <input id="posSearchInp" placeholder="Search service, product, SKU... (F2)" value="${esc(posSearch)}" style="flex:1;min-width:160px;" />
          <div class="flex gap-1">
            <button class="chip ${posType === 'all' ? 'active' : ''}" data-ptype="all">All (${prods.length + srvs.length})</button>
            <button class="chip ${posType === 'product' ? 'active' : ''}" data-ptype="product">Retail (${prods.length})</button>
            <button class="chip ${posType === 'service' ? 'active' : ''}" data-ptype="service">Services (${srvs.length})</button>
          </div>
          <button class="btn btn-sm" id="btnAddCustom">+ Custom Item</button>
          <button class="btn btn-primary btn-sm" id="btnPosFlex">+ Flex Sq.ft</button>
        </div>
        <div class="chip-row">${cats.map((c) => `<button class="chip ${posCategory === c ? 'active' : ''}" data-pcat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        <div class="pos-grid">
          ${pool.length === 0 ? `<div class="card" style="grid-column:1/-1;text-align:center;color:var(--ink-subtle);padding:30px;">Koi matching item nahi mila. "+ Custom Item" ya "Products" tab se naya item add karein.</div>` :
            pool.map((it) => {
              const isLow = it.kind === 'product' && (it.stock < th || (it.minStock > 0 && it.stock <= it.minStock));
              return `<button class="item-tile ${isLow ? 'low-stock' : ''}" data-add="${esc(it.kind)}:${esc(it.id)}">
                <div class="flex items-center justify-between gap-1">
                  <span class="item-cat">${esc(it.category)}</span>
                  ${it.kind === 'product' ? `<span class="badge ${isLow ? 'b-red' : 'b-green'}" style="padding:1px 6px;font-size:9.5px;">Stk ${it.stock}</span>` : it.isArea ? `<span class="badge b-cyan" style="padding:1px 6px;font-size:9.5px;">Sq.ft</span>` : ''}
                </div>
                <div class="item-name">${esc(it.name)}</div>
                <div class="item-price">${rupee0(it.price)}<span class="text-xs text-muted fw-700">/${esc(it.unit)}</span></div>
              </button>`;
            }).join('')}
        </div>
      </div>

      <div class="pos-cart">
        <div class="cart-head">
          <div class="flex items-center justify-between">
            <strong style="font-size:13.5px;">Live Bill Cart (${cart.length})</strong>
            <div class="flex gap-1">
              <span class="badge b-cyan mono">${esc(db.settings.invoicePrefix)}${String(db.settings.nextInvoiceSeq).padStart(4, '0')}</span>
              ${cart.length ? `<button class="btn btn-sm btn-danger" id="btnClearCart">Clear</button>` : ''}
            </div>
          </div>
          <div class="flex gap-1">
            <select id="posCustSel" style="flex:1;">${custOptions}</select>
            <button class="btn btn-sm" id="btnQuickCust" title="Quick Add Customer">+ New</button>
          </div>
        </div>

        <div class="cart-items">
          ${cart.length === 0
            ? `<div style="text-align:center;color:var(--ink-subtle);padding:36px 12px;font-size:12px;">Left side se item click karein, ya <strong>+ Flex Sq.ft</strong> / <strong>+ Custom Item</strong> add karein.</div>`
            : cart.map((c, i) => `<div class="cart-row">
                <div style="min-width:0;">
                  <div class="cart-row-name">${esc(c.name)}</div>
                  <div class="cart-row-meta mono">${esc(c.qtyLabel)} × ${rupee(c.rate)}${c.unit ? '/' + esc(c.unit) : ''}</div>
                </div>
                <div class="flex items-center gap-1">
                  ${c.kind !== 'flex' ? `<button class="qty-btn" data-qdec="${i}">-</button><span class="mono fw-700" style="min-width:20px;text-align:center;">${c.qty}</span><button class="qty-btn" data-qinc="${i}">+</button>` : ''}
                  <strong class="mono" style="min-width:60px;text-align:right;font-size:12px;">${rupee0(c.total)}</strong>
                  <button class="qty-btn" style="color:#DC2626;" data-cdel="${i}" title="Remove">×</button>
                </div>
              </div>`).join('')}
        </div>

        <div class="cart-foot">
          <div class="flex items-center justify-between gap-2">
            <button class="btn btn-sm" id="btnToggleExtras">${cartExtrasOpen ? 'Hide' : '+'} Disc / Charges</button>
            <div class="flex items-center gap-2 text-xs">
              <label style="display:flex;align-items:center;gap:4px;margin:0;cursor:pointer;"><input type="checkbox" id="chkGst" ${cartGst ? 'checked' : ''} style="width:auto;height:auto;"/> GST</label>
              <label style="display:flex;align-items:center;gap:4px;margin:0;cursor:pointer;"><input type="checkbox" id="chkOrd" ${cartCreateOrder ? 'checked' : ''} style="width:auto;height:auto;"/> Order</label>
            </div>
          </div>

          <div class="cart-pay-scroll">
            ${cartExtrasOpen ? `<div class="grid g-4" style="gap:6px;">
              <div><label>Disc ₹</label><input id="inpDisc" type="text" inputmode="decimal" value="${cartDiscount ? esc(cartDiscount) : ''}" placeholder="0" class="mono"/></div>
              <div><label>Design ₹</label><input id="inpDes" type="text" inputmode="decimal" value="${cartDesign ? esc(cartDesign) : ''}" placeholder="0" class="mono"/></div>
              <div><label>Deliv ₹</label><input id="inpDel" type="text" inputmode="decimal" value="${cartDelivery ? esc(cartDelivery) : ''}" placeholder="0" class="mono"/></div>
              <div><label>Install ₹</label><input id="inpIns" type="text" inputmode="decimal" value="${cartInstall ? esc(cartInstall) : ''}" placeholder="0" class="mono"/></div>
            </div>` : ''}

            <div class="grid g-2" style="gap:6px;">
              <div><label>Payment 1</label><select id="pay1Mode">${PAY_MODES.map((m) => `<option ${m === pay1Mode ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
              <div><label>Paid ₹</label><input id="pay1Amt" type="text" inputmode="decimal" value="${pay1UserEdited && pay1Amt === 0 ? '' : esc(clampedPay1)}" placeholder="0" class="mono fw-700"/></div>
            </div>

            ${showSplit ? `<div class="grid g-2" style="gap:6px;background:var(--accent-soft);padding:6px;border-radius:8px;border:1px solid var(--accent-border);">
              <div><label>Split Mode 2</label><select id="pay2Mode">${secondOptions.map((m) => `<option ${m === pay2Mode ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
              <div><label>Auto Balance ₹</label><input disabled value="${remaining}" class="mono fw-800"/></div>
            </div>` : ''}

            ${pay1Mode !== 'Cash' || showSplit ? `<input id="payRef" placeholder="Txn Ref / Note (optional)" value="${esc(payRef)}"/>` : ''}
          </div>

          <div class="flex items-center justify-between text-xs text-muted">
            <span>Sub ${rupee(totals.subtotal)}${totals.disc ? ' · Disc -' + rupee0(totals.disc) : ''}${totals.extras ? ' · Extra +' + rupee0(totals.extras) : ''}${totals.tax ? ' · GST +' + rupee0(totals.tax) : ''}</span>
            <label style="display:flex;align-items:center;gap:4px;margin:0;cursor:pointer;"><input type="checkbox" id="chkRnd" ${cartRoundOff ? 'checked' : ''} style="width:auto;height:auto;"/> Round</label>
          </div>
          <div class="grand-row">
            <span class="fw-800" style="font-size:13px;">GRAND TOTAL</span>
            <span class="grand-val">${rupee(totals.grand)}</span>
          </div>
          <button class="btn btn-emerald btn-lg" id="btnCompleteSale" style="width:100%;" ${cart.length === 0 ? 'disabled' : ''}>✓ Save &amp; Print Bill (F9)</button>
        </div>
      </div>
    </div>`;

    const si = document.getElementById('posSearchInp');
    si.addEventListener('input', (e) => { posSearch = e.target.value; renderPos(main); const x = document.getElementById('posSearchInp'); x.focus(); x.setSelectionRange(posSearch.length, posSearch.length); });
    document.querySelectorAll('[data-ptype]').forEach((b) => b.onclick = () => { posType = b.dataset.ptype; posCategory = 'All'; renderPos(main); });
    document.querySelectorAll('[data-pcat]').forEach((b) => b.onclick = () => { posCategory = b.dataset.pcat; renderPos(main); });
    document.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => {
      const [kind, id] = b.dataset.add.split(':');
      addCatalogItemToCart(kind, id);
    });
    document.getElementById('posCustSel').onchange = (e) => { cartCustomerId = e.target.value; };
    document.getElementById('btnQuickCust').onclick = () => openCustomerModal(null, (c) => { cartCustomerId = c.id; renderPos(main); });
    document.getElementById('btnAddCustom').onclick = openCustomItemModal;
    document.getElementById('btnPosFlex').onclick = openFlexQuickModal;
    const clr = document.getElementById('btnClearCart');
    if (clr) clr.onclick = () => { cart = []; resetCartExtras(); renderPos(main); };
    document.querySelectorAll('[data-qinc]').forEach((b) => b.onclick = () => {
      const c = cart[Number(b.dataset.qinc)];
      c.qty += 1; c.qtyLabel = `${c.qty} ${c.unit || ''}`.trim(); c.total = round2(c.qty * c.rate);
      pay1UserEdited = false; renderPos(main);
    });
    document.querySelectorAll('[data-qdec]').forEach((b) => b.onclick = () => {
      const i = Number(b.dataset.qdec);
      if (cart[i].qty <= 1) cart.splice(i, 1);
      else { cart[i].qty -= 1; cart[i].qtyLabel = `${cart[i].qty} ${cart[i].unit || ''}`.trim(); cart[i].total = round2(cart[i].qty * cart[i].rate); }
      pay1UserEdited = false; renderPos(main);
    });
    document.querySelectorAll('[data-cdel]').forEach((b) => b.onclick = () => {
      cart.splice(Number(b.dataset.cdel), 1); pay1UserEdited = false; renderPos(main);
    });
    document.getElementById('btnToggleExtras').onclick = () => { cartExtrasOpen = !cartExtrasOpen; renderPos(main); };
    document.getElementById('chkGst').onchange = (e) => { cartGst = e.target.checked; pay1UserEdited = false; renderPos(main); };
    document.getElementById('chkOrd').onchange = (e) => { cartCreateOrder = e.target.checked; };
    document.getElementById('chkRnd').onchange = (e) => { cartRoundOff = e.target.checked; pay1UserEdited = false; renderPos(main); };
    const bindNumInput = (id, setter) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.oninput = (e) => {
        const raw = e.target.value.replace(/[^\d.]/g, '');
        setter(raw === '' ? 0 : Math.max(0, num(raw)));
        renderPos(main);
        const nxt = document.getElementById(id);
        if (nxt) { nxt.focus(); const len = nxt.value.length; nxt.setSelectionRange(len, len); }
      };
    };
    if (cartExtrasOpen) {
      bindNumInput('inpDisc', (v) => { cartDiscount = v; pay1UserEdited = false; });
      bindNumInput('inpDes', (v) => { cartDesign = v; pay1UserEdited = false; });
      bindNumInput('inpDel', (v) => { cartDelivery = v; pay1UserEdited = false; });
      bindNumInput('inpIns', (v) => { cartInstall = v; pay1UserEdited = false; });
    }
    document.getElementById('pay1Mode').onchange = (e) => { pay1Mode = e.target.value; renderPos(main); };
    bindNumInput('pay1Amt', (v) => { pay1UserEdited = true; pay1Amt = v; });
    const p2 = document.getElementById('pay2Mode');
    if (p2) p2.onchange = (e) => { pay2Mode = e.target.value; };
    const pr = document.getElementById('payRef');
    if (pr) pr.oninput = (e) => { payRef = e.target.value; };
    document.getElementById('btnCompleteSale').onclick = startCheckout;
  }

  function resetCartExtras() {
    cartDiscount = 0; cartDesign = 0; cartDelivery = 0; cartInstall = 0;
    pay1UserEdited = false; pay1Amt = 0; payRef = ''; pay1Mode = 'Cash'; pay2Mode = 'UPI';
  }

  function addCatalogItemToCart(kind, id) {
    if (kind === 'product') {
      const p = db.products.find((x) => x.id === id);
      if (!p) return;
      const th = getLowStockThreshold();
      if (num(p.stock) < th) toast(`Low Stock Warning: "${p.name}" me sirf ${p.stock} bacha hai!`, 'warn');
      const existing = cart.find((c) => c.kind === 'product' && c.refId === p.id);
      if (existing) {
        existing.qty += 1;
        existing.qtyLabel = `${existing.qty} ${existing.unit}`;
        existing.total = round2(existing.qty * existing.rate);
      } else {
        cart.push({ kind: 'product', refId: p.id, name: p.name, unit: p.unit || 'pc', qty: 1, qtyLabel: `1 ${p.unit || 'pc'}`, rate: num(p.sellingPrice), total: num(p.sellingPrice) });
      }
      pay1UserEdited = false;
      renderPos(document.getElementById('mainView'));
      return;
    }
    const s = db.services.find((x) => x.id === id);
    if (!s) return;
    if (s.isArea) {
      openFlexQuickModal(s);
      return;
    }
    const existing = cart.find((c) => c.kind === 'service' && c.refId === s.id);
    if (existing) {
      existing.qty += 1;
      existing.qtyLabel = `${existing.qty} ${existing.unit}`;
      existing.total = round2(existing.qty * existing.rate);
    } else {
      cart.push({ kind: 'service', refId: s.id, name: s.name, unit: s.unit || 'pc', qty: 1, qtyLabel: `1 ${s.unit || 'pc'}`, rate: num(s.price), total: num(s.price) });
    }
    pay1UserEdited = false;
    renderPos(document.getElementById('mainView'));
  }

  function openCustomItemModal() {
    openModal({
      title: 'Add Custom / Manual Item',
      bodyHtml: `<div class="grid g-2">
        <div style="grid-column:1/-1;"><label>Item / Service Name *</label><input id="cmName" placeholder="e.g. Custom Banner Design / Binding"/></div>
        <div><label>Qty</label><input id="cmQty" type="number" min="0.01" step="any" value="1" class="mono"/></div>
        <div><label>Unit</label><input id="cmUnit" value="pc"/></div>
        <div style="grid-column:1/-1;"><label>Rate (₹)</label><input id="cmRate" type="number" min="0" step="any" value="" placeholder="0" class="mono"/></div>
      </div>`,
      footHtml: `<button class="btn" id="cmCancel">Cancel</button><button class="btn btn-primary" id="cmAdd">+ Add to Bill</button>`,
      onMount: () => {
        document.getElementById('cmName').focus();
        document.getElementById('cmCancel').onclick = closeModal;
        document.getElementById('cmAdd').onclick = () => {
          const name = document.getElementById('cmName').value.trim();
          const qty = Math.max(0.01, num(document.getElementById('cmQty').value) || 1);
          const rate = Math.max(0, num(document.getElementById('cmRate').value));
          const unit = document.getElementById('cmUnit').value.trim() || 'pc';
          if (!name) return toast('Item name daalein', 'warn');
          cart.push({ kind: 'custom', refId: null, name, unit, qty, qtyLabel: `${qty} ${unit}`, rate, total: round2(qty * rate) });
          pay1UserEdited = false;
          closeModal();
          renderPos(document.getElementById('mainView'));
        };
      },
    });
  }

  function openFlexQuickModal(presetService = null) {
    const areaServices = db.services.filter((s) => s.isArea);
    const chosen = presetService || areaServices[0] || { name: 'Flex Banner Printing', price: 15 };
    openModal({
      title: 'Flex / Banner Sq.ft Calculator',
      bodyHtml: `<div class="grid g-2">
        <div style="grid-column:1/-1;"><label>Print Material / Service</label>
          <select id="fxSrv">${areaServices.map((s) => `<option value="${esc(s.id)}" data-rate="${s.price}" ${s.id === chosen.id ? 'selected' : ''}>${esc(s.name)} — ₹${s.price}/sq.ft</option>`).join('')}</select>
        </div>
        <div><label>Width</label><input id="fxW" type="number" step="any" min="0" value="10" class="mono"/></div>
        <div><label>Height</label><input id="fxH" type="number" step="any" min="0" value="5" class="mono"/></div>
        <div><label>Unit</label><select id="fxU"><option value="ft">Feet (ft)</option><option value="in">Inches (in)</option><option value="cm">Centimeters (cm)</option></select></div>
        <div><label>Qty (pcs)</label><input id="fxQ" type="number" min="1" value="1" class="mono"/></div>
        <div><label>Rate (₹/sq.ft)</label><input id="fxR" type="number" step="any" min="0" value="${chosen.price}" class="mono"/></div>
        <div><label>Live Total</label><div id="fxLive" style="height:34px;display:flex;align-items:center;font-weight:800;font-size:15px;color:var(--accent);" class="mono">50 sq.ft = ₹${50 * num(chosen.price)}</div></div>
      </div>`,
      footHtml: `<button class="btn" id="fxCancel">Cancel</button><button class="btn btn-primary" id="fxAdd">+ Add to Bill</button>`,
      onMount: () => {
        const calc = () => {
          const u = document.getElementById('fxU').value;
          const mult = u === 'in' ? 1 / 12 : u === 'cm' ? 1 / 30.48 : 1;
          const w = num(document.getElementById('fxW').value);
          const h = num(document.getElementById('fxH').value);
          const q = Math.max(1, num(document.getElementById('fxQ').value) || 1);
          const r = Math.max(0, num(document.getElementById('fxR').value));
          const area = round2((w * mult) * (h * mult) * q);
          const total = round2(area * r);
          document.getElementById('fxLive').textContent = `${area} sq.ft = ${rupee(total)}`;
          return { w, h, u, q, r, area, total };
        };
        document.getElementById('fxSrv').onchange = (e) => {
          const opt = e.target.selectedOptions[0];
          if (opt) document.getElementById('fxR').value = opt.dataset.rate || 15;
          calc();
        };
        ['fxW', 'fxH', 'fxU', 'fxQ', 'fxR'].forEach((id) => document.getElementById(id).addEventListener('input', calc));
        calc();
        document.getElementById('fxCancel').onclick = closeModal;
        document.getElementById('fxAdd').onclick = () => {
          const res = calc();
          if (res.area <= 0) return toast('Valid width aur height daalein', 'warn');
          const srvSel = document.getElementById('fxSrv');
          const srv = db.services.find((x) => x.id === srvSel.value);
          const title = `${srv ? srv.name : 'Flex Printing'} (${res.w}×${res.h}${res.u} × ${res.q})`;
          cart.push({ kind: 'flex', refId: srv?.id || null, name: title, unit: 'sq.ft', qty: res.area, qtyLabel: `${res.area} sq.ft`, rate: res.r, total: res.total });
          pay1UserEdited = false;
          closeModal();
          renderPos(document.getElementById('mainView'));
        };
      },
    });
  }

  async function startCheckout() {
    if (cart.length === 0) return;
    const totals = calcCartTotals();
    const clampedPay1 = Math.max(0, Math.min(totals.grand, num(pay1Amt)));
    const remaining = round2(Math.max(0, totals.grand - clampedPay1));
    const payments = [];
    if (clampedPay1 > 0) payments.push({ mode: pay1Mode, amount: round2(clampedPay1), ref: payRef.trim() });
    if (remaining > 0.009) payments.push({ mode: pay2Mode, amount: remaining, ref: payRef.trim() });
    if (payments.length === 0) payments.push({ mode: 'Due (Khata)', amount: totals.grand, ref: '' });

    // If UPI payment & UPI ID configured -> show offline QR confirmation modal first!
    const upiEntry = payments.find((p) => p.mode === 'UPI');
    const upiId = (db.settings.upiId || '').trim();
    if (upiEntry && upiId && upiEntry.amount > 0) {
      const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(db.settings.upiName || db.settings.shopName || 'PRINT HUB')}&am=${upiEntry.amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Bill ' + db.settings.invoicePrefix + String(db.settings.nextInvoiceSeq).padStart(4, '0'))}`;
      const qrRes = await api.makeQr(upiUri);
      openModal({
        title: `UPI Scan & Pay — ${rupee(upiEntry.amount)}`,
        bodyHtml: `<div style="text-align:center;">
          ${qrRes?.ok ? `<img src="${qrRes.dataUrl}" alt="UPI QR" style="width:220px;height:220px;border:2px solid var(--surface-border);border-radius:14px;padding:8px;background:#fff;"/>` : `<div class="alert-amber">QR ban nahi paya</div>`}
          <div class="fw-800 mono mt-2" style="font-size:15px;">${esc(upiId)}</div>
          <div class="text-xs text-muted mt-1">Customer ko QR scan karwayein — payment aane ke baad neeche button dabayein.</div>
        </div>`,
        footHtml: `<button class="btn" id="qrCancel">Cancel</button><button class="btn btn-emerald" id="qrDone">✓ Payment Received — Save &amp; Print Bill</button>`,
        onMount: () => {
          document.getElementById('qrCancel').onclick = closeModal;
          document.getElementById('qrDone').onclick = () => { closeModal(); finalizeSale(totals, payments); };
        },
      });
      return;
    }
    finalizeSale(totals, payments);
  }

  function finalizeSale(totals, payments) {
    const billNo = `${db.settings.invoicePrefix || 'PH-'}${String(db.settings.nextInvoiceSeq || 1).padStart(4, '0')}`;
    db.settings.nextInvoiceSeq = (num(db.settings.nextInvoiceSeq) || 1) + 1;

    const cust = getCustomerById(cartCustomerId);
    const paidTotal = round2(payments.filter((p) => p.mode !== 'Due (Khata)').reduce((s, p) => s + num(p.amount), 0));
    const dueAmount = round2(Math.max(0, totals.grand - paidTotal));
    const status = dueAmount <= 0.01 ? 'paid' : paidTotal > 0 ? 'partial' : 'unpaid';

    const inv = {
      id: uid('INV'),
      billNo,
      createdAt: new Date().toISOString(),
      customerId: cust.id,
      customerName: cust.name,
      customerMobile: cust.mobile || '',
      customerAddress: cust.address || '',
      items: cart.map((c) => ({ ...c })),
      subtotal: totals.subtotal,
      discount: totals.disc,
      designCharge: num(cartDesign),
      deliveryCharge: num(cartDelivery),
      installCharge: num(cartInstall),
      gstEnabled: cartGst,
      gstRate: totals.gstRate,
      taxAmount: totals.tax,
      roundDiff: totals.roundDiff,
      grandTotal: totals.grand,
      paidTotal,
      dueAmount,
      status,
      payments,
    };

    // Deduct stock for retail products
    cart.forEach((c) => {
      if (c.kind === 'product' && c.refId) {
        const p = db.products.find((x) => x.id === c.refId);
        if (p) p.stock = round2(num(p.stock) - num(c.qty));
      }
    });

    db.invoices.unshift(inv);

    // Optional auto print order creation
    if (cartCreateOrder && cart.some((c) => c.kind === 'service' || c.kind === 'flex')) {
      const ordNo = `ORD-${String(db.settings.nextOrderSeq || 1).padStart(4, '0')}`;
      db.settings.nextOrderSeq = (num(db.settings.nextOrderSeq) || 1) + 1;
      db.orders.unshift({
        id: uid('ORD'),
        orderNo: ordNo,
        invoiceId: inv.id,
        billNo: inv.billNo,
        createdAt: inv.createdAt,
        customerName: cust.name,
        customerMobile: cust.mobile || '',
        jobSummary: cart.map((c) => `${c.name} (${c.qtyLabel})`).join(', '),
        total: totals.grand,
        advance: paidTotal,
        balance: dueAmount,
        dueDate: todayIso(),
        status: 'New Order',
      });
    }

    cart = [];
    resetCartExtras();
    persist(true);
    renderNav();
    renderPos(document.getElementById('mainView'));
    toast(`Bill ${billNo} saved!`);
    openInvoicePreview(inv.id);
  }

  // ---------- Classic Corporate Ivory & CMYK Invoice HTML ----------
  async function buildInvoiceHtml(inv, paperSize = 'a4') {
    const s = db.settings || {};
    const isThermal = paperSize === 'thermal_58' || paperSize === 'thermal_80';
    let qrImg = '';
    if (!isThermal && (s.upiId || '').trim() && inv.dueAmount > 0) {
      const uri = `upi://pay?pa=${encodeURIComponent(s.upiId.trim())}&pn=${encodeURIComponent(s.upiName || s.shopName || 'PRINT HUB')}&am=${Number(inv.dueAmount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(inv.billNo)}`;
      const qr = await api.makeQr(uri);
      if (qr?.ok) qrImg = qr.dataUrl;
    }

    if (isThermal) {
      const w = paperSize === 'thermal_58' ? '54mm' : '74mm';
      return `<!doctype html><html><head><meta charset="utf-8"><style>
        *{box-sizing:border-box;margin:0;padding:0;}
        body{width:${w};font-family:Consolas,"Courier New",monospace;font-size:${paperSize === 'thermal_58' ? '10px' : '11px'};color:#000;background:#fff;padding:4mm 2mm;}
        .c{text-align:center;} .r{text-align:right;} .b{font-weight:700;}
        .line{border-top:1px dashed #000;margin:4px 0;}
        table{width:100%;border-collapse:collapse;} td,th{padding:2px 0;vertical-align:top;}
      </style></head><body>
        <div class="c b" style="font-size:14px;">${esc(s.shopName || 'PRINT HUB')}</div>
        <div class="c">${esc(s.tagline || '')}</div>
        <div class="c">${esc(s.address || '')}</div>
        <div class="c">Mob: ${esc(s.mobile || '')}</div>
        ${s.gstin ? `<div class="c">GSTIN: ${esc(s.gstin)}</div>` : ''}
        <div class="line"></div>
        <div><span class="b">Bill:</span> ${esc(inv.billNo)}</div>
        <div><span class="b">Date:</span> ${esc(fmtDate(inv.createdAt))}</div>
        <div><span class="b">Cust:</span> ${esc(inv.customerName)} ${esc(inv.customerMobile || '')}</div>
        <div class="line"></div>
        <table><thead><tr><th align="left">Item</th><th class="r">Qty</th><th class="r">Amt</th></tr></thead>
        <tbody>${inv.items.map((it) => `<tr><td>${esc(it.name)}</td><td class="r">${esc(it.qty)}</td><td class="r">${round2(it.total).toFixed(2)}</td></tr>`).join('')}</tbody></table>
        <div class="line"></div>
        <table>
          <tr><td>Subtotal</td><td class="r">${round2(inv.subtotal).toFixed(2)}</td></tr>
          ${inv.discount ? `<tr><td>Discount</td><td class="r">-${round2(inv.discount).toFixed(2)}</td></tr>` : ''}
          ${(inv.designCharge + inv.deliveryCharge + inv.installCharge) > 0 ? `<tr><td>Charges</td><td class="r">+${round2(inv.designCharge + inv.deliveryCharge + inv.installCharge).toFixed(2)}</td></tr>` : ''}
          ${inv.taxAmount > 0 ? `<tr><td>GST (${inv.gstRate}%)</td><td class="r">${round2(inv.taxAmount).toFixed(2)}</td></tr>` : ''}
          <tr class="b" style="font-size:12px;"><td>TOTAL</td><td class="r">Rs.${round2(inv.grandTotal).toFixed(2)}</td></tr>
          <tr><td>Paid</td><td class="r">${round2(inv.paidTotal).toFixed(2)}</td></tr>
          ${inv.dueAmount > 0 ? `<tr class="b"><td>Balance Due</td><td class="r">${round2(inv.dueAmount).toFixed(2)}</td></tr>` : ''}
        </table>
        <div class="line"></div>
        <div class="c">Thank You! Visit Again</div>
      </body></html>`;
    }

    const pad = paperSize === 'a5' ? '14px' : '22px';
    const fontScale = paperSize === 'a5' ? '10.5px' : '12px';
    const statusColor = inv.status === 'paid' ? '#047857' : inv.status === 'partial' ? '#B45309' : '#B91C1C';
    const statusBg = inv.status === 'paid' ? '#ECFDF5' : inv.status === 'partial' ? '#FEF3C7' : '#FEE2E2';
    const extrasSum = round2(num(inv.designCharge) + num(inv.deliveryCharge) + num(inv.installCharge));

    return `<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box;margin:0;padding:0;}
      body{font-family:"Segoe UI","Nirmala UI",system-ui,sans-serif;background:#FFFEFA;color:#0F172A;font-size:${fontScale};line-height:1.45;}
      .sheet{background:#FFFEFA;border:1px solid #E5DEC9;border-radius:10px;overflow:hidden;}
      .cmyk{display:flex;height:6px;width:100%;} .cmyk span{flex:1;}
      .pad{padding:${pad};}
      .top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding-bottom:14px;border-bottom:1px solid #E5DEC9;background:#FAF6EE;}
      .logo{font-size:${paperSize === 'a5' ? '22px' : '26px'};font-weight:900;letter-spacing:-0.02em;color:#0F172A;line-height:1.1;}
      .logo span{color:#0E7490;}
      .lbar{display:flex;height:3.5px;width:165px;margin:6px 0;} .lbar span{flex:1;}
      .crest{border:1.5px solid #0E7490;border-radius:999px;padding:4px 14px;font-size:10px;font-weight:800;letter-spacing:.08em;color:#0F172A;background:#FFFEFA;display:inline-block;}
      .cards{display:grid;grid-template-columns:1.2fr .8fr;gap:10px;margin:14px 0;}
      .box{background:#FAF6EE;border:1px solid #E5DEC9;border-radius:8px;padding:10px 12px;}
      .box.cyan{border-left:4px solid #06B6D4;} .box.mag{border-left:4px solid #EC4899;} .box.gold{border-left:4px solid #EAB308;}
      .lbl{font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:#64748B;margin-bottom:3px;}
      table{width:100%;border-collapse:collapse;margin-top:6px;border:1px solid #E5DEC9;}
      th{background:#F5EFE0;padding:8px;text-align:left;font-size:10px;text-transform:uppercase;color:#0F172A;border-bottom:3px solid transparent;background-image:linear-gradient(#F5EFE0,#F5EFE0),linear-gradient(90deg,#06B6D4 0% 25%,#EC4899 25% 50%,#EAB308 50% 75%,#0F172A 75% 100%);background-origin:border-box;background-clip:padding-box,border-box;}
      td{padding:8px;border-bottom:1px solid #EFE8D8;}
      .r{text-align:right;font-family:Consolas,monospace;}
      .summary{display:grid;grid-template-columns:1.15fr .85fr;gap:14px;margin-top:14px;align-items:start;}
      .tot-box{border:1px solid #E5DEC9;background:#FAF6EE;border-radius:10px;padding:10px 12px;}
      .tot-row{display:flex;justify-content:space-between;padding:3px 0;}
      .grand{border-top:1.5px solid #0E7490;border-bottom:1.5px solid #EC4899;margin:6px 0;padding:7px 4px;font-size:${paperSize === 'a5' ? '14px' : '16px'};font-weight:900;color:#0E7490;}
      .foot{display:grid;grid-template-columns:1.25fr .75fr;gap:14px;margin-top:16px;padding-top:12px;border-top:1px solid #E5DEC9;align-items:end;}
      .sig{border:1.5px dashed #CBD5E1;border-radius:8px;padding:24px 10px 8px;text-align:center;font-weight:700;font-size:10.5px;color:#334155;}
      .pill{display:inline-block;padding:2px 9px;border-radius:99px;font-weight:800;font-size:10px;color:${statusColor};background:${statusBg};}
    </style></head><body>
      <div class="sheet">
        <div class="cmyk"><span style="background:#06B6D4"></span><span style="background:#EC4899"></span><span style="background:#EAB308"></span><span style="background:#0F172A"></span></div>
        <div class="top pad">
          <div>
            <div class="logo">${esc((s.shopName || 'PRINT HUB').split(' ')[0])} <span>${esc((s.shopName || 'PRINT HUB').split(' ').slice(1).join(' '))}</span></div>
            <div class="lbar"><span style="background:#06B6D4"></span><span style="background:#EC4899"></span><span style="background:#EAB308"></span><span style="background:#0F172A"></span></div>
            <div style="color:#475569;font-size:10.5px;font-weight:600;">${esc(s.tagline || '')}</div>
            <div style="color:#334155;font-size:10.5px;margin-top:4px;">${esc(s.address || '')}</div>
            <div style="color:#0F172A;font-size:10.5px;font-weight:700;">Mob: ${esc(s.mobile || '')}${s.email ? ' | ' + esc(s.email) : ''}</div>
            ${s.gstin ? `<div style="font-size:10.5px;font-weight:700;color:#0E7490;">GSTIN: ${esc(s.gstin)}</div>` : ''}
          </div>
          <div style="text-align:right;">
            <span class="crest">${inv.gstEnabled ? 'TAX INVOICE' : 'CLASSIC CORPORATE'}</span>
            <div style="font-size:${paperSize === 'a5' ? '18px' : '22px'};font-weight:900;margin-top:6px;font-family:Consolas,monospace;">${esc(inv.billNo)}</div>
            <div style="color:#475569;font-size:10.5px;">Date: ${esc(fmtDate(inv.createdAt))}</div>
            <div style="margin-top:5px;"><span class="pill">${esc(inv.status.toUpperCase())}</span></div>
          </div>
        </div>

        <div class="pad">
          <div class="cards">
            <div class="box cyan">
              <div class="lbl" style="color:#0E7490;">Bill To</div>
              <div style="font-size:14px;font-weight:800;">${esc(inv.customerName)}</div>
              ${inv.customerMobile ? `<div style="color:#475569;">Mob: ${esc(inv.customerMobile)}</div>` : ''}
              ${inv.customerAddress ? `<div style="color:#475569;">${esc(inv.customerAddress)}</div>` : ''}
            </div>
            <div class="box mag">
              <div class="lbl" style="color:#BE185D;">Payment Details</div>
              ${(inv.payments || []).map((p) => `<div style="display:flex;justify-content:space-between;"><span>${esc(p.mode)}</span><strong class="r">Rs. ${round2(p.amount).toLocaleString('en-IN')}</strong></div>`).join('')}
            </div>
          </div>

          <table>
            <thead><tr><th style="width:32px;">#</th><th>Item / Service Description</th><th class="r">Size / Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead>
            <tbody>
              ${inv.items.map((it, i) => `<tr><td>${i + 1}</td><td><strong>${esc(it.name)}</strong></td><td class="r">${esc(it.qtyLabel || it.qty)}</td><td class="r">Rs. ${round2(it.rate).toFixed(2)}</td><td class="r"><strong>Rs. ${round2(it.total).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></td></tr>`).join('')}
            </tbody>
          </table>

          <div class="summary">
            <div style="display:flex;flex-direction:column;gap:10px;">
              <div class="box gold">
                <div class="lbl" style="color:#A16207;">Amount In Words</div>
                <div style="font-weight:700;">${esc(amountToWords(inv.grandTotal))}</div>
              </div>
              ${qrImg ? `<div style="display:flex;align-items:center;gap:12px;border:1px solid #E5DEC9;border-radius:10px;padding:8px;background:#fff;">
                <img src="${qrImg}" style="width:88px;height:88px;border:1px solid #E2E8F0;border-radius:6px;" />
                <div><div style="font-weight:800;font-size:11px;color:#0E7490;">Scan &amp; Pay Balance Due</div><div style="font-family:Consolas,monospace;font-weight:700;">${esc(s.upiId)}</div><div style="color:#B91C1C;font-weight:800;">Due: Rs. ${round2(inv.dueAmount).toFixed(2)}</div></div>
              </div>` : ''}
              ${s.bankName || s.bankAccount ? `<div style="border:1px solid #E5DEC9;border-radius:8px;padding:8px 10px;background:#FAF6EE;font-size:10.5px;"><strong>Bank:</strong> ${esc(s.bankName || '')} &nbsp;|&nbsp; <strong>A/C:</strong> ${esc(s.bankAccount || '')} &nbsp;|&nbsp; <strong>IFSC:</strong> ${esc(s.bankIfsc || '')}</div>` : ''}
            </div>
            <div class="tot-box">
              <div class="tot-row"><span>Subtotal:</span><strong class="r">Rs. ${round2(inv.subtotal).toFixed(2)}</strong></div>
              ${inv.discount > 0 ? `<div class="tot-row" style="color:#047857;"><span>Discount:</span><strong class="r">- Rs. ${round2(inv.discount).toFixed(2)}</strong></div>` : ''}
              ${extrasSum > 0 ? `<div class="tot-row"><span>Extra Charges:</span><strong class="r">+ Rs. ${extrasSum.toFixed(2)}</strong></div>` : ''}
              ${inv.taxAmount > 0 ? `<div class="tot-row"><span>GST (${inv.gstRate}%):</span><strong class="r">+ Rs. ${round2(inv.taxAmount).toFixed(2)}</strong></div>` : ''}
              ${Math.abs(num(inv.roundDiff)) > 0.001 ? `<div class="tot-row"><span>Round-off:</span><strong class="r">${inv.roundDiff > 0 ? '+' : ''}${round2(inv.roundDiff).toFixed(2)}</strong></div>` : ''}
              <div class="tot-row grand"><span>GRAND TOTAL</span><span class="r">Rs. ${round2(inv.grandTotal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
              <div class="tot-row" style="color:#047857;"><span>Paid:</span><strong class="r">Rs. ${round2(inv.paidTotal).toFixed(2)}</strong></div>
              ${inv.dueAmount > 0 ? `<div class="tot-row" style="color:#B91C1C;font-weight:800;"><span>Balance Due:</span><strong class="r">Rs. ${round2(inv.dueAmount).toFixed(2)}</strong></div>` : ''}
            </div>
          </div>

          <div class="foot">
            <div style="font-size:9.8px;color:#475569;"><strong>Terms &amp; Conditions:</strong><br/>${esc(s.terms || '')}</div>
            <div class="sig">For ${esc(s.shopName || 'PRINT HUB')}<br/><span style="font-weight:500;color:#64748B;">Authorized Signatory</span></div>
          </div>
        </div>
        <div class="cmyk"><span style="background:#06B6D4"></span><span style="background:#EC4899"></span><span style="background:#EAB308"></span><span style="background:#0F172A"></span></div>
      </div>
    </body></html>`;
  }

  async function openInvoicePreview(invId) {
    const inv = db.invoices.find((b) => b.id === invId);
    if (!inv) return;
    let paper = db.settings.paperSize || 'a4';
    const renderModal = async () => {
      const html = await buildInvoiceHtml(inv, paper);
      const previewW = paper === 'thermal_58' ? '260px' : paper === 'thermal_80' ? '330px' : paper === 'a5' ? '560px' : '790px';
      openModal({
        title: `Invoice ${inv.billNo} — ${inv.customerName}`,
        large: true,
        bodyHtml: `<div class="flex items-center justify-between gap-2 wrap mb-2">
          <div class="flex gap-1">
            ${[['a4', 'A4'], ['a5', 'A5'], ['thermal_80', '80mm Thermal'], ['thermal_58', '58mm Thermal']].map(([k, l]) =>
              `<button class="btn btn-sm ${paper === k ? 'btn-primary' : ''}" data-paper="${k}">${l}</button>`
            ).join('')}
          </div>
          <span class="badge b-cyan">Classic Corporate · Ivory &amp; CMYK</span>
        </div>
        <div class="inv-preview-frame"><iframe id="invFrame" sandbox="" style="width:${previewW};min-height:540px;height:620px;background:#fff;border:0;border-radius:6px;"></iframe></div>`,
        footHtml: `<button class="btn" id="ivWa">WhatsApp</button><button class="btn btn-primary" id="ivPdf">Save PDF</button><button class="btn btn-emerald" id="ivPrint">🖨 Print</button><button class="btn" id="ivClose">Close</button>`,
        onMount: () => {
          document.getElementById('invFrame').srcdoc = html;
          document.querySelectorAll('[data-paper]').forEach((b) => b.onclick = () => { paper = b.dataset.paper; renderModal(); });
          document.getElementById('ivClose').onclick = closeModal;
          document.getElementById('ivPrint').onclick = async () => {
            const res = await api.printHtml({ html, paperSize: paper });
            if (!res?.ok) toast('Print cancelled / failed', 'warn');
          };
          document.getElementById('ivPdf').onclick = async () => {
            const res = await api.savePdf({ html, paperSize: paper, filename: `${inv.billNo}.pdf` });
            if (res?.ok) toast(`PDF saved: ${res.filePath}`);
            else if (!res?.canceled) toast(`PDF error: ${res?.error || 'failed'}`, 'err');
          };
          document.getElementById('ivWa').onclick = () => {
            const msg = `${db.settings.shopName}\nBill: ${inv.billNo}\nCustomer: ${inv.customerName}\nTotal: ${rupee(inv.grandTotal)}\nPaid: ${rupee(inv.paidTotal)}\nDue: ${rupee(inv.dueAmount)}\nThank you!`;
            const ph = String(inv.customerMobile || '').replace(/\D/g, '');
            const url = ph.length >= 10 ? `https://wa.me/${ph.length === 10 ? '91' + ph : ph}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
            api.openExternal(url);
          };
        },
      });
    };
    renderModal();
  }

  // ---------- Tab 2: Invoices ----------
  function renderInvoices(main) {
    let list = [...(db.invoices || [])];
    if (invFilter !== 'all') list = list.filter((b) => b.status === invFilter);
    if (invSearch.trim()) {
      const q = invSearch.trim().toLowerCase();
      list = list.filter((b) => b.billNo.toLowerCase().includes(q) || b.customerName.toLowerCase().includes(q) || (b.customerMobile || '').includes(q));
    }
    const totSales = list.reduce((s, b) => s + num(b.grandTotal), 0);
    const totDue = list.reduce((s, b) => s + num(b.dueAmount), 0);
    main.innerHTML = `<div class="grid g-3 mb-3">
      <div class="kpi-card"><div class="kpi-label">Filtered Bills</div><div class="kpi-val">${list.length}</div></div>
      <div class="kpi-card" style="border-left-color:#059669;"><div class="kpi-label">Total Billed</div><div class="kpi-val">${rupee0(totSales)}</div></div>
      <div class="kpi-card" style="border-left-color:#DC2626;"><div class="kpi-label">Pending Balance Due</div><div class="kpi-val">${rupee0(totDue)}</div></div>
    </div>
    <div class="card">
      <div class="flex items-center justify-between gap-2 wrap mb-3">
        <div class="flex gap-2 wrap" style="flex:1;">
          <input id="invSearchInp" value="${esc(invSearch)}" placeholder="Search bill no, customer, mobile..." style="max-width:280px;"/>
          ${['all', 'paid', 'partial', 'unpaid'].map((f) => `<button class="chip ${invFilter === f ? 'active' : ''}" data-ifilt="${f}">${f.toUpperCase()}</button>`).join('')}
        </div>
        <div class="flex gap-2">
          <button class="btn btn-sm" id="btnExpInvCsv">Export CSV</button>
          <button class="btn btn-primary btn-sm" id="btnGoNewBill">+ New Bill</button>
        </div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Bill #</th><th>Date</th><th>Customer</th><th class="text-right">Total</th><th class="text-right">Paid</th><th class="text-right">Due</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${list.length === 0 ? `<tr><td colspan="8" style="text-align:center;padding:28px;color:var(--ink-subtle);">Abhi koi bill nahi bana hai. POS Billing se pehla bill banayein.</td></tr>` :
            list.map((b) => `<tr>
              <td class="mono fw-800">${esc(b.billNo)}</td>
              <td class="text-xs text-muted">${esc(fmtDate(b.createdAt))}</td>
              <td><strong>${esc(b.customerName)}</strong><div class="text-xs text-muted">${esc(b.customerMobile || '')}</div></td>
              <td class="text-right mono fw-700">${rupee(b.grandTotal)}</td>
              <td class="text-right mono" style="color:#059669;">${rupee(b.paidTotal)}</td>
              <td class="text-right mono" style="color:${b.dueAmount > 0 ? '#DC2626' : 'var(--ink-subtle)'};">${rupee(b.dueAmount)}</td>
              <td><span class="badge ${b.status === 'paid' ? 'b-green' : b.status === 'partial' ? 'b-amber' : 'b-red'}">${esc(b.status)}</span></td>
              <td><div class="flex gap-1">
                <button class="btn btn-sm" data-iview="${esc(b.id)}">View/Print</button>
                ${b.dueAmount > 0 ? `<button class="btn btn-sm btn-emerald" data-ipay="${esc(b.id)}">Pay Due</button>` : ''}
                <button class="btn btn-sm btn-danger" data-idel="${esc(b.id)}">Del</button>
              </div></td>
            </tr>`).join('')}
        </tbody>
      </table></div>
    </div>`;

    document.getElementById('invSearchInp').oninput = (e) => { invSearch = e.target.value; renderInvoices(main); const el = document.getElementById('invSearchInp'); el.focus(); el.setSelectionRange(invSearch.length, invSearch.length); };
    document.querySelectorAll('[data-ifilt]').forEach((b) => b.onclick = () => { invFilter = b.dataset.ifilt; renderInvoices(main); });
    document.getElementById('btnGoNewBill').onclick = () => switchTab('pos');
    document.getElementById('btnExpInvCsv').onclick = () => exportCsvFile(
      'PRINT-HUB-Invoices.csv',
      ['BillNo', 'Date', 'Customer', 'Mobile', 'GrandTotal', 'Paid', 'Due', 'Status'],
      list.map((b) => [b.billNo, fmtDate(b.createdAt), b.customerName, b.customerMobile, b.grandTotal, b.paidTotal, b.dueAmount, b.status])
    );
    document.querySelectorAll('[data-iview]').forEach((b) => b.onclick = () => openInvoicePreview(b.dataset.iview));
    document.querySelectorAll('[data-ipay]').forEach((b) => b.onclick = () => {
      const inv = db.invoices.find((x) => x.id === b.dataset.ipay);
      if (!inv) return;
      openModal({
        title: `Receive Due Payment — ${inv.billNo}`,
        bodyHtml: `<div class="grid g-2">
          <div><label>Amount Received (Due: ${rupee(inv.dueAmount)})</label><input id="dpAmt" type="number" min="0.01" max="${inv.dueAmount}" step="any" value="${inv.dueAmount}" class="mono"/></div>
          <div><label>Mode</label><select id="dpMode">${PAY_MODES.filter((m) => m !== 'Due (Khata)').map((m) => `<option>${m}</option>`).join('')}</select></div>
        </div>`,
        footHtml: `<button class="btn" id="dpCancel">Cancel</button><button class="btn btn-emerald" id="dpSave">Save Payment</button>`,
        onMount: () => {
          document.getElementById('dpCancel').onclick = closeModal;
          document.getElementById('dpSave').onclick = () => {
            const amt = Math.min(inv.dueAmount, Math.max(0, num(document.getElementById('dpAmt').value)));
            if (amt <= 0) return toast('Valid amount daalein', 'warn');
            const mode = document.getElementById('dpMode').value;
            inv.payments.push({ mode, amount: round2(amt), ref: 'Due Collection', paidAt: new Date().toISOString() });
            inv.paidTotal = round2(inv.paidTotal + amt);
            inv.dueAmount = round2(Math.max(0, inv.grandTotal - inv.paidTotal));
            inv.status = inv.dueAmount <= 0.01 ? 'paid' : 'partial';
            persist(true); closeModal(); renderInvoices(main); toast('Payment recorded!');
          };
        },
      });
    });
    document.querySelectorAll('[data-idel]').forEach((b) => b.onclick = () => {
      const inv = db.invoices.find((x) => x.id === b.dataset.idel);
      if (!inv) return;
      confirmModal('Delete Invoice?', `Bill ${inv.billNo} (${rupee(inv.grandTotal)}) delete karna chahte hain? Stock restore ho jayega.`, () => {
        inv.items.forEach((it) => {
          if (it.kind === 'product' && it.refId) {
            const p = db.products.find((x) => x.id === it.refId);
            if (p) p.stock = round2(num(p.stock) + num(it.qty));
          }
        });
        db.invoices = db.invoices.filter((x) => x.id !== inv.id);
        persist(true); renderNav(); renderInvoices(main); toast('Invoice deleted & stock restored');
      });
    });
  }

  // ---------- Tab 3: Print Orders ----------
  function renderOrders(main) {
    let list = [...(db.orders || [])];
    if (ordSearch.trim()) {
      const q = ordSearch.trim().toLowerCase();
      list = list.filter((o) => o.orderNo.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q) || (o.jobSummary || '').toLowerCase().includes(q));
    }
    main.innerHTML = `<div class="card">
      <div class="flex items-center justify-between gap-2 wrap mb-3">
        <input id="ordSearchInp" value="${esc(ordSearch)}" placeholder="Search order no, customer, job..." style="max-width:300px;"/>
        <button class="btn btn-primary btn-sm" id="btnNewOrd">+ New Print Order</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Order #</th><th>Customer</th><th>Job Summary</th><th>Due Date</th><th class="text-right">Total</th><th class="text-right">Balance</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${list.length === 0 ? `<tr><td colspan="8" style="text-align:center;padding:28px;color:var(--ink-subtle);">Koi print order nahi hai.</td></tr>` :
            list.map((o) => `<tr>
              <td class="mono fw-800">${esc(o.orderNo)}<div class="text-xs text-muted">${esc(o.billNo || '')}</div></td>
              <td><strong>${esc(o.customerName)}</strong><div class="text-xs text-muted">${esc(o.customerMobile || '')}</div></td>
              <td style="max-width:280px;">${esc(o.jobSummary)}</td>
              <td class="mono text-xs">${esc(o.dueDate || '-')}</td>
              <td class="text-right mono">${rupee0(o.total)}</td>
              <td class="text-right mono" style="color:${o.balance > 0 ? '#DC2626' : '#059669'};">${rupee0(o.balance)}</td>
              <td><select data-ostat="${esc(o.id)}" style="height:28px;font-size:11px;min-width:110px;">${ORDER_STATUSES.map((st) => `<option ${st === o.status ? 'selected' : ''}>${st}</option>`).join('')}</select></td>
              <td><div class="flex gap-1"><button class="btn btn-sm" data-oedit="${esc(o.id)}">Edit</button><button class="btn btn-sm btn-danger" data-odel="${esc(o.id)}">Del</button></div></td>
            </tr>`).join('')}
        </tbody>
      </table></div>
    </div>`;
    document.getElementById('ordSearchInp').oninput = (e) => { ordSearch = e.target.value; renderOrders(main); const el = document.getElementById('ordSearchInp'); el.focus(); el.setSelectionRange(ordSearch.length, ordSearch.length); };
    document.getElementById('btnNewOrd').onclick = () => openOrderModal(null);
    document.querySelectorAll('[data-ostat]').forEach((sel) => sel.onchange = () => {
      const o = db.orders.find((x) => x.id === sel.dataset.ostat);
      if (o) { o.status = sel.value; persist(true); renderNav(); toast(`${o.orderNo} → ${o.status}`); }
    });
    document.querySelectorAll('[data-oedit]').forEach((b) => b.onclick = () => openOrderModal(db.orders.find((x) => x.id === b.dataset.oedit)));
    document.querySelectorAll('[data-odel]').forEach((b) => b.onclick = () => {
      const o = db.orders.find((x) => x.id === b.dataset.odel);
      if (!o) return;
      confirmModal('Delete Print Order?', `Order ${o.orderNo} delete karein?`, () => {
        db.orders = db.orders.filter((x) => x.id !== o.id);
        persist(true); renderNav(); renderOrders(main); toast('Order deleted');
      });
    });
  }

  function openOrderModal(existing) {
    const o = existing || { customerName: '', customerMobile: '', jobSummary: '', total: 0, advance: 0, dueDate: todayIso(), status: 'New Order' };
    openModal({
      title: existing ? `Edit Order ${existing.orderNo}` : 'New Print Order',
      bodyHtml: `<div class="grid g-2">
        <div><label>Customer Name *</label><input id="omCust" value="${esc(o.customerName)}"/></div>
        <div><label>Mobile</label><input id="omMob" value="${esc(o.customerMobile || '')}"/></div>
        <div style="grid-column:1/-1;"><label>Job Summary / Size / Qty *</label><textarea id="omJob" rows="2">${esc(o.jobSummary)}</textarea></div>
        <div><label>Total ₹</label><input id="omTot" type="number" min="0" value="${o.total}" class="mono"/></div>
        <div><label>Advance ₹</label><input id="omAdv" type="number" min="0" value="${o.advance}" class="mono"/></div>
        <div><label>Delivery Date</label><input id="omDate" type="date" value="${esc(o.dueDate || todayIso())}"/></div>
        <div><label>Status</label><select id="omStat">${ORDER_STATUSES.map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      </div>`,
      footHtml: `<button class="btn" id="omCan">Cancel</button><button class="btn btn-primary" id="omSave">Save Order</button>`,
      onMount: () => {
        document.getElementById('omCan').onclick = closeModal;
        document.getElementById('omSave').onclick = () => {
          const customerName = document.getElementById('omCust').value.trim();
          const jobSummary = document.getElementById('omJob').value.trim();
          if (!customerName || !jobSummary) return toast('Customer aur Job details daalein', 'warn');
          const total = Math.max(0, num(document.getElementById('omTot').value));
          const advance = Math.max(0, num(document.getElementById('omAdv').value));
          const data = {
            customerName, customerMobile: document.getElementById('omMob').value.trim(), jobSummary,
            total, advance, balance: round2(Math.max(0, total - advance)),
            dueDate: document.getElementById('omDate').value, status: document.getElementById('omStat').value,
          };
          if (existing) Object.assign(existing, data);
          else {
            const ordNo = `ORD-${String(db.settings.nextOrderSeq || 1).padStart(4, '0')}`;
            db.settings.nextOrderSeq = (num(db.settings.nextOrderSeq) || 1) + 1;
            db.orders.unshift({ id: uid('ORD'), orderNo: ordNo, createdAt: new Date().toISOString(), ...data });
          }
          persist(true); closeModal(); renderNav(); renderOrders(document.getElementById('mainView')); toast('Order saved!');
        };
      },
    });
  }

  // ---------- Tab 4: Dedicated Flex Calculator ----------
  function renderFlex(main) {
    const areaSrvs = db.services.filter((s) => s.isArea);
    main.innerHTML = `<div class="grid g-2">
      <div class="card">
        <div class="card-title">Multi-Item Flex &amp; Signage Calculator</div>
        <div class="grid g-2">
          <div style="grid-column:1/-1;"><label>Material</label><select id="flSrv">${areaSrvs.map((s) => `<option value="${esc(s.id)}" data-rate="${s.price}">${esc(s.name)} — ₹${s.price}/sq.ft</option>`).join('')}</select></div>
          <div><label>Width</label><input id="flW" type="number" step="any" min="0" value="10" class="mono"/></div>
          <div><label>Height</label><input id="flH" type="number" step="any" min="0" value="5" class="mono"/></div>
          <div><label>Unit</label><select id="flU"><option value="ft">Feet (ft)</option><option value="in">Inches (in)</option><option value="cm">CM (cm)</option></select></div>
          <div><label>Quantity</label><input id="flQ" type="number" min="1" value="1" class="mono"/></div>
          <div><label>Rate (₹/sq.ft)</label><input id="flR" type="number" step="any" min="0" value="${areaSrvs[0]?.price || 15}" class="mono"/></div>
          <div><label>Preview</label><div id="flPrev" class="mono fw-800" style="height:34px;display:flex;align-items:center;font-size:15px;color:var(--accent);"></div></div>
        </div>
        <div class="flex gap-2 mt-3">
          <button class="btn btn-primary" id="flAddList">+ Add to Quote List</button>
          <button class="btn btn-emerald" id="flSendOne">Send Direct to Bill →</button>
        </div>
      </div>
      <div class="card">
        <div class="card-title">Batch List (${flexDrafts.length}) ${flexDrafts.length ? `<button class="btn btn-emerald btn-sm" id="flSendAll">Send All to POS Bill →</button>` : ''}</div>
        <div class="table-wrap"><table>
          <thead><tr><th>Item</th><th class="text-right">Area</th><th class="text-right">Rate</th><th class="text-right">Total</th><th></th></tr></thead>
          <tbody>${flexDrafts.length === 0 ? `<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--ink-subtle);">Size add karein, phir 1 click me POS Bill me bhej dein.</td></tr>` :
            flexDrafts.map((f, i) => `<tr><td>${esc(f.name)}</td><td class="text-right mono">${f.qty} sq.ft</td><td class="text-right mono">₹${f.rate}</td><td class="text-right mono fw-700">${rupee0(f.total)}</td><td><button class="btn btn-sm btn-danger" data-fdel="${i}">×</button></td></tr>`).join('')}</tbody>
        </table></div>
      </div>
    </div>`;
    const calc = () => {
      const u = document.getElementById('flU').value;
      const m = u === 'in' ? 1 / 12 : u === 'cm' ? 1 / 30.48 : 1;
      const w = num(document.getElementById('flW').value), h = num(document.getElementById('flH').value);
      const q = Math.max(1, num(document.getElementById('flQ').value) || 1), r = Math.max(0, num(document.getElementById('flR').value));
      const area = round2((w * m) * (h * m) * q);
      const total = round2(area * r);
      document.getElementById('flPrev').textContent = `${area} sq.ft = ${rupee(total)}`;
      const srv = db.services.find((x) => x.id === document.getElementById('flSrv').value);
      return { kind: 'flex', refId: srv?.id || null, name: `${srv?.name || 'Flex'} (${w}×${h}${u} × ${q})`, unit: 'sq.ft', qty: area, qtyLabel: `${area} sq.ft`, rate: r, total };
    };
    document.getElementById('flSrv').onchange = (e) => { document.getElementById('flR').value = e.target.selectedOptions[0]?.dataset.rate || 15; calc(); };
    ['flW', 'flH', 'flU', 'flQ', 'flR'].forEach((id) => document.getElementById(id).addEventListener('input', calc));
    calc();
    document.getElementById('flAddList').onclick = () => { const it = calc(); if (it.qty <= 0) return toast('Valid size daalein', 'warn'); flexDrafts.push(it); renderFlex(main); };
    document.getElementById('flSendOne').onclick = () => { const it = calc(); if (it.qty <= 0) return; cart.push(it); pay1UserEdited = false; switchTab('pos'); toast('Added to POS bill!'); };
    const sa = document.getElementById('flSendAll');
    if (sa) sa.onclick = () => { cart.push(...flexDrafts); flexDrafts = []; pay1UserEdited = false; switchTab('pos'); toast('Batch sent to POS bill!'); };
    document.querySelectorAll('[data-fdel]').forEach((b) => b.onclick = () => { flexDrafts.splice(Number(b.dataset.fdel), 1); renderFlex(main); });
  }

  // ---------- Tab 5: Products & Inventory (< 5 Low Stock Alerts!) ----------
  function renderProducts(main) {
    const th = getLowStockThreshold();
    const lowList = getLowStockProducts();
    let list = [...(db.products || [])];
    if (prodSearch.trim()) {
      const q = prodSearch.trim().toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q));
    }
    main.innerHTML = `${lowList.length > 0 ? `<div class="alert-red mb-3"><div><strong>⚠ Low Stock Warning (${lowList.length} item):</strong> ${esc(lowList.map((p) => `${p.name} (${p.stock})`).join(', '))} — threshold &lt; ${th}</div><span class="badge b-red">Restock Soon</span></div>` : ''}
    <div class="card">
      <div class="flex items-center justify-between gap-2 wrap mb-3">
        <input id="prodSearchInp" value="${esc(prodSearch)}" placeholder="Search product, SKU, category..." style="max-width:300px;"/>
        <button class="btn btn-primary btn-sm" id="btnAddProd">+ Add Product</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Product</th><th>SKU</th><th>Category</th><th class="text-right">Stock</th><th class="text-right">Cost</th><th class="text-right">Sell Price</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${list.length === 0 ? `<tr><td colspan="8" style="text-align:center;padding:28px;color:var(--ink-subtle);">Abhi koi retail product add nahi hai. "+ Add Product" par click karein.</td></tr>` :
            list.map((p) => {
              const isLow = num(p.stock) < th || (num(p.minStock) > 0 && num(p.stock) <= num(p.minStock));
              return `<tr>
                <td><strong>${esc(p.name)}</strong><div class="text-xs text-muted">${esc(p.brand || '')} ${esc(p.unit || 'pc')}</div></td>
                <td class="mono text-xs">${esc(p.sku || '-')}</td>
                <td>${esc(p.category || 'Retail')}</td>
                <td class="text-right mono fw-800" style="color:${isLow ? '#DC2626' : '#059669'};">${p.stock}</td>
                <td class="text-right mono">${rupee0(p.costPrice)}</td>
                <td class="text-right mono fw-700">${rupee0(p.sellingPrice)}</td>
                <td><span class="badge ${num(p.stock) <= 0 ? 'b-red' : isLow ? 'b-amber' : 'b-green'}">${num(p.stock) <= 0 ? 'Out of Stock' : isLow ? 'Low Stock' : 'In Stock'}</span></td>
                <td><div class="flex gap-1"><button class="btn btn-sm" data-pedit="${esc(p.id)}">Edit</button><button class="btn btn-sm btn-danger" data-pdel="${esc(p.id)}">Del</button></div></td>
              </tr>`;
            }).join('')}
        </tbody>
      </table></div>
    </div>`;
    document.getElementById('prodSearchInp').oninput = (e) => { prodSearch = e.target.value; renderProducts(main); const el = document.getElementById('prodSearchInp'); el.focus(); el.setSelectionRange(prodSearch.length, prodSearch.length); };
    document.getElementById('btnAddProd').onclick = () => openProductModal(null);
    document.querySelectorAll('[data-pedit]').forEach((b) => b.onclick = () => openProductModal(db.products.find((x) => x.id === b.dataset.pedit)));
    document.querySelectorAll('[data-pdel]').forEach((b) => b.onclick = () => {
      const p = db.products.find((x) => x.id === b.dataset.pdel);
      if (!p) return;
      confirmModal('Delete Product?', `"${p.name}" delete karna chahte hain?`, () => {
        db.products = db.products.filter((x) => x.id !== p.id);
        persist(true); renderNav(); renderProducts(main); toast('Product deleted');
      });
    });
  }

  function openProductModal(existing) {
    const p = existing || { name: '', sku: '', brand: '', category: 'Retail', unit: 'pc', costPrice: 0, sellingPrice: 0, wholesalePrice: 0, stock: 0, minStock: 5, active: true };
    openModal({
      title: existing ? `Edit Product — ${existing.name}` : 'Add New Product',
      bodyHtml: `<div class="grid g-2">
        <div style="grid-column:1/-1;"><label>Product Name *</label><input id="pmName" value="${esc(p.name)}"/></div>
        <div><label>SKU / Barcode</label><input id="pmSku" value="${esc(p.sku || '')}"/></div>
        <div><label>Brand</label><input id="pmBrand" value="${esc(p.brand || '')}"/></div>
        <div><label>Category</label><input id="pmCat" value="${esc(p.category || 'Retail')}"/></div>
        <div><label>Unit (pc/box/roll/set)</label><input id="pmUnit" value="${esc(p.unit || 'pc')}"/></div>
        <div><label>Cost Price (₹)</label><input id="pmCost" type="number" step="any" min="0" value="${p.costPrice}" class="mono"/></div>
        <div><label>Selling Price (₹) *</label><input id="pmSell" type="number" step="any" min="0" value="${p.sellingPrice}" class="mono"/></div>
        <div><label>Wholesale Price (₹)</label><input id="pmWhol" type="number" step="any" min="0" value="${p.wholesalePrice || 0}" class="mono"/></div>
        <div><label>Current Stock Qty</label><input id="pmStk" type="number" step="any" value="${p.stock}" class="mono"/></div>
        <div><label>Low Stock Alert Qty</label><input id="pmMin" type="number" min="0" value="${p.minStock ?? 5}" class="mono"/></div>
        <div style="display:flex;align-items:end;"><label style="display:flex;align-items:center;gap:6px;margin:0;cursor:pointer;"><input type="checkbox" id="pmAct" ${p.active !== false ? 'checked' : ''} style="width:auto;height:auto;"/> Active in POS</label></div>
      </div>`,
      footHtml: `<button class="btn" id="pmCan">Cancel</button><button class="btn btn-primary" id="pmSave">Save Product</button>`,
      onMount: () => {
        document.getElementById('pmCan').onclick = closeModal;
        document.getElementById('pmSave').onclick = () => {
          const name = document.getElementById('pmName').value.trim();
          if (!name) return toast('Product name daalein', 'warn');
          const data = {
            name, sku: document.getElementById('pmSku').value.trim(), brand: document.getElementById('pmBrand').value.trim(),
            category: document.getElementById('pmCat').value.trim() || 'Retail', unit: document.getElementById('pmUnit').value.trim() || 'pc',
            costPrice: num(document.getElementById('pmCost').value), sellingPrice: num(document.getElementById('pmSell').value),
            wholesalePrice: num(document.getElementById('pmWhol').value), stock: num(document.getElementById('pmStk').value),
            minStock: num(document.getElementById('pmMin').value), active: document.getElementById('pmAct').checked,
          };
          if (existing) Object.assign(existing, data);
          else db.products.unshift({ id: uid('PRD'), ...data });
          persist(true); closeModal(); renderNav(); renderProducts(document.getElementById('mainView')); toast('Product saved!');
        };
      },
    });
  }

  // ---------- Tab 6: Services & Master Rates (44 pre-loaded!) ----------
  function renderServices(main) {
    let list = [...(db.services || [])];
    if (srvSearch.trim()) {
      const q = srvSearch.trim().toLowerCase();
      list = list.filter((s) => s.name.toLowerCase().includes(q) || (s.category || '').toLowerCase().includes(q));
    }
    main.innerHTML = `<div class="card">
      <div class="flex items-center justify-between gap-2 wrap mb-3">
        <input id="srvSearchInp" value="${esc(srvSearch)}" placeholder="Search printing service..." style="max-width:300px;"/>
        <button class="btn btn-primary btn-sm" id="btnAddSrv">+ Add Service</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Service</th><th>Category</th><th>Unit</th><th class="text-right">Cost</th><th class="text-right">Rate (₹)</th><th>Sq.ft Calc</th><th>Actions</th></tr></thead>
        <tbody>
          ${list.map((s) => `<tr>
            <td><strong>${esc(s.name)}</strong><div class="text-xs text-muted">${esc(s.material || '')}</div></td>
            <td><span class="badge b-slate">${esc(s.category)}</span></td>
            <td class="mono text-xs">${esc(s.unit)}</td>
            <td class="text-right mono">${rupee0(s.cost)}</td>
            <td class="text-right mono fw-800" style="color:var(--accent);">${rupee(s.price)}</td>
            <td>${s.isArea ? '<span class="badge b-cyan">Yes</span>' : '-'}</td>
            <td><div class="flex gap-1"><button class="btn btn-sm" data-sedit="${esc(s.id)}">Edit Rate</button><button class="btn btn-sm btn-danger" data-sdel="${esc(s.id)}">Del</button></div></td>
          </tr>`).join('')}
        </tbody>
      </table></div>
    </div>`;
    document.getElementById('srvSearchInp').oninput = (e) => { srvSearch = e.target.value; renderServices(main); const el = document.getElementById('srvSearchInp'); el.focus(); el.setSelectionRange(srvSearch.length, srvSearch.length); };
    document.getElementById('btnAddSrv').onclick = () => openServiceModal(null);
    document.querySelectorAll('[data-sedit]').forEach((b) => b.onclick = () => openServiceModal(db.services.find((x) => x.id === b.dataset.sedit)));
    document.querySelectorAll('[data-sdel]').forEach((b) => b.onclick = () => {
      const s = db.services.find((x) => x.id === b.dataset.sdel);
      if (!s) return;
      confirmModal('Delete Service?', `"${s.name}" delete karein?`, () => {
        db.services = db.services.filter((x) => x.id !== s.id);
        persist(true); renderServices(main); toast('Service deleted');
      });
    });
  }

  function openServiceModal(existing) {
    const s = existing || { name: '', category: 'Large Format', unit: 'sq_ft', cost: 0, price: 0, minCharge: 0, isArea: true, material: '' };
    openModal({
      title: existing ? `Edit Service Rate — ${existing.name}` : 'Add Printing Service',
      bodyHtml: `<div class="grid g-2">
        <div style="grid-column:1/-1;"><label>Service Name *</label><input id="smName" value="${esc(s.name)}"/></div>
        <div><label>Category</label><input id="smCat" value="${esc(s.category || 'Custom')}"/></div>
        <div><label>Unit (sq_ft/piece/set/page/thousand)</label><input id="smUnit" value="${esc(s.unit || 'piece')}"/></div>
        <div><label>Cost ₹</label><input id="smCost" type="number" step="any" min="0" value="${s.cost}" class="mono"/></div>
        <div><label>Selling Rate ₹ *</label><input id="smPrice" type="number" step="any" min="0" value="${s.price}" class="mono"/></div>
        <div style="grid-column:1/-1;"><label>Material / Spec</label><input id="smMat" value="${esc(s.material || '')}"/></div>
        <div><label style="display:flex;align-items:center;gap:6px;margin:0;cursor:pointer;"><input type="checkbox" id="smArea" ${s.isArea ? 'checked' : ''} style="width:auto;height:auto;"/> Enable Sq.ft Calculator</label></div>
      </div>`,
      footHtml: `<button class="btn" id="smCan">Cancel</button><button class="btn btn-primary" id="smSave">Save Rate</button>`,
      onMount: () => {
        document.getElementById('smCan').onclick = closeModal;
        document.getElementById('smSave').onclick = () => {
          const name = document.getElementById('smName').value.trim();
          if (!name) return toast('Service name daalein', 'warn');
          const data = {
            name, category: document.getElementById('smCat').value.trim() || 'Custom', unit: document.getElementById('smUnit').value.trim() || 'piece',
            cost: num(document.getElementById('smCost').value), price: num(document.getElementById('smPrice').value),
            material: document.getElementById('smMat').value.trim(), isArea: document.getElementById('smArea').checked,
          };
          if (existing) Object.assign(existing, data);
          else db.services.unshift({ id: uid('SRV'), ...data });
          persist(true); closeModal(); renderServices(document.getElementById('mainView')); toast('Rate saved permanently!');
        };
      },
    });
  }

  // ---------- Tab 7: Customers & Khata ----------
  function renderCustomers(main) {
    let list = [...(db.customers || [])];
    if (custSearch.trim()) {
      const q = custSearch.trim().toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(q) || (c.mobile || '').includes(q));
    }
    const totDue = db.customers.reduce((s, c) => s + getCustomerStats(c.id).due, 0);
    main.innerHTML = `<div class="grid g-3 mb-3">
      <div class="kpi-card"><div class="kpi-label">Total Customers</div><div class="kpi-val">${db.customers.length}</div></div>
      <div class="kpi-card" style="border-left-color:#DC2626;"><div class="kpi-label">Total Khata Due</div><div class="kpi-val">${rupee0(totDue)}</div></div>
      <div class="kpi-card" style="border-left-color:#059669;"><div class="kpi-label">Khata Payments</div><div class="kpi-val">${db.khataPayments.length}</div></div>
    </div>
    <div class="card">
      <div class="flex items-center justify-between gap-2 wrap mb-3">
        <input id="custSearchInp" value="${esc(custSearch)}" placeholder="Search customer name or mobile..." style="max-width:300px;"/>
        <button class="btn btn-primary btn-sm" id="btnAddCust">+ Add Customer</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Mobile</th><th class="text-right">Bills</th><th class="text-right">Billed</th><th class="text-right">Paid</th><th class="text-right">Due Balance</th><th>Actions</th></tr></thead>
        <tbody>
          ${list.map((c) => {
            const st = getCustomerStats(c.id);
            return `<tr>
              <td><strong>${esc(c.name)}</strong><div class="text-xs text-muted">${esc(c.address || '')}</div></td>
              <td class="mono">${esc(c.mobile || '-')}</td>
              <td class="text-right mono">${st.count}</td>
              <td class="text-right mono">${rupee0(st.billed)}</td>
              <td class="text-right mono" style="color:#059669;">${rupee0(st.paid)}</td>
              <td class="text-right mono fw-800" style="color:${st.due > 0 ? '#DC2626' : 'var(--ink-subtle)'};">${rupee0(st.due)}</td>
              <td><div class="flex gap-1">
                ${st.due > 0 ? `<button class="btn btn-sm btn-emerald" data-kpay="${esc(c.id)}">Receive</button>` : ''}
                <button class="btn btn-sm" data-cedit="${esc(c.id)}">Edit</button>
                ${c.id !== 'CUST-WALKIN' ? `<button class="btn btn-sm btn-danger" data-cdel2="${esc(c.id)}">Del</button>` : ''}
              </div></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>
    </div>`;
    document.getElementById('custSearchInp').oninput = (e) => { custSearch = e.target.value; renderCustomers(main); const el = document.getElementById('custSearchInp'); el.focus(); el.setSelectionRange(custSearch.length, custSearch.length); };
    document.getElementById('btnAddCust').onclick = () => openCustomerModal(null, () => renderCustomers(main));
    document.querySelectorAll('[data-cedit]').forEach((b) => b.onclick = () => openCustomerModal(db.customers.find((x) => x.id === b.dataset.cedit), () => renderCustomers(main)));
    document.querySelectorAll('[data-kpay]').forEach((b) => b.onclick = () => {
      const c = db.customers.find((x) => x.id === b.dataset.kpay);
      const st = getCustomerStats(c.id);
      openModal({
        title: `Receive Khata Payment — ${c.name}`,
        bodyHtml: `<div class="grid g-2">
          <div><label>Amount (Due: ${rupee(st.due)})</label><input id="kpAmt" type="number" step="any" min="0.01" value="${st.due}" class="mono"/></div>
          <div><label>Mode</label><select id="kpMode">${PAY_MODES.filter((m) => m !== 'Due (Khata)').map((m) => `<option>${m}</option>`).join('')}</select></div>
          <div style="grid-column:1/-1;"><label>Note</label><input id="kpNote" placeholder="Optional note"/></div>
        </div>`,
        footHtml: `<button class="btn" id="kpCan">Cancel</button><button class="btn btn-emerald" id="kpSave">Save Payment</button>`,
        onMount: () => {
          document.getElementById('kpCan').onclick = closeModal;
          document.getElementById('kpSave').onclick = () => {
            const amt = num(document.getElementById('kpAmt').value);
            if (amt <= 0) return toast('Valid amount daalein', 'warn');
            db.khataPayments.unshift({ id: uid('KP'), customerId: c.id, amount: round2(amt), mode: document.getElementById('kpMode').value, note: document.getElementById('kpNote').value.trim(), createdAt: new Date().toISOString() });
            persist(true); closeModal(); renderCustomers(main); toast('Khata payment saved!');
          };
        },
      });
    });
    document.querySelectorAll('[data-cdel2]').forEach((b) => b.onclick = () => {
      const c = db.customers.find((x) => x.id === b.dataset.cdel2);
      if (!c) return;
      confirmModal('Delete Customer?', `"${c.name}" delete karein?`, () => {
        db.customers = db.customers.filter((x) => x.id !== c.id);
        if (cartCustomerId === c.id) cartCustomerId = 'CUST-WALKIN';
        persist(true); renderCustomers(main); toast('Customer deleted');
      });
    });
  }

  function openCustomerModal(existing, onDone) {
    const c = existing || { name: '', mobile: '', address: '', gstin: '' };
    openModal({
      title: existing ? `Edit Customer — ${existing.name}` : 'Add Customer',
      bodyHtml: `<div class="grid g-2">
        <div><label>Customer Name *</label><input id="cuName" value="${esc(c.name)}"/></div>
        <div><label>Mobile</label><input id="cuMob" value="${esc(c.mobile || '')}"/></div>
        <div style="grid-column:1/-1;"><label>Address</label><input id="cuAddr" value="${esc(c.address || '')}"/></div>
        <div style="grid-column:1/-1;"><label>GSTIN (optional)</label><input id="cuGst" value="${esc(c.gstin || '')}"/></div>
      </div>`,
      footHtml: `<button class="btn" id="cuCan">Cancel</button><button class="btn btn-primary" id="cuSave">Save Customer</button>`,
      onMount: () => {
        document.getElementById('cuName').focus();
        document.getElementById('cuCan').onclick = closeModal;
        document.getElementById('cuSave').onclick = () => {
          const name = document.getElementById('cuName').value.trim();
          if (!name) return toast('Name daalein', 'warn');
          let saved = existing;
          const data = { name, mobile: document.getElementById('cuMob').value.trim(), address: document.getElementById('cuAddr').value.trim(), gstin: document.getElementById('cuGst').value.trim() };
          if (existing) Object.assign(existing, data);
          else { saved = { id: uid('CUST'), createdAt: new Date().toISOString(), ...data }; db.customers.push(saved); }
          persist(true); closeModal(); toast('Customer saved!'); if (onDone) onDone(saved);
        };
      },
    });
  }

  // ---------- Tab 8: Expenses & Day Book ----------
  function renderExpenses(main) {
    const today = todayIso();
    const todayBills = db.invoices.filter((b) => (b.createdAt || '').slice(0, 10) === today);
    const cashIn = todayBills.reduce((s, b) => s + b.payments.filter((p) => p.mode === 'Cash').reduce((x, p) => x + num(p.amount), 0), 0);
    const upiIn = todayBills.reduce((s, b) => s + b.payments.filter((p) => p.mode === 'UPI').reduce((x, p) => x + num(p.amount), 0), 0);
    const todayExp = db.expenses.filter((e) => e.date === today).reduce((s, e) => s + num(e.amount), 0);
    main.innerHTML = `<div class="grid g-4 mb-3">
      <div class="kpi-card" style="border-left-color:#059669;"><div class="kpi-label">Today Cash In</div><div class="kpi-val">${rupee0(cashIn)}</div></div>
      <div class="kpi-card" style="border-left-color:#0E7490;"><div class="kpi-label">Today UPI In</div><div class="kpi-val">${rupee0(upiIn)}</div></div>
      <div class="kpi-card" style="border-left-color:#DC2626;"><div class="kpi-label">Today Expenses</div><div class="kpi-val">${rupee0(todayExp)}</div></div>
      <div class="kpi-card" style="border-left-color:#7C3AED;"><div class="kpi-label">Net Cash in Drawer</div><div class="kpi-val">${rupee0(cashIn - todayExp)}</div></div>
    </div>
    <div class="card">
      <div class="flex items-center justify-between mb-3">
        <strong>Expense Register (${db.expenses.length})</strong>
        <button class="btn btn-primary btn-sm" id="btnAddExp">+ Add Expense</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Mode</th><th class="text-right">Amount</th><th></th></tr></thead>
        <tbody>${db.expenses.length === 0 ? `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--ink-subtle);">Koi expense record nahi hai.</td></tr>` :
          db.expenses.map((e) => `<tr>
            <td class="mono text-xs">${esc(e.date)}</td>
            <td><span class="badge b-slate">${esc(e.category)}</span></td>
            <td>${esc(e.note || '-')}</td>
            <td>${esc(e.mode || 'Cash')}</td>
            <td class="text-right mono fw-700" style="color:#DC2626;">${rupee(e.amount)}</td>
            <td><button class="btn btn-sm btn-danger" data-edel="${esc(e.id)}">Del</button></td>
          </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
    document.getElementById('btnAddExp').onclick = () => {
      openModal({
        title: 'Add Shop Expense',
        bodyHtml: `<div class="grid g-2">
          <div><label>Date</label><input id="exDate" type="date" value="${today}"/></div>
          <div><label>Category</label><select id="exCat">${EXP_CATS.map((c) => `<option>${c}</option>`).join('')}</select></div>
          <div><label>Amount (₹) *</label><input id="exAmt" type="number" step="any" min="0" class="mono"/></div>
          <div><label>Mode</label><select id="exMode"><option>Cash</option><option>UPI</option><option>Bank Transfer</option></select></div>
          <div style="grid-column:1/-1;"><label>Note</label><input id="exNote" placeholder="e.g. Ink refill / shop electricity"/></div>
        </div>`,
        footHtml: `<button class="btn" id="exCan">Cancel</button><button class="btn btn-primary" id="exSave">Save Expense</button>`,
        onMount: () => {
          document.getElementById('exCan').onclick = closeModal;
          document.getElementById('exSave').onclick = () => {
            const amount = num(document.getElementById('exAmt').value);
            if (amount <= 0) return toast('Amount daalein', 'warn');
            db.expenses.unshift({ id: uid('EXP'), date: document.getElementById('exDate').value || today, category: document.getElementById('exCat').value, amount: round2(amount), mode: document.getElementById('exMode').value, note: document.getElementById('exNote').value.trim() });
            persist(true); closeModal(); renderExpenses(main); toast('Expense added!');
          };
        },
      });
    };
    document.querySelectorAll('[data-edel]').forEach((b) => b.onclick = () => {
      confirmModal('Delete Expense?', 'Ye expense entry delete karein?', () => {
        db.expenses = db.expenses.filter((x) => x.id !== b.dataset.edel);
        persist(true); renderExpenses(main); toast('Deleted');
      });
    });
  }

  // ---------- Tab 9: Settings & Backup ----------
  function renderSettings(main) {
    const s = db.settings;
    main.innerHTML = `<div class="grid g-2">
      <div class="card">
        <div class="card-title">Shop &amp; Invoice Settings</div>
        <div class="grid g-2">
          <div><label>Shop Name</label><input id="stName" value="${esc(s.shopName || '')}"/></div>
          <div><label>Tagline</label><input id="stTag" value="${esc(s.tagline || '')}"/></div>
          <div><label>Mobile</label><input id="stMob" value="${esc(s.mobile || '')}"/></div>
          <div><label>Email</label><input id="stEmail" value="${esc(s.email || '')}"/></div>
          <div style="grid-column:1/-1;"><label>Address</label><input id="stAddr" value="${esc(s.address || '')}"/></div>
          <div><label>GSTIN (optional)</label><input id="stGstin" value="${esc(s.gstin || '')}"/></div>
          <div><label>Default GST %</label><input id="stGstRate" type="number" min="0" value="${s.gstRate ?? 18}" class="mono"/></div>
          <div><label>Invoice Prefix</label><input id="stPref" value="${esc(s.invoicePrefix || 'PH-')}"/></div>
          <div><label>Next Bill Number</label><input id="stSeq" type="number" min="1" value="${s.nextInvoiceSeq || 1}" class="mono"/></div>
          <div><label>UPI ID (for Offline QR)</label><input id="stUpi" value="${esc(s.upiId || '')}" placeholder="yourname@okaxis"/></div>
          <div><label>UPI Name</label><input id="stUpiName" value="${esc(s.upiName || '')}"/></div>
          <div><label>Bank Name</label><input id="stBank" value="${esc(s.bankName || '')}"/></div>
          <div><label>Bank A/C No.</label><input id="stAcc" value="${esc(s.bankAccount || '')}"/></div>
          <div><label>IFSC Code</label><input id="stIfsc" value="${esc(s.bankIfsc || '')}"/></div>
          <div><label>Low Stock Alert (&lt; Qty)</label><input id="stLow" type="number" min="1" value="${s.lowStockThreshold ?? 5}" class="mono"/></div>
          <div><label>Default Paper Size</label><select id="stPaper">${[['a4', 'A4'], ['a5', 'A5'], ['thermal_80', '80mm Thermal'], ['thermal_58', '58mm Thermal']].map(([k, l]) => `<option value="${k}" ${s.paperSize === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div style="grid-column:1/-1;"><label>Invoice Terms &amp; Conditions</label><textarea id="stTerms" rows="2">${esc(s.terms || '')}</textarea></div>
        </div>
        <div class="mt-3"><button class="btn btn-primary" id="btnSaveSet">Save Shop Settings</button></div>
      </div>

      <div class="card" style="display:flex;flex-direction:column;gap:12px;">
        <div class="card-title">Local Disk Data &amp; Backups</div>
        <div class="grid g-2">
          <div class="kpi-card"><div class="kpi-label">Saved Bills</div><div class="kpi-val">${db.invoices.length}</div></div>
          <div class="kpi-card" style="border-left-color:#059669;"><div class="kpi-label">Auto-Backups</div><div class="kpi-val">${appInfo.backupCount || 0}</div></div>
        </div>
        <div class="alert-amber" style="font-size:11.5px;">
          <strong>100% Local Offline Storage:</strong> Saara data sirf isi computer par saved hai (login ya internet ki zaroorat nahi). Hafte me 1 baar <strong>Export Backup</strong> se pendrive me copy rakh lein.
          <div class="mono text-xs mt-1" style="word-break:break-all;opacity:.9;">${esc(appInfo.dataDir || '')}</div>
        </div>
        <div class="flex gap-2 wrap">
          <button class="btn btn-emerald" id="btnBkExport">⬇ Export Backup JSON</button>
          <button class="btn" id="btnBkImport">⬆ Restore Backup JSON</button>
          <button class="btn" id="btnOpenDir">📁 Open Data Folder</button>
        </div>
        <hr style="border:0;border-top:1px solid var(--surface-border);" />
        <div>
          <div class="fw-800 text-sm mb-1" style="color:#DC2626;">Danger Zone</div>
          <div class="text-xs text-muted mb-2">Saare bills, customers, products, orders aur expenses zero karke fresh start karein (44 printing services safe rahengi).</div>
          <button class="btn btn-danger btn-sm" id="btnResetAll">Reset All Data to Zero</button>
        </div>
        <div class="text-xs text-muted" style="margin-top:auto;">PRINT HUB Offline v${esc(appInfo.version)} · Completely separate standalone app · Powered by OrinaTech</div>
      </div>
    </div>`;

    document.getElementById('btnSaveSet').onclick = () => {
      Object.assign(db.settings, {
        shopName: document.getElementById('stName').value.trim() || 'PRINT HUB',
        tagline: document.getElementById('stTag').value.trim(),
        mobile: document.getElementById('stMob').value.trim(),
        email: document.getElementById('stEmail').value.trim(),
        address: document.getElementById('stAddr').value.trim(),
        gstin: document.getElementById('stGstin').value.trim(),
        gstRate: num(document.getElementById('stGstRate').value) || 18,
        invoicePrefix: document.getElementById('stPref').value.trim() || 'PH-',
        nextInvoiceSeq: Math.max(1, num(document.getElementById('stSeq').value) || 1),
        upiId: document.getElementById('stUpi').value.trim(),
        upiName: document.getElementById('stUpiName').value.trim(),
        bankName: document.getElementById('stBank').value.trim(),
        bankAccount: document.getElementById('stAcc').value.trim(),
        bankIfsc: document.getElementById('stIfsc').value.trim(),
        lowStockThreshold: Math.max(1, num(document.getElementById('stLow').value) || 5),
        paperSize: document.getElementById('stPaper').value,
        terms: document.getElementById('stTerms').value.trim(),
      });
      persist(true); applyAppearance(); toast('Settings saved!');
    };
    document.getElementById('btnBkExport').onclick = doExportBackup;
    document.getElementById('btnBkImport').onclick = async () => {
      const res = await api.importJson();
      if (res?.ok && res.db) {
        db = res.db;
        applyAppearance();
        renderNav();
        renderSettings(main);
        toast('Backup restored successfully!');
      } else if (!res?.canceled) toast(`Restore error: ${res?.error || 'invalid file'}`, 'err');
    };
    document.getElementById('btnOpenDir').onclick = () => api.openDataFolder();
    document.getElementById('btnResetAll').onclick = () => {
      confirmModal('Reset ALL Offline Data?', 'Pehle Export Backup zaroor kar lein. Confirm karne par saare bills, orders, products, customers aur expenses delete ho jayenge.', async () => {
        const res = await api.resetDb();
        if (res?.ok) {
          db = res.db;
          cart = [];
          resetCartExtras();
          applyAppearance();
          renderNav();
          renderSettings(main);
          toast('All data reset to zero!');
        }
      }, 'Yes, Reset Everything');
    };
  }

  async function doExportBackup() {
    const res = await api.exportJson({ json: JSON.stringify(db, null, 2) });
    if (res?.ok) toast(`Backup saved: ${res.filePath}`);
    else if (!res?.canceled) toast(`Backup failed: ${res?.error || 'unknown'}`, 'err');
  }

  async function exportCsvFile(filename, headers, rows) {
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\n');
    const res = await api.exportCsv({ csv, filename });
    if (res?.ok) toast(`CSV exported: ${res.filePath}`);
    else if (!res?.canceled) toast('Export failed', 'err');
  }

  // ---------- Global Wiring & Boot ----------
  function tickClock() {
    document.getElementById('clockChip').textContent = new Date().toLocaleString('en-IN', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true,
    });
  }

  async function boot() {
    appInfo = (await api.getInfo()) || appInfo;
    const loaded = await api.loadDb();
    db = loaded.db;
    if (loaded.restoredFromBackup) toast(`Auto-recovered from ${loaded.restoredFromBackup}`, 'warn');
    applyAppearance();
    renderNav();
    switchTab('pos');
    tickClock();
    setInterval(tickClock, 30000);

    document.getElementById('btnQuickFlex').onclick = () => openFlexQuickModal();
    document.getElementById('btnBackupNow').onclick = doExportBackup;

    const pop = document.getElementById('themePopover');
    document.getElementById('btnThemePop').onclick = (e) => { e.stopPropagation(); pop.classList.toggle('hidden'); };
    document.addEventListener('click', (e) => { if (!pop.contains(e.target) && e.target.id !== 'btnThemePop') pop.classList.add('hidden'); });
    document.querySelectorAll('[data-theme-set]').forEach((b) => b.onclick = () => { db.settings.theme = b.dataset.themeSet; applyAppearance(); persist(); });
    document.querySelectorAll('[data-accent-set]').forEach((b) => b.onclick = () => { db.settings.accent = b.dataset.accentSet; applyAppearance(); persist(); });
    document.querySelectorAll('[data-sidebar-set]').forEach((b) => b.onclick = () => { db.settings.sidebarStyle = b.dataset.sidebarSet; applyAppearance(); persist(); });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeModal(); pop.classList.add('hidden'); }
      if (e.key === 'F2' && activeTab === 'pos') { e.preventDefault(); document.getElementById('posSearchInp')?.focus(); }
      if (e.key === 'F4') { e.preventDefault(); openFlexQuickModal(); }
      if (e.key === 'F9' && activeTab === 'pos' && cart.length > 0) { e.preventDefault(); startCheckout(); }
    });
  }

  boot().catch((e) => {
    document.getElementById('mainView').innerHTML = `<div class="card alert-red">Startup error: ${esc(e.message)}</div>`;
  });
})();
