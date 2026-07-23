/* ===================== STATE & STORAGE ===================== */
const THEME_KEY = 'finance_manager_theme';

const DEFAULT_CATEGORIES = [
  { id: 'cat_food', name: 'Makanan & Minuman', type: 'expense', color: '#e0553f' },
  { id: 'cat_transport', name: 'Transportasi', type: 'expense', color: '#f5a623' },
  { id: 'cat_shopping', name: 'Belanja', type: 'expense', color: '#a259d9' },
  { id: 'cat_bills', name: 'Tagihan & Utilitas', type: 'expense', color: '#4f6df5' },
  { id: 'cat_entertainment', name: 'Hiburan', type: 'expense', color: '#ec4899' },
  { id: 'cat_health', name: 'Kesehatan', type: 'expense', color: '#06b6d4' },
  { id: 'cat_education', name: 'Pendidikan', type: 'expense', color: '#8b5cf6' },
  { id: 'cat_other_exp', name: 'Lainnya', type: 'expense', color: '#6b7280' },
  { id: 'cat_salary', name: 'Gaji', type: 'income', color: '#17a673' },
  { id: 'cat_bonus', name: 'Bonus', type: 'income', color: '#22c55e' },
  { id: 'cat_invest', name: 'Investasi', type: 'income', color: '#0ea5e9' },
  { id: 'cat_gift', name: 'Hadiah', type: 'income', color: '#f59e0b' },
  { id: 'cat_other_inc', name: 'Lainnya', type: 'income', color: '#84cc16' },
];

const DEFAULT_ACCOUNTS = [
  { id: 'acc_cash', name: 'Tunai', type: 'cash', initialBalance: 0 },
  { id: 'acc_bank', name: 'Rekening Bank', type: 'bank', initialBalance: 0 },
];

function defaultState() {
  return {
    accounts: JSON.parse(JSON.stringify(DEFAULT_ACCOUNTS)),
    categories: JSON.parse(JSON.stringify(DEFAULT_CATEGORIES)),
    transactions: [],
    budgets: [],
    goals: [],
  };
}

let state = defaultState();

function saveState() {
  if (!currentUser) return;
  rtdb.ref('users/' + currentUser.uid).set(state).catch((err) => {
    console.error('Gagal menyimpan ke cloud:', err);
  });
}

function uid(prefix) {
  return (prefix ? prefix + '_' : '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/* ===================== HELPERS ===================== */
function formatCurrency(n) {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(n || 0);
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function currentMonthKey() {
  return new Date().toISOString().slice(0, 7);
}

function monthKeyOf(dateStr) {
  return dateStr.slice(0, 7);
}

function monthLabel(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function getAccount(id) { return state.accounts.find(a => a.id === id); }
function getCategory(id) { return state.categories.find(c => c.id === id); }

function accountBalance(accountId) {
  const acc = getAccount(accountId);
  if (!acc) return 0;
  let balance = Number(acc.initialBalance) || 0;
  for (const tx of state.transactions) {
    if (tx.type === 'income' && tx.accountId === accountId) balance += tx.amount;
    else if (tx.type === 'expense' && tx.accountId === accountId) balance -= tx.amount;
    else if (tx.type === 'transfer') {
      if (tx.accountId === accountId) balance -= tx.amount;
      if (tx.toAccountId === accountId) balance += tx.amount;
    }
  }
  return balance;
}

function netWorth() {
  return state.accounts.reduce((sum, a) => sum + accountBalance(a.id), 0);
}

function monthTotals(monthKey) {
  let income = 0, expense = 0;
  for (const tx of state.transactions) {
    if (monthKeyOf(tx.date) !== monthKey) continue;
    if (tx.type === 'income') income += tx.amount;
    else if (tx.type === 'expense') expense += tx.amount;
  }
  return { income, expense };
}

function expenseByCategory(monthKey) {
  const map = {};
  for (const tx of state.transactions) {
    if (tx.type !== 'expense') continue;
    if (monthKeyOf(tx.date) !== monthKey) continue;
    map[tx.categoryId] = (map[tx.categoryId] || 0) + tx.amount;
  }
  return map;
}

/* ===================== VIEW SWITCHING ===================== */
const viewTitles = {
  dashboard: 'Dashboard',
  transactions: 'Transaksi',
  budgets: 'Anggaran',
  goals: 'Tujuan Tabungan',
  accounts: 'Akun',
  settings: 'Pengaturan',
};

function switchView(view) {
  document.querySelectorAll('.nav-item').forEach(btn => btn.classList.toggle('active', btn.dataset.view === view));
  document.querySelectorAll('.view').forEach(sec => sec.classList.toggle('active', sec.id === 'view-' + view));
  document.getElementById('viewTitle').textContent = viewTitles[view] || view;
  renderAll();
}

/* ===================== RENDER: DASHBOARD ===================== */
let expenseChartInstance = null;
let trendChartInstance = null;

function renderDashboard() {
  const mKey = currentMonthKey();
  document.getElementById('statNetWorth').textContent = formatCurrency(netWorth());
  const { income, expense } = monthTotals(mKey);
  document.getElementById('statIncome').textContent = formatCurrency(income);
  document.getElementById('statExpense').textContent = formatCurrency(expense);
  const savingsRate = income > 0 ? Math.round(((income - expense) / income) * 100) : 0;
  document.getElementById('statSavingsRate').textContent = savingsRate + '%';

  renderExpenseCategoryChart(mKey);
  renderTrendChart();
  renderRecentTransactions();
  renderBudgetSummary(mKey);
}

function renderExpenseCategoryChart(mKey) {
  const map = expenseByCategory(mKey);
  const entries = Object.entries(map);
  const canvas = document.getElementById('expenseCategoryChart');
  const emptyEl = document.getElementById('expenseCategoryEmpty');

  if (expenseChartInstance) { expenseChartInstance.destroy(); expenseChartInstance = null; }

  if (entries.length === 0) {
    canvas.style.display = 'none';
    emptyEl.style.display = 'block';
    return;
  }
  canvas.style.display = 'block';
  emptyEl.style.display = 'none';

  const labels = entries.map(([catId]) => getCategory(catId)?.name || 'Tidak diketahui');
  const data = entries.map(([, amt]) => amt);
  const colors = entries.map(([catId]) => getCategory(catId)?.color || '#999');

  expenseChartInstance = new Chart(canvas, {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 0 }] },
    options: {
      plugins: { legend: { position: 'right', labels: { color: getComputedStyle(document.body).color, boxWidth: 12, font: { size: 11 } } } },
    },
  });
}

function renderTrendChart() {
  const canvas = document.getElementById('trendChart');
  if (trendChartInstance) { trendChartInstance.destroy(); trendChartInstance = null; }

  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(d.toISOString().slice(0, 7));
  }
  const incomeData = months.map(mk => monthTotals(mk).income);
  const expenseData = months.map(mk => monthTotals(mk).expense);
  const labels = months.map(mk => {
    const [y, m] = mk.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'short', year: '2-digit' });
  });

  const textColor = getComputedStyle(document.body).color;
  trendChartInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Pemasukan', data: incomeData, backgroundColor: '#17a673' },
        { label: 'Pengeluaran', data: expenseData, backgroundColor: '#e0553f' },
      ],
    },
    options: {
      scales: {
        x: { ticks: { color: textColor }, grid: { display: false } },
        y: { ticks: { color: textColor }, grid: { color: 'rgba(128,128,128,0.15)' } },
      },
      plugins: { legend: { labels: { color: textColor } } },
    },
  });
}

