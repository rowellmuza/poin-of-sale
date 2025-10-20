// API Configuration (fixed to Node server port to avoid Live Server origin)
const API_BASE = 'http://localhost:3000/api';

// Global state
let inventory = [];
let sales = [];
let lowStockThreshold = 5; // Alert when stock is below this number
let currentUser = null;
let authToken = null;

// State
let currentSection = "pos";
let cart = [];

// DOM Refs
const loginView = $("#loginView");
const appView = $("#appView");
const loginBtn = $("#loginBtn");
const logoutBtn = $("#logoutBtn");
const loginDateTime = $("#loginDateTime");
const nowDateTime = $("#nowDateTime");

const navButtons = $all("[data-nav]");
const sectionTitle = $("#sectionTitle");
const posSection = $("#posSection");
const inventorySection = $("#inventorySection");
const reportsSection = $("#reportsSection");

const categoryFilter = $("#categoryFilter");
const productGrid = $("#productGrid");
const productSearch = $("#productSearch");

const cartList = $("#cartList");
const cartTotal = $("#cartTotal");
const cartItemsCount = $("#cartItemsCount");
const clearCartBtn = $("#clearCartBtn");
const checkoutBtn = $("#checkoutBtn");

const invName = $("#invName");
const invPrice = $("#invPrice");
const invStock = $("#invStock");
const invCategory = $("#invCategory");
const addProductBtn = $("#addProductBtn");
const resetFormBtn = $("#resetFormBtn");
const invSearch = $("#invSearch");
const inventoryTable = $("#inventoryTable");
const exportInvBtn = $("#exportInvBtn");

const todayTotal = $("#todayTotal");
const monthTotal = $("#monthTotal");
const txCount = $("#txCount");
const salesTable = $("#salesTable");
const exportSalesBtn = $("#exportSalesBtn");
const clearDataBtn = $("#clearDataBtn");
const reportSearch = $("#reportSearch");

// Utils
function $(q){ return document.querySelector(q); }
function $all(q){ return Array.from(document.querySelectorAll(q)); }
function uid(){ return Math.random().toString(36).slice(2,9); }
function money(n){ return "₱" + (n || 0).toFixed(2); }
function todayStr(d=new Date()){ return d.toISOString().slice(0,10); } // YYYY-MM-DD
function ymStr(d=new Date()){ return d.toISOString().slice(0,7); }    // YYYY-MM
function contains(hay, needle){ return hay.toLowerCase().includes(needle.toLowerCase()); }

// API Functions
async function apiCall(endpoint, options = {}) {
  try {
    console.log(`Making API call to: ${API_BASE}${endpoint}`);
    const headers = {
      'Content-Type': 'application/json',
      ...options.headers
    };
    
    // Add authentication token if available
    if (authToken) {
      headers['Authorization'] = `Bearer ${authToken}`;
    }
    
    const response = await fetch(`${API_BASE}${endpoint}`, {
      headers,
      ...options
    });
    
    console.log(`Response status: ${response.status}`);
    // Safely parse JSON (fall back to text)
    const contentType = response.headers.get('content-type') || '';
    const parseBody = async () => {
      if (contentType.includes('application/json')) {
        return await response.json();
      }
      const text = await response.text();
      try { return JSON.parse(text); } catch { return { error: text || 'Non-JSON response' }; }
    };

    if (!response.ok) {
      const errorBody = await parseBody();
      console.error('API Error Response:', errorBody);
      // Attach status to Error for client logic (e.g., lockout handling)
      const err = new Error(errorBody.error || 'API request failed');
      err.status = response.status;
      // Handle authentication errors that indicate expired/invalid session
      if (response.status === 401 || response.status === 403) {
        logout();
      }
      throw err;
    }
    
    const data = await parseBody();
    console.log('API Response:', data);
    return data;
  } catch (error) {
    console.error('API Error:', error);
    if (error.name === 'TypeError' && error.message.includes('fetch')) {
      const target = (typeof API_BASE === 'string') ? API_BASE : 'server';
      throw new Error(`Cannot connect to server. Please make sure the server is running on ${target}`);
    }
    throw error;
  }
}

