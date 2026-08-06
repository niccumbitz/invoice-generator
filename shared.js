/* ═══════════════════════════════════════════
   EN Invoice Manager — Shared JS Utilities
   ═══════════════════════════════════════════ */

// ── STORAGE ──────────────────────────────────
function getDocs()     { return JSON.parse(localStorage.getItem('en_docs')     || '[]'); }
function getClients()  { return JSON.parse(localStorage.getItem('en_clients')  || '[]'); }
function getSettings() { return JSON.parse(localStorage.getItem('en_settings') || '{}'); }

function saveDocs(docs)         { localStorage.setItem('en_docs',     JSON.stringify(docs)); }
function saveClients(clients)   { localStorage.setItem('en_clients',  JSON.stringify(clients)); }
function saveSettings(settings) { localStorage.setItem('en_settings', JSON.stringify(settings)); }

// Unique id. Date.now() alone collides when two records are created in the
// same millisecond, which silently overwrites the first one.
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function upsertDoc(doc) {
  const docs = getDocs();
  const idx = docs.findIndex(d => d.id === doc.id);
  if (idx >= 0) docs[idx] = doc; else docs.push(doc);
  saveDocs(docs);
}

// ── FORMATTING ───────────────────────────────
function fmtMoney(n) {
  return '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(s) {
  if (!s) return '—';
  const [y, m, d] = s.split('-');
  return `${parseInt(m)}/${parseInt(d)}/${y.slice(2)}`;
}

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── BILLING MATH ─────────────────────────────
// A document's money flows in one direction:
//   subtotal (line items)
//     − credits (payments already received on linked invoices)
//     × deposit %        (deposit invoices only)
//     = amount due       ← what this invoice bills for
//     − payments         ← recorded against this invoice
//     = balance          ← what's still owed
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

function docSubtotal(doc) {
  return round2((doc.lineItems || []).reduce((s, i) => s + (i.qty || 0) * (i.price || 0), 0));
}

// Legacy alias — many call sites treat this as "the subtotal".
function docTotal(doc) { return docSubtotal(doc); }

function docCredits(doc) {
  return round2((doc.credits || []).reduce((s, c) => s + (Number(c.amount) || 0), 0));
}

function docAmountDue(doc) {
  const sub = docSubtotal(doc);
  if (doc.type !== 'invoice') return sub;
  if (doc.billingMode === 'deposit') return round2(sub * (Number(doc.depositPct) || 0) / 100);
  return round2(sub - docCredits(doc));   // 'balance' and 'full' both honor credits
}

