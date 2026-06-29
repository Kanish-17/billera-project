/**
 * ============================================================
 * app.js — BillEra Admin Dashboard wiring
 *
 * Connects admin.html sections to the real backend API via
 * the shared BillEra client (api.js).
 *
 * Wired sections:
 *  - Business context (Branch / Financial Year selectors)
 *  - Dashboard (recent invoices, basic KPIs)
 *  - Sale Invoices list
 *  - Create Invoice (customer + item dropdowns, submit)
 *  - Inventory / Items
 *  - Parties (Customers)
 *  - Payments (In / Out)
 *  - Expenses
 *
 * NOTE: This file makes defensive assumptions about response
 * field names (tries both snake_case and camelCase) since the
 * exact controller output wasn't available while wiring this
 * up. If a field renders as "—" or blank, check the browser
 * console for [BillEra] warnings showing the raw object so the
 * pick() list below can be extended with the real key name.
 * ============================================================
 */

(function () {
  // ----------------------------------------------------------
  // HELPERS
  // ----------------------------------------------------------

  // Try multiple possible key names on an object; return first defined.
  function pick(obj, ...keys) {
    if (!obj) return undefined;
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null) return obj[k];
    }
    return undefined;
  }

  function fmtCurrency(value) {
    const n = Number(value);
    if (isNaN(n)) return '₹0';
    return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  function fmtDate(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
  }

  function initials(name) {
    if (!name) return '?';
    return name
      .split(' ')
      .map(w => w[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase();
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function statusBadgeClass(status) {
    const s = (status || '').toLowerCase();
    if (s.includes('paid') && !s.includes('partial')) return 'badge-paid';
    if (s.includes('partial')) return 'badge-partial';
    if (s.includes('overdue')) return 'badge-overdue';
    if (s.includes('sent')) return 'badge-sent';
    if (s.includes('cancel')) return 'badge-cancelled';
    return 'badge-draft';
  }

  function showLoadingRow(tbodyEl, colspan, message = 'Loading…') {
    if (!tbodyEl) return;
    tbodyEl.innerHTML = `<tr><td colspan="${colspan}" style="text-align:center;color:var(--brand-muted);padding:24px">${message}</td></tr>`;
  }

  function showErrorRow(tbodyEl, colspan, err) {
    if (!tbodyEl) return;
    const msg = err && err.message ? err.message : 'Failed to load data';
    tbodyEl.innerHTML = `<tr><td colspan="${colspan}" style="text-align:center;color:var(--brand-danger);padding:24px"><i class="ti ti-alert-circle"></i> ${escapeHtml(msg)}</td></tr>`;
  }

  // ----------------------------------------------------------
  // BUSINESS CONTEXT — Branches & Financial Years
  // ----------------------------------------------------------
  let branchesCache = [];
  let financialYearsCache = [];

  async function loadContextSelectors() {
    const branchSel = document.getElementById('branchSel');
    const fySel = document.getElementById('fySel');
    if (!branchSel || !fySel) return;

    try {
      const branchRes = await BillEra.get('/branches');
      branchesCache = branchRes.data || [];

      branchSel.innerHTML = '';
      branchesCache.forEach(b => {
        const id = pick(b, 'id', 'branchId', 'branch_id');
        const name = pick(b, 'name', 'branchName', 'branch_name') || 'Branch';
        const city = pick(b, 'city');
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = city ? `${name} — ${city}` : name;
        branchSel.appendChild(opt);
      });

      // Restore previously selected branch, or default to first
      const ctx = BillEra.getContext();
      if (ctx.branchId && branchesCache.some(b => String(pick(b, 'id', 'branchId', 'branch_id')) === String(ctx.branchId))) {
        branchSel.value = ctx.branchId;
      } else if (branchesCache.length > 0) {
        branchSel.value = pick(branchesCache[0], 'id', 'branchId', 'branch_id');
        BillEra.setContext({ branchId: branchSel.value });
      }

      await loadFinancialYears(fySel);

      branchSel.addEventListener('change', async () => {
        BillEra.setContext({ branchId: branchSel.value, financialYearId: '' });
        await loadFinancialYears(fySel);
        refreshActiveSection();
      });

      fySel.addEventListener('change', () => {
        BillEra.setContext({ financialYearId: fySel.value });
        refreshActiveSection();
      });
    } catch (err) {
      console.warn('[BillEra] Failed to load branches', err);
    }
  }

  async function loadFinancialYears(fySel) {
    try {
      const fyRes = await BillEra.get('/financial-years');
      financialYearsCache = fyRes.data || [];

      fySel.innerHTML = '';
      financialYearsCache.forEach(fy => {
        const id = pick(fy, 'id', 'financialYearId', 'financial_year_id');
        const label = pick(fy, 'label', 'name', 'year_label') ||
          `${pick(fy, 'startDate', 'start_date') || ''} – ${pick(fy, 'endDate', 'end_date') || ''}`;
        const status = pick(fy, 'status');
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = status === 'active' ? `${label} (Active)` : label;
        fySel.appendChild(opt);
      });

      const ctx = BillEra.getContext();
      if (ctx.financialYearId && financialYearsCache.some(fy => String(pick(fy, 'id', 'financialYearId', 'financial_year_id')) === String(ctx.financialYearId))) {
        fySel.value = ctx.financialYearId;
      } else {
        const active = financialYearsCache.find(fy => pick(fy, 'status') === 'active') || financialYearsCache[0];
        if (active) {
          fySel.value = pick(active, 'id', 'financialYearId', 'financial_year_id');
          BillEra.setContext({ financialYearId: fySel.value });
        }
      }
    } catch (err) {
      console.warn('[BillEra] Failed to load financial years', err);
    }
  }

  // Re-load whichever section is currently visible after context changes
  function refreshActiveSection() {
    const active = document.querySelector('.section.active');
    if (!active) return;
    const id = active.id.replace('sec-', '');
    loadSection(id);
  }

  // ----------------------------------------------------------
  // SALE INVOICES LIST (sec-invoices + dashboard recent invoices)
  // ----------------------------------------------------------
  let invoicesCache = [];

  async function loadInvoices() {
    const tbody = document.querySelector('#sec-invoices table.data-table tbody');
    if (tbody) showLoadingRow(tbody, 9);

    try {
      const res = await BillEra.get('/invoices/sale');
      invoicesCache = res.data || [];

      if (tbody) renderInvoicesTable(tbody, invoicesCache);
      renderDashboardRecentInvoices(invoicesCache.slice(0, 5));
      renderInvoiceTotals(invoicesCache);
    } catch (err) {
      console.warn('[BillEra] Failed to load invoices', err);
      if (tbody) showErrorRow(tbody, 9, err);
    }
  }

  function renderInvoicesTable(tbody, invoices) {
    if (!invoices.length) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:var(--brand-muted);padding:24px">No invoices found for this branch / financial year.</td></tr>`;
      return;
    }

    tbody.innerHTML = invoices.map(inv => {
      const number = pick(inv, 'invoiceNumber', 'invoice_number', 'number') || '—';
      const partyName = pick(inv, 'partyName', 'party_name', 'customerName', 'customer_name') || 'Unknown';
      const invDate = pick(inv, 'invoiceDate', 'invoice_date', 'date');
      const dueDate = pick(inv, 'dueDate', 'due_date');
      const total = pick(inv, 'totalAmount', 'total_amount', 'grandTotal', 'grand_total', 'total') || 0;
      const paid = pick(inv, 'paidAmount', 'paid_amount', 'amountPaid', 'amount_paid') || 0;
      const outstanding = pick(inv, 'outstandingAmount', 'outstanding_amount', 'balanceAmount', 'balance_amount');
      const outstandingVal = outstanding !== undefined ? outstanding : (Number(total) - Number(paid));
      const status = pick(inv, 'status') || 'draft';
      const id = pick(inv, 'id', 'invoiceId', 'invoice_id');

      return `
        <tr>
          <td style="color:var(--brand-cyan);font-family:monospace;font-size:12px">${escapeHtml(number)}</td>
          <td><div class="party-cell"><div class="party-avatar">${escapeHtml(initials(partyName))}</div><div class="party-name">${escapeHtml(partyName)}</div></div></td>
          <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(invDate)}</td>
          <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(dueDate)}</td>
          <td class="amount amount-sm">${fmtCurrency(total)}</td>
          <td class="amount amount-sm amount-green">${fmtCurrency(paid)}</td>
          <td class="amount amount-sm ${Number(outstandingVal) > 0 ? 'amount-red' : ''}">${fmtCurrency(outstandingVal)}</td>
          <td><span class="status-badge ${statusBadgeClass(status)}">${escapeHtml(status)}</span></td>
          <td><div style="display:flex;gap:6px">
            <button class="btn btn-outline" style="padding:4px 8px;font-size:11px" onclick="BillEraApp.downloadInvoicePdf('${id}')" title="Download PDF"><i class="ti ti-file-download"></i></button>
            ${status === 'draft' ? `<button class="btn btn-outline" style="padding:4px 8px;font-size:11px" onclick="BillEraApp.sendInvoiceNow('${id}')" title="Send to customer"><i class="ti ti-send"></i></button>` : ''}
          </div></td>
        </tr>`;
    }).join('');
  }

  function renderDashboardRecentInvoices(invoices) {
    const tbody = document.querySelector('#sec-dashboard table.data-table tbody');
    if (!tbody) return;

    if (!invoices.length) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--brand-muted);padding:24px">No recent invoices.</td></tr>`;
      return;
    }

    tbody.innerHTML = invoices.map(inv => {
      const number = pick(inv, 'invoiceNumber', 'invoice_number', 'number') || '—';
      const partyName = pick(inv, 'partyName', 'party_name', 'customerName', 'customer_name') || 'Unknown';
      const invDate = pick(inv, 'invoiceDate', 'invoice_date', 'date');
      const total = pick(inv, 'totalAmount', 'total_amount', 'grandTotal', 'grand_total', 'total') || 0;
      const status = pick(inv, 'status') || 'draft';

      return `
        <tr>
          <td style="color:var(--brand-cyan);font-size:12px;font-family:monospace">${escapeHtml(number)}</td>
          <td><div class="party-cell"><div class="party-avatar">${escapeHtml(initials(partyName))}</div><div><div class="party-name">${escapeHtml(partyName)}</div></div></div></td>
          <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(invDate)}</td>
          <td><span class="amount amount-sm">${fmtCurrency(total)}</span></td>
          <td><span class="status-badge ${statusBadgeClass(status)}">${escapeHtml(status)}</span></td>
        </tr>`;
    }).join('');
  }

  function renderInvoiceTotals(invoices) {
    const actionRow = document.querySelector('#sec-invoices .action-row');
    if (!actionRow) return;

    let total = 0, paid = 0;
    invoices.forEach(inv => {
      total += Number(pick(inv, 'totalAmount', 'total_amount', 'grandTotal', 'grand_total', 'total') || 0);
      paid += Number(pick(inv, 'paidAmount', 'paid_amount', 'amountPaid', 'amount_paid') || 0);
    });
    const outstanding = total - paid;

    const valueEls = actionRow.querySelectorAll('.amount.amount-md');
    if (valueEls[0]) valueEls[0].textContent = fmtCurrency(total);
    if (valueEls[1]) valueEls[1].textContent = fmtCurrency(paid);
    if (valueEls[2]) valueEls[2].textContent = fmtCurrency(outstanding);

    // Also update dashboard "Total Sales" and "Outstanding Receivables" KPIs
    const kpiCards = document.querySelectorAll('#sec-dashboard .kpi-card .kpi-value');
    if (kpiCards[0]) kpiCards[0].textContent = fmtCurrency(total);
    if (kpiCards[1]) kpiCards[1].textContent = fmtCurrency(outstanding);
  }

  async function downloadInvoicePdf(id) {
    try {
      const ctx = BillEra.getContext();
      const params = new URLSearchParams();
      if (ctx.branchId) params.set('branch_id', ctx.branchId);
      if (ctx.financialYearId) params.set('financial_year_id', ctx.financialYearId);

      const token = BillEra.getAccessToken();
      const response = await fetch(`${BillEra.API_BASE_URL}/invoices/sale/${id}/pdf?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });

      if (!response.ok) {
        let msg = 'Failed to download PDF';
        try {
          const json = await response.json();
          msg = json.message || msg;
        } catch {}
        alert(msg);
        return;
      }

      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      console.warn('[BillEra] Failed to download invoice PDF', err);
      alert('Failed to download PDF: ' + (err.message || 'Unknown error'));
    }
  }

  async function sendInvoiceNow(id) {
    if (!confirm('Send this invoice to the customer by email now?')) return;
    try {
      const res = await BillEra.post(`/invoices/sale/${id}/send`, {});
      const dispatch = res.data && res.data.email_dispatch;
      if (dispatch && dispatch.sent) {
        alert('Invoice emailed to the customer successfully.');
      } else {
        alert('Invoice marked as sent.' + (dispatch && dispatch.reason ? '\n' + dispatch.reason : ''));
      }
      loadSection('invoices', true);
    } catch (err) {
      console.warn('[BillEra] Failed to send invoice', err);
      alert(err.message || 'Failed to send invoice');
    }
  }

  // ----------------------------------------------------------
  // ITEMS / INVENTORY (sec-inventory + create_invoice dropdowns)
  // ----------------------------------------------------------
  let itemsCache = [];

  async function loadItems() {
    const listEl = document.querySelector('#sec-inventory .card-body');
    try {
      const res = await BillEra.get('/items');
      itemsCache = res.data || [];

      if (listEl) renderItemsList(listEl, itemsCache);
      updateInventoryKpis(itemsCache);
      populateInvoiceItemDropdowns(itemsCache);
    } catch (err) {
      console.warn('[BillEra] Failed to load items', err);
      if (listEl) listEl.innerHTML = `<div style="padding:24px;text-align:center;color:var(--brand-danger)"><i class="ti ti-alert-circle"></i> ${escapeHtml(err.message || 'Failed to load items')}</div>`;
    }
  }

  function renderItemsList(container, items) {
    if (!items.length) {
      container.innerHTML = `<div class="empty-state" style="padding:24px"><i class="ti ti-packages"></i><p>No items yet. Click <strong>Add Item</strong> to create your first item.</p></div>`;
      return;
    }

    // Store items by ID for lookup when edit/delete is clicked
    window._itemsMap = {};
    items.forEach(item => {
      const id = pick(item, 'id', 'itemId', 'item_id');
      if (id) window._itemsMap[id] = item;
    });

    container.innerHTML = items.map(item => {
      const id = pick(item, 'id', 'itemId', 'item_id');
      const name = pick(item, 'name', 'itemName', 'item_name') || 'Unnamed item';
      const sku = pick(item, 'sku', 'itemCode', 'item_code') || '—';
      const hsn = pick(item, 'hsnSacCode', 'hsn_sac_code', 'hsnCode', 'hsn_code', 'hsn') || '—';
      const gstRate = pick(item, 'gstRate', 'gst_rate', 'taxRate', 'tax_rate');
      const stockQty = pick(item, 'currentStock', 'current_stock', 'stockQty', 'stock_qty', 'quantity');
      const reorderLevel = pick(item, 'reorderLevel', 'reorder_level');
      const unit = pick(item, 'unit', 'uom') || 'Nos';
      const salePrice = pick(item, 'salePrice', 'sale_price') || '';

      const qtyNum = Number(stockQty);
      const reorderNum = Number(reorderLevel);
      const isLow = !isNaN(qtyNum) && !isNaN(reorderNum) && qtyNum <= reorderNum;

      return `
        <div class="stock-item" style="padding:12px 20px">
          <div class="stock-icon" style="background:rgba(124,58,237,0.15);color:var(--brand-purple-light)"><i class="ti ti-box"></i></div>
          <div><div class="stock-name">${escapeHtml(name)}</div><div class="stock-sku">SKU: ${escapeHtml(sku)} · HSN ${escapeHtml(hsn)}${gstRate !== undefined ? ' · ' + escapeHtml(gstRate) + '% GST' : ''}${salePrice ? ' · ₹' + salePrice : ''}</div></div>
          <div style="margin-left:auto;text-align:right;display:flex;align-items:center;gap:10px">
            <div>
              <div class="stock-qty ${isLow ? 'stock-low' : 'stock-ok'}">${stockQty !== undefined ? escapeHtml(stockQty) : '—'} ${escapeHtml(unit)}${isLow ? ' ⚠' : ''}</div>
              <div style="font-size:10px;color:var(--brand-muted)">${reorderLevel !== undefined ? 'Reorder: ' + escapeHtml(reorderLevel) : ''}</div>
            </div>
            <button class="btn btn-outline be-edit-item" style="padding:4px 8px;font-size:11px" data-id="${escapeHtml(id)}" title="Edit"><i class="ti ti-edit"></i></button>
            <button class="btn btn-outline be-delete-item" style="padding:4px 8px;font-size:11px;color:var(--brand-danger)" data-id="${escapeHtml(id)}" data-name="${escapeHtml(name)}" title="Delete"><i class="ti ti-trash"></i></button>
          </div>
        </div>`;
    }).join('');

    // Wire click handlers after rendering
    container.querySelectorAll('.be-edit-item').forEach(btn => {
      btn.addEventListener('click', () => editItem(window._itemsMap[btn.dataset.id]));
    });
    container.querySelectorAll('.be-delete-item').forEach(btn => {
      btn.addEventListener('click', () => deleteItem(btn.dataset.id, btn.dataset.name));
    });
  }

  function updateInventoryKpis(items) {
    const kpis = document.querySelectorAll('#sec-inventory .kpi-grid .kpi-value');
    if (!kpis.length) return;

    const total = items.length;
    let lowStock = 0;
    items.forEach(item => {
      const qty = Number(pick(item, 'stockQty', 'stock_qty', 'currentStock', 'current_stock', 'quantity'));
      const reorder = Number(pick(item, 'reorderLevel', 'reorder_level'));
      if (!isNaN(qty) && !isNaN(reorder) && qty <= reorder) lowStock++;
    });

    if (kpis[0]) kpis[0].textContent = total;
    if (kpis[1]) kpis[1].textContent = lowStock + ' Items';
    // Warehouses (kpis[2]) and Stock Value (kpis[3]) left as-is — not derivable
    // from /items alone without /stock/summary aggregation.
  }

  function populateInvoiceItemDropdowns(items) {
    // The create_invoice line-item rows currently use plain <input> fields
    // for item name. We add a datalist so users can pick from real items
    // while keeping the existing free-text layout intact.
    let datalist = document.getElementById('billera-items-datalist');
    if (!datalist) {
      datalist = document.createElement('datalist');
      datalist.id = 'billera-items-datalist';
      document.body.appendChild(datalist);
    }
    datalist.innerHTML = items.map(item => {
      const name = pick(item, 'name', 'itemName', 'item_name') || '';
      return `<option value="${escapeHtml(name)}"></option>`;
    }).join('');

    document.querySelectorAll('#invoiceItems tr td:first-child input').forEach(inp => {
      inp.setAttribute('list', 'billera-items-datalist');
    });
  }

  // ----------------------------------------------------------
  // PARTIES (Customers)
  // ----------------------------------------------------------
  let partiesCache = [];

  async function loadParties() {
    const tbody = document.querySelector('#ptab-customers table.data-table tbody');
    if (tbody) showLoadingRow(tbody, 6);

    try {
      const res = await BillEra.get('/parties');
      partiesCache = res.data || [];

      if (tbody) renderPartiesTable(tbody, partiesCache);
      populateInvoicePartyDropdown(partiesCache);
    } catch (err) {
      console.warn('[BillEra] Failed to load parties', err);
      if (tbody) showErrorRow(tbody, 6, err);
    }
  }

  function renderPartiesTable(tbody, parties) {
    const customers = parties.filter(p => {
      const type = (pick(p, 'partyType', 'party_type', 'type') || '').toLowerCase();
      return !type || type.includes('customer');
    });

    if (!customers.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--brand-muted);padding:24px">No customers yet. Click <strong>Add Party</strong> to create one.</td></tr>`;
      return;
    }

    tbody.innerHTML = customers.map(p => {
      const id = pick(p, 'id', 'partyId', 'party_id');
      const name = pick(p, 'name', 'partyName', 'party_name', 'displayName', 'display_name') || 'Unnamed';
      const location = [pick(p, 'city'), pick(p, 'state')].filter(Boolean).join(', ') || '—';
      const gstin = pick(p, 'gstin', 'gstIn') || '—';
      const mobile = pick(p, 'mobile', 'phone', 'contactNumber', 'contact_number') || '—';
      const creditLimit = pick(p, 'creditLimit', 'credit_limit');
      const outstanding = pick(p, 'outstandingAmount', 'outstanding_amount', 'balance');
      const status = (pick(p, 'status') || 'active').toLowerCase();

      return `
        <tr>
          <td><div class="party-cell"><div class="party-avatar">${escapeHtml(initials(name))}</div><div><div class="party-name">${escapeHtml(name)}</div><div class="party-gstin">${escapeHtml(location)}</div></div></div></td>
          <td style="font-family:monospace;font-size:11px;color:var(--brand-muted)">${escapeHtml(gstin)}</td>
          <td style="font-size:12px;color:var(--brand-muted)">${escapeHtml(mobile)}</td>
          <td class="amount amount-sm">${creditLimit !== undefined ? fmtCurrency(creditLimit) : '—'}</td>
          <td class="amount amount-sm ${Number(outstanding) > 0 ? 'amount-red' : 'amount-green'}">${outstanding !== undefined ? fmtCurrency(outstanding) : '₹0'}</td>
          <td><span class="chip ${status === 'active' ? 'chip-green' : 'chip-cyan'}"><i class="ti ti-check" style="font-size:10px"></i> ${escapeHtml(status)}</span></td>
          <td><div style="display:flex;gap:6px">
            <button class="btn btn-outline be-edit-party" style="padding:4px 8px;font-size:11px" data-id="${escapeHtml(id)}" title="Edit"><i class="ti ti-edit"></i></button>
            <button class="btn btn-outline be-delete-party" style="padding:4px 8px;font-size:11px;color:var(--brand-danger)" data-id="${escapeHtml(id)}" data-name="${escapeHtml(name)}" title="Delete"><i class="ti ti-trash"></i></button>
          </div></td>
        </tr>`;
    }).join('');

    // Store parties by ID and wire click handlers
    window._partiesMap = {};
    customers.forEach(p => {
      const id = pick(p, 'id', 'partyId', 'party_id');
      if (id) window._partiesMap[id] = p;
    });
    tbody.querySelectorAll('.be-edit-party').forEach(btn => {
      btn.addEventListener('click', () => editParty(window._partiesMap[btn.dataset.id]));
    });
    tbody.querySelectorAll('.be-delete-party').forEach(btn => {
      btn.addEventListener('click', () => deleteParty(btn.dataset.id, btn.dataset.name));
    });

    // Update tab label count
    const tab = document.querySelector('.tab[onclick*="ptab-customers"]');
    if (tab) tab.textContent = `Customers (${customers.length})`;
  }

  function populateInvoicePartyDropdown(parties) {
    const select = document.getElementById('invPartySelect');
    if (!select) return;

    const customers = parties.filter(p => {
      const type = (pick(p, 'partyType', 'party_type', 'type') || '').toLowerCase();
      return !type || type.includes('customer');
    });

    select.innerHTML = '<option value="">— Select Customer —</option>' + customers.map(p => {
      const id = pick(p, 'id', 'partyId', 'party_id');
      const name = pick(p, 'name', 'partyName', 'party_name', 'displayName', 'display_name') || 'Unnamed';
      const gstin = pick(p, 'gstin', 'gstIn');
      return `<option value="${escapeHtml(id)}">${escapeHtml(name)}${gstin ? ' (' + escapeHtml(gstin) + ')' : ''}</option>`;
    }).join('');
  }

  // ----------------------------------------------------------
  // PAYMENTS (In / Out)
  // ----------------------------------------------------------
  async function loadPayments() {
    const inTbody = document.querySelector('#paytab-in table.data-table tbody');
    const outTbody = document.querySelector('#paytab-out table.data-table tbody');

    if (inTbody) showLoadingRow(inTbody, 7);
    if (outTbody) showLoadingRow(outTbody, 6);

    try {
      const [inRes, outRes] = await Promise.all([
        BillEra.get('/payments/in'),
        BillEra.get('/payments/out')
      ]);

      if (inTbody) renderPaymentsIn(inTbody, inRes.data || []);
      if (outTbody) renderPaymentsOut(outTbody, outRes.data || []);
    } catch (err) {
      console.warn('[BillEra] Failed to load payments', err);
      if (inTbody) showErrorRow(inTbody, 7, err);
      if (outTbody) showErrorRow(outTbody, 6, err);
    }
  }

  function renderPaymentsIn(tbody, payments) {
    if (!payments.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--brand-muted);padding:24px">No receipts recorded yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = payments.map(p => {
      const receiptNo = pick(p, 'receiptNumber', 'receipt_number', 'number') || '—';
      const partyName = pick(p, 'partyName', 'party_name') || 'Unknown';
      const date = pick(p, 'paymentDate', 'payment_date', 'date');
      const amount = pick(p, 'amount') || 0;
      const mode = pick(p, 'paymentMode', 'payment_mode', 'mode') || '—';
      const invoiceNumber = pick(p, 'invoiceNumber', 'invoice_number', 'linkedInvoice', 'linked_invoice') || '—';
      const status = pick(p, 'status') || 'completed';

      return `
        <tr>
          <td style="color:var(--brand-cyan);font-family:monospace;font-size:12px">${escapeHtml(receiptNo)}</td>
          <td><div class="party-cell"><div class="party-avatar">${escapeHtml(initials(partyName))}</div><div class="party-name">${escapeHtml(partyName)}</div></div></td>
          <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(date)}</td>
          <td class="amount amount-sm amount-green">${fmtCurrency(amount)}</td>
          <td><span class="chip chip-cyan" style="font-size:10px">${escapeHtml(mode)}</span></td>
          <td style="font-family:monospace;font-size:11px;color:var(--brand-cyan)">${escapeHtml(invoiceNumber)}</td>
          <td><span class="status-badge ${statusBadgeClass(status)}">${escapeHtml(status)}</span></td>
        </tr>`;
    }).join('');
  }

  function renderPaymentsOut(tbody, payments) {
    if (!payments.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--brand-muted);padding:24px">No disbursements recorded yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = payments.map(p => {
      const payNo = pick(p, 'paymentNumber', 'payment_number', 'number') || '—';
      const vendorName = pick(p, 'partyName', 'party_name', 'vendorName', 'vendor_name') || 'Unknown';
      const date = pick(p, 'paymentDate', 'payment_date', 'date');
      const amount = pick(p, 'amount') || 0;
      const mode = pick(p, 'paymentMode', 'payment_mode', 'mode') || '—';
      const status = pick(p, 'status') || 'completed';

      return `
        <tr>
          <td style="color:var(--brand-cyan);font-family:monospace;font-size:12px">${escapeHtml(payNo)}</td>
          <td><div class="party-cell"><div class="party-avatar" style="color:var(--brand-cyan)">${escapeHtml(initials(vendorName))}</div><div class="party-name">${escapeHtml(vendorName)}</div></div></td>
          <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(date)}</td>
          <td class="amount amount-sm amount-red">${fmtCurrency(amount)}</td>
          <td><span class="chip chip-purple" style="font-size:10px">${escapeHtml(mode)}</span></td>
          <td><span class="status-badge ${statusBadgeClass(status)}">${escapeHtml(status)}</span></td>
        </tr>`;
    }).join('');
  }

  // ----------------------------------------------------------
  // EXPENSES
  // ----------------------------------------------------------
  async function loadExpenses() {
    const tbody = document.querySelector('#sec-expenses table.data-table tbody');
    if (tbody) showLoadingRow(tbody, 8);

    try {
      const res = await BillEra.get('/expenses');
      const expenses = res.data || [];
      if (tbody) renderExpensesTable(tbody, expenses);
    } catch (err) {
      console.warn('[BillEra] Failed to load expenses', err);
      if (tbody) showErrorRow(tbody, 8, err);
    }
  }

  function renderExpensesTable(tbody, expenses) {
    if (!expenses.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--brand-muted);padding:24px">No expenses recorded yet. Click <strong>Add Expense</strong> to record one.</td></tr>`;
      return;
    }

    tbody.innerHTML = expenses.map(e => {
      const date = pick(e, 'expenseDate', 'expense_date', 'date');
      const category = pick(e, 'category', 'categoryName', 'category_name') || '—';
      const vendor = pick(e, 'vendorName', 'vendor_name', 'partyName', 'party_name') || '—';
      const amount = pick(e, 'amount') || 0;
      const gstRate = pick(e, 'gstRate', 'gst_rate');
      const gstAmount = pick(e, 'gstAmount', 'gst_amount');
      const itcEligible = pick(e, 'itcEligible', 'itc_eligible');
      const mode = pick(e, 'paymentMode', 'payment_mode', 'mode') || '—';

      let gstCell = 'Nil';
      if (gstRate !== undefined) {
        gstCell = `${escapeHtml(gstRate)}%${gstAmount !== undefined ? ' (' + fmtCurrency(gstAmount) + ')' : ''}`;
      }

      let itcCell = '<span class="status-badge badge-cancelled" style="font-size:10px">N/A</span>';
      if (itcEligible === true || itcEligible === 'true') {
        itcCell = '<span class="status-badge badge-sent" style="font-size:10px">Eligible</span>';
      } else if (itcEligible === false || itcEligible === 'false') {
        itcCell = '<span class="status-badge badge-cancelled" style="font-size:10px">Not Eligible</span>';
      }

      return `
        <tr>
          <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(date)}</td>
          <td><span class="chip chip-purple" style="font-size:10px">${escapeHtml(category)}</span></td>
          <td><div class="party-name" style="font-size:13px">${escapeHtml(vendor)}</div></td>
          <td class="amount amount-sm amount-red">${fmtCurrency(amount)}</td>
          <td style="font-size:12px;color:var(--brand-muted)">${gstCell}</td>
          <td>${itcCell}</td>
          <td style="font-size:12px;color:var(--brand-muted)">${escapeHtml(mode)}</td>
          <td><i class="ti ti-paperclip" style="color:var(--brand-muted)"></i></td>
        </tr>`;
    }).join('');
  }

  // ----------------------------------------------------------
  // SECTION LOADER — maps showSection() targets to data loaders
  // ----------------------------------------------------------
  // ----------------------------------------------------------
  // PURCHASE INVOICES
  // ----------------------------------------------------------
  async function loadPurchaseInvoices() {
    const tbody = document.getElementById('purchaseInvoicesTbody');
    if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--brand-muted);padding:24px">Loading…</td></tr>`;

    try {
      const res = await BillEra.get('/purchase-invoices');
      const invoices = res.data || [];
      if (tbody) renderPurchaseInvoicesTable(tbody, invoices);
      updatePurchaseKpis(invoices);
    } catch (err) {
      console.warn('[BillEra] Failed to load purchase invoices', err);
      if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--brand-danger);padding:24px"><i class="ti ti-alert-circle"></i> ${escapeHtml(err.message || 'Failed to load')}</td></tr>`;
    }
  }

  function renderPurchaseInvoicesTable(tbody, invoices) {
    if (!invoices.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--brand-muted);padding:24px">No purchase invoices yet. Click <strong>New Purchase</strong> to add your first vendor bill.</td></tr>`;
      return;
    }

    tbody.innerHTML = invoices.map(inv => {
      const number = pick(inv, 'invoiceNumber', 'invoice_number') || '—';
      const vendorName = pick(inv, 'partyName', 'party_name') || 'Unknown';
      const vendorInvNo = pick(inv, 'vendorInvoiceNumber', 'vendor_invoice_number') || '—';
      const date = pick(inv, 'invoiceDate', 'invoice_date', 'date');
      const total = pick(inv, 'totalAmount', 'total_amount') || 0;
      const outstanding = pick(inv, 'outstandingAmount', 'outstanding_amount') || 0;
      const status = pick(inv, 'status') || 'draft';
      const id = pick(inv, 'id');

      return `
        <tr>
          <td style="color:var(--brand-cyan);font-family:monospace;font-size:12px">${escapeHtml(number)}</td>
          <td><div class="party-cell"><div class="party-avatar" style="color:var(--brand-cyan)">${escapeHtml(initials(vendorName))}</div><div class="party-name">${escapeHtml(vendorName)}</div></div></td>
          <td style="font-size:12px;color:var(--brand-muted);font-family:monospace">${escapeHtml(vendorInvNo)}</td>
          <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(date)}</td>
          <td class="amount amount-sm">${fmtCurrency(total)}</td>
          <td class="amount amount-sm ${Number(outstanding) > 0 ? 'amount-red' : 'amount-green'}">${fmtCurrency(outstanding)}</td>
          <td><span class="status-badge ${statusBadgeClass(status)}">${escapeHtml(status)}</span></td>
          <td><div style="display:flex;gap:6px">
            ${status === 'draft' ? `<button class="btn btn-outline" style="padding:4px 8px;font-size:11px;color:var(--brand-cyan)" data-purchase-id="${id}" title="Mark Received"><i class="ti ti-check"></i></button>` : ''}
            ${status === 'draft' ? `<button class="btn btn-outline" style="padding:4px 8px;font-size:11px;color:var(--brand-danger)" data-delete-purchase-id="${id}" title="Delete"><i class="ti ti-trash"></i></button>` : ''}
          </div></td>
        </tr>`;
    }).join('');

    tbody.querySelectorAll('[data-purchase-id]').forEach(btn => {
      btn.addEventListener('click', () => receivePurchaseInvoice(btn.dataset.purchaseId));
    });
    tbody.querySelectorAll('[data-delete-purchase-id]').forEach(btn => {
      btn.addEventListener('click', () => deletePurchaseInvoice(btn.dataset.deletePurchaseId));
    });
  }

  function updatePurchaseKpis(invoices) {
    let total = 0, outstanding = 0, received = 0;
    invoices.forEach(inv => {
      total += Number(pick(inv, 'totalAmount', 'total_amount') || 0);
      outstanding += Number(pick(inv, 'outstandingAmount', 'outstanding_amount') || 0);
      if ((pick(inv, 'status') || '') === 'received') received++;
    });
    const totalEl = document.getElementById('purKpiTotal');
    const outEl = document.getElementById('purKpiOutstanding');
    const recEl = document.getElementById('purKpiReceived');
    if (totalEl) totalEl.textContent = fmtCurrency(total);
    if (outEl) outEl.textContent = fmtCurrency(outstanding);
    if (recEl) recEl.textContent = received;
  }

  async function receivePurchaseInvoice(id) {
    if (!confirm('Mark this purchase bill as received? Stock has already been added.')) return;
    try {
      await BillEra.post(`/purchase-invoices/${id}/receive`, {});
      loadSection('purchase', true);
    } catch (err) {
      alert('Failed: ' + (err.message || 'Unknown error'));
    }
  }

  async function deletePurchaseInvoice(id) {
    if (!confirm('Delete this draft purchase bill? This cannot be undone.')) return;
    try {
      await BillEra.del(`/purchase-invoices/${id}`);
      loadSection('purchase', true);
    } catch (err) {
      alert('Failed to delete: ' + (err.message || 'Unknown error'));
    }
  }

  function wirePurchaseInvoiceForm() {
    const newBtn = document.getElementById('btnNewPurchase');
    if (newBtn) newBtn.addEventListener('click', openNewPurchaseModal);

    const submitBtn = document.getElementById('btnSubmitPurchase');
    if (submitBtn) submitBtn.addEventListener('click', submitPurchaseInvoice);

    const addRowBtn = document.getElementById('btnAddPurLine');
    if (addRowBtn) addRowBtn.addEventListener('click', addPurchaseLineRow);

    const dateInput = document.getElementById('purDate');
    if (dateInput) dateInput.value = new Date().toISOString().slice(0, 10);

    const backdrop = document.getElementById('modalNewPurchase');
    if (backdrop) backdrop.addEventListener('click', e => { if (e.target === backdrop) closeModal('modalNewPurchase'); });
  }

  async function openNewPurchaseModal() {
    const select = document.getElementById('purVendorSelect');
    if (select && select.options.length <= 1) {
      try {
        const res = await BillEra.get('/parties');
        const vendors = (res.data || []).filter(p => {
          const type = (pick(p, 'partyType', 'party_type', 'type') || '').toLowerCase();
          return !type || type.includes('vendor') || type.includes('supplier') || type.includes('customer');
        });
        select.innerHTML = '<option value="">— Select Vendor —</option>' + vendors.map(p => {
          const id = pick(p, 'id', 'partyId', 'party_id');
          const name = pick(p, 'name', 'partyName', 'party_name') || 'Unnamed';
          return `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`;
        }).join('');
      } catch (err) { console.warn('[BillEra] Failed to load vendors', err); }
    }
    openModal('modalNewPurchase');
  }

  function addPurchaseLineRow() {
    const tbody = document.getElementById('purLineItems');
    if (!tbody) return;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="padding:4px"><input class="form-input" style="width:100%" placeholder="Item name…" list="billera-items-datalist"></td>
      <td style="padding:4px"><input class="form-input" style="width:100%"></td>
      <td style="padding:4px"><input class="form-input" style="width:100%" type="number" value="1"></td>
      <td style="padding:4px"><input class="form-input" style="width:100%" value="Nos"></td>
      <td style="padding:4px"><input class="form-input" style="width:100%" type="number" step="0.01"></td>
      <td style="padding:4px"><input class="form-input" style="width:100%" type="number" value="0"></td>
      <td style="padding:4px"><input class="form-input" style="width:100%" type="number" value="18"></td>
      <td style="padding:4px"><button style="background:none;border:none;color:var(--brand-danger);cursor:pointer;font-size:14px" onclick="this.closest('tr').remove()"><i class="ti ti-trash"></i></button></td>`;
    tbody.appendChild(tr);
    tr.querySelector('input').focus();
  }

  async function submitPurchaseInvoice() {
    const errEl = document.getElementById('purchaseFormError');
    errEl.textContent = '';

    const partyId = document.getElementById('purVendorSelect').value;
    const invoiceDate = document.getElementById('purDate').value;
    const dueDate = document.getElementById('purDueDate').value;
    const vendorInvoiceNo = document.getElementById('purVendorInvoiceNo').value.trim();
    const placeOfSupply = document.getElementById('purPlaceOfSupply').value;
    const paymentMode = document.getElementById('purPaymentMode').value;
    const notes = document.getElementById('purNotes').value.trim();

    if (!partyId) { errEl.textContent = 'Please select a vendor.'; return; }
    if (!invoiceDate) { errEl.textContent = 'Please set the bill date.'; return; }

    const items = [];
    document.querySelectorAll('#purLineItems tr').forEach(row => {
      const inputs = row.querySelectorAll('input');
      if (inputs.length < 6) return;
      const name = inputs[0].value.trim();
      if (!name) return;
      items.push({
        item_name: name,
        hsn_sac_code: inputs[1].value.trim(),
        quantity: Number(inputs[2].value) || 1,
        unit: inputs[3].value.trim() || 'Nos',
        rate: Number(inputs[4].value) || 0,
        discount_percent: Number(inputs[5].value) || 0,
        gst_rate: Number(inputs[6] ? inputs[6].value : 0) || 0
      });
    });

    if (!items.length) { errEl.textContent = 'Please add at least one line item.'; return; }

    const btn = document.getElementById('btnSubmitPurchase');
    btn.disabled = true;
    btn.textContent = 'Saving…';

    try {
      const res = await BillEra.post('/purchase-invoices', {
        party_id: partyId,
        invoice_date: invoiceDate,
        due_date: dueDate || undefined,
        vendor_invoice_number: vendorInvoiceNo || undefined,
        place_of_supply: placeOfSupply,
        payment_mode: paymentMode,
        notes: notes || undefined,
        items
      });
      const number = res.data && res.data.invoice_number;
      alert('Purchase bill saved' + (number ? ': ' + number : '.'));
      closeModal('modalNewPurchase');
      document.getElementById('purLineItems').innerHTML = `<tr>
        <td style="padding:4px"><input class="form-input" style="width:100%" placeholder="Item name…" list="billera-items-datalist"></td>
        <td style="padding:4px"><input class="form-input" style="width:100%"></td>
        <td style="padding:4px"><input class="form-input" style="width:100%" type="number" value="1"></td>
        <td style="padding:4px"><input class="form-input" style="width:100%" value="Nos"></td>
        <td style="padding:4px"><input class="form-input" style="width:100%" type="number" step="0.01"></td>
        <td style="padding:4px"><input class="form-input" style="width:100%" type="number" value="0"></td>
        <td style="padding:4px"><input class="form-input" style="width:100%" type="number" value="18"></td>
        <td style="padding:4px"></td>
      </tr>`;
      loadSection('purchase', true);
    } catch (err) {
      console.warn('[BillEra] Failed to save purchase invoice', err);
      let msg = err.message || 'Failed to save';
      if (err.errors) msg += ' — ' + Object.entries(err.errors).map(([k, v]) => `${k}: ${v}`).join(', ');
      errEl.textContent = msg;
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="ti ti-plus"></i> Save Purchase Bill';
    }
  }

  const sectionLoaders = {
    dashboard: loadInvoices,
    invoices: loadInvoices,
    create_invoice: async () => { await Promise.all([loadParties(), loadItems()]); },
    inventory: loadItems,
    parties: loadParties,
    payments: loadPayments,
    expenses: loadExpenses,
    purchase: loadPurchaseInvoices
  };

  const loadedSections = new Set();

  function loadSection(id, force = false) {
    const loader = sectionLoaders[id];
    if (!loader) return;
    if (loadedSections.has(id) && !force) return;
    loadedSections.add(id);
    loader();
  }

  // Wrap the existing global showSection() so navigation triggers data loads.
  function wrapShowSection() {
    const original = window.showSection;
    if (typeof original !== 'function') return;
    window.showSection = function (id) {
      original(id);
      loadSection(id);
    };
  }

  // ----------------------------------------------------------
  // CREATE INVOICE — submit handler
  // ----------------------------------------------------------
  function wireCreateInvoiceForm() {
    const section = document.getElementById('sec-create_invoice');
    if (!section) return;

    const buttons = section.querySelectorAll('.page-header .btn');
    const saveDraftBtn = buttons[0];
    const saveSendBtn = buttons[1];

    if (saveSendBtn) {
      saveSendBtn.addEventListener('click', () => submitInvoice('sent'));
    }
    if (saveDraftBtn) {
      saveDraftBtn.addEventListener('click', () => submitInvoice('draft'));
    }

    const invoiceDateInput = document.getElementById('invInvoiceDate');
    const dueDateInput = document.getElementById('invDueDate');
    if (invoiceDateInput && !invoiceDateInput.value) {
      const today = new Date();
      invoiceDateInput.value = today.toISOString().slice(0, 10);
    }
    if (dueDateInput && !dueDateInput.value) {
      const due = new Date();
      due.setDate(due.getDate() + 15);
      dueDateInput.value = due.toISOString().slice(0, 10);
    }

    const addLineItemBtn = document.getElementById('btnAddLineItem');
    if (addLineItemBtn) {
      addLineItemBtn.addEventListener('click', addInvoiceLineItemRow);
    }

    wireLineItemDeleteButtons();
  }

  function addInvoiceLineItemRow() {
    const tbody = document.getElementById('invoiceItems');
    if (!tbody) return;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input placeholder="Add item or description…" style="width:100%;color:var(--brand-muted2)" list="billera-items-datalist"></td>
      <td><input style="width:80px"></td>
      <td><input style="width:50px"></td>
      <td><input style="width:45px" value="Nos"></td>
      <td><input style="width:70px"></td>
      <td><input style="width:40px" value="0"></td>
      <td><input style="width:40px" value="18"></td>
      <td style="color:var(--brand-muted)">—</td>
      <td><button style="background:none;border:none;color:var(--brand-danger);cursor:pointer;font-size:16px"><i class="ti ti-trash"></i></button></td>
    `;
    tbody.appendChild(tr);
    wireLineItemDeleteButtons();
    tr.querySelector('input').focus();
  }

  function wireLineItemDeleteButtons() {
    document.querySelectorAll('#invoiceItems tr button').forEach(btn => {
      btn.onclick = () => {
        const tbody = document.getElementById('invoiceItems');
        if (tbody.querySelectorAll('tr').length > 1) {
          btn.closest('tr').remove();
        } else {
          btn.closest('tr').querySelectorAll('input').forEach(inp => inp.value = '');
        }
      };
    });
  }

  async function submitInvoice(status) {
    const partySelect = document.getElementById('invPartySelect');
    const partyId = partySelect ? partySelect.value : '';

    if (!partyId) {
      alert('Please select a customer (Bill To) before saving.');
      return;
    }

    const invoiceDate = document.getElementById('invInvoiceDate')?.value;
    const dueDate = document.getElementById('invDueDate')?.value;
    const paymentMode = document.getElementById('invPaymentMode')?.value;
    const invoiceType = document.getElementById('invType')?.value;
    const placeOfSupply = document.getElementById('invPlaceOfSupply')?.value;

    if (!invoiceDate) {
      alert('Please set the Invoice Date.');
      return;
    }
    if (!placeOfSupply) {
      alert('Please select Place of Supply.');
      return;
    }

    const items = [];
    document.querySelectorAll('#invoiceItems tr').forEach(row => {
      const inputs = row.querySelectorAll('input');
      if (inputs.length < 7) return;
      const name = inputs[0].value.trim();
      if (!name) return; // skip empty trailing row

      items.push({
        item_name: name, itemName: name,
        hsn_sac_code: inputs[1].value.trim(), hsnCode: inputs[1].value.trim(),
        quantity: Number(inputs[2].value) || 0,
        unit: inputs[3].value.trim() || 'Nos',
        rate: Number(inputs[4].value) || 0,
        discount_percent: Number(inputs[5].value) || 0, discountPercent: Number(inputs[5].value) || 0,
        gst_rate: Number(inputs[6].value) || 0, gstRate: Number(inputs[6].value) || 0
      });
    });

    if (items.length === 0) {
      alert('Please type an item name into at least one row in Line Items (e.g. click the "Add item or description…" row and type something).');
      return;
    }

    // Note: createInvoice always creates the invoice in 'draft' status
    // regardless of what we pass here (the backend hardcodes 'draft' on
    // insert). To actually email the customer, we call /send afterwards
    // when the user clicked "Save & Send".
    const payload = {
      party_id: partyId, partyId,
      invoice_date: invoiceDate, invoiceDate,
      due_date: dueDate, dueDate,
      payment_mode: paymentMode, paymentMode,
      invoice_type: invoiceType, invoiceType,
      place_of_supply: placeOfSupply, placeOfSupply,
      items
    };

    try {
      const res = await BillEra.post('/invoices/sale', payload);
      const newInvoiceId = res.data && (res.data.id || res.data.invoiceId);
      const invoiceNumber = res.data && res.data.invoice_number;

      if (status === 'sent' && newInvoiceId) {
        try {
          const sendRes = await BillEra.post(`/invoices/sale/${newInvoiceId}/send`, {});
          const dispatch = sendRes.data && sendRes.data.email_dispatch;
          if (dispatch && dispatch.sent) {
            alert(`Invoice ${invoiceNumber || ''} saved and emailed to the customer successfully.`);
          } else {
            alert(`Invoice ${invoiceNumber || ''} saved and marked as sent.` + (dispatch && dispatch.reason ? '\n' + dispatch.reason : ''));
          }
        } catch (sendErr) {
          console.warn('[BillEra] Invoice created but send failed', sendErr);
          alert(`Invoice ${invoiceNumber || ''} was saved as a draft, but sending failed: ` + (sendErr.message || 'Unknown error'));
        }
      } else {
        alert('Invoice saved as draft' + (invoiceNumber ? ': ' + invoiceNumber : '.'));
      }

      loadSection('invoices', true);
      window.showSection('invoices');
    } catch (err) {
      console.warn('[BillEra] Failed to save invoice', err);
      let msg = err.message || 'Failed to save invoice';
      if (err.errors) {
        msg += '\n' + Object.entries(err.errors).map(([k, v]) => `${k}: ${v}`).join('\n');
      }
      alert(msg);
    }
  }

  // ----------------------------------------------------------
  // ITEM CATEGORIES
  // ----------------------------------------------------------
  let categoriesCache = [];

  async function loadCategoriesIntoSelect() {
    const select = document.getElementById('itemCategory');
    if (!select) return;

    try {
      const res = await BillEra.get('/item-categories');
      categoriesCache = res.data || [];

      const newOpt = '<option value="__new__">+ New Category…</option>';
      select.innerHTML = '<option value="">— Select Category —</option>' +
        categoriesCache.map(c => {
          const id = pick(c, 'id', 'categoryId', 'category_id');
          const name = pick(c, 'name') || 'Unnamed';
          return `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`;
        }).join('') + newOpt;
    } catch (err) {
      console.warn('[BillEra] Failed to load item categories', err);
    }
  }

  function handleCategoryChange() {
    const select = document.getElementById('itemCategory');
    const wrap = document.getElementById('newCategoryWrap');
    if (!select || !wrap) return;
    wrap.style.display = select.value === '__new__' ? 'block' : 'none';
  }

  async function resolveCategoryId() {
    const select = document.getElementById('itemCategory');
    if (!select) return undefined;

    if (select.value === '__new__') {
      const newName = val('newCategoryName');
      if (!newName) {
        throw new Error('Please enter a name for the new category.');
      }
      const res = await BillEra.post('/item-categories', { name: newName });
      const newId = pick(res.data, 'id', 'categoryId', 'category_id');
      await loadCategoriesIntoSelect();
      if (newId) select.value = newId;
      return newId;
    }

    return select.value || undefined;
  }

  // ----------------------------------------------------------
  // MODALS — Add Item / Add Party
  // ----------------------------------------------------------
  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
    if (id === 'modalAddItem') loadCategoriesIntoSelect();
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
    const errEl = el && el.querySelector('.be-error');
    if (errEl) errEl.textContent = '';

    // Reset edit state when modal closes
    if (id === 'modalAddItem') {
      editingItemId = null;
      const titleEl = document.querySelector('#modalAddItem .be-modal-title');
      if (titleEl) titleEl.textContent = 'Add Item';
      const submitBtn = document.getElementById('btnSubmitItem');
      if (submitBtn) submitBtn.innerHTML = '<i class="ti ti-plus"></i> Save Item';
    }
    if (id === 'modalAddParty') {
      editingPartyId = null;
      const titleEl = document.querySelector('#modalAddParty .be-modal-title');
      if (titleEl) titleEl.textContent = 'Add Party';
      const submitBtn = document.getElementById('btnSubmitParty');
      if (submitBtn) submitBtn.innerHTML = '<i class="ti ti-plus"></i> Save Party';
    }
  }

  function val(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }

  function numOrUndefined(id) {
    const v = val(id);
    if (v === '') return undefined;
    const n = Number(v);
    return isNaN(n) ? undefined : n;
  }

  async function submitAddItem() {
    const errEl = document.getElementById('itemFormError');
    errEl.textContent = '';

    const name = val('itemName');
    const sku = val('itemSku');
    const salePrice = numOrUndefined('itemSalePrice');

    if (!name || !sku || salePrice === undefined) {
      errEl.textContent = 'Item Name, SKU, and Sale Price are required.';
      return;
    }

    const categorySelect = document.getElementById('itemCategory');
    if (categorySelect && !categorySelect.value) {
      errEl.textContent = 'Category is required.';
      return;
    }

    const btn = document.getElementById('btnSubmitItem');
    btn.disabled = true;
    btn.textContent = 'Saving…';

    let categoryId;
    try {
      categoryId = await resolveCategoryId();
    } catch (err) {
      errEl.textContent = err.message;
      btn.disabled = false;
      btn.innerHTML = '<i class="ti ti-plus"></i> Save Item';
      return;
    }

    // Sent with both camelCase and snake_case keys defensively, since the
    // exact controller field-name convention wasn't available while wiring.
    const payload = {
      name, itemName: name,
      sku, itemCode: sku,
      categoryId, category_id: categoryId,
      hsnSacCode: val('itemHsn') || undefined, hsn_sac_code: val('itemHsn') || undefined,
      gstRate: numOrUndefined('itemGst'), gst_rate: numOrUndefined('itemGst'),
      unit: val('itemUnit') || 'Nos',
      itemType: val('itemType'), item_type: val('itemType'),
      salePrice, sale_price: salePrice,
      purchasePrice: numOrUndefined('itemPurchasePrice'), purchase_price: numOrUndefined('itemPurchasePrice'),
      mrp: numOrUndefined('itemMrp'),
      openingStock: numOrUndefined('itemOpeningStock'), opening_stock: numOrUndefined('itemOpeningStock'),
      reorderLevel: numOrUndefined('itemReorderLevel'), reorder_level: numOrUndefined('itemReorderLevel')
    };

    try {
      if (editingItemId) {
        await BillEra.put(`/items/${editingItemId}`, payload);
        editingItemId = null;
      } else {
        await BillEra.post('/items', payload);
      }
      closeModal('modalAddItem');
      clearItemForm();
      loadSection('inventory', true);
    } catch (err) {
      console.warn('[BillEra] Failed to create item', err);
      let msg = err.message || 'Failed to save item';
      if (err.errors) msg += ' — ' + Object.entries(err.errors).map(([k, v]) => `${k}: ${v}`).join(', ');
      errEl.textContent = msg;
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="ti ti-plus"></i> Save Item';
    }
  }

  function clearItemForm() {
    ['itemName', 'itemSku', 'itemHsn', 'itemGst', 'itemUnit', 'itemSalePrice', 'itemPurchasePrice', 'itemMrp', 'itemOpeningStock', 'itemReorderLevel', 'newCategoryName']
      .forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    const categorySelect = document.getElementById('itemCategory');
    if (categorySelect) categorySelect.value = '';
    const wrap = document.getElementById('newCategoryWrap');
    if (wrap) wrap.style.display = 'none';
  }

  async function submitAddParty() {
    const errEl = document.getElementById('partyFormError');
    errEl.textContent = '';

    const name = val('partyName');
    if (!name) {
      errEl.textContent = 'Party Name is required.';
      return;
    }

    const partyType = val('partyType');
    const payload = {
      name, partyName: name,
      partyType, party_type: partyType,
      mobile: val('partyMobile') || undefined,
      email: val('partyEmail') || undefined,
      gstin: val('partyGstin') || undefined,
      pan: val('partyPan') || undefined,
      billingAddress: val('partyBillingAddress') || undefined, billing_address: val('partyBillingAddress') || undefined,
      stateCode: val('partyStateCode') || undefined, state_code: val('partyStateCode') || undefined,
      creditLimit: numOrUndefined('partyCreditLimit'), credit_limit: numOrUndefined('partyCreditLimit')
    };

    const btn = document.getElementById('btnSubmitParty');
    btn.disabled = true;
    btn.textContent = 'Saving…';

    try {
      if (editingPartyId) {
        await BillEra.put(`/parties/${editingPartyId}`, payload);
        editingPartyId = null;
      } else {
        await BillEra.post('/parties', payload);
      }
      closeModal('modalAddParty');
      clearPartyForm();
      loadSection('parties', true);
    } catch (err) {
      console.warn('[BillEra] Failed to create party', err);
      let msg = err.message || 'Failed to save party';
      if (err.errors) msg += ' — ' + Object.entries(err.errors).map(([k, v]) => `${k}: ${v}`).join(', ');
      errEl.textContent = msg;
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="ti ti-plus"></i> Save Party';
    }
  }

  function clearPartyForm() {
    ['partyName', 'partyMobile', 'partyEmail', 'partyGstin', 'partyPan', 'partyBillingAddress', 'partyStateCode', 'partyCreditLimit']
      .forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  }

  // ----------------------------------------------------------
  // RECORD PAYMENT
  // ----------------------------------------------------------
  let payPartyOutstandingInvoices = [];

  async function openRecordPaymentModal() {
    openModal('modalRecordPayment');

    const dateInput = document.getElementById('payDate');
    if (dateInput && !dateInput.value) {
      dateInput.value = new Date().toISOString().slice(0, 10);
    }

    const select = document.getElementById('payPartySelect');
    if (select && select.options.length <= 1) {
      try {
        const res = await BillEra.get('/parties');
        const customers = (res.data || []).filter(p => {
          const type = (pick(p, 'partyType', 'party_type', 'type') || '').toLowerCase();
          return !type || type.includes('customer');
        });
        select.innerHTML = '<option value="">— Select Customer —</option>' + customers.map(p => {
          const id = pick(p, 'id', 'partyId', 'party_id');
          const name = pick(p, 'name', 'partyName', 'party_name') || 'Unnamed';
          return `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`;
        }).join('');
      } catch (err) {
        console.warn('[BillEra] Failed to load parties for payment form', err);
      }
    }
  }

  async function handlePaymentPartyChange() {
    const partyId = document.getElementById('payPartySelect').value;
    const listEl = document.getElementById('payInvoiceList');
    payPartyOutstandingInvoices = [];

    if (!partyId) {
      listEl.innerHTML = `<div style="color:var(--brand-muted);font-size:12px;text-align:center;padding:10px">Select a customer to see their outstanding invoices.</div>`;
      updatePaymentAllocationTotals();
      return;
    }

    listEl.innerHTML = `<div style="color:var(--brand-muted);font-size:12px;text-align:center;padding:10px">Loading invoices…</div>`;

    try {
      const res = await BillEra.get('/invoices/sale', { party_id: partyId });
      const invoices = (res.data || []).filter(inv => Number(pick(inv, 'outstandingAmount', 'outstanding_amount')) > 0);
      payPartyOutstandingInvoices = invoices;

      if (!invoices.length) {
        listEl.innerHTML = `<div style="color:var(--brand-muted);font-size:12px;text-align:center;padding:10px">This customer has no outstanding invoices.</div>`;
        updatePaymentAllocationTotals();
        return;
      }

      listEl.innerHTML = invoices.map(inv => {
        const id = pick(inv, 'id', 'invoiceId', 'invoice_id');
        const number = pick(inv, 'invoiceNumber', 'invoice_number') || '—';
        const outstanding = pick(inv, 'outstandingAmount', 'outstanding_amount') || 0;
        return `
          <div style="display:flex;align-items:center;gap:10px;font-size:13px">
            <input type="checkbox" class="pay-invoice-check" data-invoice-id="${id}" data-outstanding="${outstanding}" onchange="BillEraApp.handlePaymentAllocationChange()">
            <span style="flex:1;font-family:monospace;color:var(--brand-cyan)">${escapeHtml(number)}</span>
            <span style="color:var(--brand-muted)">Outstanding: ${fmtCurrency(outstanding)}</span>
            <input type="number" step="0.01" class="form-input pay-invoice-amount" data-invoice-id="${id}" placeholder="0.00" style="width:100px" disabled oninput="BillEraApp.handlePaymentAllocationChange()">
          </div>`;
      }).join('');

      updatePaymentAllocationTotals();
    } catch (err) {
      console.warn('[BillEra] Failed to load outstanding invoices', err);
      listEl.innerHTML = `<div style="color:var(--brand-danger);font-size:12px;text-align:center;padding:10px">Failed to load invoices: ${escapeHtml(err.message || 'Unknown error')}</div>`;
    }
  }

  function handlePaymentAllocationChange() {
    document.querySelectorAll('.pay-invoice-check').forEach(cb => {
      const amountInput = document.querySelector(`.pay-invoice-amount[data-invoice-id="${cb.dataset.invoiceId}"]`);
      if (!amountInput) return;
      amountInput.disabled = !cb.checked;
      if (cb.checked && !amountInput.value) {
        amountInput.value = cb.dataset.outstanding;
      }
      if (!cb.checked) {
        amountInput.value = '';
      }
    });
    updatePaymentAllocationTotals();
  }

  function updatePaymentAllocationTotals() {
    let allocated = 0;
    document.querySelectorAll('.pay-invoice-amount').forEach(inp => {
      if (!inp.disabled) allocated += Number(inp.value) || 0;
    });

    const totalAmount = Number(document.getElementById('payAmount').value) || 0;
    const unallocated = totalAmount - allocated;

    document.getElementById('payAllocatedTotal').textContent = fmtCurrency(allocated);
    document.getElementById('payUnallocatedTotal').textContent = fmtCurrency(unallocated);
  }

  function handlePaymentModeChange() {
    const mode = document.getElementById('payMode').value;
    const chequeFields = document.getElementById('payChequeFields');
    if (chequeFields) chequeFields.style.display = mode === 'cheque' ? 'grid' : 'none';
  }

  async function submitRecordPayment() {
    const errEl = document.getElementById('paymentFormError');
    errEl.textContent = '';

    const partyId = document.getElementById('payPartySelect').value;
    const amount = Number(document.getElementById('payAmount').value) || 0;
    const paymentDate = document.getElementById('payDate').value;
    const paymentMode = document.getElementById('payMode').value;
    const chequeNo = document.getElementById('payChequeNo').value.trim();
    const chequeDate = document.getElementById('payChequeDate').value;
    const notes = document.getElementById('payNotes').value.trim();

    if (!partyId) { errEl.textContent = 'Please select a customer.'; return; }
    if (!amount || amount <= 0) { errEl.textContent = 'Please enter a valid payment amount.'; return; }
    if (!paymentDate) { errEl.textContent = 'Please set the payment date.'; return; }
    if (paymentMode === 'cheque' && (!chequeNo || !chequeDate)) {
      errEl.textContent = 'Cheque number and date are required for cheque payments.';
      return;
    }

    const invoiceRefs = [];
    document.querySelectorAll('.pay-invoice-check:checked').forEach(cb => {
      const amountInput = document.querySelector(`.pay-invoice-amount[data-invoice-id="${cb.dataset.invoiceId}"]`);
      const adjustedAmount = Number(amountInput.value) || 0;
      if (adjustedAmount > 0) {
        invoiceRefs.push({ invoice_id: cb.dataset.invoiceId, adjusted_amount: adjustedAmount });
      }
    });

    const ctx = BillEra.getContext();
    const payload = {
      party_id: partyId, partyId,
      amount,
      payment_date: paymentDate, paymentDate,
      payment_mode: paymentMode, paymentMode,
      cheque_no: chequeNo || undefined, chequeNo: chequeNo || undefined,
      cheque_date: chequeDate || undefined, chequeDate: chequeDate || undefined,
      invoice_refs: invoiceRefs, invoiceRefs,
      notes: notes || undefined,
      branch_id: ctx.branchId, branchId: ctx.branchId,
      financial_year_id: ctx.financialYearId, financialYearId: ctx.financialYearId
    };

    const btn = document.getElementById('btnSubmitPayment');
    btn.disabled = true;
    btn.textContent = 'Saving…';

    try {
      const res = await BillEra.post('/payments/in', payload);
      const receiptNumber = res.data && res.data.receipt_number;
      alert('Payment recorded successfully' + (receiptNumber ? ': ' + receiptNumber : '.'));
      closeModal('modalRecordPayment');
      clearPaymentForm();
      loadSection('payments', true);
      loadSection('invoices', true);
    } catch (err) {
      console.warn('[BillEra] Failed to record payment', err);
      let msg = err.message || 'Failed to record payment';
      if (err.errors) msg += ' — ' + Object.entries(err.errors).map(([k, v]) => `${k}: ${v}`).join(', ');
      errEl.textContent = msg;
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="ti ti-check"></i> Record Payment';
    }
  }

  function clearPaymentForm() {
    document.getElementById('payPartySelect').value = '';
    document.getElementById('payAmount').value = '';
    document.getElementById('payMode').value = 'cash';
    document.getElementById('payChequeNo').value = '';
    document.getElementById('payChequeDate').value = '';
    document.getElementById('payNotes').value = '';
    document.getElementById('payInvoiceList').innerHTML = `<div style="color:var(--brand-muted);font-size:12px;text-align:center;padding:10px">Select a customer to see their outstanding invoices.</div>`;
    document.getElementById('payChequeFields').style.display = 'none';
    payPartyOutstandingInvoices = [];
    updatePaymentAllocationTotals();
  }

  // ----------------------------------------------------------
  // EDIT / DELETE — Items
  // ----------------------------------------------------------
  let editingItemId = null;

  function editItem(item) {
    if (!item) return;
    editingItemId = pick(item, 'id', 'itemId', 'item_id');

    document.getElementById('itemName').value = pick(item, 'name', 'itemName', 'item_name') || '';
    document.getElementById('itemSku').value = pick(item, 'sku', 'itemCode', 'item_code') || '';
    document.getElementById('itemHsn').value = pick(item, 'hsnSacCode', 'hsn_sac_code', 'hsnCode', 'hsn_code', 'hsn') || '';
    document.getElementById('itemGst').value = pick(item, 'gstRate', 'gst_rate') !== undefined ? pick(item, 'gstRate', 'gst_rate') : '';
    document.getElementById('itemUnit').value = pick(item, 'unit', 'uom') || 'Nos';
    document.getElementById('itemSalePrice').value = pick(item, 'salePrice', 'sale_price') || '';
    document.getElementById('itemPurchasePrice').value = pick(item, 'purchasePrice', 'purchase_price') || '';
    document.getElementById('itemMrp').value = pick(item, 'mrp') || '';
    document.getElementById('itemReorderLevel').value = pick(item, 'reorderLevel', 'reorder_level') || '';

    const typeEl = document.getElementById('itemType');
    if (typeEl) typeEl.value = pick(item, 'itemType', 'item_type') || 'product';

    const titleEl = document.querySelector('#modalAddItem .be-modal-title');
    if (titleEl) titleEl.textContent = 'Edit Item';
    const submitBtn = document.getElementById('btnSubmitItem');
    if (submitBtn) submitBtn.innerHTML = '<i class="ti ti-check"></i> Save Changes';

    const categoryId = pick(item, 'categoryId', 'category_id');
    loadCategoriesIntoSelect().then(() => {
      const catSel = document.getElementById('itemCategory');
      if (catSel && categoryId) catSel.value = categoryId;
    });

    openModal('modalAddItem');
  }

  async function deleteItem(id, name) {
    if (!confirm(`Delete item "${name}"? This cannot be undone.`)) return;
    try {
      await BillEra.del(`/items/${id}`);
      loadSection('inventory', true);
    } catch (err) {
      alert('Failed to delete item: ' + (err.message || 'Unknown error'));
    }
  }

  // ----------------------------------------------------------
  // EDIT / DELETE — Parties
  // ----------------------------------------------------------
  let editingPartyId = null;

  function editParty(party) {
    if (!party) return;
    editingPartyId = pick(party, 'id', 'partyId', 'party_id');

    document.getElementById('partyName').value = pick(party, 'name', 'partyName', 'party_name') || '';
    document.getElementById('partyMobile').value = pick(party, 'mobile', 'phone') || '';
    document.getElementById('partyEmail').value = pick(party, 'email') || '';
    document.getElementById('partyGstin').value = pick(party, 'gstin', 'gstIn') || '';
    document.getElementById('partyBillingAddress').value = pick(party, 'billingAddress', 'billing_address') || '';
    document.getElementById('partyStateCode').value = pick(party, 'stateCode', 'state_code') || '';
    document.getElementById('partyCreditLimit').value = pick(party, 'creditLimit', 'credit_limit') || '';

    const typeEl = document.getElementById('partyType');
    if (typeEl) typeEl.value = pick(party, 'partyType', 'party_type', 'type') || 'customer';

    const panEl = document.getElementById('partyPan');
    if (panEl) panEl.value = pick(party, 'pan') || '';

    const titleEl = document.querySelector('#modalAddParty .be-modal-title');
    if (titleEl) titleEl.textContent = 'Edit Party';
    const submitBtn = document.getElementById('btnSubmitParty');
    if (submitBtn) submitBtn.innerHTML = '<i class="ti ti-check"></i> Save Changes';

    openModal('modalAddParty');
  }

  async function deleteParty(id, name) {
    if (!confirm(`Delete party "${name}"? This cannot be undone and will fail if this party has invoices or payments attached.`)) return;
    try {
      await BillEra.del(`/parties/${id}`);
      loadSection('parties', true);
    } catch (err) {
      alert('Failed to delete party: ' + (err.message || 'Unknown error'));
    }
  }

  function wireModalButtons() {
    const addItemBtn = document.getElementById('btnAddItem');
    if (addItemBtn) addItemBtn.addEventListener('click', () => openModal('modalAddItem'));

    const addPartyBtn = document.getElementById('btnAddParty');
    if (addPartyBtn) addPartyBtn.addEventListener('click', () => openModal('modalAddParty'));

    const submitItemBtn = document.getElementById('btnSubmitItem');
    if (submitItemBtn) submitItemBtn.addEventListener('click', submitAddItem);

    const submitPartyBtn = document.getElementById('btnSubmitParty');
    if (submitPartyBtn) submitPartyBtn.addEventListener('click', submitAddParty);

    const recordPaymentBtn = document.getElementById('btnRecordPayment');
    if (recordPaymentBtn) recordPaymentBtn.addEventListener('click', openRecordPaymentModal);

    const recordPaymentDashBtn = document.getElementById('btnRecordPaymentDash');
    if (recordPaymentDashBtn) recordPaymentDashBtn.addEventListener('click', openRecordPaymentModal);

    const submitPaymentBtn = document.getElementById('btnSubmitPayment');
    if (submitPaymentBtn) submitPaymentBtn.addEventListener('click', submitRecordPayment);

    // Click outside modal to close
    ['modalAddItem', 'modalAddParty', 'modalRecordPayment'].forEach(id => {
      const backdrop = document.getElementById(id);
      if (backdrop) {
        backdrop.addEventListener('click', (e) => {
          if (e.target === backdrop) closeModal(id);
        });
      }
    });
  }

  // ----------------------------------------------------------
  // INIT
  // ----------------------------------------------------------
  document.addEventListener('DOMContentLoaded', async () => {
    wrapShowSection();
    wireCreateInvoiceForm();
    wireModalButtons();
    wirePurchaseInvoiceForm();
    await loadContextSelectors();
    // Load whichever section is active on first paint (dashboard by default)
    const active = document.querySelector('.section.active');
    if (active) loadSection(active.id.replace('sec-', ''));
  });

  // Expose a small API for inline onclick handlers
  window.BillEraApp = {
    openModal,
    closeModal,
    handleCategoryChange,
    downloadInvoicePdf,
    sendInvoiceNow,
    handlePaymentPartyChange,
    handlePaymentAllocationChange,
    handlePaymentModeChange,
    editItem,
    deleteItem,
    editParty,
    deleteParty,
    reloadAll: () => {
      loadedSections.clear();
      const active = document.querySelector('.section.active');
      if (active) loadSection(active.id.replace('sec-', ''), true);
    }
  };
})();
