const API_URL = "https://fakestoreapi.com/products";
const FALLBACK_API_URL = "https://dummyjson.com/products?limit=100";
const PER_PAGE = 6; // 3 cards per row × 2 rows
const USD_TO_INR = 84;

const $ = (id) => document.getElementById(id);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const money = (v) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let products = [], filtered = [], page = 1, activeOverlay = null, authMode = "login";
let user = load("ecommerce_user", null);

// Classify products into our Categories & Gender
const DJ_CAT_MAP = {
  "mens-shirts": ["Clothing", "Men"],
  "womens-dresses": ["Clothing", "Women"],
  tops: ["Clothing", "Women"],
  "mens-shoes": ["Shoes", "Men"],
  "womens-shoes": ["Shoes", "Women"],
  "mens-watches": ["Accessories", "Men"],
  "womens-watches": ["Accessories", "Women"],
  "womens-bags": ["Accessories", "Women"],
  "womens-jewellery": ["Accessories", "Women"],
  sunglasses: ["Accessories", "Unisex"],
  smartphones: ["Electronics", "Unisex"],
  laptops: ["Electronics", "Unisex"],
  tablets: ["Electronics", "Unisex"],
  "mobile-accessories": ["Electronics", "Unisex"],
};

function getCategory(p) {
  const cat = (p.category || "").toLowerCase();
  const txt = `${p.title || ""} ${p.description || ""}`.toLowerCase();
  if (DJ_CAT_MAP[cat]) return DJ_CAT_MAP[cat][0];
  if (/shoe|sneaker|boot|sandal|heel|loafer|footwear/.test(txt)) return "Shoes";
  if (cat === "electronics") return "Electronics";
  if (cat === "jewelery" || /backpack|bag|wallet|watch|bracelet|ring|earring|necklace/.test(txt)) return "Accessories";
  return "Clothing";
}

function getGender(p, category) {
  const cat = (p.category || "").toLowerCase();
  const t = (p.title || "").toLowerCase();
  if (DJ_CAT_MAP[cat]) return DJ_CAT_MAP[cat][1];
  if (category === "Electronics" || /backpack|rucksack|unisex|travel bag/.test(t)) return "Unisex";
  if (cat === "women's clothing" || /women's|womens|woman|ladies|princess|earring|skirt|blouse|dress/.test(t)) return "Women";
  if (cat === "men's clothing" || /\b(men's|mens)\b/.test(t)) return "Men";
  return "Unisex";
}

function normalizeProduct(p) {
  const shopCat = getCategory(p);
  return {
    id: p.id,
    title: p.title || "Untitled Product",
    description: p.description || "",
    image: p.image || p.thumbnail || (p.images && p.images[0]) || "",
    price: Math.round((Number(p.price) || 0) * USD_TO_INR),
    rate: Number(typeof p.rating === "number" ? p.rating : p.rating?.rate) || 0,
    reviews: Number(Array.isArray(p.reviews) ? p.reviews.length : p.rating?.count) || 0,
    category: shopCat,
    gender: getGender(p, shopCat),
  };
}

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), 2200);
}

