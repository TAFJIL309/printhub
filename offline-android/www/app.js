'use strict';

(function () {
  const LS_KEY = 'ph_android_offline_db_v1';
  const cap = window.Capacitor || null;
  const plugins = cap?.Plugins || {};
  const isNative = Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());

  let db = null;
  let activeTab = 'pos';
  let saveTimer = null;

  // POS state
  let posType = 'all';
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
  let pay1Edited = false;
  let pay2Mode = 'UPI';
  let payRef = '';

  let invSearch = '';
  let invFilter = 'all';
  let ordSearch = '';
  let prodSearch = '';
  let srvSearch = '';
  let custSearch = '';
  let flexDrafts = [];

  const ORDER_STATUSES = ['New Order', 'Designing', 'Printing', 'Ready', 'Delivered', 'Cancelled'];
  const PAY_MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Due (Khata)'];
  const EXP_CATS = ['Shop Rent', 'Electricity', 'Paper & Ink', 'Salary', 'Machine Repair', 'Transport', 'Tea & Food', 'Packaging', 'Internet', 'Misc'];

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r2 = (v) => Math.round(num(v) * 100) / 100;
  const rupee = (v) => '₹' + r2(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rupee0 = (v) => '₹' + Math.round(num(v)).toLocaleString('en-IN');
  const uid = (p) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const fmtDate = (iso) => {
    if (!iso) return '-';
    try { return new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }); }
    catch { return String(iso); }
  };

  function toast(msg, tone = 'ok') {
    const wrap = document.getElementById('toastWrap');
    const el = document.createElement('div');
    el.className = `toast ${tone === 'err' ? 'err' : tone === 'warn' ? 'warn' : ''}`;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function lowTh() { return Math.max(1, num(db?.settings?.lowStockThreshold) || 5); }
  function lowStockProducts() {
    const th = lowTh();
    return (db?.products || []).filter((p) => p.active !== false && (num(p.stock) < th || (num(p.minStock) > 0 && num(p.stock) <= num(p.minStock))));
  }
  function getCust(id) {
    return (db?.customers || []).find((c) => c.id === id) || { id: 'CUST-WALKIN', name: 'Walk-in Customer', mobile: '', address: '' };
  }
  function getCustStats(custId) {
    const bills = (db?.invoices || []).filter((b) => b.customerId === custId);
    const billed = bills.reduce((s, b) => s + num(b.grandTotal), 0);
    const paid = bills.reduce((s, b) => s + num(b.paidTotal), 0);
    const khata = (db?.khataPayments || []).filter((k) => k.customerId === custId).reduce((s, k) => s + num(k.amount), 0);
    return { count: bills.length, billed: r2(billed), paid: r2(paid + khata), due: r2(Math.max(0, billed - paid - khata)) };
  }
  function cartTotals() {
    const subtotal = r2(cart.reduce((s, it) => s + num(it.total), 0));
    const extras = r2(num(cartDesign) + num(cartDelivery) + num(cartInstall));
    const disc = Math.max(0, Math.min(subtotal + extras, num(cartDiscount)));
    const taxable = Math.max(0, r2(subtotal + extras - disc));
    const gstRate = cartGst ? Math.max(0, num(db?.settings?.gstRate) || 18) : 0;
    const tax = r2((taxable * gstRate) / 100);
    const raw = taxable + tax;
    const grand = cartRoundOff ? Math.round(raw) : r2(raw);
    return { subtotal, extras, disc, taxable, gstRate, tax, roundDiff: r2(grand - raw), grand };
  }

  function amountToWords(amount) {
    const n = Math.round(Math.max(0, num(amount)));
    if (n === 0) return 'Zero Rupees Only';
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const two = (x) => (x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? ' ' + ones[x % 10] : ''}`);
    const three = (x) => `${Math.floor(x / 100) ? ones[Math.floor(x / 100)] + ' Hundred' : ''}${Math.floor(x / 100) && x % 100 ? ' ' : ''}${x % 100 ? two(x % 100) : ''}`;
    const p = []; let r = n;
    const cr = Math.floor(r / 10000000); r %= 10000000;
    const lk = Math.floor(r / 100000); r %= 100000;
    const th = Math.floor(r / 1000); r %= 1000;
    if (cr) p.push(`${two(cr)} Crore`); if (lk) p.push(`${two(lk)} Lakh`); if (th) p.push(`${two(th)} Thousand`); if (r) p.push(three(r));
    return `Rupees ${p.join(' ')} Only`;
  }

  // Persistence: instant localStorage + mirrored native Android Data folder backup
  function loadDb() {
    try {
      const raw = window.localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.settings && Array.isArray(parsed.services)) return parsed;
      }
    } catch {}
    return window.PH_DEFAULTS.createDefaultDb();
  }

  async function tryRestoreFromNativeFile() {
    if (!isNative || !plugins.Filesystem) return false;
    try {
      const res = await plugins.Filesystem.readFile({ path: 'printhub-offline-db.json', directory: 'DATA', encoding: 'utf8' });
      if (res?.data) {
        const parsed = JSON.parse(res.data);
        if (parsed && parsed.settings && Array.isArray(parsed.services)) {
          db = parsed;
          window.localStorage.setItem(LS_KEY, JSON.stringify(db));
          return true;
        }
      }
    } catch {}
    return false;
  }

  function persist(immediate = false) {
    if (!db) return;
    db.meta = db.meta || {};
    db.meta.lastSavedAt = new Date().toISOString();
    const json = JSON.stringify(db);
    try { window.localStorage.setItem(LS_KEY, json); } catch { toast('Storage full! Export backup now.', 'err'); }

    if (isNative && plugins.Filesystem) {
      if (saveTimer) clearTimeout(saveTimer);
      const syncFs = async () => {
        try {
          await plugins.Filesystem.writeFile({ path: 'printhub-offline-db.json', data: json, directory: 'DATA', encoding: 'utf8' });
          const dailyPath = `backups/backup-${todayIso()}.json`;
          await plugins.Filesystem.writeFile({ path: dailyPath, data: json, directory: 'DATA', encoding: 'utf8', recursive: true });
        } catch {}
      };
      if (immediate) syncFs();
      else saveTimer = setTimeout(syncFs, 300);
    }
  }

  function applyTheme() {
    const s = db?.settings || {};
    const dark = s.theme === 'dark';
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.setAttribute('data-accent', s.accent || 'ivory');
    const bg = dark ? '#091022' : '#F7F4EE';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bg);
    if (isNative && plugins.StatusBar) {
      plugins.StatusBar.setBackgroundColor({ color: bg }).catch(() => {});
      plugins.StatusBar.setStyle({ style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
    }
  }

  async function makeQrDataUrl(text) {
    if (!window.QRCode || typeof window.QRCode.toDataURL !== 'function') return '';
    try {
      return await window.QRCode.toDataURL(String(text), { width: 240, margin: 1, errorCorrectionLevel: 'M' });
    } catch { return ''; }
  }

  function updateBadges() {
    const cEl = document.getElementById('bdgCart');
    const oEl = document.getElementById('bdgOrd');
    const lEl = document.getElementById('bdgLow');
    const cartCount = cart.length;
    const ordCount = (db?.orders || []).filter((o) => o.status !== 'Delivered' && o.status !== 'Cancelled').length;
    const lowCount = lowStockProducts().length;
    if (cEl) { cEl.textContent = String(cartCount); cEl.classList.toggle('hidden', cartCount === 0); }
    if (oEl) { oEl.textContent = String(ordCount); oEl.classList.toggle('hidden', ordCount === 0); }
    if (lEl) { lEl.textContent = String(lowCount); lEl.classList.toggle('hidden', lowCount === 0); }

    const bar = document.getElementById('cartBar');
    if (bar) {
      const show = activeTab === 'pos' && cart.length > 0;
      bar.classList.toggle('hidden', !show);
      if (show) {
        const t = cartTotals();
        document.getElementById('cartBarCnt').textContent = `${cart.length} item${cart.length > 1 ? 's' : ''} in bill`;
        document.getElementById('cartBarTot').textContent = rupee(t.grand);
      }
    }
  }

  function openSheet({ title, bodyHtml, footHtml = '', full = false, onMount }) {
    const root = document.getElementById('sheetRoot');
    root.innerHTML = `<div class="backdrop" id="shBack">
      <div class="sheet ${full ? 'full' : ''}">
        <div class="sheet-handle"></div>
        <div class="sheet-head"><h3>${esc(title)}</h3><button class="btn btn-sm" id="shClose">✕</button></div>
        <div class="sheet-body">${bodyHtml}</div>
        ${footHtml ? `<div class="sheet-foot">${footHtml}</div>` : ''}
      </div>
    </div>`;
    document.getElementById('shClose').onclick = closeSheet;
    document.getElementById('shBack').onclick = (e) => { if (e.target.id === 'shBack') closeSheet(); };
    if (onMount) onMount(root);
  }

  function closeSheet() {
    document.getElementById('sheetRoot').innerHTML = '';
  }

  function confirmSheet(title, msg, onYes, yesLbl = 'Delete') {
    openSheet({
      title,
      bodyHtml: `<p style="line-height:1.5;color:var(--ink-muted);">${esc(msg)}</p>`,
      footHtml: `<button class="btn" style="flex:1" id="cfNo">Cancel</button><button class="btn btn-danger" style="flex:1" id="cfYes">${esc(yesLbl)}</button>`,
      onMount: () => {
        document.getElementById('cfNo').onclick = closeSheet;
        document.getElementById('cfYes').onclick = () => { closeSheet(); onYes(); };
      },
    });
  }

  const TITLES = {
    pos: 'POS Billing', invoices: 'Bills / Invoices', orders: 'Print Orders', flex: 'Flex Sq.ft Calc',
    products: 'Products & Stock', services: 'Services & Rates', customers: 'Customers & Khata',
    expenses: 'Expenses & Day Book', settings: 'Settings & Backup',
  };

  function switchTab(tab) {
    if (tab === 'more') { openMoreSheet(); return; }
    activeTab = tab;
    document.getElementById('pageTitle').textContent = TITLES[tab] || 'PRINT HUB';
    document.querySelectorAll('.bnav-btn').forEach((b) => {
      const bt = b.dataset.tab;
      const isMoreSub = ['flex', 'services', 'customers', 'expenses', 'settings'].includes(tab);
      b.classList.toggle('active', bt === tab || (bt === 'more' && isMoreSub));
    });
    const scr = document.getElementById('mainScreen');
    scr.classList.toggle('no-cart-pad', tab !== 'pos');
    scr.scrollTop = 0;
    renderTab();
    updateBadges();
  }

  function renderTab() {
    const scr = document.getElementById('mainScreen');
    if (activeTab === 'pos') renderPos(scr);
    else if (activeTab === 'invoices') renderInvoices(scr);
    else if (activeTab === 'orders') renderOrders(scr);
    else if (activeTab === 'flex') renderFlex(scr);
    else if (activeTab === 'products') renderProducts(scr);
    else if (activeTab === 'services') renderServices(scr);
    else if (activeTab === 'customers') renderCustomers(scr);
    else if (activeTab === 'expenses') renderExpenses(scr);
    else if (activeTab === 'settings') renderSettings(scr);
  }

  function openMoreSheet() {
    openSheet({
      title: 'All Modules & Tools',
      bodyHtml: `<div class="menu-grid">
        <button class="menu-tile" data-go="flex"><span class="menu-tile-ico">📐</span><span class="menu-tile-lbl">Flex Sq.ft Calc</span><span class="menu-tile-sub">Batch size calculator</span></button>
        <button class="menu-tile" data-go="services"><span class="menu-tile-ico">⚙</span><span class="menu-tile-lbl">Services &amp; Rates</span><span class="menu-tile-sub">${db.services.length} print rates</span></button>
        <button class="menu-tile" data-go="customers"><span class="menu-tile-ico">👥</span><span class="menu-tile-lbl">Customers &amp; Khata</span><span class="menu-tile-sub">${db.customers.length} parties</span></button>
        <button class="menu-tile" data-go="expenses"><span class="menu-tile-ico">💸</span><span class="menu-tile-lbl">Expenses &amp; Day Book</span><span class="menu-tile-sub">Cash drawer summary</span></button>
        <button class="menu-tile" data-go="settings"><span class="menu-tile-ico">🛠</span><span class="menu-tile-lbl">Settings &amp; Backup</span><span class="menu-tile-sub">UPI QR, shop &amp; JSON</span></button>
        <button class="menu-tile" id="mtTheme"><span class="menu-tile-ico">🎨</span><span class="menu-tile-lbl">Theme &amp; Colors</span><span class="menu-tile-sub">Ivory / Dark + 5 skins</span></button>
      </div>`,
      onMount: () => {
        document.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { closeSheet(); switchTab(b.dataset.go); });
        document.getElementById('mtTheme').onclick = () => { closeSheet(); openThemeSheet(); };
      },
    });
  }

  function openThemeSheet() {
    const s = db.settings;
    const accents = [['ivory', '#0E7490', 'Ivory Teal'], ['cmyk', '#2563EB', 'Royal CMYK'], ['emerald', '#059669', 'Emerald'], ['violet', '#7C3AED', 'Violet'], ['rose', '#DB2777', 'Magenta']];
    openSheet({
      title: 'UI Studio Theme',
      bodyHtml: `<label>Mode</label>
        <div class="g-2 mb-3">
          <button class="btn ${s.theme !== 'dark' ? 'btn-primary' : ''}" id="thLight">☀ Ivory Light</button>
          <button class="btn ${s.theme === 'dark' ? 'btn-primary' : ''}" id="thDark">🌙 Midnight Dark</button>
        </div>
        <label>Accent Color</label>
        <div class="swatch-row mb-3">
          ${accents.map(([id, hex, lbl]) => `<button class="swatch ${s.accent === id ? 'active' : ''}" data-acc="${id}" style="background:${hex};" title="${lbl}">${s.accent === id ? '✓' : ''}</button>`).join('')}
        </div>
        <div class="text-xs text-muted">Changes save automatically on this phone.</div>`,
      onMount: () => {
        document.getElementById('thLight').onclick = () => { s.theme = 'light'; applyTheme(); persist(); openThemeSheet(); };
        document.getElementById('thDark').onclick = () => { s.theme = 'dark'; applyTheme(); persist(); openThemeSheet(); };
        document.querySelectorAll('[data-acc]').forEach((b) => b.onclick = () => { s.accent = b.dataset.acc; applyTheme(); persist(); openThemeSheet(); });
      },
    });
  }

  // ---------- POS Billing ----------
  function renderPos(scr) {
    const th = lowTh();
    const prods = (db.products || []).filter((p) => p.active !== false).map((p) => ({
      kind: 'product', id: p.id, name: p.name, category: p.category || 'Retail', unit: p.unit || 'pc', price: num(p.sellingPrice), stock: num(p.stock), minStock: num(p.minStock), sku: p.sku || '',
    }));
    const srvs = (db.services || []).map((s) => ({
      kind: 'service', id: s.id, name: s.name, category: s.category || 'Printing', unit: s.unit || 'pc', price: num(s.price), isArea: Boolean(s.isArea),
    }));
    let pool = posType === 'product' ? prods : posType === 'service' ? srvs : [...prods, ...srvs];
    const cats = ['All', ...Array.from(new Set(pool.map((x) => x.category)))];
    if (!cats.includes(posCategory)) posCategory = 'All';
    if (posCategory !== 'All') pool = pool.filter((x) => x.category === posCategory);
    if (posSearch.trim()) {
      const q = posSearch.trim().toLowerCase();
      pool = pool.filter((x) => x.name.toLowerCase().includes(q) || x.category.toLowerCase().includes(q) || (x.sku || '').toLowerCase().includes(q));
    }

    scr.innerHTML = `<div class="card mb-2" style="padding:10px;">
        <input id="pSearch" type="search" placeholder="Search service, product, SKU..." value="${esc(posSearch)}"/>
        <div class="chip-row mt-2">
          <button class="chip ${posType === 'all' ? 'active' : ''}" data-pt="all">All (${prods.length + srvs.length})</button>
          <button class="chip ${posType === 'product' ? 'active' : ''}" data-pt="product">Retail (${prods.length})</button>
          <button class="chip ${posType === 'service' ? 'active' : ''}" data-pt="service">Services (${srvs.length})</button>
          <button class="chip" id="pCustom">+ Custom</button>
        </div>
      </div>
      <div class="chip-row mb-2">${cats.map((c) => `<button class="chip ${posCategory === c ? 'active' : ''}" data-pc="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div class="pos-grid">
        ${pool.length === 0 ? `<div class="card" style="grid-column:1/-1;text-align:center;color:var(--ink-subtle);padding:24px;">No items found. Tap "+ Custom" or add in Items tab.</div>` :
          pool.map((it) => {
            const isLow = it.kind === 'product' && (it.stock < th || (it.minStock > 0 && it.stock <= it.minStock));
            return `<button class="tile ${isLow ? 'low' : ''}" data-add="${esc(it.kind)}:${esc(it.id)}">
              <div class="flex items-center justify-between gap-1">
                <span class="tile-cat">${esc(it.category)}</span>
                ${it.kind === 'product' ? `<span class="badge ${isLow ? 'b-red' : 'b-green'}" style="padding:1px 6px;font-size:9px;">${it.stock}</span>` : it.isArea ? `<span class="badge b-cyan" style="padding:1px 6px;font-size:9px;">Sq.ft</span>` : ''}
              </div>
              <div class="tile-name">${esc(it.name)}</div>
              <div class="tile-price">${rupee0(it.price)}<span class="text-xs text-muted">/${esc(it.unit)}</span></div>
            </button>`;
          }).join('')}
      </div>`;

    document.getElementById('pSearch').oninput = (e) => { posSearch = e.target.value; renderPos(scr); const el = document.getElementById('pSearch'); el.focus(); el.setSelectionRange(posSearch.length, posSearch.length); };
    document.querySelectorAll('[data-pt]').forEach((b) => b.onclick = () => { posType = b.dataset.pt; posCategory = 'All'; renderPos(scr); });
    document.querySelectorAll('[data-pc]').forEach((b) => b.onclick = () => { posCategory = b.dataset.pc; renderPos(scr); });
    document.getElementById('pCustom').onclick = openCustomItemSheet;
    document.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => {
      const [kind, id] = b.dataset.add.split(':');
      addItemToCart(kind, id);
    });
    updateBadges();
  }

  function addItemToCart(kind, id) {
    if (kind === 'product') {
      const p = db.products.find((x) => x.id === id);
      if (!p) return;
      if (num(p.stock) < lowTh()) toast(`Low Stock: "${p.name}" me sirf ${p.stock} bacha!`, 'warn');
      const ex = cart.find((c) => c.kind === 'product' && c.refId === p.id);
      if (ex) { ex.qty += 1; ex.qtyLabel = `${ex.qty} ${ex.unit}`; ex.total = r2(ex.qty * ex.rate); }
      else cart.push({ kind: 'product', refId: p.id, name: p.name, unit: p.unit || 'pc', qty: 1, qtyLabel: `1 ${p.unit || 'pc'}`, rate: num(p.sellingPrice), total: num(p.sellingPrice) });
      pay1Edited = false; updateBadges(); toast(`+1 ${p.name}`); return;
    }
    const s = db.services.find((x) => x.id === id);
    if (!s) return;
    if (s.isArea) { openFlexSheet(s); return; }
    const ex = cart.find((c) => c.kind === 'service' && c.refId === s.id);
    if (ex) { ex.qty += 1; ex.qtyLabel = `${ex.qty} ${ex.unit}`; ex.total = r2(ex.qty * ex.rate); }
    else cart.push({ kind: 'service', refId: s.id, name: s.name, unit: s.unit || 'pc', qty: 1, qtyLabel: `1 ${s.unit || 'pc'}`, rate: num(s.price), total: num(s.price) });
    pay1Edited = false; updateBadges(); toast(`+1 ${s.name}`);
  }

  function openCartSheet() {
    if (cart.length === 0) return toast('Pehle item add karein', 'warn');
    const totals = cartTotals();
    if (!pay1Edited) pay1Amt = totals.grand;
    const p1 = Math.max(0, Math.min(totals.grand, num(pay1Amt)));
    const rem = r2(Math.max(0, totals.grand - p1));
    const showSplit = totals.grand > 0 && rem > 0.009;
    const opts2 = PAY_MODES.filter((m) => m !== pay1Mode);
    if (!opts2.includes(pay2Mode)) pay2Mode = opts2[0];

    openSheet({
      title: `Bill Cart (${cart.length}) · ${db.settings.invoicePrefix}${String(db.settings.nextInvoiceSeq).padStart(4, '0')}`,
      full: true,
      bodyHtml: `<div class="flex gap-2 mb-2">
          <select id="csCust" style="flex:1">${db.customers.map((c) => `<option value="${esc(c.id)}" ${c.id === cartCustomerId ? 'selected' : ''}>${esc(c.name)}${c.mobile ? ' · ' + esc(c.mobile) : ''}</option>`).join('')}</select>
          <button class="btn btn-sm" id="csNewCust">+ New</button>
        </div>
        ${cart.map((c, i) => `<div class="cart-row">
          <div style="min-width:0;flex:1;">
            <div class="fw-700" style="font-size:13px;">${esc(c.name)}</div>
            <div class="text-xs text-muted mono">${esc(c.qtyLabel)} × ${rupee(c.rate)}</div>
          </div>
          <div class="flex items-center gap-1">
            ${c.kind !== 'flex' ? `<button class="qty-btn" data-qd="${i}">−</button><span class="mono fw-700" style="min-width:22px;text-align:center;">${c.qty}</span><button class="qty-btn" data-qi="${i}">+</button>` : ''}
            <strong class="mono" style="min-width:58px;text-align:right;">${rupee0(c.total)}</strong>
            <button class="qty-btn" style="color:#DC2626;" data-cx="${i}">×</button>
          </div>
        </div>`).join('')}

        <div class="flex items-center justify-between gap-2 mt-2 mb-2">
          <button class="btn btn-sm" id="csTogExt">${cartExtrasOpen ? 'Hide' : '+'} Disc / Charges</button>
          <div class="flex gap-2 text-xs">
            <label style="display:flex;align-items:center;gap:4px;margin:0;"><input type="checkbox" id="csGst" ${cartGst ? 'checked' : ''} style="width:18px;min-height:18px;"/> GST</label>
            <label style="display:flex;align-items:center;gap:4px;margin:0;"><input type="checkbox" id="csOrd" ${cartCreateOrder ? 'checked' : ''} style="width:18px;min-height:18px;"/> Order</label>
            <label style="display:flex;align-items:center;gap:4px;margin:0;"><input type="checkbox" id="csRnd" ${cartRoundOff ? 'checked' : ''} style="width:18px;min-height:18px;"/> Round</label>
          </div>
        </div>

        ${cartExtrasOpen ? `<div class="g-4 mb-2">
          <div><label>Discount ₹</label><input id="csDisc" type="text" inputmode="decimal" value="${cartDiscount || ''}" placeholder="0" class="mono"/></div>
          <div><label>Design ₹</label><input id="csDes" type="text" inputmode="decimal" value="${cartDesign || ''}" placeholder="0" class="mono"/></div>
          <div><label>Delivery ₹</label><input id="csDel" type="text" inputmode="decimal" value="${cartDelivery || ''}" placeholder="0" class="mono"/></div>
          <div><label>Install ₹</label><input id="csIns" type="text" inputmode="decimal" value="${cartInstall || ''}" placeholder="0" class="mono"/></div>
        </div>` : ''}

        <div class="card" style="background:var(--surface-low);padding:10px;">
          <div class="g-2">
            <div><label>Payment 1</label><select id="csP1M">${PAY_MODES.map((m) => `<option ${m === pay1Mode ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
            <div><label>Paid ₹</label><input id="csP1A" type="text" inputmode="decimal" value="${pay1Edited && pay1Amt === 0 ? '' : esc(p1)}" placeholder="0" class="mono fw-800"/></div>
          </div>
          ${showSplit ? `<div class="g-2 mt-2" style="background:var(--accent-soft);padding:8px;border-radius:10px;border:1px solid var(--accent-border);">
            <div><label>Split Mode 2</label><select id="csP2M">${opts2.map((m) => `<option ${m === pay2Mode ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
            <div><label>Auto Balance ₹</label><input disabled value="${rem}" class="mono fw-800"/></div>
          </div>` : ''}
          ${pay1Mode !== 'Cash' || showSplit ? `<input id="csRef" class="mt-2" placeholder="Txn Ref / Note (optional)" value="${esc(payRef)}"/>` : ''}
        </div>`,
      footHtml: `<div style="width:100%;">
        <div class="flex items-center justify-between mb-2">
          <span class="text-xs text-muted">Sub ${rupee0(totals.subtotal)}${totals.disc ? ' · Disc -' + rupee0(totals.disc) : ''}${totals.extras ? ' · Extra +' + rupee0(totals.extras) : ''}${totals.tax ? ' · GST +' + rupee0(totals.tax) : ''}</span>
          <strong class="mono" style="font-size:20px;color:var(--accent);">${rupee(totals.grand)}</strong>
        </div>
        <div class="flex gap-2">
          <button class="btn btn-danger" id="csClear">Clear</button>
          <button class="btn btn-emerald" style="flex:1" id="csPay">✓ Save &amp; Print Bill</button>
        </div>
      </div>`,
      onMount: () => {
        const refocus = (id) => { openCartSheet(); const e = document.getElementById(id); if (e) { e.focus(); const l = e.value.length; e.setSelectionRange(l, l); } };
        const bindDec = (id, fn) => { const e = document.getElementById(id); if (e) e.oninput = (ev) => { const raw = ev.target.value.replace(/[^\d.]/g, ''); fn(raw === '' ? 0 : Math.max(0, num(raw))); refocus(id); }; };
        document.getElementById('csCust').onchange = (e) => { cartCustomerId = e.target.value; };
        document.getElementById('csNewCust').onclick = () => openCustomerSheet(null, (c) => { cartCustomerId = c.id; openCartSheet(); });
        document.querySelectorAll('[data-qi]').forEach((b) => b.onclick = () => { const c = cart[Number(b.dataset.qi)]; c.qty += 1; c.qtyLabel = `${c.qty} ${c.unit}`; c.total = r2(c.qty * c.rate); pay1Edited = false; openCartSheet(); });
        document.querySelectorAll('[data-qd]').forEach((b) => b.onclick = () => { const i = Number(b.dataset.qd); if (cart[i].qty <= 1) cart.splice(i, 1); else { cart[i].qty -= 1; cart[i].qtyLabel = `${cart[i].qty} ${cart[i].unit}`; cart[i].total = r2(cart[i].qty * cart[i].rate); } pay1Edited = false; if (cart.length) openCartSheet(); else { closeSheet(); updateBadges(); } });
        document.querySelectorAll('[data-cx]').forEach((b) => b.onclick = () => { cart.splice(Number(b.dataset.cx), 1); pay1Edited = false; if (cart.length) openCartSheet(); else { closeSheet(); updateBadges(); } });
        document.getElementById('csTogExt').onclick = () => { cartExtrasOpen = !cartExtrasOpen; openCartSheet(); };
        document.getElementById('csGst').onchange = (e) => { cartGst = e.target.checked; pay1Edited = false; openCartSheet(); };
        document.getElementById('csOrd').onchange = (e) => { cartCreateOrder = e.target.checked; };
        document.getElementById('csRnd').onchange = (e) => { cartRoundOff = e.target.checked; pay1Edited = false; openCartSheet(); };
        if (cartExtrasOpen) {
          bindDec('csDisc', (v) => { cartDiscount = v; pay1Edited = false; });
          bindDec('csDes', (v) => { cartDesign = v; pay1Edited = false; });
          bindDec('csDel', (v) => { cartDelivery = v; pay1Edited = false; });
          bindDec('csIns', (v) => { cartInstall = v; pay1Edited = false; });
        }
        document.getElementById('csP1M').onchange = (e) => { pay1Mode = e.target.value; openCartSheet(); };
        bindDec('csP1A', (v) => { pay1Edited = true; pay1Amt = v; });
        const p2 = document.getElementById('csP2M'); if (p2) p2.onchange = (e) => { pay2Mode = e.target.value; };
        const rf = document.getElementById('csRef'); if (rf) rf.oninput = (e) => { payRef = e.target.value; };
        document.getElementById('csClear').onclick = () => { cart = []; resetCart(); closeSheet(); updateBadges(); };
        document.getElementById('csPay').onclick = startCheckout;
      },
    });
  }

  function resetCart() {
    cartDiscount = 0; cartDesign = 0; cartDelivery = 0; cartInstall = 0;
    pay1Edited = false; pay1Amt = 0; payRef = ''; pay1Mode = 'Cash'; pay2Mode = 'UPI';
  }

  function openCustomItemSheet() {
    openSheet({
      title: 'Add Custom Item',
      bodyHtml: `<div class="mb-2"><label>Item Name *</label><input id="cmN" placeholder="e.g. Custom Design / Print"/></div>
        <div class="g-2">
          <div><label>Qty</label><input id="cmQ" type="text" inputmode="decimal" value="1" class="mono"/></div>
          <div><label>Unit</label><input id="cmU" value="pc"/></div>
        </div>
        <div class="mt-2"><label>Rate (₹)</label><input id="cmR" type="text" inputmode="decimal" placeholder="0" class="mono"/></div>`,
      footHtml: `<button class="btn" style="flex:1" id="cmCan">Cancel</button><button class="btn btn-primary" style="flex:1" id="cmAdd">+ Add</button>`,
      onMount: () => {
        document.getElementById('cmCan').onclick = closeSheet;
        document.getElementById('cmAdd').onclick = () => {
          const name = document.getElementById('cmN').value.trim();
          const qty = Math.max(0.01, num(document.getElementById('cmQ').value) || 1);
          const rate = Math.max(0, num(document.getElementById('cmR').value));
          const unit = document.getElementById('cmU').value.trim() || 'pc';
          if (!name) return toast('Item name daalein', 'warn');
          cart.push({ kind: 'custom', refId: null, name, unit, qty, qtyLabel: `${qty} ${unit}`, rate, total: r2(qty * rate) });
          pay1Edited = false; closeSheet(); updateBadges(); toast(`Added ${name}`);
        };
      },
    });
  }

  function openFlexSheet(preset = null) {
    const areaSrvs = db.services.filter((s) => s.isArea);
    const chosen = preset || areaSrvs[0] || { name: 'Flex Banner Printing', price: 15 };
    openSheet({
      title: 'Flex / Banner Sq.ft Calculator',
      bodyHtml: `<div class="mb-2"><label>Material</label><select id="fxS">${areaSrvs.map((s) => `<option value="${esc(s.id)}" data-rate="${s.price}" ${s.id === chosen.id ? 'selected' : ''}>${esc(s.name)} — ₹${s.price}/sq.ft</option>`).join('')}</select></div>
        <div class="g-2 mb-2">
          <div><label>Width</label><input id="fxW" type="text" inputmode="decimal" value="10" class="mono"/></div>
          <div><label>Height</label><input id="fxH" type="text" inputmode="decimal" value="5" class="mono"/></div>
        </div>
        <div class="g-3 mb-2">
          <div><label>Unit</label><select id="fxU"><option value="ft">ft</option><option value="in">in</option><option value="cm">cm</option></select></div>
          <div><label>Qty</label><input id="fxQ" type="text" inputmode="numeric" value="1" class="mono"/></div>
          <div><label>Rate ₹</label><input id="fxR" type="text" inputmode="decimal" value="${chosen.price}" class="mono"/></div>
        </div>
        <div class="card" style="background:var(--accent-soft);border-color:var(--accent-border);text-align:center;">
          <div id="fxLive" class="mono fw-800" style="font-size:18px;color:var(--accent);"></div>
        </div>`,
      footHtml: `<button class="btn" style="flex:1" id="fxCan">Cancel</button><button class="btn btn-primary" style="flex:1" id="fxAdd">+ Add to Bill</button>`,
      onMount: () => {
        const calc = () => {
          const u = document.getElementById('fxU').value;
          const m = u === 'in' ? 1 / 12 : u === 'cm' ? 1 / 30.48 : 1;
          const w = num(document.getElementById('fxW').value), h = num(document.getElementById('fxH').value);
          const q = Math.max(1, num(document.getElementById('fxQ').value) || 1), r = Math.max(0, num(document.getElementById('fxR').value));
          const area = r2((w * m) * (h * m) * q);
          const total = r2(area * r);
          document.getElementById('fxLive').textContent = `${area} sq.ft = ${rupee(total)}`;
          return { w, h, u, q, r, area, total };
        };
        document.getElementById('fxS').onchange = (e) => { document.getElementById('fxR').value = e.target.selectedOptions[0]?.dataset.rate || 15; calc(); };
        ['fxW', 'fxH', 'fxU', 'fxQ', 'fxR'].forEach((id) => document.getElementById(id).addEventListener('input', calc));
        calc();
        document.getElementById('fxCan').onclick = closeSheet;
        document.getElementById('fxAdd').onclick = () => {
          const x = calc(); if (x.area <= 0) return toast('Valid width/height daalein', 'warn');
          const srv = db.services.find((s) => s.id === document.getElementById('fxS').value);
          cart.push({ kind: 'flex', refId: srv?.id || null, name: `${srv?.name || 'Flex'} (${x.w}×${x.h}${x.u} × ${x.q})`, unit: 'sq.ft', qty: x.area, qtyLabel: `${x.area} sq.ft`, rate: x.r, total: x.total });
          pay1Edited = false; closeSheet(); updateBadges(); toast('Flex added to cart!');
        };
      },
    });
  }

  async function startCheckout() {
    if (!cart.length) return;
    const totals = cartTotals();
    const p1 = Math.max(0, Math.min(totals.grand, num(pay1Amt)));
    const rem = r2(Math.max(0, totals.grand - p1));
    const payments = [];
    if (p1 > 0) payments.push({ mode: pay1Mode, amount: r2(p1), ref: payRef.trim() });
    if (rem > 0.009) payments.push({ mode: pay2Mode, amount: rem, ref: payRef.trim() });
    if (!payments.length) payments.push({ mode: 'Due (Khata)', amount: totals.grand, ref: '' });

    const upiEntry = payments.find((p) => p.mode === 'UPI');
    const upiId = (db.settings.upiId || '').trim();
    if (upiEntry && upiId && upiEntry.amount > 0) {
      const billNo = `${db.settings.invoicePrefix || 'PH-'}${String(db.settings.nextInvoiceSeq || 1).padStart(4, '0')}`;
      const uri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(db.settings.upiName || db.settings.shopName || 'PRINT HUB')}&am=${upiEntry.amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(billNo)}`;
      const qr = await makeQrDataUrl(uri);
      openSheet({
        title: `UPI QR — ${rupee(upiEntry.amount)}`,
        bodyHtml: `<div style="text-align:center;">
          ${qr ? `<img src="${qr}" style="width:220px;height:220px;background:#fff;padding:8px;border-radius:14px;border:2px solid var(--surface-border);"/>` : `<div class="alert-amber">QR load nahi hua</div>`}
          <div class="mono fw-800 mt-2" style="font-size:15px;">${esc(upiId)}</div>
          <div class="text-xs text-muted mt-1">Customer se payment verify karke button dabayein.</div>
        </div>`,
        footHtml: `<button class="btn" style="flex:1" id="qrC">Back</button><button class="btn btn-emerald" style="flex:2" id="qrOk">✓ Paid — Generate Bill</button>`,
        onMount: () => {
          document.getElementById('qrC').onclick = openCartSheet;
          document.getElementById('qrOk').onclick = () => { closeSheet(); finalizeSale(totals, payments); };
        },
      });
      return;
    }
    closeSheet();
    finalizeSale(totals, payments);
  }

  function finalizeSale(totals, payments) {
    const billNo = `${db.settings.invoicePrefix || 'PH-'}${String(db.settings.nextInvoiceSeq || 1).padStart(4, '0')}`;
    db.settings.nextInvoiceSeq = (num(db.settings.nextInvoiceSeq) || 1) + 1;
    const cust = getCust(cartCustomerId);
    const paidTotal = r2(payments.filter((p) => p.mode !== 'Due (Khata)').reduce((s, p) => s + num(p.amount), 0));
    const dueAmount = r2(Math.max(0, totals.grand - paidTotal));
    const status = dueAmount <= 0.01 ? 'paid' : paidTotal > 0 ? 'partial' : 'unpaid';
    const inv = {
      id: uid('INV'), billNo, createdAt: new Date().toISOString(),
      customerId: cust.id, customerName: cust.name, customerMobile: cust.mobile || '', customerAddress: cust.address || '',
      items: cart.map((c) => Object.assign({}, c)),
      subtotal: totals.subtotal, discount: totals.disc, designCharge: num(cartDesign), deliveryCharge: num(cartDelivery), installCharge: num(cartInstall),
      gstEnabled: cartGst, gstRate: totals.gstRate, taxAmount: totals.tax, roundDiff: totals.roundDiff, grandTotal: totals.grand, paidTotal, dueAmount, status, payments,
    };
    cart.forEach((c) => {
      if (c.kind === 'product' && c.refId) {
        const p = db.products.find((x) => x.id === c.refId);
        if (p) p.stock = r2(num(p.stock) - num(c.qty));
      }
    });
    db.invoices.unshift(inv);
    if (cartCreateOrder && cart.some((c) => c.kind === 'service' || c.kind === 'flex')) {
      const ordNo = `ORD-${String(db.settings.nextOrderSeq || 1).padStart(4, '0')}`;
      db.settings.nextOrderSeq = (num(db.settings.nextOrderSeq) || 1) + 1;
      db.orders.unshift({ id: uid('ORD'), orderNo: ordNo, billNo, createdAt: inv.createdAt, customerName: cust.name, customerMobile: cust.mobile || '', jobSummary: cart.map((c) => `${c.name} (${c.qtyLabel})`).join(', '), total: totals.grand, advance: paidTotal, balance: dueAmount, dueDate: todayIso(), status: 'New Order' });
    }
    cart = []; resetCart(); persist(true); updateBadges();
    toast(`Bill ${billNo} saved!`);
    openInvoiceSheet(inv.id);
  }

  // ---------- Classic Corporate Ivory & CMYK Invoice + Native Android Print/PDF ----------
  async function buildInvoiceHtml(inv, paper = 'a4') {
    const s = db.settings || {};
    const isTh = paper === 'thermal_58' || paper === 'thermal_80';
    let qrImg = '';
    if (!isTh && (s.upiId || '').trim() && inv.dueAmount > 0) {
      qrImg = await makeQrDataUrl(`upi://pay?pa=${encodeURIComponent(s.upiId.trim())}&pn=${encodeURIComponent(s.upiName || s.shopName || 'PRINT HUB')}&am=${Number(inv.dueAmount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(inv.billNo)}`);
    }
    if (isTh) {
      const w = paper === 'thermal_58' ? '54mm' : '74mm';
      return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
        *{box-sizing:border-box;margin:0;padding:0;} body{width:${w};font-family:monospace;font-size:${paper === 'thermal_58' ? '10px' : '11px'};color:#000;background:#fff;padding:3mm 2mm;}
        .c{text-align:center}.r{text-align:right}.b{font-weight:700}.line{border-top:1px dashed #000;margin:4px 0;}
        table{width:100%;border-collapse:collapse;}td,th{padding:2px 0;}
      </style></head><body>
        <div class="c b" style="font-size:14px;">${esc(s.shopName)}</div>
        <div class="c">${esc(s.tagline || '')}</div><div class="c">${esc(s.address || '')}</div><div class="c">Mob: ${esc(s.mobile || '')}</div>
        <div class="line"></div><div><b>Bill:</b> ${esc(inv.billNo)}</div><div><b>Date:</b> ${esc(fmtDate(inv.createdAt))}</div><div><b>Cust:</b> ${esc(inv.customerName)} ${esc(inv.customerMobile || '')}</div>
        <div class="line"></div><table><thead><tr><th align="left">Item</th><th class="r">Qty</th><th class="r">Amt</th></tr></thead>
        <tbody>${inv.items.map((it) => `<tr><td>${esc(it.name)}</td><td class="r">${esc(it.qty)}</td><td class="r">${r2(it.total).toFixed(2)}</td></tr>`).join('')}</tbody></table>
        <div class="line"></div><table><tr><td>Sub</td><td class="r">${r2(inv.subtotal).toFixed(2)}</td></tr>
        ${inv.discount ? `<tr><td>Disc</td><td class="r">-${r2(inv.discount).toFixed(2)}</td></tr>` : ''}
        ${inv.taxAmount ? `<tr><td>GST</td><td class="r">${r2(inv.taxAmount).toFixed(2)}</td></tr>` : ''}
        <tr class="b" style="font-size:12px;"><td>TOTAL</td><td class="r">Rs.${r2(inv.grandTotal).toFixed(2)}</td></tr>
        <tr><td>Paid</td><td class="r">${r2(inv.paidTotal).toFixed(2)}</td></tr>${inv.dueAmount > 0 ? `<tr class="b"><td>Due</td><td class="r">${r2(inv.dueAmount).toFixed(2)}</td></tr>` : ''}</table>
        <div class="line"></div><div class="c">Thank You! Visit Again</div></body></html>`;
    }
    const extras = r2(num(inv.designCharge) + num(inv.deliveryCharge) + num(inv.installCharge));
    const stCol = inv.status === 'paid' ? '#047857' : inv.status === 'partial' ? '#B45309' : '#B91C1C';
    const stBg = inv.status === 'paid' ? '#ECFDF5' : inv.status === 'partial' ? '#FEF3C7' : '#FEE2E2';
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=760"><style>
      *{box-sizing:border-box;margin:0;padding:0;} body{font-family:Roboto,"Noto Sans Devanagari",sans-serif;background:#FFFEFA;color:#0F172A;font-size:12px;line-height:1.4;}
      .sheet{background:#FFFEFA;border:1px solid #E5DEC9;overflow:hidden;} .cmyk{display:flex;height:6px;} .cmyk span{flex:1;}
      .pad{padding:18px;} .top{display:flex;justify-content:space-between;background:#FAF6EE;border-bottom:1px solid #E5DEC9;gap:12px;}
      .logo{font-size:24px;font-weight:900;} .logo span{color:#0E7490;} .lbar{display:flex;height:3px;width:150px;margin:5px 0;} .lbar span{flex:1;}
      .crest{border:1.5px solid #0E7490;border-radius:99px;padding:3px 12px;font-size:10px;font-weight:800;}
      .cards{display:grid;grid-template-columns:1.2fr .8fr;gap:10px;margin:12px 0;}
      .box{background:#FAF6EE;border:1px solid #E5DEC9;border-radius:8px;padding:10px;} .cyan{border-left:4px solid #06B6D4;} .mag{border-left:4px solid #EC4899;} .gold{border-left:4px solid #EAB308;}
      table{width:100%;border-collapse:collapse;border:1px solid #E5DEC9;} th{background:#F5EFE0;padding:8px;text-align:left;font-size:10px;text-transform:uppercase;border-bottom:3px solid #0E7490;}
      td{padding:8px;border-bottom:1px solid #EFE8D8;} .r{text-align:right;font-family:monospace;}
      .sum{display:grid;grid-template-columns:1.1fr .9fr;gap:12px;margin-top:12px;}
      .tot{background:#FAF6EE;border:1px solid #E5DEC9;border-radius:8px;padding:10px;} .tr{display:flex;justify-content:space-between;padding:2px 0;}
      .grand{border-top:1.5px solid #0E7490;border-bottom:1.5px solid #EC4899;margin:5px 0;padding:6px 2px;font-size:15px;font-weight:900;color:#0E7490;}
      .foot{display:grid;grid-template-columns:1.2fr .8fr;gap:12px;margin-top:14px;padding-top:10px;border-top:1px solid #E5DEC9;align-items:end;}
      .sig{border:1.5px dashed #CBD5E1;border-radius:8px;padding:22px 8px 8px;text-align:center;font-weight:700;font-size:10.5px;}
    </style></head><body><div class="sheet">
      <div class="cmyk"><span style="background:#06B6D4"></span><span style="background:#EC4899"></span><span style="background:#EAB308"></span><span style="background:#0F172A"></span></div>
      <div class="top pad"><div>
        <div class="logo">${esc((s.shopName || 'PRINT HUB').split(' ')[0])} <span>${esc((s.shopName || 'PRINT HUB').split(' ').slice(1).join(' '))}</span></div>
        <div class="lbar"><span style="background:#06B6D4"></span><span style="background:#EC4899"></span><span style="background:#EAB308"></span><span style="background:#0F172A"></span></div>
        <div style="font-size:10.5px;color:#475569;">${esc(s.tagline || '')}</div>
        <div style="font-size:10.5px;margin-top:3px;">${esc(s.address || '')}</div>
        <div style="font-size:10.5px;font-weight:700;">Mob: ${esc(s.mobile || '')}</div>
        ${s.gstin ? `<div style="font-size:10.5px;font-weight:700;color:#0E7490;">GSTIN: ${esc(s.gstin)}</div>` : ''}
      </div><div style="text-align:right;">
        <span class="crest">${inv.gstEnabled ? 'TAX INVOICE' : 'CLASSIC CORPORATE'}</span>
        <div style="font-size:20px;font-weight:900;font-family:monospace;margin-top:6px;">${esc(inv.billNo)}</div>
        <div style="font-size:10.5px;color:#475569;">${esc(fmtDate(inv.createdAt))}</div>
        <div style="margin-top:4px;"><span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:10px;font-weight:800;color:${stCol};background:${stBg};">${esc(inv.status.toUpperCase())}</span></div>
      </div></div>
      <div class="pad">
        <div class="cards">
          <div class="box cyan"><div style="font-size:9.5px;font-weight:800;color:#0E7490;">BILL TO</div><div style="font-size:14px;font-weight:800;">${esc(inv.customerName)}</div><div>${esc(inv.customerMobile || '')}</div><div>${esc(inv.customerAddress || '')}</div></div>
          <div class="box mag"><div style="font-size:9.5px;font-weight:800;color:#BE185D;">PAYMENT</div>${(inv.payments || []).map((p) => `<div style="display:flex;justify-content:space-between;"><span>${esc(p.mode)}</span><strong class="r">Rs.${r2(p.amount)}</strong></div>`).join('')}</div>
        </div>
        <table><thead><tr><th>#</th><th>Item / Service</th><th class="r">Qty/Size</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead>
        <tbody>${inv.items.map((it, i) => `<tr><td>${i + 1}</td><td><b>${esc(it.name)}</b></td><td class="r">${esc(it.qtyLabel || it.qty)}</td><td class="r">${r2(it.rate).toFixed(2)}</td><td class="r"><b>${r2(it.total).toFixed(2)}</b></td></tr>`).join('')}</tbody></table>
        <div class="sum">
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div class="box gold"><div style="font-size:9.5px;font-weight:800;color:#A16207;">IN WORDS</div><b>${esc(amountToWords(inv.grandTotal))}</b></div>
            ${qrImg ? `<div style="display:flex;align-items:center;gap:10px;border:1px solid #E5DEC9;border-radius:8px;padding:7px;background:#fff;"><img src="${qrImg}" style="width:76px;height:76px;"/><div><b style="color:#0E7490;">Scan to Pay Due</b><div style="font-family:monospace;">${esc(s.upiId)}</div><b style="color:#B91C1C;">Due: Rs.${r2(inv.dueAmount).toFixed(2)}</b></div></div>` : ''}
          </div>
          <div class="tot">
            <div class="tr"><span>Subtotal</span><b class="r">Rs.${r2(inv.subtotal).toFixed(2)}</b></div>
            ${inv.discount > 0 ? `<div class="tr" style="color:#047857;"><span>Discount</span><b class="r">-Rs.${r2(inv.discount).toFixed(2)}</b></div>` : ''}
            ${extras > 0 ? `<div class="tr"><span>Charges</span><b class="r">+Rs.${extras.toFixed(2)}</b></div>` : ''}
            ${inv.taxAmount > 0 ? `<div class="tr"><span>GST (${inv.gstRate}%)</span><b class="r">+Rs.${r2(inv.taxAmount).toFixed(2)}</b></div>` : ''}
            <div class="tr grand"><span>TOTAL</span><span class="r">Rs.${r2(inv.grandTotal).toFixed(2)}</span></div>
            <div class="tr" style="color:#047857;"><span>Paid</span><b class="r">Rs.${r2(inv.paidTotal).toFixed(2)}</b></div>
            ${inv.dueAmount > 0 ? `<div class="tr" style="color:#B91C1C;"><span>Balance Due</span><b class="r">Rs.${r2(inv.dueAmount).toFixed(2)}</b></div>` : ''}
          </div>
        </div>
        <div class="foot"><div style="font-size:9.5px;color:#475569;"><b>Terms:</b> ${esc(s.terms || '')}</div><div class="sig">For ${esc(s.shopName)}<br/>Authorized Signatory</div></div>
      </div>
      <div class="cmyk"><span style="background:#06B6D4"></span><span style="background:#EC4899"></span><span style="background:#EAB308"></span><span style="background:#0F172A"></span></div>
    </div></body></html>`;
  }

  async function openInvoiceSheet(invId) {
    const inv = db.invoices.find((b) => b.id === invId);
    if (!inv) return;
    let paper = db.settings.paperSize || 'a4';
    const draw = async () => {
      const html = await buildInvoiceHtml(inv, paper);
      openSheet({
        title: `Bill ${inv.billNo}`,
        full: true,
        bodyHtml: `<div class="chip-row mb-2">
            ${[['a4', 'A4'], ['a5', 'A5'], ['thermal_80', '80mm'], ['thermal_58', '58mm']].map(([k, l]) => `<button class="chip ${paper === k ? 'active' : ''}" data-pp="${k}">${l}</button>`).join('')}
          </div>
          <div class="inv-wrap"><iframe id="ivFr" class="inv-frame" sandbox=""></iframe></div>`,
        footHtml: `<button class="btn" style="flex:1" id="ivWa">WhatsApp</button><button class="btn btn-emerald" style="flex:2" id="ivPr">🖨 Print / Save PDF</button>`,
        onMount: () => {
          document.getElementById('ivFr').srcdoc = html;
          document.querySelectorAll('[data-pp]').forEach((b) => b.onclick = () => { paper = b.dataset.pp; draw(); });
          document.getElementById('ivPr').onclick = async () => {
            if (isNative && plugins.PrintHubPrint) {
              try {
                await plugins.PrintHubPrint.printHtml({ html, jobName: `${inv.billNo}` });
              } catch (e) { toast(`Print error: ${e.message || e}`, 'err'); }
            } else {
              const w = window.open('', '_blank');
              if (w) { w.document.write(html); w.document.close(); w.print(); }
              else window.print();
            }
          };
          document.getElementById('ivWa').onclick = async () => {
            const msg = `${db.settings.shopName}\nBill: ${inv.billNo}\nCustomer: ${inv.customerName}\nTotal: ${rupee(inv.grandTotal)}\nPaid: ${rupee(inv.paidTotal)}\nDue: ${rupee(inv.dueAmount)}\nThank you!`;
            const ph = String(inv.customerMobile || '').replace(/\D/g, '');
            if (ph.length >= 10) {
              window.open(`https://wa.me/${ph.length === 10 ? '91' + ph : ph}?text=${encodeURIComponent(msg)}`, '_system');
            } else if (isNative && plugins.Share) {
              await plugins.Share.share({ title: `Bill ${inv.billNo}`, text: msg }).catch(() => {});
            } else {
              window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
            }
          };
        },
      });
    };
    draw();
  }

  // ---------- Bills History (Mobile Cards!) ----------
  function renderInvoices(scr) {
    let list = [...(db.invoices || [])];
    if (invFilter !== 'all') list = list.filter((b) => b.status === invFilter);
    if (invSearch.trim()) {
      const q = invSearch.trim().toLowerCase();
      list = list.filter((b) => b.billNo.toLowerCase().includes(q) || b.customerName.toLowerCase().includes(q) || (b.customerMobile || '').includes(q));
    }
    scr.innerHTML = `<div class="kpi-strip">
        <div class="kpi"><div class="kpi-lbl">Bills</div><div class="kpi-val">${list.length}</div></div>
        <div class="kpi" style="border-left-color:#DC2626;"><div class="kpi-lbl">Due Total</div><div class="kpi-val">${rupee0(list.reduce((s, b) => s + num(b.dueAmount), 0))}</div></div>
      </div>
      <div class="card mb-2" style="padding:10px;">
        <input id="ivSr" type="search" placeholder="Search bill no, name, mobile..." value="${esc(invSearch)}"/>
        <div class="chip-row mt-2">
          ${['all', 'paid', 'partial', 'unpaid'].map((f) => `<button class="chip ${invFilter === f ? 'active' : ''}" data-if="${f}">${f.toUpperCase()}</button>`).join('')}
        </div>
      </div>
      ${list.length === 0 ? `<div class="card" style="text-align:center;color:var(--ink-subtle);padding:28px;">Abhi koi bill nahi bana hai.</div>` :
        list.map((b) => `<div class="list-card">
          <div class="flex items-center justify-between gap-2">
            <strong class="mono">${esc(b.billNo)}</strong>
            <span class="badge ${b.status === 'paid' ? 'b-green' : b.status === 'partial' ? 'b-amber' : 'b-red'}">${esc(b.status)}</span>
          </div>
          <div class="fw-700 mt-1">${esc(b.customerName)} ${b.customerMobile ? `<span class="text-xs text-muted">· ${esc(b.customerMobile)}</span>` : ''}</div>
          <div class="text-xs text-muted">${esc(fmtDate(b.createdAt))}</div>
          <div class="flex items-center justify-between mt-2">
            <span class="mono fw-800" style="font-size:15px;">${rupee(b.grandTotal)}</span>
            <span class="text-xs mono" style="color:${b.dueAmount > 0 ? '#DC2626' : '#059669'};">${b.dueAmount > 0 ? 'Due ' + rupee0(b.dueAmount) : 'Fully Paid'}</span>
          </div>
          <div class="flex gap-2 mt-2">
            <button class="btn btn-sm" style="flex:1" data-iv="${esc(b.id)}">View / Print</button>
            ${b.dueAmount > 0 ? `<button class="btn btn-sm btn-emerald" data-ip="${esc(b.id)}">Pay Due</button>` : ''}
            <button class="btn btn-sm btn-danger" data-id="${esc(b.id)}">Del</button>
          </div>
        </div>`).join('')}`;
    document.getElementById('ivSr').oninput = (e) => { invSearch = e.target.value; renderInvoices(scr); const el = document.getElementById('ivSr'); el.focus(); el.setSelectionRange(invSearch.length, invSearch.length); };
    document.querySelectorAll('[data-if]').forEach((b) => b.onclick = () => { invFilter = b.dataset.if; renderInvoices(scr); });
    document.querySelectorAll('[data-iv]').forEach((b) => b.onclick = () => openInvoiceSheet(b.dataset.iv));
    document.querySelectorAll('[data-ip]').forEach((b) => b.onclick = () => {
      const inv = db.invoices.find((x) => x.id === b.dataset.ip); if (!inv) return;
      openSheet({
        title: `Pay Due — ${inv.billNo}`,
        bodyHtml: `<div class="g-2"><div><label>Amount (Due ${rupee(inv.dueAmount)})</label><input id="dpA" type="text" inputmode="decimal" value="${inv.dueAmount}" class="mono"/></div><div><label>Mode</label><select id="dpM">${PAY_MODES.filter((m) => m !== 'Due (Khata)').map((m) => `<option>${m}</option>`).join('')}</select></div></div>`,
        footHtml: `<button class="btn btn-emerald btn-block" id="dpOk">Save Payment</button>`,
        onMount: () => {
          document.getElementById('dpOk').onclick = () => {
            const amt = Math.min(inv.dueAmount, Math.max(0, num(document.getElementById('dpA').value)));
            if (amt <= 0) return toast('Valid amount daalein', 'warn');
            inv.payments.push({ mode: document.getElementById('dpM').value, amount: r2(amt), ref: 'Due' });
            inv.paidTotal = r2(inv.paidTotal + amt);
            inv.dueAmount = r2(Math.max(0, inv.grandTotal - inv.paidTotal));
            inv.status = inv.dueAmount <= 0.01 ? 'paid' : 'partial';
            persist(true); closeSheet(); renderInvoices(scr); toast('Payment saved!');
          };
        },
      });
    });
    document.querySelectorAll('[data-id]').forEach((b) => b.onclick = () => {
      const inv = db.invoices.find((x) => x.id === b.dataset.id); if (!inv) return;
      confirmSheet('Delete Bill?', `${inv.billNo} delete karein? Stock wapas add ho jayega.`, () => {
        inv.items.forEach((it) => { if (it.kind === 'product' && it.refId) { const p = db.products.find((x) => x.id === it.refId); if (p) p.stock = r2(num(p.stock) + num(it.qty)); } });
        db.invoices = db.invoices.filter((x) => x.id !== inv.id);
        persist(true); updateBadges(); renderInvoices(scr); toast('Bill deleted');
      });
    });
  }

  // ---------- Print Orders (Mobile Cards!) ----------
  function renderOrders(scr) {
    let list = [...(db.orders || [])];
    if (ordSearch.trim()) {
      const q = ordSearch.trim().toLowerCase();
      list = list.filter((o) => o.orderNo.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q) || (o.jobSummary || '').toLowerCase().includes(q));
    }
    scr.innerHTML = `<div class="flex gap-2 mb-2">
        <input id="orSr" type="search" placeholder="Search orders..." value="${esc(ordSearch)}" style="flex:1"/>
        <button class="btn btn-primary btn-sm" id="orNew">+ New</button>
      </div>
      ${list.length === 0 ? `<div class="card" style="text-align:center;color:var(--ink-subtle);padding:28px;">Koi print order nahi hai.</div>` :
        list.map((o) => `<div class="list-card">
          <div class="flex items-center justify-between gap-2">
            <strong class="mono">${esc(o.orderNo)}</strong>
            <span class="text-xs mono text-muted">Due: ${esc(o.dueDate || '-')}</span>
          </div>
          <div class="fw-700 mt-1">${esc(o.customerName)} ${o.customerMobile ? `<span class="text-xs text-muted">· ${esc(o.customerMobile)}</span>` : ''}</div>
          <div class="text-xs text-muted mt-1">${esc(o.jobSummary)}</div>
          <div class="flex items-center justify-between mt-2 gap-2">
            <span class="mono fw-700">${rupee0(o.total)} <span class="text-xs" style="color:${o.balance > 0 ? '#DC2626' : '#059669'};">(${o.balance > 0 ? 'Bal ' + rupee0(o.balance) : 'Paid'})</span></span>
            <select data-ost="${esc(o.id)}" style="width:auto;min-height:34px;font-size:12px;">${ORDER_STATUSES.map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
          </div>
          <div class="flex gap-2 mt-2">
            <button class="btn btn-sm" style="flex:1" data-oe="${esc(o.id)}">Edit</button>
            <button class="btn btn-sm btn-danger" data-od="${esc(o.id)}">Del</button>
          </div>
        </div>`).join('')}`;
    document.getElementById('orSr').oninput = (e) => { ordSearch = e.target.value; renderOrders(scr); const el = document.getElementById('orSr'); el.focus(); el.setSelectionRange(ordSearch.length, ordSearch.length); };
    document.getElementById('orNew').onclick = () => openOrderSheet(null);
    document.querySelectorAll('[data-ost]').forEach((s) => s.onchange = () => { const o = db.orders.find((x) => x.id === s.dataset.ost); if (o) { o.status = s.value; persist(true); updateBadges(); toast(`${o.orderNo} → ${o.status}`); } });
    document.querySelectorAll('[data-oe]').forEach((b) => b.onclick = () => openOrderSheet(db.orders.find((x) => x.id === b.dataset.oe)));
    document.querySelectorAll('[data-od]').forEach((b) => b.onclick = () => { confirmSheet('Delete Order?', 'Delete this print order?', () => { db.orders = db.orders.filter((x) => x.id !== b.dataset.od); persist(true); updateBadges(); renderOrders(scr); toast('Deleted'); }); });
  }

  function openOrderSheet(existing) {
    const o = existing || { customerName: '', customerMobile: '', jobSummary: '', total: 0, advance: 0, dueDate: todayIso(), status: 'New Order' };
    openSheet({
      title: existing ? `Edit ${existing.orderNo}` : 'New Print Order',
      bodyHtml: `<div class="g-2 mb-2"><div><label>Customer *</label><input id="omC" value="${esc(o.customerName)}"/></div><div><label>Mobile</label><input id="omM" type="tel" value="${esc(o.customerMobile || '')}"/></div></div>
        <div class="mb-2"><label>Job Details *</label><textarea id="omJ">${esc(o.jobSummary)}</textarea></div>
        <div class="g-2 mb-2"><div><label>Total ₹</label><input id="omT" type="text" inputmode="decimal" value="${o.total}" class="mono"/></div><div><label>Advance ₹</label><input id="omA" type="text" inputmode="decimal" value="${o.advance}" class="mono"/></div></div>
        <div class="g-2"><div><label>Due Date</label><input id="omD" type="date" value="${esc(o.dueDate || todayIso())}"/></div><div><label>Status</label><select id="omS">${ORDER_STATUSES.map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div></div>`,
      footHtml: `<button class="btn btn-primary btn-block" id="omOk">Save Order</button>`,
      onMount: () => {
        document.getElementById('omOk').onclick = () => {
          const customerName = document.getElementById('omC').value.trim();
          const jobSummary = document.getElementById('omJ').value.trim();
          if (!customerName || !jobSummary) return toast('Name & job details required', 'warn');
          const total = num(document.getElementById('omT').value), advance = num(document.getElementById('omA').value);
          const data = { customerName, customerMobile: document.getElementById('omM').value.trim(), jobSummary, total, advance, balance: r2(Math.max(0, total - advance)), dueDate: document.getElementById('omD').value, status: document.getElementById('omS').value };
          if (existing) Object.assign(existing, data);
          else { const ordNo = `ORD-${String(db.settings.nextOrderSeq || 1).padStart(4, '0')}`; db.settings.nextOrderSeq = (num(db.settings.nextOrderSeq) || 1) + 1; db.orders.unshift({ id: uid('ORD'), orderNo: ordNo, createdAt: new Date().toISOString(), ...data }); }
          persist(true); closeSheet(); updateBadges(); renderOrders(document.getElementById('mainScreen')); toast('Order saved!');
        };
      },
    });
  }

  // ---------- Flex Batch Calc ----------
  function renderFlex(scr) {
    const areaSrvs = db.services.filter((s) => s.isArea);
    scr.innerHTML = `<div class="card mb-3">
        <div class="mb-2"><label>Material</label><select id="fbS">${areaSrvs.map((s) => `<option value="${esc(s.id)}" data-rate="${s.price}">${esc(s.name)} — ₹${s.price}/sq.ft</option>`).join('')}</select></div>
        <div class="g-2 mb-2"><div><label>Width</label><input id="fbW" type="text" inputmode="decimal" value="10" class="mono"/></div><div><label>Height</label><input id="fbH" type="text" inputmode="decimal" value="5" class="mono"/></div></div>
        <div class="g-3 mb-2"><div><label>Unit</label><select id="fbU"><option value="ft">ft</option><option value="in">in</option><option value="cm">cm</option></select></div><div><label>Qty</label><input id="fbQ" type="text" inputmode="numeric" value="1" class="mono"/></div><div><label>Rate ₹</label><input id="fbR" type="text" inputmode="decimal" value="${areaSrvs[0]?.price || 15}" class="mono"/></div></div>
        <div id="fbPrev" class="mono fw-800 mb-2" style="text-align:center;font-size:17px;color:var(--accent);padding:8px;background:var(--accent-soft);border-radius:10px;"></div>
        <div class="g-2"><button class="btn btn-primary" id="fbAdd">+ Add List</button><button class="btn btn-emerald" id="fbBill">Send to Bill →</button></div>
      </div>
      ${flexDrafts.length ? `<div class="card"><div class="flex items-center justify-between mb-2"><strong>Batch (${flexDrafts.length})</strong><button class="btn btn-sm btn-emerald" id="fbAll">Send All →</button></div>
        ${flexDrafts.map((f, i) => `<div class="cart-row"><div><div class="fw-700">${esc(f.name)}</div><div class="text-xs text-muted mono">${f.qty} sq.ft × ₹${f.rate}</div></div><div class="flex items-center gap-2"><strong class="mono">${rupee0(f.total)}</strong><button class="qty-btn" style="color:#DC2626;" data-fd="${i}">×</button></div></div>`).join('')}
      </div>` : ''}`;
    const calc = () => {
      const u = document.getElementById('fbU').value, m = u === 'in' ? 1 / 12 : u === 'cm' ? 1 / 30.48 : 1;
      const w = num(document.getElementById('fbW').value), h = num(document.getElementById('fbH').value), q = Math.max(1, num(document.getElementById('fbQ').value) || 1), r = Math.max(0, num(document.getElementById('fbR').value));
      const area = r2((w * m) * (h * m) * q), total = r2(area * r);
      document.getElementById('fbPrev').textContent = `${area} sq.ft = ${rupee(total)}`;
      const srv = db.services.find((x) => x.id === document.getElementById('fbS').value);
      return { kind: 'flex', refId: srv?.id || null, name: `${srv?.name || 'Flex'} (${w}×${h}${u} × ${q})`, unit: 'sq.ft', qty: area, qtyLabel: `${area} sq.ft`, rate: r, total };
    };
    document.getElementById('fbS').onchange = (e) => { document.getElementById('fbR').value = e.target.selectedOptions[0]?.dataset.rate || 15; calc(); };
    ['fbW', 'fbH', 'fbU', 'fbQ', 'fbR'].forEach((id) => document.getElementById(id).addEventListener('input', calc));
    calc();
    document.getElementById('fbAdd').onclick = () => { const it = calc(); if (it.qty <= 0) return; flexDrafts.push(it); renderFlex(scr); };
    document.getElementById('fbBill').onclick = () => { const it = calc(); if (it.qty <= 0) return; cart.push(it); pay1Edited = false; switchTab('pos'); toast('Sent to bill!'); };
    const ba = document.getElementById('fbAll'); if (ba) ba.onclick = () => { cart.push(...flexDrafts); flexDrafts = []; pay1Edited = false; switchTab('pos'); toast('All sent to bill!'); };
    document.querySelectorAll('[data-fd]').forEach((b) => b.onclick = () => { flexDrafts.splice(Number(b.dataset.fd), 1); renderFlex(scr); });
  }

  // ---------- Products & Inventory (< 5 Low Stock Alerts!) ----------
  function renderProducts(scr) {
    const th = lowTh();
    const low = lowStockProducts();
    let list = [...(db.products || [])];
    if (prodSearch.trim()) {
      const q = prodSearch.trim().toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q));
    }
    scr.innerHTML = `${low.length ? `<div class="alert-red"><strong>⚠ Low Stock (${low.length}):</strong> ${esc(low.map((p) => `${p.name} (${p.stock})`).join(', '))} — &lt; ${th} alert!</div>` : ''}
      <div class="flex gap-2 mb-2">
        <input id="prSr" type="search" placeholder="Search products..." value="${esc(prodSearch)}" style="flex:1"/>
        <button class="btn btn-primary btn-sm" id="prNew">+ Add</button>
      </div>
      ${list.length === 0 ? `<div class="card" style="text-align:center;color:var(--ink-subtle);padding:28px;">Abhi koi product add nahi hai. "+ Add" dabayein.</div>` :
        list.map((p) => {
          const isLow = num(p.stock) < th || (num(p.minStock) > 0 && num(p.stock) <= num(p.minStock));
          return `<div class="list-card ${isLow ? 'low-border' : ''}">
            <div class="flex items-center justify-between gap-2">
              <strong>${esc(p.name)}</strong>
              <span class="badge ${num(p.stock) <= 0 ? 'b-red' : isLow ? 'b-amber' : 'b-green'}">Stk ${p.stock}</span>
            </div>
            <div class="text-xs text-muted">${esc(p.category || 'Retail')} · ${esc(p.sku || 'No SKU')} · ${esc(p.unit || 'pc')}</div>
            <div class="flex items-center justify-between mt-2">
              <span class="mono fw-800" style="font-size:15px;">Sell ${rupee0(p.sellingPrice)} <span class="text-xs text-muted">· Cost ${rupee0(p.costPrice)}</span></span>
              <div class="flex gap-1"><button class="btn btn-sm" data-pe="${esc(p.id)}">Edit</button><button class="btn btn-sm btn-danger" data-pd="${esc(p.id)}">Del</button></div>
            </div>
          </div>`;
        }).join('')}`;
    document.getElementById('prSr').oninput = (e) => { prodSearch = e.target.value; renderProducts(scr); const el = document.getElementById('prSr'); el.focus(); el.setSelectionRange(prodSearch.length, prodSearch.length); };
    document.getElementById('prNew').onclick = () => openProductSheet(null);
    document.querySelectorAll('[data-pe]').forEach((b) => b.onclick = () => openProductSheet(db.products.find((x) => x.id === b.dataset.pe)));
    document.querySelectorAll('[data-pd]').forEach((b) => b.onclick = () => { confirmSheet('Delete Product?', 'Delete this product?', () => { db.products = db.products.filter((x) => x.id !== b.dataset.pd); persist(true); updateBadges(); renderProducts(scr); toast('Deleted'); }); });
  }

  function openProductSheet(existing) {
    const p = existing || { name: '', sku: '', brand: '', category: 'Retail', unit: 'pc', costPrice: 0, sellingPrice: 0, wholesalePrice: 0, stock: 0, minStock: 5, active: true };
    openSheet({
      title: existing ? `Edit ${existing.name}` : 'Add Product',
      bodyHtml: `<div class="mb-2"><label>Product Name *</label><input id="pmN" value="${esc(p.name)}"/></div>
        <div class="g-2 mb-2"><div><label>SKU / Barcode</label><input id="pmS" value="${esc(p.sku || '')}"/></div><div><label>Brand</label><input id="pmB" value="${esc(p.brand || '')}"/></div></div>
        <div class="g-2 mb-2"><div><label>Category</label><input id="pmC" value="${esc(p.category || 'Retail')}"/></div><div><label>Unit</label><input id="pmU" value="${esc(p.unit || 'pc')}"/></div></div>
        <div class="g-2 mb-2"><div><label>Cost ₹</label><input id="pmCo" type="text" inputmode="decimal" value="${p.costPrice}" class="mono"/></div><div><label>Sell Price ₹ *</label><input id="pmSe" type="text" inputmode="decimal" value="${p.sellingPrice}" class="mono"/></div></div>
        <div class="g-3"><div><label>Stock Qty</label><input id="pmSt" type="text" inputmode="decimal" value="${p.stock}" class="mono"/></div><div><label>Alert &lt;</label><input id="pmMi" type="text" inputmode="numeric" value="${p.minStock ?? 5}" class="mono"/></div><div><label>Wholesale</label><input id="pmWh" type="text" inputmode="decimal" value="${p.wholesalePrice || 0}" class="mono"/></div></div>`,
      footHtml: `<button class="btn btn-primary btn-block" id="pmOk">Save Product</button>`,
      onMount: () => {
        document.getElementById('pmOk').onclick = () => {
          const name = document.getElementById('pmN').value.trim(); if (!name) return toast('Name required', 'warn');
          const data = { name, sku: document.getElementById('pmS').value.trim(), brand: document.getElementById('pmB').value.trim(), category: document.getElementById('pmC').value.trim() || 'Retail', unit: document.getElementById('pmU').value.trim() || 'pc', costPrice: num(document.getElementById('pmCo').value), sellingPrice: num(document.getElementById('pmSe').value), wholesalePrice: num(document.getElementById('pmWh').value), stock: num(document.getElementById('pmSt').value), minStock: num(document.getElementById('pmMi').value), active: true };
          if (existing) Object.assign(existing, data); else db.products.unshift({ id: uid('PRD'), ...data });
          persist(true); closeSheet(); updateBadges(); renderProducts(document.getElementById('mainScreen')); toast('Product saved!');
        };
      },
    });
  }

  // ---------- Services & Master Rates (44 pre-loaded!) ----------
  function renderServices(scr) {
    let list = [...(db.services || [])];
    if (srvSearch.trim()) { const q = srvSearch.trim().toLowerCase(); list = list.filter((s) => s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)); }
    scr.innerHTML = `<div class="flex gap-2 mb-2"><input id="svSr" type="search" placeholder="Search 44+ print services..." value="${esc(srvSearch)}" style="flex:1"/><button class="btn btn-primary btn-sm" id="svNew">+ Add</button></div>
      ${list.map((s) => `<div class="list-card">
        <div class="flex items-center justify-between gap-2"><strong>${esc(s.name)}</strong><span class="mono fw-800" style="color:var(--accent);">${rupee0(s.price)}/${esc(s.unit)}</span></div>
        <div class="flex items-center justify-between mt-1"><span class="text-xs text-muted">${esc(s.category)} ${s.isArea ? '· Sq.ft Calc' : ''}</span><div class="flex gap-1"><button class="btn btn-sm" data-se="${esc(s.id)}">Edit Rate</button><button class="btn btn-sm btn-danger" data-sd="${esc(s.id)}">Del</button></div></div>
      </div>`).join('')}`;
    document.getElementById('svSr').oninput = (e) => { srvSearch = e.target.value; renderServices(scr); const el = document.getElementById('svSr'); el.focus(); el.setSelectionRange(srvSearch.length, srvSearch.length); };
    document.getElementById('svNew').onclick = () => openServiceSheet(null);
    document.querySelectorAll('[data-se]').forEach((b) => b.onclick = () => openServiceSheet(db.services.find((x) => x.id === b.dataset.se)));
    document.querySelectorAll('[data-sd]').forEach((b) => b.onclick = () => { confirmSheet('Delete Service?', 'Delete this service?', () => { db.services = db.services.filter((x) => x.id !== b.dataset.sd); persist(true); renderServices(scr); toast('Deleted'); }); });
  }

  function openServiceSheet(existing) {
    const s = existing || { name: '', category: 'Large Format', unit: 'sq_ft', cost: 0, price: 0, isArea: true };
    openSheet({
      title: existing ? `Edit Rate — ${existing.name}` : 'Add Service',
      bodyHtml: `<div class="mb-2"><label>Name *</label><input id="smN" value="${esc(s.name)}"/></div>
        <div class="g-2 mb-2"><div><label>Category</label><input id="smC" value="${esc(s.category)}"/></div><div><label>Unit</label><input id="smU" value="${esc(s.unit)}"/></div></div>
        <div class="g-2 mb-2"><div><label>Cost ₹</label><input id="smCo" type="text" inputmode="decimal" value="${s.cost}" class="mono"/></div><div><label>Rate ₹ *</label><input id="smP" type="text" inputmode="decimal" value="${s.price}" class="mono"/></div></div>
        <label style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="smA" ${s.isArea ? 'checked' : ''} style="width:20px;min-height:20px;"/> Sq.ft Calculator Service</label>`,
      footHtml: `<button class="btn btn-primary btn-block" id="smOk">Save Rate</button>`,
      onMount: () => {
        document.getElementById('smOk').onclick = () => {
          const name = document.getElementById('smN').value.trim(); if (!name) return toast('Name required', 'warn');
          const data = { name, category: document.getElementById('smC').value.trim() || 'Custom', unit: document.getElementById('smU').value.trim() || 'piece', cost: num(document.getElementById('smCo').value), price: num(document.getElementById('smP').value), isArea: document.getElementById('smA').checked };
          if (existing) Object.assign(existing, data); else db.services.unshift({ id: uid('SRV'), ...data });
          persist(true); closeSheet(); renderServices(document.getElementById('mainScreen')); toast('Rate saved!');
        };
      },
    });
  }

  // ---------- Customers & Khata ----------
  function renderCustomers(scr) {
    let list = [...(db.customers || [])];
    if (custSearch.trim()) { const q = custSearch.trim().toLowerCase(); list = list.filter((c) => c.name.toLowerCase().includes(q) || (c.mobile || '').includes(q)); }
    const totDue = db.customers.reduce((s, c) => s + getCustStats(c.id).due, 0);
    scr.innerHTML = `<div class="kpi-strip"><div class="kpi"><div class="kpi-lbl">Customers</div><div class="kpi-val">${db.customers.length}</div></div><div class="kpi" style="border-left-color:#DC2626;"><div class="kpi-lbl">Total Due</div><div class="kpi-val">${rupee0(totDue)}</div></div></div>
      <div class="flex gap-2 mb-2"><input id="cuSr" type="search" placeholder="Search customer..." value="${esc(custSearch)}" style="flex:1"/><button class="btn btn-primary btn-sm" id="cuNew">+ Add</button></div>
      ${list.map((c) => {
        const st = getCustStats(c.id);
        return `<div class="list-card">
          <div class="flex items-center justify-between"><strong>${esc(c.name)}</strong><span class="mono fw-800" style="color:${st.due > 0 ? '#DC2626' : '#059669'};">${st.due > 0 ? 'Due ' + rupee0(st.due) : 'Clear'}</span></div>
          <div class="text-xs text-muted">${esc(c.mobile || 'No mobile')} · ${st.count} bills · Billed ${rupee0(st.billed)}</div>
          <div class="flex gap-2 mt-2">
            ${st.due > 0 ? `<button class="btn btn-sm btn-emerald" style="flex:1" data-kp="${esc(c.id)}">Receive</button>` : ''}
            <button class="btn btn-sm" data-ce="${esc(c.id)}">Edit</button>
            ${c.id !== 'CUST-WALKIN' ? `<button class="btn btn-sm btn-danger" data-cd="${esc(c.id)}">Del</button>` : ''}
          </div>
        </div>`;
      }).join('')}`;
    document.getElementById('cuSr').oninput = (e) => { custSearch = e.target.value; renderCustomers(scr); const el = document.getElementById('cuSr'); el.focus(); el.setSelectionRange(custSearch.length, custSearch.length); };
    document.getElementById('cuNew').onclick = () => openCustomerSheet(null, () => renderCustomers(scr));
    document.querySelectorAll('[data-ce]').forEach((b) => b.onclick = () => openCustomerSheet(db.customers.find((x) => x.id === b.dataset.ce), () => renderCustomers(scr)));
    document.querySelectorAll('[data-kp]').forEach((b) => b.onclick = () => {
      const c = db.customers.find((x) => x.id === b.dataset.kp), st = getCustStats(c.id);
      openSheet({
        title: `Receive — ${c.name}`,
        bodyHtml: `<div class="g-2"><div><label>Amount (Due ${rupee0(st.due)})</label><input id="kpA" type="text" inputmode="decimal" value="${st.due}" class="mono"/></div><div><label>Mode</label><select id="kpM">${PAY_MODES.filter((m) => m !== 'Due (Khata)').map((m) => `<option>${m}</option>`).join('')}</select></div></div>`,
        footHtml: `<button class="btn btn-emerald btn-block" id="kpOk">Save Khata Payment</button>`,
        onMount: () => { document.getElementById('kpOk').onclick = () => { const amt = num(document.getElementById('kpA').value); if (amt <= 0) return toast('Enter amount', 'warn'); db.khataPayments.unshift({ id: uid('KP'), customerId: c.id, amount: r2(amt), mode: document.getElementById('kpM').value, createdAt: new Date().toISOString() }); persist(true); closeSheet(); renderCustomers(scr); toast('Saved!'); }; },
      });
    });
    document.querySelectorAll('[data-cd]').forEach((b) => b.onclick = () => { confirmSheet('Delete Customer?', 'Delete this customer?', () => { db.customers = db.customers.filter((x) => x.id !== b.dataset.cd); persist(true); renderCustomers(scr); toast('Deleted'); }); });
  }

  function openCustomerSheet(existing, done) {
    const c = existing || { name: '', mobile: '', address: '' };
    openSheet({
      title: existing ? `Edit ${existing.name}` : 'Add Customer',
      bodyHtml: `<div class="mb-2"><label>Name *</label><input id="ccN" value="${esc(c.name)}"/></div><div class="mb-2"><label>Mobile</label><input id="ccM" type="tel" value="${esc(c.mobile || '')}"/></div><div><label>Address</label><input id="ccA" value="${esc(c.address || '')}"/></div>`,
      footHtml: `<button class="btn btn-primary btn-block" id="ccOk">Save Customer</button>`,
      onMount: () => { document.getElementById('ccOk').onclick = () => { const name = document.getElementById('ccN').value.trim(); if (!name) return toast('Name required', 'warn'); let saved = existing; const data = { name, mobile: document.getElementById('ccM').value.trim(), address: document.getElementById('ccA').value.trim() }; if (existing) Object.assign(existing, data); else { saved = { id: uid('CUST'), createdAt: new Date().toISOString(), ...data }; db.customers.push(saved); } persist(true); closeSheet(); toast('Customer saved!'); if (done) done(saved); }; },
    });
  }

  // ---------- Expenses & Day Book ----------
  function renderExpenses(scr) {
    const today = todayIso();
    const tb = db.invoices.filter((b) => (b.createdAt || '').slice(0, 10) === today);
    const cashIn = tb.reduce((s, b) => s + b.payments.filter((p) => p.mode === 'Cash').reduce((x, p) => x + num(p.amount), 0), 0);
    const upiIn = tb.reduce((s, b) => s + b.payments.filter((p) => p.mode === 'UPI').reduce((x, p) => x + num(p.amount), 0), 0);
    const expToday = db.expenses.filter((e) => e.date === today).reduce((s, e) => s + num(e.amount), 0);
    scr.innerHTML = `<div class="kpi-strip">
        <div class="kpi" style="border-left-color:#059669;"><div class="kpi-lbl">Cash In</div><div class="kpi-val">${rupee0(cashIn)}</div></div>
        <div class="kpi" style="border-left-color:#0E7490;"><div class="kpi-lbl">UPI In</div><div class="kpi-val">${rupee0(upiIn)}</div></div>
        <div class="kpi" style="border-left-color:#DC2626;"><div class="kpi-lbl">Expense</div><div class="kpi-val">${rupee0(expToday)}</div></div>
        <div class="kpi" style="border-left-color:#7C3AED;"><div class="kpi-lbl">Net Drawer</div><div class="kpi-val">${rupee0(cashIn - expToday)}</div></div>
      </div>
      <button class="btn btn-primary btn-block mb-3" id="exNew">+ Add Expense</button>
      ${db.expenses.length === 0 ? `<div class="card" style="text-align:center;color:var(--ink-subtle);padding:24px;">No expenses recorded.</div>` :
        db.expenses.map((e) => `<div class="list-card"><div class="flex items-center justify-between"><strong>${esc(e.category)}</strong><span class="mono fw-800" style="color:#DC2626;">${rupee0(e.amount)}</span></div><div class="flex items-center justify-between mt-1"><span class="text-xs text-muted">${esc(e.date)} · ${esc(e.mode)} ${e.note ? '· ' + esc(e.note) : ''}</span><button class="btn btn-sm btn-danger" data-ed="${esc(e.id)}">Del</button></div></div>`).join('')}`;
    document.getElementById('exNew').onclick = () => openSheet({
      title: 'Add Expense',
      bodyHtml: `<div class="g-2 mb-2"><div><label>Date</label><input id="exD" type="date" value="${today}"/></div><div><label>Mode</label><select id="exM"><option>Cash</option><option>UPI</option><option>Bank</option></select></div></div>
        <div class="g-2 mb-2"><div><label>Category</label><select id="exC">${EXP_CATS.map((c) => `<option>${c}</option>`).join('')}</select></div><div><label>Amount ₹ *</label><input id="exA" type="text" inputmode="decimal" class="mono"/></div></div>
        <div><label>Note</label><input id="exN" placeholder="Optional note"/></div>`,
      footHtml: `<button class="btn btn-primary btn-block" id="exOk">Save Expense</button>`,
      onMount: () => { document.getElementById('exOk').onclick = () => { const amt = num(document.getElementById('exA').value); if (amt <= 0) return toast('Enter amount', 'warn'); db.expenses.unshift({ id: uid('EXP'), date: document.getElementById('exD').value || today, category: document.getElementById('exC').value, mode: document.getElementById('exM').value, amount: r2(amt), note: document.getElementById('exN').value.trim() }); persist(true); closeSheet(); renderExpenses(scr); toast('Saved!'); }; },
    });
    document.querySelectorAll('[data-ed]').forEach((b) => b.onclick = () => { confirmSheet('Delete Expense?', 'Delete this expense?', () => { db.expenses = db.expenses.filter((x) => x.id !== b.dataset.ed); persist(true); renderExpenses(scr); toast('Deleted'); }); });
  }

  // ---------- Settings & Backup ----------
  function renderSettings(scr) {
    const s = db.settings;
    scr.innerHTML = `<div class="card mb-3">
        <div class="fw-800 mb-2">Shop &amp; Invoice Settings</div>
        <div class="mb-2"><label>Shop Name</label><input id="stN" value="${esc(s.shopName || '')}"/></div>
        <div class="g-2 mb-2"><div><label>Mobile</label><input id="stM" type="tel" value="${esc(s.mobile || '')}"/></div><div><label>Prefix</label><input id="stP" value="${esc(s.invoicePrefix || 'PH-')}"/></div></div>
        <div class="mb-2"><label>Address</label><input id="stA" value="${esc(s.address || '')}"/></div>
        <div class="g-2 mb-2"><div><label>UPI ID (Offline QR)</label><input id="stU" value="${esc(s.upiId || '')}" placeholder="name@okaxis"/></div><div><label>Next Bill #</label><input id="stQ" type="text" inputmode="numeric" value="${s.nextInvoiceSeq || 1}" class="mono"/></div></div>
        <div class="g-2 mb-2"><div><label>GSTIN</label><input id="stG" value="${esc(s.gstin || '')}"/></div><div><label>Default Paper</label><select id="stPp">${[['a4', 'A4'], ['a5', 'A5'], ['thermal_80', '80mm'], ['thermal_58', '58mm']].map(([k, l]) => `<option value="${k}" ${s.paperSize === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
        <div class="g-2 mb-2"><div><label>Low Stock &lt;</label><input id="stL" type="text" inputmode="numeric" value="${s.lowStockThreshold ?? 5}" class="mono"/></div><div><label>GST %</label><input id="stR" type="text" inputmode="decimal" value="${s.gstRate ?? 18}" class="mono"/></div></div>
        <button class="btn btn-primary btn-block mt-2" id="stSave">Save Settings</button>
      </div>
      <div class="card mb-3">
        <div class="fw-800 mb-2">Backup &amp; Restore (100% Local)</div>
        <div class="alert-amber mb-2">Bills saved: <strong>${db.invoices.length}</strong> · All data stays offline on this phone. Share backup weekly to Drive/WhatsApp!</div>
        <div class="g-2 mb-2">
          <button class="btn btn-emerald" id="bkExp">⬇ Export Backup</button>
          <button class="btn" id="bkImp">⬆ Import JSON</button>
        </div>
        <input type="file" id="bkFile" accept=".json,application/json" class="hidden"/>
        <button class="btn btn-danger btn-block mt-2" id="bkReset">Reset All Data to Zero</button>
      </div>
      <div class="text-xs text-muted" style="text-align:center;">PRINT HUB Offline Android v1.0.0 · No Login · Powered by OrinaTech</div>`;
    document.getElementById('stSave').onclick = () => {
      Object.assign(s, { shopName: document.getElementById('stN').value.trim() || 'PRINT HUB', mobile: document.getElementById('stM').value.trim(), invoicePrefix: document.getElementById('stP').value.trim() || 'PH-', address: document.getElementById('stA').value.trim(), upiId: document.getElementById('stU').value.trim(), nextInvoiceSeq: Math.max(1, num(document.getElementById('stQ').value) || 1), gstin: document.getElementById('stG').value.trim(), paperSize: document.getElementById('stPp').value, lowStockThreshold: Math.max(1, num(document.getElementById('stL').value) || 5), gstRate: num(document.getElementById('stR').value) || 18 });
      persist(true); toast('Settings saved!');
    };
    document.getElementById('bkExp').onclick = exportBackup;
    document.getElementById('bkImp').onclick = () => document.getElementById('bkFile').click();
    document.getElementById('bkFile').onchange = (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed?.settings || !Array.isArray(parsed.services)) return toast('Invalid backup file', 'err');
          db = parsed; persist(true); applyTheme(); updateBadges(); renderSettings(scr); toast('Backup restored!');
        } catch { toast('Invalid JSON file', 'err'); }
      };
      reader.readAsText(f);
    };
    document.getElementById('bkReset').onclick = () => confirmSheet('Reset ALL Data?', 'Saare bills, products, orders & customers delete ho jayenge (44 print services safe rahengi).', () => {
      db = window.PH_DEFAULTS.createDefaultDb(); cart = []; resetCart(); persist(true); applyTheme(); updateBadges(); renderSettings(scr); toast('Reset done!');
    }, 'Yes, Reset');
  }

  async function exportBackup() {
    const filename = `PRINT-HUB-Offline-Backup-${todayIso()}.json`;
    const json = JSON.stringify(db, null, 2);
    if (isNative && plugins.Filesystem && plugins.Share) {
      try {
        await plugins.Filesystem.writeFile({ path: filename, data: json, directory: 'CACHE', encoding: 'utf8' });
        const uri = await plugins.Filesystem.getUri({ path: filename, directory: 'CACHE' });
        await plugins.Share.share({ title: filename, url: uri.uri, dialogTitle: 'Save or Share Backup JSON' });
        return;
      } catch (e) { toast(`Share backup error: ${e.message || e}`, 'warn'); }
    }
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
    toast('Backup downloaded!');
  }

  async function boot() {
    db = loadDb();
    if (db.invoices.length === 0 && db.products.length === 0 && db.customers.length <= 1) {
      await tryRestoreFromNativeFile();
    }
    applyTheme();
    document.querySelectorAll('.bnav-btn').forEach((b) => b.onclick = () => switchTab(b.dataset.tab));
    document.getElementById('btnTopFlex').onclick = () => openFlexSheet();
    document.getElementById('btnTopTheme').onclick = openThemeSheet;
    document.getElementById('cartBar').onclick = openCartSheet;

    // Android hardware Back button closes sheets first before exiting
    if (isNative && plugins.App) {
      plugins.App.addListener('backButton', ({ canGoBack }) => {
        if (document.getElementById('sheetRoot').innerHTML.trim() !== '') {
          closeSheet();
        } else if (activeTab !== 'pos') {
          switchTab('pos');
        } else if (!canGoBack) {
          plugins.App.exitApp();
        }
      });
    }

    switchTab('pos');
  }

  boot();
})();