async function loadProducts(category = 'all', search = '') {
  const params = new URLSearchParams();
  if (category !== 'all') params.append('category', category);
  if (search) params.append('search', search);
  
  const query = params.toString() ? `?${params.toString()}` : '';
  return await apiCall(`/products${query}`);
}

async function loadSales(search = '') {
  const query = search ? `?search=${encodeURIComponent(search)}` : '';
  return await apiCall(`/sales${query}`);
}

async function loadSalesStats() {
  return await apiCall('/sales/stats');
}

async function loadCategories() {
  return await apiCall('/categories');
}

async function saveProduct(productData) {
  return await apiCall('/products', {
    method: 'POST',
    body: JSON.stringify(productData)
  });
}

async function updateProduct(id, productData) {
  return await apiCall(`/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(productData)
  });
}

async function deleteProduct(id) {
  return await apiCall(`/products/${id}`, {
    method: 'DELETE'
  });
}

async function createSale(saleData) {
  return await apiCall('/sales', {
    method: 'POST',
    body: JSON.stringify(saleData)
  });
}

async function clearAllSales() {
  return await apiCall('/sales', {
    method: 'DELETE'
  });
}

// Login and Logout
loginBtn.addEventListener("click", async () => {
  const username = $("#username").value.trim();
  const password = $("#password").value.trim();
  
  if (!username || !password) {
    alert("Please enter both username and password.");
    return;
  }
  
  try {
    // UI busy state
    loginBtn.setAttribute('aria-busy','true');
    loginBtn.textContent = 'Signing in...';
    const response = await apiCall('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    
    authToken = response.token;
    currentUser = response.user;
    
    // Store token in localStorage for persistence
    localStorage.setItem('pos_token', authToken);
    localStorage.setItem('pos_user', JSON.stringify(currentUser));
    
    loginView.classList.add("hidden");
    appView.classList.remove("hidden");
    updateUserDisplay();
    initApp();
  } catch (error) {
    const msg = error.message || "Login failed. Please try again.";
    const el = document.getElementById('loginError');
    if (el) el.textContent = msg;
    else alert(msg);
    // Update attempt info if server provided lock message
    const info = document.getElementById('attemptInfo');
    if (info) {
      const now = new Date();
      info.textContent = `Last attempt: ${now.toLocaleTimeString()}`;
    }
    // If server indicates lockout, disable inputs until time passes
    if (error.status === 423) { // Locked
      const btn = document.getElementById('loginBtn');
      const user = document.getElementById('username');
      const pwd = document.getElementById('password');
      const match = msg.match(/(\d+) minute/);
      let minutes = match ? parseInt(match[1],10) : 5;
      const until = Date.now() + minutes*60*1000;
      function tick(){
        const diff = until - Date.now();
        if (diff <= 0) {
          if (btn) { btn.disabled = false; btn.textContent = 'Login'; }
          if (user) user.disabled = false;
          if (pwd) pwd.disabled = false;
          if (info) info.textContent = '';
          return;
        }
        const m = Math.floor(diff/60000);
        const s = Math.floor((diff%60000)/1000).toString().padStart(2,'0');
        if (btn) { btn.disabled = true; btn.textContent = `Locked ${m}:${s}`; }
        if (user) user.disabled = true;
        if (pwd) pwd.disabled = true;
        if (info) info.textContent = `Account locked. Try again in ${m}:${s}`;
        setTimeout(tick, 500);
      }
      tick();
    }
  }
  finally {
    loginBtn.setAttribute('aria-busy','false');
    loginBtn.textContent = 'Login';
  }
});

logoutBtn.addEventListener("click", logout);

function logout() {
  authToken = null;
  currentUser = null;
  localStorage.removeItem('pos_token');
  localStorage.removeItem('pos_user');
  appView.classList.add("hidden");
  loginView.classList.remove("hidden");
  $("#username").value = "";
  $("#password").value = "";
}

function updateUserDisplay() {
  if (currentUser) {
    const userDisplay = document.querySelector('.user-display');
    if (userDisplay) {
      userDisplay.innerHTML = `
        <div class="user-info">
          <span class="user-name">${currentUser.full_name}</span>
          <span class="user-role">${currentUser.role.toUpperCase()}</span>
        </div>
      `;
    }

    // Role-based UI: Cashier sees POS only
    const role = currentUser.role;
    const inventoryBtn = $(`[data-nav="inventory"]`);
    const reportsBtn = $(`[data-nav="reports"]`);
    const backupBtnEl = document.getElementById('backupBtn');
    const restoreFileEl = document.getElementById('restoreFile');
    const clearBtnEl = document.getElementById('clearDataBtn');

    if (role === 'cashier') {
      // Hide other sections
      if (inventoryBtn) inventoryBtn.style.display = 'none';
      if (reportsBtn) reportsBtn.style.display = 'none';
      // Hide admin tools
      if (backupBtnEl) backupBtnEl.style.display = 'none';
      if (restoreFileEl) restoreFileEl.style.display = 'none';
      if (clearBtnEl) clearBtnEl.style.display = 'none';
      // Force POS section
      currentSection = 'pos';
      ensureDefaultNav();
      updateSection();
    } else if (role === 'manager') {
      // Manager: show inventory and reports but hide destructive admin-only tools
      if (inventoryBtn) inventoryBtn.style.display = '';
      if (reportsBtn) reportsBtn.style.display = '';
      if (backupBtnEl) backupBtnEl.style.display = 'none';
      if (restoreFileEl) restoreFileEl.style.display = 'none';
      // Keep clear data hidden for manager as well
      if (clearBtnEl) clearBtnEl.style.display = 'none';
    } else {
      // Admin
      if (inventoryBtn) inventoryBtn.style.display = '';
      if (reportsBtn) reportsBtn.style.display = '';
      if (backupBtnEl) backupBtnEl.style.display = '';
      // Keep actual file input hidden; label triggers it
      if (clearBtnEl) clearBtnEl.style.display = '';
    }
  }
}

// Check for existing session on page load
window.addEventListener('load', () => {
  const savedToken = localStorage.getItem('pos_token');
  const savedUser = localStorage.getItem('pos_user');
  
  if (savedToken && savedUser) {
    authToken = savedToken;
    currentUser = JSON.parse(savedUser);
    
    // Verify token is still valid
    apiCall('/auth/verify', { method: 'POST' })
      .then(response => {
        loginView.classList.add("hidden");
        appView.classList.remove("hidden");
        updateUserDisplay();
        initApp();
      })
      .catch(error => {
        logout();
      });
  }
});

// Password helpers: show/hide + Caps Lock warning
const pwdInput = document.getElementById('password');
const showPwd = document.getElementById('showPwd');
const capsWarn = document.getElementById('capsWarn');
if (showPwd && pwdInput) {
  showPwd.addEventListener('change', ()=>{
    pwdInput.type = showPwd.checked ? 'text' : 'password';
  });
}
if (pwdInput && capsWarn) {
  pwdInput.addEventListener('keyup', (e)=>{
    const caps = e.getModifierState && e.getModifierState('CapsLock');
    if (caps) capsWarn.classList.remove('hidden'); else capsWarn.classList.add('hidden');
  });
}

// Submit on Enter key in username/password fields
const usernameInput = document.getElementById('username');
function submitOnEnter(e){ if (e.key === 'Enter') { e.preventDefault(); loginBtn.click(); } }
if (usernameInput) usernameInput.addEventListener('keydown', submitOnEnter);
if (pwdInput) pwdInput.addEventListener('keydown', submitOnEnter);

navButtons.forEach(btn => {
  btn.addEventListener("click", async () => {
    navButtons.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");

    currentSection = btn.dataset.nav;
    await updateSection();

    const posFilter = document.getElementById("posFilter");
    if (currentSection === "pos") {
      posFilter.classList.remove("hidden");
    } else {
      posFilter.classList.add("hidden");
    }
  });
});



async function updateSection(){
  const map = { pos: posSection, inventory: inventorySection, reports: reportsSection };
  [posSection, inventorySection, reportsSection].forEach(s => s.classList.add("hidden"));
  map[currentSection].classList.remove("hidden");

  const titles = { pos: "Point of Sale", inventory: "Inventory", reports: "Reports" };
  sectionTitle.textContent = titles[currentSection];

  const posFilter = $("#posFilter");
  if (currentSection === "pos") {
    posFilter.classList.remove("hidden");
  } else {
    posFilter.classList.add("hidden");
  }

  if (currentSection === "reports") await renderReports();
}


setInterval(() => {
  const opts = { weekday:"short", year:"numeric", month:"short", day:"numeric", hour:"2-digit", minute:"2-digit", second:"2-digit" };
  loginDateTime.textContent = new Date().toLocaleDateString("en-PH", opts);
  nowDateTime.textContent = new Date().toLocaleDateString("en-PH", opts);
}, 1000);


async function initApp(){
  try {
    await loadInitialData();
    hydrateCategoryFilter();
    renderProducts();
    renderCart();
    renderInventory();
    renderReports();
  } catch (error) {
    console.error('Failed to initialize app:', error);
    alert('Failed to load data. Please check if the server is running.');
  }
}

async function loadInitialData() {
  try {
    inventory = await loadProducts();
    sales = await loadSales();
  } catch (error) {
    console.error('Failed to load initial data:', error);
    throw error;
  }
}


// Ensure global inventory cache stays fresh after mutations
async function refreshInventoryCache(){
  try {
    inventory = await loadProducts();
  } catch (error) {
    console.error('Failed to refresh inventory cache:', error);
  }
}


async function hydrateCategoryFilter(){
  try {
    const cats = await loadCategories();
    categoryFilter.innerHTML = `<option value="all">All</option>` + cats.map(c => `<option value="${c}">${cap(c)}</option>`).join("");
    categoryFilter.value = "all";
  } catch (error) {
    console.error('Failed to load categories:', error);
    // Fallback to local inventory categories
    const cats = Array.from(new Set(inventory.map(p => p.category))).sort();
    categoryFilter.innerHTML = `<option value="all">All</option>` + cats.map(c => `<option value="${c}">${cap(c)}</option>`).join("");
    categoryFilter.value = "all";
  }
}
function cap(s){ return s ? s.charAt(0).toUpperCase()+s.slice(1) : ""; }
categoryFilter.addEventListener("change", renderProducts);

productSearch.addEventListener("input", renderProducts);

async function renderProducts(){
  try {
    const term = productSearch.value.trim();
    const cat = categoryFilter.value;
    
    const list = await loadProducts(cat, term);
    productGrid.innerHTML = list.map(p => productCardHTML(p)).join("") || `<p class="muted">No products found.</p>`;

    // Check for low stock items and show alert
    const lowStockItems = list.filter(p => p.stock <= lowStockThreshold);
    showLowStockAlert(lowStockItems);

    // Attach events
    list.forEach(p => {
      const qtyInput = $(`#qty-${p.id}`);
      const addBtn = $(`#add-${p.id}`);
      addBtn.addEventListener("click", () => {
        const qty = clampInt(qtyInput.value, 1);
        if (p.stock < qty) return alert("Not enough stock!");
        addToCart(p, qty);
        qtyInput.value = 1;
      });
    });
  } catch (error) {
    console.error('Failed to render products:', error);
    productGrid.innerHTML = `<p class="muted">Error loading products. Please try again.</p>`;
  }
}

