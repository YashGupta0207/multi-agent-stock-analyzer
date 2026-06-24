/* ═══════════════════════════════════════════════════════════════════════════
   StockSense AI — Main JavaScript
   ═══════════════════════════════════════════════════════════════════════════ */

'use strict';

// ── State ─────────────────────────────────────────────────────────────────────
let currentJobId = null;
let pollingInterval = null;
let timerInterval = null;
let elapsedSeconds = 0;
let currentStep = 0;  // 0 = not started, 1-4 = steps
let stepTimers = [];  // timeouts for fake step progression

// ── DOM refs ──────────────────────────────────────────────────────────────────
const analyzeForm       = document.getElementById('analyzeForm');
const stockInput        = document.getElementById('stockInput');
const analyzeBtn        = document.getElementById('analyzeBtn');
const formError         = document.getElementById('formError');

const progressSection   = document.getElementById('progressSection');
const progressSymbol    = document.getElementById('progressSymbol');
const elapsedTimer      = document.getElementById('elapsedTimer');
const cancelBtn         = document.getElementById('cancelBtn');

const resultsSection    = document.getElementById('resultsSection');
const resultSymbol      = document.getElementById('resultSymbol');
const resultMeta        = document.getElementById('resultMeta');
const reportContent     = document.getElementById('reportContent');

const errorSection      = document.getElementById('errorSection');
const errorMessage      = document.getElementById('errorMessage');
const retryBtn          = document.getElementById('retryBtn');

const copyBtn           = document.getElementById('copyBtn');
const downloadBtn       = document.getElementById('downloadBtn');
const newAnalysisBtn    = document.getElementById('newAnalysisBtn');

const prevJobsSection   = document.getElementById('prevJobsSection');
const prevJobsList      = document.getElementById('prevJobsList');

// ── Quick picks ───────────────────────────────────────────────────────────────
document.querySelectorAll('.qp-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    stockInput.value = chip.dataset.symbol;
    stockInput.focus();
    // small bounce animation
    chip.style.transform = 'scale(0.93)';
    setTimeout(() => { chip.style.transform = ''; }, 150);
  });
});

// ── Form submit ───────────────────────────────────────────────────────────────
analyzeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const symbol = stockInput.value.trim().toUpperCase();
  if (!symbol) {
    showFormError('Please enter a stock symbol (e.g. RELIANCE.NS)');
    return;
  }
  clearFormError();
  await startAnalysis(symbol);
});

retryBtn.addEventListener('click', () => {
  showSection('hero');
  stockInput.focus();
});

cancelBtn.addEventListener('click', () => {
  stopPolling();
  clearStepTimers();
  showSection('hero');
  analyzeBtn.disabled = false;
});

newAnalysisBtn.addEventListener('click', () => {
  showSection('hero');
  stockInput.value = '';
  stockInput.focus();
});

copyBtn.addEventListener('click', async () => {
  const text = reportContent.innerText || reportContent.textContent;
  try {
    await navigator.clipboard.writeText(text);
    copyBtn.innerHTML = '<span>✅</span> Copied!';
    setTimeout(() => { copyBtn.innerHTML = '<span>📋</span> Copy'; }, 2000);
  } catch {
    copyBtn.innerHTML = '<span>❌</span> Failed';
    setTimeout(() => { copyBtn.innerHTML = '<span>📋</span> Copy'; }, 2000);
  }
});

downloadBtn.addEventListener('click', () => {
  const mdText = window._lastReportMd || reportContent.innerText;
  const symbol = resultSymbol.textContent || 'stock';
  const date   = new Date().toISOString().split('T')[0];
  const blob   = new Blob([mdText], { type: 'text/markdown;charset=utf-8' });
  const url    = URL.createObjectURL(blob);
  const a      = document.createElement('a');
  a.href = url;
  a.download = `${symbol}_analysis_${date}.md`;
  a.click();
  URL.revokeObjectURL(url);
});

