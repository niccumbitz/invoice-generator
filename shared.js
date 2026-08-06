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

function docTotal(doc) {
  return (doc.lineItems || []).reduce((s, i) => s + (i.qty || 0) * (i.price || 0), 0);
}

function generateDocNumber(type) {
  const docs = getDocs();
  const prefix = type === 'invoice' ? 'INV' : 'EST';
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const existing = docs.filter(d => d.number?.startsWith(prefix));
  const seq = String(existing.length + 1).padStart(3, '0');
  return `${prefix}-${y}${m}-${seq}`;
}

// ── TERMS TEMPLATES ──────────────────────────
const INV_TERMS_DEFAULT = 'Please send payment within 30 days of receiving this invoice. There will be a 10% interest charge per month on late invoice.';

const EST_TERMS_DEFAULT = [
  { title: 'Timeline & Scope',  body: 'This project is estimated at {hours} to complete. If the project requires significantly more time than estimated, work will pause for discussion about additional time allocation or scope adjustment.' },
  { title: 'Payment Terms',     body: 'Payment in full ({total}) is due upon project completion. Final invoice will reflect actual hours worked and will be sent upon completion. Payment is due within 30 days of invoice date.' },
  { title: 'Estimate Validity', body: 'This estimate is valid for 30 days from the date above. Rates and availability subject to change after this period.' }
];

const EST_CLOSING_DEFAULT = "Please review this estimate carefully. If you have any questions or would like to discuss the scope, timeline, or pricing, please don't hesitate to reach out. Once approved, work will begin as scheduled.";

// Placeholders available inside estimate term bodies/titles.
const TERM_PLACEHOLDERS = [
  { token: '{hours}',     desc: 'Total hours, e.g. "47 hours"' },
  { token: '{hours_num}', desc: 'Total hours, number only, e.g. "47"' },
  { token: '{total}',     desc: 'Estimated total, e.g. "$4,700.00"' },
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
  const total = docTotal(doc);
  const rate  = hrs > 0 ? total / hrs : 0;
  const hNum  = String(Math.round(hrs * 100) / 100);
  return {
    hours:     `${hNum} hour${hrs !== 1 ? 's' : ''}`,
    hours_num: hNum,
    total:     fmtMoney(total),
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