function docPaid(doc) {
  if (Array.isArray(doc.payments) && doc.payments.length) {
    return round2(doc.payments.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  }
  if (doc.status === 'paid') return docAmountDue(doc);   // pre-payments-ledger documents
  return 0;
}

function docBalance(doc) { return round2(docAmountDue(doc) - docPaid(doc)); }

function docStatus(doc) {
  if (doc.type === 'estimate') return doc.estimateStatus || 'draft';
  const due = docAmountDue(doc), paid = docPaid(doc);
  if (due > 0 && paid >= due - 0.005) return 'paid';
  if (paid > 0.005) return 'partial';
  return 'unpaid';
}

function billingModeLabel(doc) {
  if (doc.type !== 'invoice') return '';
  if (doc.billingMode === 'deposit') return `Deposit — ${Number(doc.depositPct) || 0}%`;
  if (doc.billingMode === 'balance') return 'Final / Balance';
  return 'Full amount';
}

function defaultDepositPct(settings) {
  const p = Number((settings || getSettings()).depositPct);
  return isFinite(p) && p > 0 ? p : 50;
}

// ── TERM SNAPSHOTS ───────────────────────────
// Placeholders resolve at render time, which means a saved estimate would
// silently rewrite itself whenever Settings changed. Once an estimate leaves
// draft it gets frozen: the resolved text is stored on the document itself.
function snapshotTerms(doc, settings, client) {
  const s = settings || getSettings();
  const vars = termVars(doc, s, client);
  return {
    at: new Date().toISOString(),
    depositPct: defaultDepositPct(s),
    subtotal: docSubtotal(doc),
    sections: getEstimateSections(s).map(x => ({
      title: fillTemplate(x.title, vars),
      body:  fillTemplate(x.body,  vars)
    })),
    closing: fillTemplate(getEstimateClosing(s), vars)
  };
}

// A frozen snapshot goes stale if the line items change underneath it.
function snapshotIsStale(doc) {
  const snap = doc.termsSnapshot;
  if (!snap) return false;
  return Math.abs(docSubtotal(doc) - (snap.subtotal || 0)) > 0.005;
}

// The deposit % this document actually promised, falling back to the current default.
function agreedDepositPct(doc) {
  if (doc && doc.termsSnapshot && doc.termsSnapshot.depositPct) return doc.termsSnapshot.depositPct;
  return defaultDepositPct();
}

// ── ESTIMATE → INVOICE ───────────────────────
const ESTIMATE_STATUSES = ['draft', 'sent', 'approved', 'declined'];

function invoicesForEstimate(estimateId, docs) {
  return (docs || getDocs()).filter(d => d.type === 'invoice' && d.sourceEstimateId === estimateId);
}

// Credits = money actually received on earlier invoices for the same estimate.
// Unpaid deposit invoices are deliberately excluded; you can't credit what you haven't been paid.
function buildEstimateCredits(estimateId, docs) {
  return invoicesForEstimate(estimateId, docs)
    .filter(d => docPaid(d) > 0.005)
    .map(d => ({
      docId:  d.id,
      number: d.number,
      label:  `Less payment received (${d.number})`,
      amount: docPaid(d),
      date:   d.date
    }));
}

function createInvoiceFromEstimate(est, opts) {
  opts = opts || {};
  const mode = opts.billingMode || 'full';
  const docs = getDocs();
  const inv = {
    id: uid(),
    type: 'invoice',
    clientId: est.clientId,
    date: opts.date || new Date().toISOString().split('T')[0],
    number: generateDocNumber('invoice'),
    notes: opts.notes != null ? opts.notes : (est.notes || ''),
    termsOverride: opts.termsOverride || '',
    lineItems: JSON.parse(JSON.stringify(est.lineItems || [])),
    sourceEstimateId: est.id,
    billingMode: mode,
    depositPct: mode === 'deposit' ? (Number(opts.depositPct) || defaultDepositPct()) : null,
    credits: mode === 'balance' ? buildEstimateCredits(est.id, docs) : [],
    payments: [],
    status: 'unpaid'
  };
  upsertDoc(inv);
  return inv;
}

// ── DOCUMENT NUMBERING ───────────────────────
// Counter is persisted, so deleting a document never recycles its number.
function generateDocNumber(type) {
  const prefix = type === 'invoice' ? 'INV' : 'EST';
  const now = new Date();
  const key = `${prefix}-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const counters = JSON.parse(localStorage.getItem('en_counters') || '{}');
  // Safety net: never collide with a number already in use (e.g. after an import).
  let maxSeen = 0;
  const re = new RegExp('^' + key + '-(\\d+)$');
  getDocs().forEach(d => {
    const m = re.exec(d.number || '');
    if (m) maxSeen = Math.max(maxSeen, parseInt(m[1], 10));
  });
  const next = Math.max(counters[key] || 0, maxSeen) + 1;
  counters[key] = next;
  localStorage.setItem('en_counters', JSON.stringify(counters));
  return `${key}-${String(next).padStart(3, '0')}`;
}

// ── TERMS TEMPLATES ──────────────────────────
const INV_TERMS_DEFAULT = 'Please send payment within 30 days of receiving this invoice. There will be a 10% interest charge per month on late invoice.';

const EST_TERMS_DEFAULT = [
  { title: 'Timeline & Scope',  body: 'This estimate covers the work itemized above. If additional work is requested or the scope changes, I will quote it and get your approval before starting. Work will not exceed the estimated total without your approval.' },
  { title: 'Payment Terms',     body: '{deposit_pct} ({deposit}) due before work begins, with the balance of {balance} due on completion and payable within 14 days of invoice.' },
  { title: 'Revisions',         body: 'Two rounds of revisions are included. Additional rounds are quoted separately.' },
  { title: 'Ownership',         body: 'Full ownership of the completed work transfers to you on final payment.' },
  { title: 'Estimate Validity', body: 'Valid for 30 days from the date above. Rates and availability subject to change after this period.' }
];

const EST_CLOSING_DEFAULT = "Please review this estimate carefully. If you have any questions or would like to discuss the scope, timeline, or pricing, please don't hesitate to reach out. Once approved, work will begin as scheduled.";

// Placeholders available inside estimate term bodies/titles.
const TERM_PLACEHOLDERS = [
  { token: '{hours}',     desc: 'Total hours, e.g. "47 hours"' },
  { token: '{hours_num}', desc: 'Total hours, number only, e.g. "47"' },
  { token: '{total}',     desc: 'Estimated total, e.g. "$4,700.00"' },
  { token: '{deposit}',   desc: 'Deposit amount at your default %' },
  { token: '{balance}',   desc: 'Remaining balance after the deposit' },
  { token: '{deposit_pct}', desc: 'Deposit percentage, e.g. "50%"' },
  { token: '{rate}',      desc: 'Blended hourly rate (total ÷ hours)' },
  { token: '{items}',     desc: 'Number of line items' },
  { token: '{date}',      desc: 'Document date' },
  { token: '{number}',    desc: 'Document number, e.g. "EST-202608-001"' },
  { token: '{client}',    desc: 'Client name' },
  { token: '{name}',      desc: 'Your name (from Settings)' }
];

// Builds the substitution map for a document.
function termVars(doc, settings, client) {
  const items = doc.lineItems || [];
  const hrs   = items.reduce((s, i) => s + (i.qty || 0), 0);
  const total = docSubtotal(doc);
  const rate  = hrs > 0 ? total / hrs : 0;
  const hNum  = String(Math.round(hrs * 100) / 100);
  const pct   = defaultDepositPct(settings);
  const dep   = round2(total * pct / 100);
  return {
    hours:     `${hNum} hour${hrs !== 1 ? 's' : ''}`,
    hours_num: hNum,
    total:     fmtMoney(total),
    deposit:     fmtMoney(dep),
    balance:     fmtMoney(round2(total - dep)),
    deposit_pct: `${pct}%`,
    rate:      fmtMoney(rate),
    items:     String(items.length),
    date:      fmtDate(doc.date),
    number:    doc.number || '',
    client:    (client && client.name) || '',
    name:      (settings && settings.name) || ''
  };
}

// Replaces {token} placeholders. Unknown tokens are left untouched.
function fillTemplate(str, vars) {
  return String(str == null ? '' : str).replace(/\{(\w+)\}/g, (m, k) =>
    Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : m);
}

// Saved sections, falling back to defaults. Also migrates the old flat
// `estimateTerms` string into a single section so nothing is lost.
function getEstimateSections(settings) {
  const s = settings || getSettings();
  if (Array.isArray(s.estimateSections)) {
    const live = s.estimateSections.filter(x => x && x.enabled !== false && (x.title || x.body));
    return live.length ? live : [];
  }
  if (s.estimateTerms && s.estimateTerms.trim()) {
    return [{ title: 'Terms & Conditions', body: s.estimateTerms.trim(), enabled: true }];
  }
  return EST_TERMS_DEFAULT.map(x => ({ ...x, enabled: true }));
}

function getEstimateClosing(settings) {
  const s = settings || getSettings();
  if (s.estimateClosingEnabled === false) return '';
  return (s.estimateClosing != null && s.estimateClosing !== '')
    ? s.estimateClosing
    : EST_CLOSING_DEFAULT;
}

// ── MODAL ────────────────────────────────────
function openModal(id)  { document.getElementById(id)?.classList.add('open'); }
function closeModal(id) { document.getElementById(id)?.classList.remove('open'); }

// ── TOAST ────────────────────────────────────
function showToast(msg = 'Saved ✓') {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2000);
}

// ── NAV TITLE ────────────────────────────────
// Injects the user's name into nav title if element exists
function setNavTitle() {
  const el = document.getElementById('nav-title');
  if (!el) return;
  const s = getSettings();
  el.textContent = s.name ? `${s.name} — Contractor` : 'EN — Contractor';
}

// ── ONBOARDING ───────────────────────────────
function checkOnboarding(onComplete) {
  const s = getSettings();
  if (!s.name || !s.email) {
    openModal('onboard-modal');
  } else if (onComplete) {
    onComplete();
  }
}

function saveOnboarding(onComplete) {
  const name  = document.getElementById('ob-name')?.value.trim();
  const email = document.getElementById('ob-email')?.value.trim();
  if (!name || !email) { alert('Name and email are required.'); return; }

  const s = getSettings();
  s.name    = name;
  s.email   = email;
  s.phone   = document.getElementById('ob-phone')?.value.trim() || '';
  s.address = document.getElementById('ob-address')?.value.trim() || '';
  if (!s.invoiceTerms) s.invoiceTerms = INV_TERMS_DEFAULT;

  saveSettings(s);
  closeModal('onboard-modal');
  setNavTitle();
  if (onComplete) onComplete();
}