function renderRecentTransactions() {
  const container = document.getElementById('recentTransactions');
  const sorted = [...state.transactions].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const recent = sorted.slice(0, 6);
  if (recent.length === 0) {
    container.innerHTML = '<div class="empty-hint">Belum ada transaksi.</div>';
    return;
  }
  container.innerHTML = recent.map(tx => transactionRowHtml(tx, false)).join('');
}

function renderBudgetSummary(mKey) {
  const container = document.getElementById('budgetSummary');
  const budgetsThisMonth = state.budgets.filter(b => b.month === mKey);
  if (budgetsThisMonth.length === 0) {
    container.innerHTML = '<div class="empty-hint">Belum ada anggaran diatur bulan ini.</div>';
    return;
  }
  const spentMap = expenseByCategory(mKey);
  container.innerHTML = budgetsThisMonth.map(b => {
    const cat = getCategory(b.categoryId);
    const spent = spentMap[b.categoryId] || 0;
    const pct = b.limit > 0 ? Math.min(100, Math.round((spent / b.limit) * 100)) : 0;
    const over = spent > b.limit;
    return `<div class="list-row">
      <div class="lr-left">
        <span class="lr-title">${cat ? cat.name : 'Kategori'}</span>
        <span class="lr-sub">${formatCurrency(spent)} / ${formatCurrency(b.limit)}</span>
      </div>
      <div style="width:100px">
        <div class="progress-track"><div class="progress-fill ${over ? 'over' : ''}" style="width:${pct}%"></div></div>
      </div>
    </div>`;
  }).join('');
}

function transactionRowHtml(tx, withActions) {
  const cat = tx.categoryId ? getCategory(tx.categoryId) : null;
  const acc = getAccount(tx.accountId);
  const toAcc = tx.toAccountId ? getAccount(tx.toAccountId) : null;
  let title, sub, amountHtml;
  if (tx.type === 'transfer') {
    title = `Transfer: ${acc ? acc.name : '?'} → ${toAcc ? toAcc.name : '?'}`;
    sub = `${formatDate(tx.date)}${tx.note ? ' · ' + tx.note : ''}`;
    amountHtml = `<span class="amount-transfer">${formatCurrency(tx.amount)}</span>`;
  } else {
    title = `${cat ? cat.name : 'Tanpa kategori'} · ${acc ? acc.name : '?'}`;
    sub = `${formatDate(tx.date)}${tx.note ? ' · ' + tx.note : ''}`;
    const sign = tx.type === 'income' ? '+' : '-';
    amountHtml = `<span class="amount-${tx.type}">${sign} ${formatCurrency(tx.amount)}</span>`;
  }
  const actions = withActions ? `
    <div>
      <button class="tx-icon-btn" onclick="openTransactionModal('${tx.id}')" title="Edit">✏️</button>
      <button class="tx-icon-btn" onclick="deleteTransaction('${tx.id}')" title="Hapus">🗑️</button>
    </div>` : '';
  return `<div class="list-row">
    <div class="lr-left"><span class="lr-title">${title}</span><span class="lr-sub">${sub}</span></div>
    <div style="display:flex;align-items:center;gap:10px">${amountHtml}${actions}</div>
  </div>`;
}

