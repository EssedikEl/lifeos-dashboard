// js/recipes.js — Recettes : carnet de recettes + mode cuisine plein écran

const REC = { rows: null, at: 0, loading: false };
const REC_TTL = 60000;

const RECIPE_CATS = {
  "Petit-déj": { color: "#e5b45a", icon: "🥐" },
  "Entrée":    { color: "#4fd1c5", icon: "🥗" },
  "Plat":      { color: "#6ea8ff", icon: "🍽️" },
  "Dessert":   { color: "#e57f94", icon: "🍰" },
  "Snack":     { color: "#9bc59d", icon: "🥪" },
  "Boisson":   { color: "#cbb892", icon: "🥤" }
};

// ==========================================
// DATA
// ==========================================

async function recLoad(force) {
  if (!window.sbClient) return;
  if (!force && REC.rows && Date.now() - REC.at < REC_TTL) return;
  REC.loading = true;
  try {
    const { data, error } = await window.sbClient
      .from("recipes")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    REC.rows = data || [];
    REC.at = Date.now();
  } catch (e) {
    console.error("recipes load", e);
  } finally {
    REC.loading = false;
  }
}

async function renderRecipes(force) {
  const page = document.getElementById("page-recipes");
  if (!page) return;
  await recLoad(force);

  const grid = document.getElementById("recipes-grid");
  const empty = document.getElementById("recipes-empty");
  if (!grid) return;

  const rows = REC.rows || [];
  if (rows.length === 0) {
    grid.innerHTML = "";
    if (empty) empty.style.display = "block";
    return;
  }
  if (empty) empty.style.display = "none";
  grid.innerHTML = rows.map((r, i) => recipeCardHtml(r, i)).join("");
}

function recipeCardHtml(r, i) {
  const cat = RECIPE_CATS[r.category] || RECIPE_CATS["Plat"];
  const totalMin = (r.prep_minutes || 0) + (r.cook_minutes || 0);
  const stepsCount = (r.steps || []).length;
  const desc = r.description
    ? `<div class="recipe-desc">${escapeHtml(r.description)}</div>`
    : `<div class="recipe-desc" style="opacity:.4">Sans description</div>`;

  return `
  <div class="recipe-card" style="--rc:${cat.color}; animation-delay:${i * 45}ms" onclick="openCookingMode(${r.id})">
    <div class="recipe-card-head">
      <span class="recipe-cat" style="color:${cat.color}; background:${cat.color}22">${cat.icon} ${escapeHtml(r.category || "Plat")}</span>
      ${totalMin > 0 ? `<span class="recipe-time">⏱ ${totalMin} min</span>` : ""}
    </div>
    <div class="recipe-title">${escapeHtml(r.title)}</div>
    ${desc}
    <div class="recipe-foot">
      <span>👥 ${r.servings || 2} · ${stepsCount} étape${stepsCount > 1 ? "s" : ""}</span>
      <span class="recipe-actions">
        <button class="btn btn-sm btn-icon btn-amber" onclick="event.stopPropagation(); openRecipeEditor(${r.id})">✎</button>
        <button class="btn btn-sm btn-icon btn-red" onclick="event.stopPropagation(); deleteRecipe(${r.id})">✕</button>
      </span>
    </div>
  </div>`;
}

// ==========================================
// EDITEUR (PC)
// ==========================================

function openRecipeEditor(id) {
  const r = id ? (REC.rows || []).find(x => x.id === id) : null;

  document.getElementById("recipe-modal-title").textContent = r ? "Modifier la recette" : "Nouvelle recette";
  document.getElementById("recipe-id").value = r ? r.id : "";
  document.getElementById("recipe-title").value = r?.title || "";
  document.getElementById("recipe-category").value = r?.category || "Plat";
  document.getElementById("recipe-servings").value = r?.servings || 2;
  document.getElementById("recipe-prep").value = r?.prep_minutes || "";
  document.getElementById("recipe-cook").value = r?.cook_minutes || "";
  document.getElementById("recipe-image").value = r?.image_url || "";
  document.getElementById("recipe-desc").value = r?.description || "";

  const ingWrap = document.getElementById("recipe-ingredients-editor");
  const stepWrap = document.getElementById("recipe-steps-editor");
  ingWrap.innerHTML = "";
  stepWrap.innerHTML = "";

  const ings = (r && Array.isArray(r.ingredients) && r.ingredients.length) ? r.ingredients : [{}];
  const steps = (r && Array.isArray(r.steps) && r.steps.length) ? r.steps : [{}];
  ings.forEach(x => addIngredientRow(x));
  steps.forEach(x => addStepRow(x));

  openModal("modal-recipe-editor");
}

