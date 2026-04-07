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
  if (!s.invoiceTerms) s.invoiceTerms = 'Please send payment within 30 days of receiving this invoice. There will be a 10% interest charge per month on late invoice.';

  saveSettings(s);
  closeModal('onboard-modal');
  setNavTitle();
  if (onComplete) onComplete();
}