// Fetch with timeout so slow/blocked APIs fail over quickly
async function fetchJSON(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Fetch live products from Fake Store API (with DummyJSON fallback if blocked/down)
async function fetchProducts() {
  showStatus("Loading products...", "Please wait while we fetch items from the store.");
  try {
    const data = await fetchJSON(API_URL);
    if (!Array.isArray(data) || !data.length) throw new Error("Empty response from Fake Store API.");
    products = data.map(normalizeProduct);
    updateCounts();
    applyFilters(false);
  } catch (primaryErr) {
    console.warn("Fake Store API unavailable, trying fallback API:", primaryErr.message);
    try {
      const fb = await fetchJSON(FALLBACK_API_URL);
      const list = (fb.products || []).filter((p) => DJ_CAT_MAP[(p.category || "").toLowerCase()]);
      if (!list.length) throw new Error("Empty response from fallback API.");
      products = list.map(normalizeProduct);
      updateCounts();
      applyFilters(false);
    } catch (fallbackErr) {
      console.error("Both product APIs failed:", primaryErr, fallbackErr);
      const detail = esc(`${primaryErr.message} / ${fallbackErr.message}`);
      showStatus(
        "Unable to Load Products",
        `Could not reach the product API (${detail}). Please check your internet connection and try again.`,
        `<button class="btn-primary" onclick="fetchProducts()">Try Again</button>`
      );
      $("resultsInfo").textContent = "Error loading products";
    }
  }
}

function showStatus(title, msg, btn = "") {
  $("grid").innerHTML = "";
  $("pagination").innerHTML = "";
  $("status").innerHTML = `<h2>${title}</h2><p>${msg}</p>${btn}`;
  $("status").hidden = false;
}

function updateCounts() {
  ["Men", "Women", "Unisex"].forEach((g) => ($(`cnt-${g}`).textContent = products.filter((p) => p.gender === g).length));
  ["Clothing", "Shoes", "Accessories", "Electronics"].forEach((c) => ($(`cnt-${c}`).textContent = products.filter((p) => p.category === c).length));
}

// Filter, sort & paginate
function applyFilters(resetPage = true) {
  if (resetPage) page = 1;
  const q = $("searchInput").value.trim().toLowerCase();
  const genders = [...document.querySelectorAll('input[name="gender"]:checked')].map((i) => i.value);
  const cats = [...document.querySelectorAll('input[name="category"]:checked')].map((i) => i.value);

  filtered = products.filter((p) =>
    (!q || p.title.toLowerCase().includes(q)) &&
    (!genders.length || genders.includes(p.gender)) &&
    (!cats.length || cats.includes(p.category))
  );

  if (!filtered.length) {
    const msg = cats.length === 1 && cats[0] === "Shoes"
      ? "No shoes are available from the API right now. Try another category."
      : "No products match your search or filters.";
    $("resultsInfo").textContent = "0 products found";
    return showStatus("No Products Found", msg, `<button class="btn-primary" onclick="clearAll(true)">Clear Filters</button>`);
  }

  $("status").hidden = true;
  const totalPages = Math.ceil(filtered.length / PER_PAGE);
  const start = (page - 1) * PER_PAGE;
  const items = filtered.slice(start, start + PER_PAGE);
  $("resultsInfo").textContent = `Showing ${start + 1}–${start + items.length} of ${filtered.length} products`;

  $("grid").innerHTML = items.map((p) => `
    <article class="card">
      <div class="card-img" data-qv="${p.id}">
        <span class="tag">${esc(p.gender)}</span>
        <img src="${esc(p.image)}" alt="${esc(p.title)}" />
      </div>
      <div class="card-body">
        <span class="card-cat">${esc(p.category)}</span>
        <h3 class="card-title" data-qv="${p.id}" title="${esc(p.title)}">${esc(p.title)}</h3>
        <div class="rating"><b>★</b> ${p.rate.toFixed(1)} (${p.reviews} reviews)</div>
        <div class="card-foot">
          <div class="price">${money(p.price)}</div>
          <button class="add-btn" type="button">Add to Cart</button>
        </div>
      </div>
    </article>`).join("");

  renderPagination(totalPages);
}

function renderPagination(totalPages) {
  if (totalPages <= 1) return ($("pagination").innerHTML = "");
  let html = `<button class="page-btn" data-page="${page - 1}" ${page === 1 ? "disabled" : ""}>Previous</button>`;
  for (let i = 1; i <= totalPages; i++) {
    html += `<button class="page-btn ${i === page ? "active" : ""}" data-page="${i}">${i}</button>`;
  }
  html += `<button class="page-btn" data-page="${page + 1}" ${page === totalPages ? "disabled" : ""}>Next</button>`;
  $("pagination").innerHTML = html;
}

function clearAll(withSearch = false) {
  document.querySelectorAll('.sidebar input[type="checkbox"]').forEach((c) => (c.checked = false));
  if (withSearch) $("searchInput").value = "";
  applyFilters(true);
}

// Overlays & Modals
function openOverlay(el) {
  closeOverlay();
  $("sidebar").classList.remove("open");
  el.hidden = false;
  $("backdrop").classList.add("open");
  document.body.classList.add("no-scroll");
  activeOverlay = el;
}

function closeOverlay() {
  if (activeOverlay) activeOverlay.hidden = true;
  activeOverlay = null;
  $("sidebar").classList.remove("open");
  $("backdrop").classList.remove("open");
  document.body.classList.remove("no-scroll");
}

function openQuickView(id) {
  const p = products.find((x) => x.id === Number(id));
  if (!p) return;
  $("quickBody").innerHTML = `
    <div class="qv">
      <div class="qv-img"><img src="${esc(p.image)}" alt="${esc(p.title)}" /></div>
      <div>
        <span class="card-cat">${esc(p.category)} • ${esc(p.gender)}</span>
        <h2>${esc(p.title)}</h2>
        <div class="rating"><b>★</b> ${p.rate.toFixed(1)} (${p.reviews} reviews)</div>
        <div class="price">${money(p.price)}</div>
        <p>${esc(p.description)}</p>
      </div>
    </div>`;
  openOverlay($("quickModal"));
}

// Demo Login / Register (localStorage)
function renderAuth() {
  $("loginBtn").innerHTML = `👤 <span>${user ? esc(user.name.split(" ")[0]) : "Login"}</span>`;
  if (user) {
    $("authContent").innerHTML = `
      <div class="center">
        <h2>${esc(user.name)}</h2>
        <p>${esc(user.email)}</p>
        <button class="btn-danger" id="logoutBtn" type="button">Sign Out</button>
      </div>`;
    return;
  }
  $("authContent").innerHTML = `
    <h2 class="center">E-Commerce Website</h2>
    <div class="auth-tabs">
      <button type="button" class="${authMode === "login" ? "active" : ""}" data-tab="login">Sign In</button>
      <button type="button" class="${authMode === "register" ? "active" : ""}" data-tab="register">Register</button>
    </div>
    <form class="form" id="authForm">
      ${authMode === "register" ? '<input id="aName" placeholder="Full Name" required />' : ""}
      <input id="aEmail" type="email" placeholder="Email Address" required />
      <input id="aPass" type="password" placeholder="Password (min 6 chars)" minlength="6" required />
      <p class="err" id="aErr" hidden></p>
      <button class="btn-primary" type="submit">${authMode === "login" ? "Sign In" : "Create Account"}</button>
    </form>`;
}

// Events
$("year").textContent = new Date().getFullYear();
$("searchInput").addEventListener("input", () => applyFilters(true));
$("searchForm").addEventListener("submit", (e) => { e.preventDefault(); applyFilters(true); $("shop").scrollIntoView(); });
$("sidebar").addEventListener("change", () => applyFilters(true));
$("clearBtn").addEventListener("click", () => { clearAll(false); toast("Filters cleared"); });

$("openSidebar").addEventListener("click", () => { $("sidebar").classList.add("open"); $("backdrop").classList.add("open"); });
$("closeSidebar").addEventListener("click", closeOverlay);
$("backdrop").addEventListener("click", closeOverlay);

$("loginBtn").addEventListener("click", () => { renderAuth(); openOverlay($("authModal")); });
$("footerLogin").addEventListener("click", () => { renderAuth(); openOverlay($("authModal")); });

$("grid").addEventListener("click", (e) => {
  const qv = e.target.closest("[data-qv]");
  if (qv) openQuickView(qv.dataset.qv);
});

$("pagination").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-page]");
  if (!btn || btn.disabled) return;
  page = Number(btn.dataset.page);
  applyFilters(false);
  $("shop").scrollIntoView({ behavior: "smooth" });
});