/* ===================== RENDER: TRANSACTIONS ===================== */
function populateFilterOptions() {
  const catSel = document.getElementById('filterCategory');
  const accSel = document.getElementById('filterAccount');
  catSel.innerHTML = '<option value="">Semua Kategori</option>' +
    state.categories.map(c => `<option value="${c.id}">${c.name} (${c.type === 'income' ? 'Masuk' : 'Keluar'})</option>`).join('');
  accSel.innerHTML = '<option value="">Semua Akun</option>' +
    state.accounts.map(a => `<option value="${a.id}">${a.name}</option>`).join('');
}

function renderTransactionsView() {
  populateFilterOptions();
  const search = document.getElementById('filterSearch').value.toLowerCase();
  const type = document.getElementById('filterType').value;
  const cat = document.getElementById('filterCategory').value;
  const acc = document.getElementById('filterAccount').value;
  const month = document.getElementById('filterMonth').value;

  let list = [...state.transactions];
  if (search) list = list.filter(tx => (tx.note || '').toLowerCase().includes(search));
  if (type) list = list.filter(tx => tx.type === type);
  if (cat) list = list.filter(tx => tx.categoryId === cat);
  if (acc) list = list.filter(tx => tx.accountId === acc || tx.toAccountId === acc);
  if (month) list = list.filter(tx => monthKeyOf(tx.date) === month);
  list.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  const tbody = document.getElementById('transactionsTableBody');
  const emptyEl = document.getElementById('transactionsEmpty');
  if (list.length === 0) {
    tbody.innerHTML = '';
    emptyEl.style.display = 'block';
    return;
  }
  emptyEl.style.display = 'none';

  tbody.innerHTML = list.map(tx => {
    const cat = tx.categoryId ? getCategory(tx.categoryId) : null;
    const acc = getAccount(tx.accountId);
    const toAcc = tx.toAccountId ? getAccount(tx.toAccountId) : null;
    const typeLabel = tx.type === 'income' ? 'Pemasukan' : tx.type === 'expense' ? 'Pengeluaran' : 'Transfer';
    const accLabel = tx.type === 'transfer' ? `${acc?.name || '?'} → ${toAcc?.name || '?'}` : (acc?.name || '-');
    const sign = tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : '';
    return `<tr>
      <td>${formatDate(tx.date)}</td>
      <td>${typeLabel}</td>
      <td>${cat ? cat.name : '-'}</td>
      <td>${accLabel}</td>
      <td>${tx.note || '-'}</td>
      <td class="amount-${tx.type}">${sign} ${formatCurrency(tx.amount)}</td>
      <td>
        <button class="tx-icon-btn" onclick="openTransactionModal('${tx.id}')" title="Edit">✏️</button>
        <button class="tx-icon-btn" onclick="deleteTransaction('${tx.id}')" title="Hapus">🗑️</button>
      </td>
    </tr>`;
  }).join('');
}

function deleteTransaction(id) {
  if (!confirm('Hapus transaksi ini?')) return;
  state.transactions = state.transactions.filter(tx => tx.id !== id);
  saveState();
  renderAll();
}

/* ===================== RENDER: BUDGETS ===================== */
function renderBudgetsView() {
  const monthInput = document.getElementById('budgetMonth');
  if (!monthInput.value) monthInput.value = currentMonthKey();
  const mKey = monthInput.value;
  const spentMap = expenseByCategory(mKey);
  const expenseCats = state.categories.filter(c => c.type === 'expense');

  const container = document.getElementById('budgetsList');
  container.innerHTML = expenseCats.map(cat => {
    const budget = state.budgets.find(b => b.categoryId === cat.id && b.month === mKey);
    const limit = budget ? budget.limit : 0;
    const spent = spentMap[cat.id] || 0;
    const pct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
    const over = limit > 0 && spent > limit;
    return `<div class="card budget-card">
      <div class="budget-head">
        <span><span class="color-swatch" style="background:${cat.color}"></span>${cat.name}</span>
      </div>
      <div class="progress-track"><div class="progress-fill ${over ? 'over' : ''}" style="width:${pct}%"></div></div>
      <div class="budget-foot">
        <span>${formatCurrency(spent)} terpakai</span>
        <span>${over ? '⚠️ Melebihi! ' : ''}Limit: ${formatCurrency(limit)}</span>
      </div>
      <div class="modal-actions" style="margin-top:10px">
        <button class="btn-secondary" onclick="openBudgetModal('${cat.id}','${mKey}')">Atur Limit</button>
      </div>
    </div>`;
  }).join('');
}

function openBudgetModal(categoryId, monthKey) {
  const cat = getCategory(categoryId);
  const existing = state.budgets.find(b => b.categoryId === categoryId && b.month === monthKey);
  openModal(`Atur Anggaran: ${cat.name}`, `
    <div class="form-group">
      <label>Bulan</label>
      <input type="text" value="${monthLabel(monthKey)}" disabled>
    </div>
    <div class="form-group">
      <label>Limit Anggaran (Rp)</label>
      <input type="number" id="budgetLimitInput" min="0" value="${existing ? existing.limit : ''}" placeholder="0">
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">Batal</button>
      <button class="btn-primary" onclick="saveBudget('${categoryId}','${monthKey}')">Simpan</button>
    </div>
  `);
}