function showLowStockAlert(lowStockItems) {
  // Remove existing alert
  const existingAlert = $("#lowStockAlert");
  if (existingAlert) {
    existingAlert.remove();
  }

  if (lowStockItems.length > 0) {
    const alertHTML = `
      <div id="lowStockAlert" class="low-stock-banner">
        <div class="alert-content">
          <span class="alert-icon">⚠️</span>
          <span class="alert-text">
            ${lowStockItems.length} product${lowStockItems.length > 1 ? 's' : ''} running low on stock: 
            ${lowStockItems.map(item => item.name).join(', ')}
          </span>
          <button class="alert-close" onclick="this.parentElement.parentElement.remove()">×</button>
        </div>
      </div>
    `;
    
    const posSection = $("#posSection");
    posSection.insertAdjacentHTML('afterbegin', alertHTML);
  }
}
function productCardHTML(p){
  const isLowStock = p.stock <= lowStockThreshold;
  const stockClass = isLowStock ? 'low-stock' : '';
  const stockIcon = isLowStock ? '⚠️ ' : '';
  
  return `
  <div class="product-card ${stockClass}">
    <div class="product-name">${p.name}</div>
    <div class="row" style="justify-content:space-between;">
      <span class="badge">${cap(p.category)}</span>
      <b>${money(p.price)}</b>
    </div>
    <div class="stock-info ${stockClass}">
      ${stockIcon}Stock: ${p.stock}
      ${isLowStock ? '<span class="low-stock-warning">Low Stock!</span>' : ''}
    </div>
    <div class="qty-row">
      <input id="qty-${p.id}" class="input" type="number" min="1" max="${p.stock}" value="1"/>
      <button id="add-${p.id}" class="btn success" ${p.stock === 0 ? 'disabled' : ''}>
        ${p.stock === 0 ? 'Out of Stock' : 'Add to Cart'}
      </button>
    </div>
  </div>`;
}
function clampInt(v, min){ const n = parseInt(v,10); return isNaN(n)||n<min ? min : n; }