function addIngredientRow(data) {
  const wrap = document.getElementById("recipe-ingredients-editor");
  if (!wrap) return;
  const row = document.createElement("div");
  row.className = "rec-row";
  row.innerHTML = `
    <input class="rec-ing-name" placeholder="Ingrédient" value="${escapeHtml(String(data?.name ?? ""))}">
    <input class="rec-ing-qty" placeholder="Qté" inputmode="decimal" value="${escapeHtml(String(data?.qty ?? ""))}">
    <input class="rec-ing-unit" placeholder="Unité (g, ml…)" value="${escapeHtml(String(data?.unit ?? ""))}">
    <button class="btn btn-sm btn-icon btn-red" onclick="this.closest('.rec-row').remove()">✕</button>
  `;
  wrap.appendChild(row);
}

function addStepRow(data) {
  const wrap = document.getElementById("recipe-steps-editor");
  if (!wrap) return;
  const row = document.createElement("div");
  row.className = "rec-row rec-step-row";
  row.innerHTML = `
    <textarea class="rec-step-text" placeholder="Instruction de l'étape…">${escapeHtml(String(data?.text ?? ""))}</textarea>
    <div class="rec-step-meta">
      <span style="font-size:11px; color:var(--text3)">Minuteur (min)</span>
      <input class="rec-step-min" type="number" min="0" inputmode="numeric" placeholder="0" value="${data?.minutes ? data.minutes : ""}">
      <button class="btn btn-sm btn-icon btn-red" onclick="this.closest('.rec-row').remove()">✕</button>
    </div>
  `;
  wrap.appendChild(row);
}

async function saveRecipe() {
  const id = document.getElementById("recipe-id").value;
  const title = document.getElementById("recipe-title").value.trim();
  if (!title) return alert("Le titre est obligatoire.");

  const ingredients = [...document.querySelectorAll("#recipe-ingredients-editor .rec-row")]
    .map(r => ({
      name: r.querySelector(".rec-ing-name").value.trim(),
      qty: r.querySelector(".rec-ing-qty").value.trim(),
      unit: r.querySelector(".rec-ing-unit").value.trim()
    }))
    .filter(i => i.name);

  const steps = [...document.querySelectorAll("#recipe-steps-editor .rec-step-row")]
    .map(r => ({
      text: r.querySelector(".rec-step-text").value.trim(),
      minutes: parseInt(r.querySelector(".rec-step-min").value) || 0
    }))
    .filter(s => s.text);

  const payload = {
    title,
    description: document.getElementById("recipe-desc").value.trim() || null,
    category: document.getElementById("recipe-category").value,
    servings: parseInt(document.getElementById("recipe-servings").value) || 2,
    prep_minutes: parseInt(document.getElementById("recipe-prep").value) || 0,
    cook_minutes: parseInt(document.getElementById("recipe-cook").value) || 0,
    image_url: document.getElementById("recipe-image").value.trim() || null,
    ingredients,
    steps
  };

  let error;
  if (id) {
    ({ error } = await window.sbClient.from("recipes").update(payload).eq("id", id));
  } else {
    payload.user_id = window.currentUserId;
    ({ error } = await window.sbClient.from("recipes").insert(payload));
  }

  if (error) return alert("Erreur : " + error.message);

  closeModal("modal-recipe-editor");
  if (typeof showToast === "function") showToast(id ? "✅ Recette modifiée" : "✅ Recette ajoutée", "success");
  await renderRecipes(true);
}

async function deleteRecipe(id) {
  if (!confirm("Supprimer cette recette ?")) return;
  const { error } = await window.sbClient.from("recipes").delete().eq("id", id);
  if (error) return alert("Erreur : " + error.message);
  if (typeof showToast === "function") showToast("🗑 Recette supprimée", "success");
  await renderRecipes(true);
}

// ==========================================
// MODE CUISINE (PLEIN ÉCRAN)
// ==========================================

const COOK = { recipe: null, screen: 0, timerInt: null, timerLeft: 0, timerTotal: 0, timerRunning: false };
let _cookAudioCtx = null;

function openCookingMode(id) {
  const r = (REC.rows || []).find(x => x.id === id);
  if (!r) return;
  COOK.recipe = r;
  COOK.screen = 0;
  stopCookTimer();

  const ov = document.getElementById("cooking-overlay");
  if (!ov) return;
  ov.classList.add("open");
  document.body.style.overflow = "hidden";

  const content = document.getElementById("cooking-content");
  if (content) content.scrollTop = 0;

  renderCookingScreen(true);
}

function closeCookingMode() {
  stopCookTimer();
  const ov = document.getElementById("cooking-overlay");
  if (ov) ov.classList.remove("open");
  document.body.style.overflow = "";
}