function saveBudget(categoryId, monthKey) {
  const limit = Number(document.getElementById('budgetLimitInput').value) || 0;
  const existing = state.budgets.find(b => b.categoryId === categoryId && b.month === monthKey);
  if (existing) {
    existing.limit = limit;
  } else {
    state.budgets.push({ id: uid('bud'), categoryId, month: monthKey, limit });
  }
  saveState();
  closeModal();
  renderAll();
}

/* ===================== RENDER: GOALS ===================== */
function renderGoalsView() {
  const container = document.getElementById('goalsList');
  if (state.goals.length === 0) {
    container.innerHTML = '<div class="empty-hint">Belum ada tujuan tabungan. Klik "+ Tambah Tujuan" untuk mulai.</div>';
    return;
  }
  container.innerHTML = state.goals.map(g => {
    const pct = g.targetAmount > 0 ? Math.min(100, Math.round((g.currentAmount / g.targetAmount) * 100)) : 0;
    return `<div class="card goal-card">
      <div class="goal-title">🏁 ${g.name}</div>
      <div class="goal-amounts">${formatCurrency(g.currentAmount)} dari ${formatCurrency(g.targetAmount)} ${g.deadline ? '· target ' + formatDate(g.deadline) : ''}</div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:${g.color || '#4f6df5'}"></div></div>
      <div class="budget-foot"><span>${pct}% tercapai</span></div>
      <div class="goal-actions">
        <button class="btn-secondary" onclick="addFundsToGoal('${g.id}')">+ Tambah Dana</button>
        <button class="btn-secondary" onclick="openGoalModal('${g.id}')">Edit</button>
        <button class="btn-danger" onclick="deleteGoal('${g.id}')">Hapus</button>
      </div>
    </div>`;
  }).join('');
}

function addFundsToGoal(id) {
  const amountStr = prompt('Tambah dana berapa (Rp)?');
  if (!amountStr) return;
  const amount = Number(amountStr);
  if (!amount || amount <= 0) { alert('Jumlah tidak valid.'); return; }
  const goal = state.goals.find(g => g.id === id);
  goal.currentAmount += amount;
  saveState();
  renderAll();
}

function openGoalModal(id) {
  const editing = id ? state.goals.find(g => g.id === id) : null;
  openModal(editing ? 'Edit Tujuan' : 'Tambah Tujuan', `
    <div class="form-group">
      <label>Nama Tujuan</label>
      <input type="text" id="goalName" value="${editing ? editing.name : ''}" placeholder="Contoh: Dana Darurat">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Target (Rp)</label>
        <input type="number" id="goalTarget" min="0" value="${editing ? editing.targetAmount : ''}">
      </div>
      <div class="form-group">
        <label>Sudah Terkumpul (Rp)</label>
        <input type="number" id="goalCurrent" min="0" value="${editing ? editing.currentAmount : 0}">
      </div>
    </div>
    <div class="form-group">
      <label>Target Tanggal (opsional)</label>
      <input type="date" id="goalDeadline" value="${editing && editing.deadline ? editing.deadline : ''}">
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">Batal</button>
      <button class="btn-primary" onclick="saveGoal(${editing ? `'${editing.id}'` : 'null'})">Simpan</button>
    </div>
  `);
}

function saveGoal(id) {
  const name = document.getElementById('goalName').value.trim();
  const targetAmount = Number(document.getElementById('goalTarget').value) || 0;
  const currentAmount = Number(document.getElementById('goalCurrent').value) || 0;
  const deadline = document.getElementById('goalDeadline').value || null;
  if (!name || targetAmount <= 0) { alert('Nama dan target harus diisi.'); return; }

  if (id) {
    const g = state.goals.find(g => g.id === id);
    Object.assign(g, { name, targetAmount, currentAmount, deadline });
  } else {
    const colors = ['#4f6df5', '#17a673', '#e0553f', '#a259d9', '#f5a623'];
    state.goals.push({ id: uid('goal'), name, targetAmount, currentAmount, deadline, color: colors[state.goals.length % colors.length] });
  }
  saveState();
  closeModal();
  renderAll();
}

function deleteGoal(id) {
  if (!confirm('Hapus tujuan tabungan ini?')) return;
  state.goals = state.goals.filter(g => g.id !== id);
  saveState();
  renderAll();
}

/* ===================== RENDER: ACCOUNTS ===================== */
const ACCOUNT_TYPE_LABELS = { cash: 'Tunai', bank: 'Bank', ewallet: 'E-Wallet', other: 'Lainnya' };

function renderAccountsView() {
  const container = document.getElementById('accountsList');
  container.innerHTML = state.accounts.map(a => `
    <div class="card account-card">
      <div class="acc-name">${a.name}</div>
      <div class="acc-type">${ACCOUNT_TYPE_LABELS[a.type] || a.type}</div>
      <div class="acc-balance">${formatCurrency(accountBalance(a.id))}</div>
      <div class="acc-actions">
        <button class="btn-secondary" onclick="openAccountModal('${a.id}')">Edit</button>
        <button class="btn-danger" onclick="deleteAccount('${a.id}')">Hapus</button>
      </div>
    </div>`).join('');
}