// ── Core: start analysis ──────────────────────────────────────────────────────
async function startAnalysis(symbol) {
  analyzeBtn.disabled = true;
  currentStep = 0;
  elapsedSeconds = 0;
  resetSteps();

  try {
    const res  = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stock_symbol: symbol }),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Failed to start analysis');

    currentJobId = data.job_id;
    progressSymbol.textContent = symbol;
    showSection('progress');

    startTimer();
    simulateStepProgress();
    startPolling();

  } catch (err) {
    analyzeBtn.disabled = false;
    showFormError(err.message || 'Could not connect to server');
  }
}

// ── Polling ───────────────────────────────────────────────────────────────────
function startPolling() {
  pollingInterval = setInterval(async () => {
    if (!currentJobId) return;
    try {
      const res  = await fetch(`/api/status/${currentJobId}`);
      const data = await res.json();
      handleJobUpdate(data);
    } catch {
      // network hiccup — keep polling
    }
  }, 3000);
}

function stopPolling() {
  if (pollingInterval) { clearInterval(pollingInterval); pollingInterval = null; }
  if (timerInterval)   { clearInterval(timerInterval);   timerInterval   = null; }
}

function handleJobUpdate(job) {
  if (job.status === 'done') {
    stopPolling();
    clearStepTimers();
    completeAllSteps();
    setTimeout(() => showResults(job), 800);
  } else if (job.status === 'error') {
    stopPolling();
    clearStepTimers();
    showError(job.error || 'An unknown error occurred');
  }
}