// Cart
function addToCart(prod, qty=1){
  const existing = cart.find(i => i.id === prod.id);
  if (existing) existing.qty += qty;
  else cart.push({ id: prod.id, name: prod.name, price: prod.price, qty });
  renderCart();
}
function renderCart(){
  if (cart.length === 0) {
    cartList.innerHTML = `<div class="muted" style="text-align:center; padding:20px;">Cart is empty</div>`;
    cartTotal.textContent = money(0);
    cartItemsCount.textContent = "0";
    return;
  }

  const rows = cart.map(item => `
    <div class="cart-item">
      <div class="cart-item-info">
        <div class="cart-item-name">${item.name}</div>
        <div class="cart-item-price">${money(item.price)} each</div>
      </div>
      <div class="cart-item-controls">
        <div class="qty-controls">
          <button class="btn tiny ghost" data-dec="${item.id}">−</button>
          <span class="qty-display">${item.qty}</span>
          <button class="btn tiny ghost" data-inc="${item.id}">+</button>
        </div>
        <div class="cart-item-total">${money(item.price*item.qty)}</div>
        <button class="btn tiny danger" data-rem="${item.id}">×</button>
      </div>
    </div>`).join("");
  
  cartList.innerHTML = rows;
  
  const total = cart.reduce((s,i)=>s+i.price*i.qty,0);
  const count = cart.reduce((s,i)=>s+i.qty,0);
  cartTotal.textContent = money(total);
  cartItemsCount.textContent = count;

  // Controls
  $all("[data-inc]").forEach(b=>b.addEventListener("click",()=>{ const id=b.dataset.inc; const it=cart.find(i=>i.id===id); it.qty++; renderCart(); }));
  $all("[data-dec]").forEach(b=>b.addEventListener("click",()=>{ const id=b.dataset.dec; const it=cart.find(i=>i.id===id); it.qty=Math.max(1,it.qty-1); renderCart(); }));
  $all("[data-rem]").forEach(b=>b.addEventListener("click",()=>{ const id=b.dataset.rem; cart = cart.filter(i=>i.id!==id); renderCart(); }));
}
clearCartBtn.addEventListener("click", () => { cart = []; renderCart(); });