function openAccountModal(id) {
  const editing = id ? getAccount(id) : null;
  openModal(editing ? 'Edit Akun' : 'Tambah Akun', `
    <div class="form-group">
      <label>Nama Akun</label>
      <input type="text" id="accName" value="${editing ? editing.name : ''}" placeholder="Contoh: Dompet Digital">
    </div>
    <div class="form-group">
      <label>Jenis Akun</label>
      <select id="accType">
        <option value="cash" ${editing?.type === 'cash' ? 'selected' : ''}>Tunai</option>
        <option value="bank" ${editing?.type === 'bank' ? 'selected' : ''}>Bank</option>
        <option value="ewallet" ${editing?.type === 'ewallet' ? 'selected' : ''}>E-Wallet</option>
        <option value="other" ${editing?.type === 'other' ? 'selected' : ''}>Lainnya</option>
      </select>
    </div>
    <div class="form-group">
      <label>Saldo Awal (Rp)</label>
      <input type="number" id="accInitial" value="${editing ? editing.initialBalance : 0}">
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">Batal</button>
      <button class="btn-primary" onclick="saveAccount(${editing ? `'${editing.id}'` : 'null'})">Simpan</button>
    </div>
  `);
}

function saveAccount(id) {
  const name = document.getElementById('accName').value.trim();
  const type = document.getElementById('accType').value;
  const initialBalance = Number(document.getElementById('accInitial').value) || 0;
  if (!name) { alert('Nama akun harus diisi.'); return; }

  if (id) {
    Object.assign(getAccount(id), { name, type, initialBalance });
  } else {
    state.accounts.push({ id: uid('acc'), name, type, initialBalance });
  }
  saveState();
  closeModal();
  renderAll();
}

function deleteAccount(id) {
  const usedInTx = state.transactions.some(tx => tx.accountId === id || tx.toAccountId === id);
  if (usedInTx) { alert('Akun tidak bisa dihapus karena masih dipakai di transaksi. Hapus transaksi terkait dulu.'); return; }
  if (!confirm('Hapus akun ini?')) return;
  state.accounts = state.accounts.filter(a => a.id !== id);
  saveState();
  renderAll();
}

/* ===================== RENDER: SETTINGS / CATEGORIES ===================== */
function renderSettingsView() {
  const container = document.getElementById('categoriesList');
  container.innerHTML = state.categories.map(c => `
    <div class="list-row">
      <div class="lr-left">
        <span class="lr-title"><span class="color-swatch" style="background:${c.color}"></span>${c.name}</span>
        <span class="lr-sub">${c.type === 'income' ? 'Pemasukan' : 'Pengeluaran'}</span>
      </div>
      <div>
        <button class="tx-icon-btn" onclick="openCategoryModal('${c.id}')" title="Edit">✏️</button>
        <button class="tx-icon-btn" onclick="deleteCategory('${c.id}')" title="Hapus">🗑️</button>
      </div>
    </div>`).join('');
}

function openCategoryModal(id) {
  const editing = id ? getCategory(id) : null;
  openModal(editing ? 'Edit Kategori' : 'Tambah Kategori', `
    <div class="form-group">
      <label>Nama Kategori</label>
      <input type="text" id="catName" value="${editing ? editing.name : ''}">
    </div>
    <div class="form-group">
      <label>Tipe</label>
      <select id="catType">
        <option value="expense" ${editing?.type === 'expense' ? 'selected' : ''}>Pengeluaran</option>
        <option value="income" ${editing?.type === 'income' ? 'selected' : ''}>Pemasukan</option>
      </select>
    </div>
    <div class="form-group">
      <label>Warna</label>
      <input type="color" id="catColor" value="${editing ? editing.color : '#4f6df5'}">
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">Batal</button>
      <button class="btn-primary" onclick="saveCategory(${editing ? `'${editing.id}'` : 'null'})">Simpan</button>
    </div>
  `);
}

function saveCategory(id) {
  const name = document.getElementById('catName').value.trim();
  const type = document.getElementById('catType').value;
  const color = document.getElementById('catColor').value;
  if (!name) { alert('Nama kategori harus diisi.'); return; }

  if (id) {
    Object.assign(getCategory(id), { name, type, color });
  } else {
    state.categories.push({ id: uid('cat'), name, type, color });
  }
  saveState();
  closeModal();
  renderAll();
}

function deleteCategory(id) {
  const usedInTx = state.transactions.some(tx => tx.categoryId === id);
  if (usedInTx) { alert('Kategori tidak bisa dihapus karena masih dipakai di transaksi.'); return; }
  if (!confirm('Hapus kategori ini?')) return;
  state.categories = state.categories.filter(c => c.id !== id);
  state.budgets = state.budgets.filter(b => b.categoryId !== id);
  saveState();
  renderAll();
}

/* ===================== TRANSACTION MODAL ===================== */
let currentTxType = 'expense';