$("authContent").addEventListener("click", (e) => {
  if (e.target.dataset.tab) { authMode = e.target.dataset.tab; renderAuth(); }
  if (e.target.id === "logoutBtn") { user = null; localStorage.removeItem("ecommerce_user"); renderAuth(); closeOverlay(); toast("Signed out"); }
});

$("authContent").addEventListener("submit", (e) => {
  if (e.target.id !== "authForm") return;
  e.preventDefault();
  const email = $("aEmail").value.trim().toLowerCase();
  const pass = $("aPass").value;
  const users = load("ecommerce_users", []);
  if (authMode === "register") {
    const name = $("aName").value.trim();
    if (users.some((u) => u.email === email)) { $("aErr").textContent = "Email already exists."; return ($("aErr").hidden = false); }
    users.push({ name, email, pass }); save("ecommerce_users", users); user = { name, email };
  } else {
    const found = users.find((u) => u.email === email);
    if (found && found.pass !== pass) { $("aErr").textContent = "Wrong password."; return ($("aErr").hidden = false); }
    user = { name: found ? found.name : email.split("@")[0], email };
  }
  save("ecommerce_user", user); renderAuth(); closeOverlay(); toast(`Welcome, ${user.name}!`);
});

document.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeOverlay(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeOverlay(); });

// Start app
renderAuth();
fetchProducts();