// Check out
checkoutBtn.addEventListener("click", async () => {
  if (!cart.length) return alert("Cart is empty!");
  
  try {
    // Validate stock again
    for(const item of cart){
      const p = inventory.find(x=>x.id===item.id);
      if (!p || p.stock < item.qty) return alert(`Not enough stock for ${item?.name || "an item"}.`);
    }

    const total = cart.reduce((s,i)=>s+i.price*i.qty,0);
    const saleData = {
      items: cart.map(i => ({ 
        id: i.id,
        name: i.name, 
        qty: i.qty, 
        price: i.price, 
        subtotal: i.qty*i.price 
      })),
      total
    };

    const saleResult = await createSale(saleData);
    
    // Show success message with print option
    const printReceipt = confirm(`Checkout successful!\n\nItems: ${cart.reduce((s,i)=>s+i.qty,0)}\nTotal: ${money(total)}\n\nWould you like to print a receipt?`);
    
    if (printReceipt) {
      printReceiptForSale(saleResult.id, cart, total);
    }

    cart = [];
    renderCart();
    await refreshInventoryCache();
    await renderProducts(); 
    await renderReports();
  } catch (error) {
    console.error('Checkout failed:', error);
    alert(error.message || 'Checkout failed. Please try again.');
  }
});

// Inventory