function openTransactionModal(id) {
  const editing = id ? state.transactions.find(tx => tx.id === id) : null;
  currentTxType = editing ? editing.type : 'expense';

  openModal(editing ? 'Edit Transaksi' : 'Tambah Transaksi', `
    <div class="type-toggle">
      <button type="button" data-type="income" class="${currentTxType === 'income' ? 'active income' : ''}" onclick="setTxType('income')">Pemasukan</button>
      <button type="button" data-type="expense" class="${currentTxType === 'expense' ? 'active expense' : ''}" onclick="setTxType('expense')">Pengeluaran</button>
      <button type="button" data-type="transfer" class="${currentTxType === 'transfer' ? 'active transfer' : ''}" onclick="setTxType('transfer')">Transfer</button>
    </div>
    <div class="form-group">
      <label>Jumlah (Rp)</label>
      <input type="number" id="txAmount" min="0" value="${editing ? editing.amount : ''}" placeholder="0">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label id="txAccountLabel">Akun</label>
        <select id="txAccount">${state.accounts.map(a => `<option value="${a.id}" ${editing?.accountId === a.id ? 'selected' : ''}>${a.name}</option>`).join('')}</select>
      </div>
      <div class="form-group" id="txToAccountGroup" style="display:none">
        <label>Ke Akun</label>
        <select id="txToAccount">${state.accounts.map(a => `<option value="${a.id}" ${editing?.toAccountId === a.id ? 'selected' : ''}>${a.name}</option>`).join('')}</select>
      </div>
      <div class="form-group" id="txCategoryGroup">
        <label>Kategori</label>
        <select id="txCategory"></select>
      </div>
    </div>
    <div class="form-group">
      <label>Tanggal</label>
      <input type="date" id="txDate" value="${editing ? editing.date : todayStr()}">
    </div>
    <div class="form-group">
      <label>Catatan (opsional)</label>
      <input type="text" id="txNote" value="${editing ? (editing.note || '') : ''}" placeholder="Contoh: Makan siang">
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" onclick="closeModal()">Batal</button>
      <button class="btn-primary" onclick="saveTransaction(${editing ? `'${editing.id}'` : 'null'})">Simpan</button>
    </div>
  `);

  populateTxCategoryOptions(editing ? editing.categoryId : null);
  applyTxTypeUI();
}

function setTxType(type) {
  currentTxType = type;
  document.querySelectorAll('.type-toggle button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.type === type);
    btn.classList.toggle(type, btn.dataset.type === type);
  });
  populateTxCategoryOptions(null);
  applyTxTypeUI();
}

function applyTxTypeUI() {
  const toAccGroup = document.getElementById('txToAccountGroup');
  const catGroup = document.getElementById('txCategoryGroup');
  const accLabel = document.getElementById('txAccountLabel');
  if (currentTxType === 'transfer') {
    toAccGroup.style.display = 'flex';
    catGroup.style.display = 'none';
    accLabel.textContent = 'Dari Akun';
  } else {
    toAccGroup.style.display = 'none';
    catGroup.style.display = 'flex';
    accLabel.textContent = 'Akun';
  }
}

function populateTxCategoryOptions(selectedId) {
  const sel = document.getElementById('txCategory');
  if (!sel) return;
  const cats = state.categories.filter(c => c.type === currentTxType);
  sel.innerHTML = cats.map(c => `<option value="${c.id}" ${selectedId === c.id ? 'selected' : ''}>${c.name}</option>`).join('');
}

function saveTransaction(id) {
  const amount = Number(document.getElementById('txAmount').value);
  const accountId = document.getElementById('txAccount').value;
  const date = document.getElementById('txDate').value;
  const note = document.getElementById('txNote').value.trim();

  if (!amount || amount <= 0) { alert('Jumlah harus lebih dari 0.'); return; }
  if (!date) { alert('Tanggal harus diisi.'); return; }
  if (!accountId) { alert('Pilih akun terlebih dahulu.'); return; }

  const tx = { id: id || uid('tx'), type: currentTxType, amount, accountId, date, note };

  if (currentTxType === 'transfer') {
    const toAccountId = document.getElementById('txToAccount').value;
    if (toAccountId === accountId) { alert('Akun tujuan harus berbeda dari akun asal.'); return; }
    tx.toAccountId = toAccountId;
  } else {
    const categoryId = document.getElementById('txCategory').value;
    if (!categoryId) { alert('Pilih kategori terlebih dahulu.'); return; }
    tx.categoryId = categoryId;
  }

  if (id) {
    const idx = state.transactions.findIndex(t => t.id === id);
    state.transactions[idx] = tx;
  } else {
    state.transactions.push(tx);
  }
  saveState();
  closeModal();
  renderAll();
}

/* ===================== MODAL (generic) ===================== */
function openModal(title, bodyHtml) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = bodyHtml;
  document.getElementById('modalOverlay').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalOverlay').classList.add('hidden');
}