function cookingNext() {
  const steps = (COOK.recipe?.steps || []);
  const doneScreen = steps.length + 1;
  if (COOK.screen >= doneScreen) return closeCookingMode();
  stopCookTimer();
  COOK.screen++;
  const content = document.getElementById("cooking-content");
  if (content) content.scrollTop = 0;
  renderCookingScreen(true);
}

function cookingPrev() {
  if (COOK.screen <= 0) return;
  stopCookTimer();
  COOK.screen--;
  const content = document.getElementById("cooking-content");
  if (content) content.scrollTop = 0;
  renderCookingScreen(false);
}

function renderCookingScreen(forward) {
  const r = COOK.recipe;
  if (!r) return;
  const steps = r.steps || [];
  const totalScreens = steps.length + 2;

  const content = document.getElementById("cooking-content");
  const counter = document.getElementById("cooking-counter");
  const bar = document.getElementById("cooking-progress-bar");
  const prevBtn = document.getElementById("cooking-prev");
  const nextBtn = document.getElementById("cooking-next");
  if (!content) return;

  const pct = Math.round((COOK.screen / (totalScreens - 1)) * 100);
  if (bar) bar.style.width = pct + "%";

  let counterText = "";
  if (COOK.screen === 0) counterText = "Ingrédients";
  else if (COOK.screen > steps.length) counterText = "Terminé";
  else counterText = `Étape ${COOK.screen}/${steps.length}`;
  if (counter) counter.textContent = counterText;

  if (prevBtn) prevBtn.style.visibility = COOK.screen === 0 ? "hidden" : "visible";
  if (nextBtn) {
    if (COOK.screen === 0) nextBtn.textContent = "Commencer →";
    else if (COOK.screen < steps.length) nextBtn.textContent = "Suivant →";
    else if (COOK.screen === steps.length) nextBtn.textContent = "Terminer ✓";
    else nextBtn.textContent = "Fermer";
  }

  let html = "";
  if (COOK.screen === 0) html = ingredientsScreenHtml(r);
  else if (COOK.screen > steps.length) html = doneScreenHtml(r);
  else html = stepScreenHtml(steps[COOK.screen - 1], COOK.screen, steps.length);

  content.innerHTML = html;

  content.classList.remove("cook-anim-in", "cook-anim-in-left");
  void content.offsetWidth;
  content.classList.add(forward ? "cook-anim-in" : "cook-anim-in-left");

  if (COOK.screen >= 1 && COOK.screen <= steps.length) {
    const st = steps[COOK.screen - 1];
    if (st.minutes > 0) cookInitTimer(st.minutes);
  }

  if (COOK.screen > steps.length) spawnConfetti();
}

function ingredientsScreenHtml(r) {
  const ings = r.ingredients || [];
  const list = ings.length
    ? ings.map(i => {
        const qty = [i.qty, i.unit].filter(Boolean).join(" ");
        return `
          <label class="cook-ing-item" onclick="this.classList.toggle('checked')">
            <span class="cook-ing-check">✓</span>
            <span class="cook-ing-name">${escapeHtml(i.name)}</span>
            <span class="cook-ing-qty">${escapeHtml(qty)}</span>
          </label>`;
      }).join("")
    : `<div class="text-muted" style="font-size:13px">Aucun ingrédient renseigné.</div>`;

  return `
    <div class="cook-ing-head">🥗 Ingrédients</div>
    <div class="cook-ing-list">${list}</div>`;
}

function stepScreenHtml(step, idx, total) {
  const timerHtml = step.minutes > 0 ? `
    <div class="cook-timer">
      <div class="cook-timer-ring" id="cook-timer-ring">
        <svg viewBox="0 0 120 120">
          <circle cx="60" cy="60" r="52" class="cook-timer-bg"></circle>
          <circle cx="60" cy="60" r="52" class="cook-timer-fg" id="cook-timer-fg"></circle>
        </svg>
        <div class="cook-timer-time" id="cook-timer-time">${String(step.minutes).padStart(2, "0")}:00</div>
      </div>
      <button class="btn btn-green cook-timer-btn" id="cook-timer-btn" onclick="cookToggleTimer()">▶ Démarrer</button>
    </div>` : "";

  return `
    <div class="cook-step-wrap">
      <div class="cook-step-num">${idx}</div>
      <div class="cook-step-sub">Étape ${idx} sur ${total}</div>
      <div class="cook-step-text">${escapeHtml(step.text).replace(/\n/g, "<br>")}</div>
      ${timerHtml}
    </div>`;
}

function doneScreenHtml(r) {
  return `
    <div class="cook-done">
      <div id="cook-confetti"></div>
      <div class="cook-done-emoji">🎉</div>
      <div class="cook-done-title">Bon appétit !</div>
      <div class="cook-done-sub">${escapeHtml(r.title)} — terminé avec succès</div>
    </div>`;
}