addProductBtn.addEventListener("click", async () => {
  const name = invName.value.trim();
  const price = parseFloat(invPrice.value);
  const stock = parseInt(invStock.value,10);
  const category = invCategory.value.trim().toLowerCase();

  if (!name || isNaN(price) || price < 0 || isNaN(stock) || stock < 0 || !category){
    return alert("Please fill all fields correctly.");
  }

  try {
    const productData = { name, price, stock, category };
    await saveProduct(productData);
    
    await refreshInventoryCache();
    await hydrateCategoryFilter();
    await renderInventory();
    await renderProducts();
    resetInvForm();
  } catch (error) {
    console.error('Failed to save product:', error);
    alert('Failed to save product. Please try again.');
  }
});

resetFormBtn.addEventListener("click", resetInvForm);
function resetInvForm(){
  invName.value = ""; invPrice.value = ""; invStock.value = ""; invCategory.value = "";
}

invSearch.addEventListener("input", renderInventory);
async function renderInventory(){
  try {
    const term = invSearch.value.trim();
    const list = await loadProducts('all', term);
    
    inventoryTable.innerHTML = list.map(p => `
      <tr>
        <td>${p.name}</td>
        <td>${cap(p.category)}</td>
        <td>${money(p.price)}</td>
        <td>${p.stock}</td>
        <td class="row" style="gap:8px;">
          <button class="btn tiny ghost" data-edit="${p.id}">Edit</button>
          <button class="btn tiny danger" data-del="${p.id}">Delete</button>
        </td>
      </tr>`).join("") || `<tr><td colspan="5" class="muted">No products.</td></tr>`;

    // Actions
    $all("[data-edit]").forEach(b=>b.addEventListener("click",()=>loadToForm(b.dataset.edit)));
    $all("[data-del]").forEach(b=>b.addEventListener("click", async ()=>{
      const id = b.dataset.del;
      if (!confirm("Delete this product?")) return;
      
      try {
        await deleteProduct(id);
        await refreshInventoryCache();
        await hydrateCategoryFilter();
        await renderInventory(); 
        await renderProducts();
      } catch (error) {
        console.error('Failed to delete product:', error);
        alert('Failed to delete product. Please try again.');
      }
    }));
  } catch (error) {
    console.error('Failed to render inventory:', error);
    inventoryTable.innerHTML = `<tr><td colspan="5" class="muted">Error loading inventory.</td></tr>`;
  }
}
async function loadToForm(id){
  try {
    const p = await apiCall(`/products/${id}`);
    if (!p) return;
    invName.value = p.name;
    invPrice.value = p.price;
    invStock.value = p.stock;
    invCategory.value = p.category;
  } catch (error) {
    console.error('Failed to load product:', error);
    alert('Failed to load product data.');
  }
}

// Export CSV (Inventory & Sales) 
exportInvBtn.addEventListener("click", async () => {
  try {
    const products = await loadProducts();
    const rows = [["Name","Category","Price","Stock"], ...products.map(p=>[p.name,p.category,p.price,p.stock])];
    downloadCSV(rows, `inventory_${todayStr()}.csv`);
  } catch (error) {
    console.error('Failed to export inventory:', error);
    alert('Failed to export inventory data.');
  }
});

exportSalesBtn.addEventListener("click", async () => {
  try {
    const salesData = await loadSales();
    const rows = [["DateTime","Items","Total"], ...salesData.map(s=>[
      s.created_at, s.items || 'N/A', s.total
    ])];
    downloadCSV(rows, `sales_${todayStr()}.csv`);
  } catch (error) {
    console.error('Failed to export sales:', error);
    alert('Failed to export sales data.');
  }
});