// ── Results ───────────────────────────────────────────────────────────────────
function showResults(job) {
  resultSymbol.textContent = job.stock_symbol;
  const ts = job.finished_at
    ? new Date(job.finished_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
    : '';
  resultMeta.textContent = ts ? `Analysis completed on ${ts} IST` : 'Analysis complete';

  window._lastReportMd = job.result_md || '';
  if (job.result_html) {
    reportContent.innerHTML = job.result_html;
  } else if (job.result_md) {
    reportContent.innerHTML = marked.parse(job.result_md);
  } else {
    reportContent.innerHTML = '<p>No report content received.</p>';
  }

  showSection('results');
  analyzeBtn.disabled = false;
  refreshPrevJobs();

  // Smooth scroll to results
  setTimeout(() => {
    resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 100);
}

// ── Previous jobs ─────────────────────────────────────────────────────────────
async function refreshPrevJobs() {
  try {
    const res  = await fetch('/api/jobs');
    const jobs = await res.json();
    const done = jobs.filter(j => j.status === 'done' && j.job_id !== currentJobId);
    if (done.length === 0) { prevJobsSection.style.display = 'none'; return; }
    prevJobsSection.style.display = '';
    prevJobsList.innerHTML = '';
    done.slice(0, 8).forEach(job => {
      const chip = document.createElement('button');
      chip.className = 'prev-job-chip';
      chip.type = 'button';
      chip.setAttribute('aria-label', `Load report for ${job.stock_symbol}`);
      chip.innerHTML = `
        <span class="prev-job-status status-done"></span>
        ${job.stock_symbol}
      `;
      chip.addEventListener('click', () => showResults(job));
      prevJobsList.appendChild(chip);
    });
  } catch { prevJobsSection.style.display = 'none'; }
}

// ── Timer ─────────────────────────────────────────────────────────────────────
function startTimer() {
  elapsedSeconds = 0;
  elapsedTimer.textContent = '0s';
  timerInterval = setInterval(() => {
    elapsedSeconds++;
    const m = Math.floor(elapsedSeconds / 60);
    const s = elapsedSeconds % 60;
    elapsedTimer.textContent = m > 0 ? `${m}m ${s}s` : `${s}s`;
  }, 1000);
}

// ── Step simulation (CrewAI doesn't expose per-step events, so we simulate) ──
//    Each step takes roughly 25-35 s in practice.
const STEP_DURATIONS = [28000, 28000, 30000, 35000];  // ms

function simulateStepProgress() {
  let cumulative = 0;
  STEP_DURATIONS.forEach((duration, idx) => {
    const stepNum = idx + 1;
    // Activate step after cumulative delay
    const activateTimer = setTimeout(() => {
      activateStep(stepNum);
    }, cumulative + 200);
    stepTimers.push(activateTimer);
    cumulative += duration;
  });
}

function activateStep(n) {
  currentStep = n;
  const stepEl  = document.getElementById(`step${n}`);
  const statusEl = document.getElementById(`status${n}`);
  const fillEl   = document.getElementById(`fill${n}`);
  if (!stepEl) return;

  // Previous steps: mark done
  for (let i = 1; i < n; i++) {
    const s = document.getElementById(`step${i}`);
    const st = document.getElementById(`status${i}`);
    const f  = document.getElementById(`fill${i}`);
    if (s) { s.classList.remove('active'); s.classList.add('done'); }
    if (st) st.textContent = '✅ Complete';
    if (f) f.style.width = '100%';
  }

  // Current step: active
  stepEl.classList.add('active');
  statusEl.textContent = 'Running…';
  // Animate fill to 90%
  setTimeout(() => { if (fillEl) fillEl.style.width = '90%'; }, 300);
}

function completeAllSteps() {
  for (let i = 1; i <= 4; i++) {
    const s  = document.getElementById(`step${i}`);
    const st = document.getElementById(`status${i}`);
    const f  = document.getElementById(`fill${i}`);
    if (s) { s.classList.remove('active'); s.classList.add('done'); }
    if (st) st.textContent = '✅ Complete';
    if (f) f.style.width = '100%';
  }
}

function resetSteps() {
  for (let i = 1; i <= 4; i++) {
    const s  = document.getElementById(`step${i}`);
    const st = document.getElementById(`status${i}`);
    const f  = document.getElementById(`fill${i}`);
    if (s) { s.classList.remove('active', 'done'); }
    if (st) st.textContent = 'Waiting…';
    if (f) f.style.width = '0%';
  }
}

function clearStepTimers() {
  stepTimers.forEach(t => clearTimeout(t));
  stepTimers = [];
}

// ── Section visibility ────────────────────────────────────────────────────────
/**
 * @param {'hero' | 'progress' | 'results' | 'error'} section
 */
function showSection(section) {
  // Always keep hero visible
  progressSection.classList.add('hidden');
  resultsSection.classList.add('hidden');
  errorSection.classList.add('hidden');

  if (section === 'progress') {
    progressSection.classList.remove('hidden');
    progressSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (section === 'results') {
    resultsSection.classList.remove('hidden');
  } else if (section === 'error') {
    errorSection.classList.remove('hidden');
    errorSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function showError(msg) {
  analyzeBtn.disabled = false;
  errorMessage.textContent = msg;
  showSection('error');
}

// ── Form helpers ──────────────────────────────────────────────────────────────
function showFormError(msg) {
  formError.textContent = msg;
  stockInput.style.color = 'var(--accent-danger)';
  setTimeout(() => { stockInput.style.color = ''; }, 2000);
}
function clearFormError() {
  formError.textContent = '';
}

// ── Smooth entrance animations on scroll ──────────────────────────────────────
const observer = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.style.animationPlayState = 'running';
    }
  });
}, { threshold: 0.1 });

document.querySelectorAll('.agent-card').forEach(card => {
  card.style.animationPlayState = 'paused';
  observer.observe(card);
});

// ── Footer year ───────────────────────────────────────────────────────────────
const footerYearEl = document.getElementById('footerYear');
if (footerYearEl) footerYearEl.textContent = new Date().getFullYear();

// ── Boot ──────────────────────────────────────────────────────────────────────
(async function boot() {
  // Load any pre-existing jobs from server (e.g. after page refresh)
  try {
    const res  = await fetch('/api/jobs');
    const jobs = await res.json();
    const done = jobs.filter(j => j.status === 'done');
    if (done.length > 0) refreshPrevJobs();
  } catch { /* server not ready */ }
})();