// ==========================================
// MINUTEUR
// ==========================================

function getCookAudioCtx() {
  if (_cookAudioCtx) return _cookAudioCtx;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    _cookAudioCtx = new AC();
    return _cookAudioCtx;
  } catch (e) { return null; }
}

function stopCookTimer() {
  if (COOK.timerInt) { clearInterval(COOK.timerInt); COOK.timerInt = null; }
  COOK.timerRunning = false;
}

function cookInitTimer(minutes) {
  stopCookTimer();
  COOK.timerTotal = minutes * 60;
  COOK.timerLeft = minutes * 60;
  COOK.timerRunning = false;
  updateCookTimerUI();
}

function updateCookTimerUI() {
  const timeEl = document.getElementById("cook-timer-time");
  const fg = document.getElementById("cook-timer-fg");
  const btn = document.getElementById("cook-timer-btn");
  const ring = document.getElementById("cook-timer-ring");
  if (!timeEl) return;

  const m = Math.floor(COOK.timerLeft / 60);
  const s = COOK.timerLeft % 60;
  timeEl.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;

  const C = 2 * Math.PI * 52;
  if (fg) {
    const frac = COOK.timerTotal > 0 ? COOK.timerLeft / COOK.timerTotal : 0;
    fg.style.strokeDasharray = String(C);
    fg.style.strokeDashoffset = String(C * (1 - frac));
  }

  if (btn) {
    if (COOK.timerRunning) btn.textContent = "⏸ Pause";
    else if (COOK.timerLeft <= 0) btn.textContent = "✓ Terminé";
    else if (COOK.timerLeft < COOK.timerTotal) btn.textContent = "▶ Reprendre";
    else btn.textContent = "▶ Démarrer";
  }

  if (ring) ring.classList.toggle("cook-timer-done", COOK.timerLeft <= 0 && COOK.timerTotal > 0);
}

function cookToggleTimer() {
  if (COOK.timerTotal <= 0) return;

  const ctx = getCookAudioCtx();
  try { ctx?.resume?.(); } catch (e) {}

  if (COOK.timerRunning) {
    clearInterval(COOK.timerInt);
    COOK.timerInt = null;
    COOK.timerRunning = false;
    updateCookTimerUI();
    return;
  }

  if (COOK.timerLeft <= 0) {
    COOK.timerLeft = COOK.timerTotal;
    updateCookTimerUI();
    return;
  }

  COOK.timerRunning = true;
  COOK.timerInt = setInterval(() => {
    COOK.timerLeft--;
    if (COOK.timerLeft <= 0) {
      COOK.timerLeft = 0;
      clearInterval(COOK.timerInt);
      COOK.timerInt = null;
      COOK.timerRunning = false;
      cookTimerFinished();
    }
    updateCookTimerUI();
  }, 1000);
  updateCookTimerUI();
}

function cookTimerFinished() {
  playCookBeep();
  try { if (navigator.vibrate) navigator.vibrate([180, 90, 180, 90, 320]); } catch (e) {}
}

function playCookBeep() {
  try {
    const ctx = getCookAudioCtx();
    if (!ctx) return;
    try { ctx.resume?.(); } catch (e) {}
    const now = ctx.currentTime;
    [0, 0.28, 0.56].forEach((t, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.type = "sine";
      o.frequency.value = i === 2 ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, now + t);
      g.gain.exponentialRampToValueAtTime(0.28, now + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.22);
      o.start(now + t);
      o.stop(now + t + 0.25);
    });
  } catch (e) { console.warn("beep", e); }
}

// ==========================================
// CONFETTIS
// ==========================================

function spawnConfetti() {
  const wrap = document.getElementById("cook-confetti");
  if (!wrap) return;
  wrap.innerHTML = "";
  const colors = ["#6ea8ff", "#3ecf8e", "#e5b45a", "#e57f94", "#a78bfa", "#4fd1c5"];
  for (let i = 0; i < 36; i++) {
    const p = document.createElement("i");
    p.style.left = Math.random() * 100 + "%";
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = (Math.random() * 0.5) + "s";
    p.style.animationDuration = (0.9 + Math.random() * 0.8) + "s";
    const size = 5 + Math.random() * 6;
    p.style.width = size + "px";
    p.style.height = size + "px";
    p.style.borderRadius = Math.random() > 0.5 ? "50%" : "2px";
    wrap.appendChild(p);
  }
}

// ==========================================
// RACCOURCIS CLAVIER
// ==========================================

document.addEventListener("keydown", (e) => {
  const ov = document.getElementById("cooking-overlay");
  if (!ov || !ov.classList.contains("open")) return;
  if (e.key === "Escape") closeCookingMode();
  if (e.key === "ArrowRight") cookingNext();
  if (e.key === "ArrowLeft") cookingPrev();
});