function downloadCSV(rows, filename){
  const csv = rows.map(r=>r.map(x=>typeof x==="string" && x.includes(",") ? `"${x}"` : x).join(",")).join("\n");
  const blob = new Blob([csv], {type:"text/csv"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// Reports
reportSearch.addEventListener("input", renderReports);

clearDataBtn.addEventListener("click", async () => {
  if (!confirm("This will delete ALL sales data. Continue?")) return;
  
  try {
    await clearAllSales();
    await renderReports();
    cart = [];
    renderCart();
  } catch (error) {
    console.error('Failed to clear sales data:', error);
    alert('Failed to clear sales data. Please try again.');
  }
});

// Backup & Restore (admin only)
const backupBtn = document.getElementById('backupBtn');
const restoreFile = document.getElementById('restoreFile');

if (backupBtn) {
  backupBtn.addEventListener('click', async () => {
    try {
      if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'manager')) {
        return alert('Only admin/manager can backup data.');
      }
      const res = await fetch(`${API_BASE}/backup`, {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (!res.ok) throw new Error('Backup failed');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `pos_backup_${new Date().toISOString().slice(0,19).replace(/:/g,'-')}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      console.error('Backup failed:', e);
      alert('Backup failed.');
    }
  });
}

if (restoreFile) {
  restoreFile.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'manager')) {
        return alert('Only admin/manager can restore data.');
      }
      const text = await file.text();
      const payload = JSON.parse(text);
      await apiCall('/restore', {
        method: 'POST',
        body: JSON.stringify({ data: payload })
      });
      alert('Data restored. Reloading...');
      location.reload();
    } catch (e) {
      console.error('Restore failed:', e);
      alert('Restore failed. Make sure the file is a valid backup.');
    } finally {
      e.target.value = '';
    }
  });
}

let dailySalesChart = null;
let topProductsChart = null;

async function renderReports(){
  try {
    // Load stats and sales data
    const [stats, salesData] = await Promise.all([
      loadSalesStats(),
      loadSales(reportSearch.value.trim())
    ]);

    // Update KPIs
    todayTotal.textContent = money(stats.todayTotal);
    monthTotal.textContent = money(stats.monthTotal);
    txCount.textContent = String(stats.transactionCount);
    // Also update preview KPIs on login screen if present
    const pToday = document.getElementById('previewToday');
    const pMonth = document.getElementById('previewMonth');
    const pTx = document.getElementById('previewTx');
    if (pToday) pToday.textContent = money(stats.todayTotal);
    if (pMonth) pMonth.textContent = money(stats.monthTotal);
    if (pTx) pTx.textContent = String(stats.transactionCount);

    // Update sales table
    salesTable.innerHTML = salesData.map(s => `
      <tr>
        <td>${new Date(s.created_at).toLocaleString()}</td>
        <td>${s.items || 'N/A'}</td>
        <td><b>${money(s.total)}</b></td>
      </tr>`).join("") || `<tr><td colspan="3" class="muted">No transactions yet.</td></tr>`;

    // Render charts
    renderCharts(salesData);
  } catch (error) {
    console.error('Failed to render reports:', error);
    todayTotal.textContent = money(0);
    monthTotal.textContent = money(0);
    txCount.textContent = '0';
    salesTable.innerHTML = `<tr><td colspan="3" class="muted">Error loading reports.</td></tr>`;
  }
}

function renderCharts(salesData) {
  // Destroy existing charts
  if (dailySalesChart) dailySalesChart.destroy();
  if (topProductsChart) topProductsChart.destroy();

  // Daily Sales Chart
  const dailyData = getDailySalesData(salesData);
  const dailyCtx = document.getElementById('dailySalesChart');
  if (dailyCtx) {
    dailySalesChart = new Chart(dailyCtx, {
      type: 'line',
      data: {
        labels: dailyData.labels,
        datasets: [{
          label: 'Daily Sales (₱)',
          data: dailyData.values,
          borderColor: '#6366f1',
          backgroundColor: 'rgba(99, 102, 241, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: {
              color: '#e5e7eb'
            }
          }
        },
        scales: {
          x: {
            ticks: { color: '#9ca3af' },
            grid: { color: 'rgba(255,255,255,0.1)' }
          },
          y: {
            ticks: { color: '#9ca3af' },
            grid: { color: 'rgba(255,255,255,0.1)' }
          }
        }
      }
    });
  }

  // Top Products Chart
  const productData = getTopProductsData(salesData);
  const productCtx = document.getElementById('topProductsChart');
  if (productCtx) {
    topProductsChart = new Chart(productCtx, {
      type: 'doughnut',
      data: {
        labels: productData.labels,
        datasets: [{
          data: productData.values,
          backgroundColor: [
            '#6366f1',
            '#10b981',
            '#f59e0b',
            '#ef4444',
            '#8b5cf6',
            '#06b6d4',
            '#84cc16'
          ],
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#e5e7eb',
              padding: 20
            }
          }
        }
      }
    });
  }
}

function getDailySalesData(salesData) {
  const last7Days = [];
  const today = new Date();
  
  for (let i = 6; i >= 0; i--) {
    const date = new Date(today);
    date.setDate(date.getDate() - i);
    last7Days.push(date.toISOString().slice(0, 10));
  }

  const dailyTotals = {};
  last7Days.forEach(date => {
    dailyTotals[date] = 0;
  });

  salesData.forEach(sale => {
    const saleDate = sale.created_at.slice(0, 10);
    if (dailyTotals.hasOwnProperty(saleDate)) {
      dailyTotals[saleDate] += sale.total;
    }
  });

  return {
    labels: last7Days.map(date => new Date(date).toLocaleDateString('en-US', { weekday: 'short' })),
    values: last7Days.map(date => dailyTotals[date])
  };
}

function getTopProductsData(salesData) {
  const productSales = {};
  
  salesData.forEach(sale => {
    if (sale.items) {
      const items = sale.items.split('; ');
      items.forEach(item => {
        const [name, qty] = item.split(' x');
        if (name && qty) {
          const quantity = parseInt(qty.split(' ')[0]);
          productSales[name] = (productSales[name] || 0) + quantity;
        }
      });
    }
  });

  const sortedProducts = Object.entries(productSales)
    .sort(([,a], [,b]) => b - a)
    .slice(0, 5);

  return {
    labels: sortedProducts.map(([name]) => name),
    values: sortedProducts.map(([,qty]) => qty)
  };
}

// Receipt printing
function printReceiptForSale(saleId, items, total){
  const dateStr = new Date().toLocaleString();
  const rows = items.map(i=>`<tr><td>${i.name}</td><td style="text-align:center;">${i.qty}</td><td style="text-align:right;">${money(i.price*i.qty)}</td></tr>`).join('');
  const html = `
    <html><head><title>Receipt ${saleId}</title>
    <style>
      body{font-family:Arial,Helvetica,sans-serif;margin:16px;}
      .center{text-align:center}
      table{width:100%;border-collapse:collapse}
      td{padding:4px 0;border-bottom:1px dashed #ccc}
    </style>
    </head><body>
      <div class="center"><h3>POS Receipt</h3></div>
      <div>Date: ${dateStr}</div>
      <div>Sale ID: ${saleId}</div>
      <hr/>
      <table>
        <thead><tr><td>Item</td><td style="text-align:center;">Qty</td><td style="text-align:right;">Subtotal</td></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <h3 class="center">Total: ${money(total)}</h3>
      <div class="center">Thank you!</div>
      <script>window.onload = () => { window.print(); setTimeout(()=>window.close(), 300); }<\/script>
    </body></html>`;

  const win = window.open('', '_blank', 'height=600,width=400');
  if (win && win.document) {
    win.document.write(html);
    win.document.close();
  } else {
    // Fallback to iframe if popup blocked
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const frameDoc = iframe.contentWindow || iframe.contentDocument;
    const doc = frameDoc.document || frameDoc;
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(()=>{ frameDoc.focus(); frameDoc.print(); document.body.removeChild(iframe); }, 300);
  }
}

// Switching on load
function ensureDefaultNav(){
  navButtons.forEach(b=>b.classList.remove("active"));
  const btn = navButtons.find(b=>b.dataset.nav===currentSection);
  if (btn) btn.classList.add("active");
}
ensureDefaultNav();
updateSection();

