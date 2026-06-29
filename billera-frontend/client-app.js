/**
 * ============================================================
 * client-app.js — DigiTekEra Customer Portal wiring
 *
 * Connects client.html to the real backend via the shared
 * BillEra API client (api.js) and the new /portal/* endpoints,
 * which are hard-scoped server-side to the logged-in customer's
 * own party — this file never passes a party_id; the backend
 * determines it from the authenticated user.
 *
 * Wired: Overview (KPIs + recent invoices), My Invoices,
 * Account Statement, invoice PDF download.
 * Documents / Announcements / Support remain static mockups —
 * no backend module exists for these yet.
 * ============================================================
 */

(function () {
  function fmtCurrency(value) {
    const n = Number(value || 0);
    return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  function fmtDate(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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

  let profileCache = null;
  let invoicesCache = [];

  // ----------------------------------------------------------
  // PROFILE
  // ----------------------------------------------------------
  async function loadProfile() {
    try {
      const res = await BillEra.get('/portal/me');
      profileCache = res.data;

      const sub = document.getElementById('welcomeSub');
      if (sub && profileCache) {
        sub.textContent = profileCache.email || '';
      }
      const pageSub = document.querySelector('#sec-invoices .page-sub');
      if (pageSub && profileCache) {
        pageSub.textContent = `All invoices issued to ${profileCache.name || 'your account'}.`;
      }
    } catch (err) {
      console.warn('[Portal] Failed to load profile', err);
      const sub = document.getElementById('welcomeSub');
      if (sub) sub.textContent = 'Unable to load account details.';
    }
  }

  // ----------------------------------------------------------
  // INVOICES (Overview recent + full My Invoices list)
  // ----------------------------------------------------------
  async function loadInvoices() {
    try {
      const res = await BillEra.get('/portal/invoices');
      invoicesCache = res.data || [];

      renderOverviewKpis(invoicesCache);
      renderOverviewRecentInvoices(invoicesCache.slice(0, 5));
      renderInvoicesTable(invoicesCache);
    } catch (err) {
      console.warn('[Portal] Failed to load invoices', err);
      const tbody = document.querySelector('#sec-invoices table.data-table tbody');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--brand-danger);padding:24px"><i class="ti ti-alert-circle"></i> ${escapeHtml(err.message || 'Failed to load invoices')}</td></tr>`;
      }
    }
  }

  function renderOverviewKpis(invoices) {
    const kpiCards = document.querySelectorAll('#sec-overview .kpi-grid .kpi-value');
    if (!kpiCards.length) return;

    let totalOutstanding = 0;
    let totalPaid = 0;
    let lastPayment = null;

    invoices.forEach(inv => {
      totalOutstanding += Number(inv.outstanding_amount || 0);
      totalPaid += Number(inv.paid_amount || 0);
    });

    if (kpiCards[0]) kpiCards[0].textContent = fmtCurrency(totalOutstanding);
    if (kpiCards[1]) kpiCards[1].textContent = invoices.length;
    if (kpiCards[2]) kpiCards[2].textContent = fmtCurrency(totalPaid);
    // Last Payment KPI (kpiCards[3]) needs payment-level data which isn't
    // in the invoice list response — left as static placeholder for now.

    const outstandingSub = document.querySelector('#sec-overview .kpi-card.red .kpi-sub');
    if (outstandingSub) {
      outstandingSub.textContent = totalOutstanding > 0 ? `${invoices.filter(i => Number(i.outstanding_amount) > 0).length} invoice(s) pending` : 'All invoices settled';
    }
  }

  function renderOverviewRecentInvoices(invoices) {
    const tbody = document.querySelector('#sec-overview table.data-table tbody');
    if (!tbody) return;

    if (!invoices.length) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--brand-muted);padding:20px">No invoices yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = invoices.map(inv => `
      <tr>
        <td style="color:var(--brand-cyan);font-family:monospace;font-size:12px">${escapeHtml(inv.invoice_number)}</td>
        <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(inv.invoice_date)}</td>
        <td class="amount amount-sm">${fmtCurrency(inv.total_amount)}</td>
        <td><span class="status-badge ${statusBadgeClass(inv.status)}">${escapeHtml(inv.status)}</span></td>
        <td><button class="btn btn-outline" style="padding:4px 8px;font-size:11px" onclick="PortalApp.downloadInvoicePdf('${inv.id}')"><i class="ti ti-download"></i></button></td>
      </tr>`).join('');
  }

  function renderInvoicesTable(invoices) {
    const tbody = document.querySelector('#sec-invoices table.data-table tbody');
    if (!tbody) return;

    if (!invoices.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--brand-muted);padding:24px">No invoices have been issued to your account yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = invoices.map(inv => `
      <tr>
        <td style="color:var(--brand-cyan);font-family:monospace;font-size:12px">${escapeHtml(inv.invoice_number)}</td>
        <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(inv.invoice_date)}</td>
        <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(inv.due_date)}</td>
        <td class="amount amount-sm">${fmtCurrency(inv.total_amount)}</td>
        <td class="amount amount-sm amount-green">${fmtCurrency(inv.paid_amount)}</td>
        <td class="amount amount-sm ${Number(inv.outstanding_amount) > 0 ? 'amount-red' : ''}">${fmtCurrency(inv.outstanding_amount)}</td>
        <td><span class="status-badge ${statusBadgeClass(inv.status)}">${escapeHtml(inv.status)}</span></td>
        <td><div style="display:flex;gap:6px">
          <button class="btn btn-outline" style="padding:4px 8px;font-size:11px" onclick="PortalApp.downloadInvoicePdf('${inv.id}')" title="Download PDF"><i class="ti ti-download"></i></button>
        </div></td>
      </tr>`).join('');
  }

  // ----------------------------------------------------------
  // PDF DOWNLOAD
  // ----------------------------------------------------------
  async function downloadInvoicePdf(id) {
    try {
      const token = BillEra.getAccessToken();
      const response = await fetch(`${BillEra.API_BASE_URL}/portal/invoices/${id}/pdf`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });

      if (!response.ok) {
        let msg = 'Failed to download invoice PDF';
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
      console.warn('[Portal] Failed to download invoice PDF', err);
      alert('Failed to download PDF: ' + (err.message || 'Unknown error'));
    }
  }

  // ----------------------------------------------------------
  // ACCOUNT STATEMENT
  // ----------------------------------------------------------
  async function loadStatement(from, to) {
    const tbody = document.querySelector('#sec-statement table.data-table tbody');
    const titleEl = document.querySelector('#sec-statement .card-header .card-title');
    if (!tbody) return;

    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--brand-muted);padding:24px">Loading…</td></tr>`;

    try {
      const query = {};
      if (from) query.from = from;
      if (to) query.to = to;
      const res = await BillEra.get('/portal/statement', query);
      const entries = res.data || [];

      if (titleEl) {
        titleEl.textContent = `Statement — ${from ? fmtDate(from) : 'Start'} to ${to ? fmtDate(to) : 'Today'}`;
      }

      if (!entries.length) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--brand-muted);padding:24px">No transactions in this date range.</td></tr>`;
        return;
      }

      tbody.innerHTML = entries.map(e => `
        <tr>
          <td style="font-size:12px;color:var(--brand-muted)">${fmtDate(e.date)}</td>
          <td style="font-size:13px">${escapeHtml(e.particulars)} ${e.ref_no ? `<span style="color:var(--brand-cyan)">${escapeHtml(e.ref_no)}</span>` : ''}</td>
          <td style="font-family:monospace;font-size:11px;color:var(--brand-cyan)">${escapeHtml(e.ref_no || '—')}</td>
          <td class="amount amount-sm ${Number(e.debit) > 0 ? 'amount-red' : ''}">${Number(e.debit) > 0 ? fmtCurrency(e.debit) : '—'}</td>
          <td class="amount amount-sm ${Number(e.credit) > 0 ? 'amount-green' : ''}">${Number(e.credit) > 0 ? fmtCurrency(e.credit) : '—'}</td>
          <td class="amount amount-sm ${Number(e.balance) > 0 ? 'amount-red' : ''}">${fmtCurrency(Math.abs(e.balance))}${Number(e.balance) > 0 ? ' Dr' : ''}</td>
        </tr>`).join('');
    } catch (err) {
      console.warn('[Portal] Failed to load statement', err);
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--brand-danger);padding:24px"><i class="ti ti-alert-circle"></i> ${escapeHtml(err.message || 'Failed to load statement')}</td></tr>`;
    }
  }

  function wireStatementForm() {
    const section = document.getElementById('sec-statement');
    if (!section) return;

    const dateInputs = section.querySelectorAll('input[type="date"]');
    const fromInput = dateInputs[0];
    const toInput = dateInputs[1];
    const downloadBtn = section.querySelector('.btn-primary');

    if (downloadBtn) {
      downloadBtn.addEventListener('click', () => {
        loadStatement(fromInput ? fromInput.value : undefined, toInput ? toInput.value : undefined);
      });
    }
  }

  // ----------------------------------------------------------
  // SECTION LOADER — re-fetch when a tab is opened
  // ----------------------------------------------------------
  const loadedSections = new Set();

  function wrapShowSection() {
    const original = window.showSection;
    if (typeof original !== 'function') return;
    window.showSection = function (id) {
      original(id);
      if (id === 'invoices' && !loadedSections.has('invoices')) {
        loadedSections.add('invoices');
        loadInvoices();
      }
      if (id === 'statement' && !loadedSections.has('statement')) {
        loadedSections.add('statement');
        const section = document.getElementById('sec-statement');
        const dateInputs = section ? section.querySelectorAll('input[type="date"]') : [];
        loadStatement(dateInputs[0] ? dateInputs[0].value : undefined, dateInputs[1] ? dateInputs[1].value : undefined);
      }
    };
  }

  // ----------------------------------------------------------
  // INIT
  // ----------------------------------------------------------
  document.addEventListener('DOMContentLoaded', async () => {
    wrapShowSection();
    wireStatementForm();
    await loadProfile();
    await loadInvoices();
  });

  window.PortalApp = {
    downloadInvoicePdf
  };
})();