/* ===================== EXPORT / IMPORT / RESET ===================== */
function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `keuanganku-backup-${todayStr()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!parsed.accounts || !parsed.categories || !parsed.transactions) {
        throw new Error('Format file tidak valid.');
      }
      if (!confirm('Import akan menimpa seluruh data saat ini. Lanjutkan?')) return;
      state = {
        accounts: parsed.accounts || [],
        categories: parsed.categories || [],
        transactions: parsed.transactions || [],
        budgets: parsed.budgets || [],
        goals: parsed.goals || [],
      };
      saveState();
      renderAll();
      alert('Data berhasil di-import.');
    } catch (err) {
      alert('Gagal import: ' + err.message);
    }
  };
  reader.readAsText(file);
}

function resetAllData() {
  if (!confirm('Ini akan menghapus SEMUA data (akun, transaksi, anggaran, tujuan) secara permanen. Lanjutkan?')) return;
  if (!confirm('Yakin? Tindakan ini tidak bisa dibatalkan.')) return;
  state = defaultState();
  saveState();
  renderAll();
}

function loadSampleData() {
  if (!confirm('Ini akan menimpa data saat ini dengan data contoh. Lanjutkan?')) return;
  const now = new Date();
  const d = (offsetDays) => {
    const dt = new Date(now);
    dt.setDate(dt.getDate() - offsetDays);
    return dt.toISOString().slice(0, 10);
  };
  state = defaultState();
  state.accounts = [
    { id: 'acc_cash', name: 'Tunai', type: 'cash', initialBalance: 500000 },
    { id: 'acc_bank', name: 'Rekening Bank', type: 'bank', initialBalance: 5000000 },
    { id: 'acc_ewallet', name: 'E-Wallet', type: 'ewallet', initialBalance: 250000 },
  ];
  state.transactions = [
    { id: uid('tx'), type: 'income', amount: 8000000, accountId: 'acc_bank', categoryId: 'cat_salary', date: d(45), note: 'Gaji bulan lalu' },
    { id: uid('tx'), type: 'income', amount: 8000000, accountId: 'acc_bank', categoryId: 'cat_salary', date: d(15), note: 'Gaji bulan ini' },
    { id: uid('tx'), type: 'income', amount: 500000, accountId: 'acc_bank', categoryId: 'cat_bonus', date: d(10), note: 'Bonus proyek' },
    { id: uid('tx'), type: 'expense', amount: 1200000, accountId: 'acc_bank', categoryId: 'cat_bills', date: d(20), note: 'Listrik & internet' },
    { id: uid('tx'), type: 'expense', amount: 850000, accountId: 'acc_cash', categoryId: 'cat_food', date: d(3), note: 'Belanja mingguan' },
    { id: uid('tx'), type: 'expense', amount: 150000, accountId: 'acc_cash', categoryId: 'cat_food', date: d(1), note: 'Makan siang' },
    { id: uid('tx'), type: 'expense', amount: 300000, accountId: 'acc_ewallet', categoryId: 'cat_transport', date: d(5), note: 'Bensin & tol' },
    { id: uid('tx'), type: 'expense', amount: 200000, accountId: 'acc_ewallet', categoryId: 'cat_entertainment', date: d(7), note: 'Nonton bioskop' },
    { id: uid('tx'), type: 'expense', amount: 400000, accountId: 'acc_bank', categoryId: 'cat_shopping', date: d(12), note: 'Belanja pakaian' },
    { id: uid('tx'), type: 'transfer', amount: 1000000, accountId: 'acc_bank', toAccountId: 'acc_cash', date: d(14), note: 'Tarik tunai' },
  ];
  state.budgets = [
    { id: uid('bud'), categoryId: 'cat_food', month: currentMonthKey(), limit: 1500000 },
    { id: uid('bud'), categoryId: 'cat_transport', month: currentMonthKey(), limit: 500000 },
    { id: uid('bud'), categoryId: 'cat_entertainment', month: currentMonthKey(), limit: 300000 },
  ];
  state.goals = [
    { id: uid('goal'), name: 'Dana Darurat', targetAmount: 20000000, currentAmount: 6500000, deadline: null, color: '#4f6df5' },
    { id: uid('goal'), name: 'Liburan Akhir Tahun', targetAmount: 10000000, currentAmount: 2500000, deadline: `${now.getFullYear()}-12-20`, color: '#17a673' },
  ];
  saveState();
  renderAll();
  alert('Data contoh berhasil dimuat.');
}

/* ===================== DARK MODE ===================== */
function applyTheme(theme) {
  if (theme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.getElementById('darkModeToggle').textContent = '☀️ Mode Terang';
  } else {
    document.documentElement.removeAttribute('data-theme');
    document.getElementById('darkModeToggle').textContent = '🌙 Mode Gelap';
  }
}

function toggleTheme() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const next = isDark ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
  renderAll();
}

/* ===================== RENDER ALL ===================== */
function renderAll() {
  const activeView = document.querySelector('.view.active')?.id?.replace('view-', '') || 'dashboard';
  if (activeView === 'dashboard') renderDashboard();
  else if (activeView === 'transactions') renderTransactionsView();
  else if (activeView === 'budgets') renderBudgetsView();
  else if (activeView === 'goals') renderGoalsView();
  else if (activeView === 'accounts') renderAccountsView();
  else if (activeView === 'settings') renderSettingsView();
}

/* ===================== EVENT WIRING ===================== */
document.addEventListener('DOMContentLoaded', () => {
  applyTheme(localStorage.getItem(THEME_KEY) || 'light');

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('darkModeToggle').addEventListener('click', toggleTheme);
  document.getElementById('addTransactionBtn').addEventListener('click', () => openTransactionModal(null));
  document.getElementById('addAccountBtn').addEventListener('click', () => openAccountModal(null));
  document.getElementById('addGoalBtn').addEventListener('click', () => openGoalModal(null));
  document.getElementById('addCategoryBtn').addEventListener('click', () => openCategoryModal(null));

  document.getElementById('modalClose').addEventListener('click', closeModal);
  document.getElementById('modalOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'modalOverlay') closeModal();
  });

  ['filterSearch', 'filterType', 'filterCategory', 'filterAccount', 'filterMonth'].forEach(id => {
    document.getElementById(id).addEventListener('input', renderTransactionsView);
  });
  document.getElementById('clearFilterBtn').addEventListener('click', () => {
    document.getElementById('filterSearch').value = '';
    document.getElementById('filterType').value = '';
    document.getElementById('filterCategory').value = '';
    document.getElementById('filterAccount').value = '';
    document.getElementById('filterMonth').value = '';
    renderTransactionsView();
  });

  document.getElementById('budgetMonth').addEventListener('input', renderBudgetsView);

  document.getElementById('exportBtn').addEventListener('click', exportData);
  document.getElementById('importInput').addEventListener('change', (e) => {
    if (e.target.files[0]) importData(e.target.files[0]);
    e.target.value = '';
  });
  document.getElementById('loadSampleBtn').addEventListener('click', loadSampleData);
  document.getElementById('resetBtn').addEventListener('click', resetAllData);

  document.getElementById('authForm').addEventListener('submit', handleAuthSubmit);
  document.getElementById('authTabLogin').addEventListener('click', () => setAuthMode('login'));
  document.getElementById('authTabSignup').addEventListener('click', () => setAuthMode('signup'));
  document.getElementById('authResetBtn').addEventListener('click', handlePasswordReset);
  document.getElementById('logoutBtn').addEventListener('click', () => auth.signOut());
});

/* ===================== PWA: SERVICE WORKER ===================== */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('Service worker gagal didaftarkan:', err);
    });
  });
}

/* ===================== AUTH & CLOUD SYNC ===================== */
let currentUser = null;
let unsubscribeSnapshot = null;
let authMode = 'login'; // 'login' | 'signup'

const AUTH_ERROR_MESSAGES = {
  'auth/invalid-email': 'Format email tidak valid.',
  'auth/user-not-found': 'Akun dengan email ini tidak ditemukan.',
  'auth/wrong-password': 'Kata sandi salah.',
  'auth/invalid-credential': 'Email atau kata sandi salah.',
  'auth/email-already-in-use': 'Email ini sudah terdaftar. Coba menu Masuk.',
  'auth/weak-password': 'Kata sandi minimal 6 karakter.',
  'auth/too-many-requests': 'Terlalu banyak percobaan. Coba lagi nanti.',
  'auth/network-request-failed': 'Tidak ada koneksi internet.',
  'auth/configuration-not-found': 'Login Email/Password belum diaktifkan di Firebase. Buka Firebase Console → Authentication → Sign-in method → aktifkan Email/Password.',
};

function authErrorMessage(err) {
  return AUTH_ERROR_MESSAGES[err.code] || ('Terjadi kesalahan: ' + err.message);
}

function setAuthMode(mode) {
  authMode = mode;
  document.getElementById('authTabLogin').classList.toggle('active', mode === 'login');
  document.getElementById('authTabSignup').classList.toggle('active', mode === 'signup');
  document.getElementById('authSubmitBtn').textContent = mode === 'login' ? 'Masuk' : 'Daftar';
  document.getElementById('authError').textContent = '';
  document.getElementById('authStatus').textContent = '';
}

function handleAuthSubmit(e) {
  e.preventDefault();
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value;
  const errorEl = document.getElementById('authError');
  const submitBtn = document.getElementById('authSubmitBtn');
  errorEl.textContent = '';
  submitBtn.disabled = true;

  const action = authMode === 'login'
    ? auth.signInWithEmailAndPassword(email, password)
    : auth.createUserWithEmailAndPassword(email, password);

  action
    .catch((err) => { errorEl.textContent = authErrorMessage(err); })
    .finally(() => { submitBtn.disabled = false; });
}

function handlePasswordReset() {
  const email = document.getElementById('authEmail').value.trim();
  const errorEl = document.getElementById('authError');
  const statusEl = document.getElementById('authStatus');
  errorEl.textContent = '';
  statusEl.textContent = '';
  if (!email) { errorEl.textContent = 'Isi email dulu untuk reset kata sandi.'; return; }
  auth.sendPasswordResetEmail(email)
    .then(() => { statusEl.textContent = 'Link reset kata sandi sudah dikirim ke email kamu.'; })
    .catch((err) => { errorEl.textContent = authErrorMessage(err); });
}

function startUserSync(user) {
  currentUser = user;
  document.getElementById('userEmailLabel').textContent = user.email;
  const userRef = rtdb.ref('users/' + user.uid);

  function onValueChange(snap) {
    const data = snap.val();
    if (data) {
      state = {
        accounts: data.accounts || [],
        categories: data.categories || [],
        transactions: data.transactions || [],
        budgets: data.budgets || [],
        goals: data.goals || [],
      };
    } else {
      // No data on server yet for this account. Show sensible defaults
      // locally WITHOUT writing them back — an actual write only happens
      // once the user performs a real action (saveState() elsewhere).
      // Writing here on every null read is what wiped real data before:
      // any transient/empty read would silently overwrite the server.
      state = defaultState();
    }
    renderAll();
  }

  userRef.on('value', onValueChange, (err) => {
    console.error('Gagal sinkron data:', err);
  });
  unsubscribeSnapshot = () => userRef.off('value', onValueChange);
}

function stopUserSync() {
  if (unsubscribeSnapshot) { unsubscribeSnapshot(); unsubscribeSnapshot = null; }
  currentUser = null;
  state = defaultState();
}

auth.onAuthStateChanged((user) => {
  const authOverlay = document.getElementById('authOverlay');
  const appRoot = document.getElementById('appRoot');
  if (user) {
    authOverlay.classList.add('hidden');
    appRoot.classList.remove('hidden');
    startUserSync(user);
  } else {
    stopUserSync();
    appRoot.classList.add('hidden');
    authOverlay.classList.remove('hidden');
    document.getElementById('authForm').reset();
  }
});
