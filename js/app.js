(function (ns) {
  const RING_CIRCUMFERENCE = 2 * Math.PI * 50; // r = 50 => ~314.16

  let state = ns.Storage.loadState();
  let selectedDate = formatDate(new Date());
  let stagedPhoto = null;
  let editorItems = [];
  let editorSource = "demo";
  let editingMealId = null;
  let toastTimer = null;

  // Helpers
  function formatDate(d) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function shiftDate(dateStr, deltaDays) {
    const parts = dateStr.split("-").map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setDate(d.getDate() + deltaDays);
    return formatDate(d);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function round1(num) {
    return Math.round((Number(num) || 0) * 10) / 10;
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
  }

  function persist() {
    // 登入雲端模式時，資料直接存於 Firebase Firestore，不將照片縮圖寫入本機 LocalStorage
    if (ns.Cloud && ns.Cloud.isSignedIn()) {
      return;
    }
    const ok = ns.Storage.saveState(state);
    if (!ok) {
      showToast("本機儲存空間不足，建議匯出備份並清理舊照片");
    }
  }

  function syncProfileMetaToCloud() {
    if (ns.Cloud && ns.Cloud.isSignedIn()) {
      ns.Cloud.saveProfileMeta({
        profile: state.profile,
        fixedTasks: state.fixedTasks,
        settings: state.settings
      }).catch((err) => showToast(`雲端同步失敗：${err.message}`));
    }
  }

  function syncDayTasksToCloud(dateStr) {
    if (ns.Cloud && ns.Cloud.isSignedIn()) {
      const doneIds = (state.taskCompletions && state.taskCompletions[dateStr]) || [];
      const extras = (state.extraTasks && state.extraTasks[dateStr]) || [];
      ns.Cloud.saveDayTasks(dateStr, doneIds, extras).catch((err) =>
        showToast(`任務雲端同步失敗：${err.message}`)
      );
    }
  }

  function updateCloudAuthUI(user) {
    const isConfigured = ns.Cloud && ns.Cloud.isConfigured();
    const sidebarSignInBtn = document.getElementById("sidebarSignInBtn");
    const sidebarUserInfo = document.getElementById("sidebarUserInfo");
    const signedOutBox = document.getElementById("cloudSignedOutBox");
    const signedInBox = document.getElementById("cloudSignedInBox");
    const cfgStatus = document.getElementById("firebaseConfigStatusText");

    if (user) {
      sidebarSignInBtn.classList.add("hidden");
      sidebarUserInfo.classList.remove("hidden");
      document.getElementById("sidebarUserName").textContent = user.displayName || "Google 使用者";
      document.getElementById("sidebarUserAvatar").src = user.photoURL || "";

      signedOutBox.classList.add("hidden");
      signedInBox.classList.remove("hidden");
      document.getElementById("settingsUserName").textContent = user.displayName || "Google 使用者";
      document.getElementById("settingsUserEmail").textContent = user.email || "";
      document.getElementById("settingsUserAvatar").src = user.photoURL || "";
    } else {
      sidebarSignInBtn.classList.remove("hidden");
      sidebarUserInfo.classList.add("hidden");

      signedOutBox.classList.remove("hidden");
      signedInBox.classList.add("hidden");
      cfgStatus.textContent = isConfigured
        ? "Firebase 已連線，點擊即可使用 Google 登入"
        : "尚未設定 Firebase 專案（請點下方展開貼上設定）";
    }
  }

  function updateCloudSyncBadge(status, text) {
    const badge = document.getElementById("cloudSyncBadge");
    const sideText = document.getElementById("sidebarSyncStatus");
    if (sideText) sideText.textContent = text;
    if (!badge) return;
    badge.textContent = text;
    if (status === "synced") badge.className = "badge";
    else if (status === "syncing") badge.className = "badge badge-protein";
    else if (status === "error") badge.className = "badge badge-danger";
    else badge.className = "badge badge-warn";
  }

  function applyCloudSnapshot(cloudData) {
    const defaults = ns.Storage.cloneDefaults();
    if (cloudData.profile) {
      state.profile = { ...defaults.profile, ...cloudData.profile };
    }
    if (cloudData.settings) {
      const localKey = state.settings?.apiKey || "";
      const mergedSettings = { ...defaults.settings, ...cloudData.settings };
      if (!mergedSettings.apiKey && localKey) {
        mergedSettings.apiKey = localKey;
      }
      if (mergedSettings.model === "gemini-2.5-flash" || mergedSettings.model === "gemini-2.0-flash") {
        mergedSettings.model = "gemini-3.5-flash-lite";
      }
      state.settings = mergedSettings;
      ns.Storage.saveSettingsOnly(state.settings);
    }
    if (Array.isArray(cloudData.fixedTasks)) {
      state.fixedTasks = cloudData.fixedTasks;
    }
    if (cloudData.mealsLoaded) {
      state.meals = Array.isArray(cloudData.meals) ? cloudData.meals : [];
    }
    if (cloudData.favoritesLoaded) {
      state.favoriteMeals = Array.isArray(cloudData.favoriteMeals) ? cloudData.favoriteMeals : [];
    }
    if (cloudData.daysLoaded) {
      state.taskCompletions = cloudData.taskCompletions || {};
      state.extraTasks = cloudData.extraTasks || {};
    }

    updateModeIndicators();
    renderDashboard();
    renderUploadMealsList();
    renderFavoritesList();
    renderCalendarTab();
    renderTdeeTab();
    renderSettingsTab();
  }

  function initCloudSync() {
    if (!ns.Cloud) return;
    ns.Cloud.init({
      onAuthChange: (user) => {
        updateCloudAuthUI(user);
        if (!user) {
          state = ns.Storage.loadState();
          updateModeIndicators();
          renderDashboard();
          renderUploadMealsList();
          renderCalendarTab();
          renderTdeeTab();
          renderSettingsTab();
        }
      },
      onDataChange: (cloudData) => {
        if (ns.Cloud.isSignedIn()) {
          applyCloudSnapshot(cloudData);
        }
      },
      onSyncStatus: (status, text) => {
        updateCloudSyncBadge(status, text);
      }
    });
    updateCloudAuthUI(ns.Cloud.getUser());
  }

  function getActivePlan() {
    const calc = ns.TDEE.calculateAll(state.profile);
    const goalKey = state.profile.selectedGoal || "maintain";
    return {
      calc,
      plan: calc.plans[goalKey] || calc.plans.maintain
    };
  }

  function syncDateInputs() {
    const ids = ["datePicker", "uploadDatePicker", "taskDatePicker"];
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = selectedDate;
    });
  }

  function setSelectedDate(newDate) {
    if (!newDate) return;
    selectedDate = newDate;
    syncDateInputs();
    renderDashboard();
    renderCalendarTab();
    renderUploadMealsList();
  }

  // Navigation
  function switchTab(tabId) {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabId);
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${tabId}`);
    });
    syncDateInputs();
    if (tabId === "dashboard") renderDashboard();
    if (tabId === "tdee") renderTdeeTab();
    if (tabId === "calendar") renderCalendarTab();
    if (tabId === "settings") renderSettingsTab();
    if (tabId === "upload") {
      updateModeIndicators();
      renderFavoritesList();
      renderUploadMealsList();
    }
  }

  function getEffectiveModel() {
    return (state.settings.customModel || "").trim() || state.settings.model || "gemini-3.5-flash-lite";
  }

  // API Mode Indicators
  function updateModeIndicators() {
    const isLive = Boolean(state.settings.apiKey && !state.settings.demoMode);
    const activeModel = getEffectiveModel();
    const pill = document.getElementById("apiStatusPill");
    const statusText = document.getElementById("apiStatusText");

    pill.classList.toggle("live", isLive);
    statusText.textContent = isLive ? `Gemini (${activeModel})` : "演示模式";
  }

  // TAB 1: Dashboard Rendering
  function renderDashboard() {
    const { calc, plan } = getActivePlan();
    const dateInput = document.getElementById("datePicker");
    dateInput.value = selectedDate;

    let goalLabel = plan.name;
    if (plan.id === "bulk" && plan.adjustable) {
      goalLabel = `${plan.name}（+${plan.adjustable.value} kcal）`;
    } else if (plan.id === "cut" && plan.adjustable) {
      goalLabel = `${plan.name}（-${plan.adjustable.value} kcal）`;
    }
    document.getElementById("currentGoalBadge").innerHTML = `目前目標：<strong>${escapeHtml(goalLabel)}</strong>`;

    const dayMeals = state.meals.filter((m) => m.date === selectedDate);
    const totals = dayMeals.reduce(
      (acc, m) => {
        acc.calories += Number(m.totals?.calories) || 0;
        acc.protein += Number(m.totals?.protein) || 0;
        acc.carbs += Number(m.totals?.carbs) || 0;
        acc.fat += Number(m.totals?.fat) || 0;
        return acc;
      },
      { calories: 0, protein: 0, carbs: 0, fat: 0 }
    );

    const consumedCal = Math.round(totals.calories);
    const consumedPro = round1(totals.protein);
    const consumedCarbs = round1(totals.carbs);
    const consumedFat = round1(totals.fat);

    // Calorie Ring
    const calPct = plan.calories > 0 ? Math.round((consumedCal / plan.calories) * 100) : 0;
    const calOffset = RING_CIRCUMFERENCE * (1 - Math.min(calPct, 100) / 100);
    const calRing = document.getElementById("calorieRing");
    calRing.style.strokeDashoffset = calOffset;
    calRing.classList.toggle("over", consumedCal > plan.calories);

    document.getElementById("consumedCalories").textContent = consumedCal;
    document.getElementById("targetCalories").textContent = plan.calories;
    const remCal = plan.calories - consumedCal;
    document.getElementById("remainingCalories").textContent =
      remCal >= 0 ? `${remCal} kcal` : `超出 ${Math.abs(remCal)} kcal`;
    document.getElementById("caloriePercent").textContent = `${calPct}%`;

    // Protein Ring
    const proPct = plan.protein > 0 ? Math.round((consumedPro / plan.protein) * 100) : 0;
    const proOffset = RING_CIRCUMFERENCE * (1 - Math.min(proPct, 100) / 100);
    document.getElementById("proteinRing").style.strokeDashoffset = proOffset;
    document.getElementById("consumedProtein").textContent = consumedPro;
    document.getElementById("targetProtein").textContent = plan.protein;
    const remPro = round1(plan.protein - consumedPro);
    document.getElementById("remainingProtein").textContent =
      remPro > 0 ? `${remPro} g` : "已達標 ✓";
    document.getElementById("proteinPercent").textContent = `${proPct}%`;

    // Other Macro Bars (Carbs & Fat only)
    document.getElementById("macroCarbsVal").textContent = consumedCarbs;
    document.getElementById("macroCarbsTarget").textContent = plan.carbs;
    document.getElementById("barCarbs").style.width = `${Math.min(100, (consumedCarbs / plan.carbs) * 100)}%`;

    document.getElementById("macroFatVal").textContent = consumedFat;
    document.getElementById("macroFatTarget").textContent = plan.fat;
    document.getElementById("barFat").style.width = `${Math.min(100, (consumedFat / plan.fat) * 100)}%`;

    renderMealsList(dayMeals);
    renderDashboardTasks();
  }

  function toggleFixedTask(dateStr, taskId, checked) {
    state.taskCompletions = state.taskCompletions || {};
    const list = new Set(state.taskCompletions[dateStr] || []);
    if (checked) list.add(taskId);
    else list.delete(taskId);
    state.taskCompletions[dateStr] = Array.from(list);
    persist();
    syncDayTasksToCloud(dateStr);
    renderDashboardTasks();
    renderCalendarTab();
  }

  function toggleExtraTask(dateStr, taskId, checked) {
    const list = (state.extraTasks && state.extraTasks[dateStr]) || [];
    const target = list.find((item) => item.id === taskId);
    if (target) target.done = checked;
    persist();
    syncDayTasksToCloud(dateStr);
    renderDashboardTasks();
    renderCalendarTab();
  }

  function renderDashboardTasks() {
    const summary = getDayTaskSummary(selectedDate);
    const fixedPct = summary.fixedTotal > 0 ? Math.round((summary.fixedDone / summary.fixedTotal) * 100) : 0;
    const extraPct = summary.extraTotal > 0 ? Math.round((summary.extraDone / summary.extraTotal) * 100) : 0;

    document.getElementById("dashFixedStat").textContent = `${summary.fixedDone} / ${summary.fixedTotal}`;
    document.getElementById("dashFixedPct").textContent = `${fixedPct}%`;
    document.getElementById("dashFixedBar").style.width = `${fixedPct}%`;

    document.getElementById("dashExtraStat").textContent = `${summary.extraDone} / ${summary.extraTotal}`;
    document.getElementById("dashExtraPct").textContent = `${extraPct}%`;
    document.getElementById("dashExtraBar").style.width = `${extraPct}%`;

    const totalPct = summary.total > 0 ? Math.round((summary.done / summary.total) * 100) : 0;
    document.getElementById("dashTasksSubtitle").textContent = `總完成率 ${totalPct}%（${summary.done} / ${summary.total} 項）`;

    // Fixed tasks checklist on Dashboard
    const fixed = state.fixedTasks || [];
    const doneSet = new Set((state.taskCompletions && state.taskCompletions[selectedDate]) || []);
    const dashFixedEl = document.getElementById("dashFixedTasksList");
    if (fixed.length === 0) {
      dashFixedEl.innerHTML = `<div class="task-empty">尚未設定每日固定任務</div>`;
    } else {
      dashFixedEl.innerHTML = fixed
        .map((t) => {
          const checked = doneSet.has(t.id);
          return `
            <div class="task-item ${checked ? "done" : ""}">
              <label>
                <input type="checkbox" class="dash-fixed-cb" data-id="${t.id}" ${checked ? "checked" : ""} />
                <span class="task-text">${escapeHtml(t.title)}</span>
              </label>
            </div>
          `;
        })
        .join("");

      dashFixedEl.querySelectorAll(".dash-fixed-cb").forEach((cb) => {
        cb.addEventListener("change", () => toggleFixedTask(selectedDate, cb.dataset.id, cb.checked));
      });
    }

    // Extra tasks checklist on Dashboard
    const extras = (state.extraTasks && state.extraTasks[selectedDate]) || [];
    const dashExtraEl = document.getElementById("dashExtraTasksList");
    if (extras.length === 0) {
      dashExtraEl.innerHTML = `<div class="task-empty">${selectedDate} 尚無額外任務</div>`;
    } else {
      dashExtraEl.innerHTML = extras
        .map(
          (t) => `
          <div class="task-item ${t.done ? "done" : ""}">
            <label>
              <input type="checkbox" class="dash-extra-cb" data-id="${t.id}" ${t.done ? "checked" : ""} />
              <span class="task-text">${escapeHtml(t.title)}</span>
            </label>
          </div>
        `
        )
        .join("");

      dashExtraEl.querySelectorAll(".dash-extra-cb").forEach((cb) => {
        cb.addEventListener("change", () => toggleExtraTask(selectedDate, cb.dataset.id, cb.checked));
      });
    }
  }

  function setMealCategoryUI(category) {
    const valid = category || "午餐";
    const input = document.getElementById("mealCategory");
    if (input) input.value = valid;
    document.querySelectorAll("#mealCategoryGroup .category-pill").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.category === valid);
    });
  }

  function startEditMeal(mealId) {
    const meal = state.meals.find((m) => m.id === mealId);
    if (!meal) return;

    editingMealId = meal.id;
    editorSource = meal.source || "manual";
    editorItems = (meal.items || []).map((it) => ({
      name: it.name || "",
      portion: it.portion || "1 份",
      calories: Number(it.calories) || 0,
      protein: Number(it.protein) || 0,
      carbs: Number(it.carbs) || 0,
      fat: Number(it.fat) || 0
    }));

    setMealCategoryUI(meal.category === "飲料" ? "飲品" : meal.category);

    if (meal.photoThumb) {
      stagedPhoto = {
        apiBase64: null,
        mimeType: "image/jpeg",
        thumbDataUrl: meal.photoThumb,
        fileName: "existing.jpg"
      };
      document.getElementById("photoPreview").src = meal.photoThumb;
      document.getElementById("dropzonePlaceholder").classList.add("hidden");
      document.getElementById("photoPreviewWrap").classList.remove("hidden");
      document.getElementById("analyzeBtn").disabled = true;
    } else {
      stagedPhoto = null;
      document.getElementById("dropzonePlaceholder").classList.remove("hidden");
      document.getElementById("photoPreviewWrap").classList.add("hidden");
      document.getElementById("analyzeBtn").disabled = true;
    }

    document.getElementById("aiTipBox").classList.add("hidden");
    const modeBadge = document.getElementById("resultModeBadge");
    modeBadge.textContent = "編輯紀錄";
    modeBadge.className = "badge badge-warn";
    modeBadge.classList.remove("hidden");
    document.getElementById("resultSubtitle").textContent = "正在編輯已儲存的餐點，修改完成後點擊下方更新";
    document.getElementById("saveMealBtn").textContent = "更新飲食紀錄";

    renderEditorItems();
    showEditorState("editor");
    switchTab("upload");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderMealsIntoContainer(containerId, countLabelId, dayMeals, emptyHint, showActions) {
    const listEl = document.getElementById(containerId);
    if (!listEl) return;
    const countEl = document.getElementById(countLabelId);
    if (countEl) {
      countEl.textContent =
        containerId === "uploadMealsList"
          ? `共 ${dayMeals.length} 筆紀錄（點擊「編輯」即可載入上方修改）`
          : `共 ${dayMeals.length} 筆紀錄`;
    }

    if (dayMeals.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🍽️</div>
          <p>${selectedDate} 還沒有飲食紀錄</p>
          <span class="muted">${emptyHint}</span>
        </div>
      `;
      return;
    }

    const sorted = [...dayMeals].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    listEl.innerHTML = sorted
      .map((meal) => {
        const thumbHtml = meal.photoThumb
          ? `<img class="meal-thumb" src="${meal.photoThumb}" alt="${escapeHtml(meal.title)}" />`
          : `<div class="meal-thumb">${meal.category === "飲料" || meal.category === "飲品" ? "🥤" : "🍱"}</div>`;

        const chips = (meal.items || [])
          .map(
            (it) =>
              `<span class="food-chip">${escapeHtml(it.name)} · ${Math.round(it.calories)} kcal</span>`
          )
          .join("");

        const actionsHtml = showActions
          ? `<div class="meal-card-actions">
               <button type="button" class="btn btn-secondary btn-sm fav-meal-btn" data-id="${meal.id}" title="存為常用餐飲">☆ 常用</button>
               <button type="button" class="card-action-btn edit-meal-btn" data-id="${meal.id}">編輯</button>
               <button type="button" class="btn btn-ghost btn-sm delete-meal-btn" data-id="${meal.id}">刪除</button>
             </div>`
          : "";

        return `
          <article class="meal-card">
            ${thumbHtml}
            <div class="meal-info">
              <div class="meal-top">
                <span class="meal-cat">${escapeHtml(meal.category)}</span>
                <span class="meal-title">${escapeHtml(meal.title)}</span>
                <span class="meal-time">${escapeHtml(meal.timeLabel || "")}</span>
              </div>
              <div class="meal-items-chips">${chips}</div>
              <div class="meal-stats-row">
                <div class="meal-macros">
                  <span>熱量 <strong class="cal">${Math.round(meal.totals.calories)} kcal</strong></span>
                  <span>蛋白質 <strong class="pro">${round1(meal.totals.protein)} g</strong></span>
                  <span>碳水 <strong>${round1(meal.totals.carbs)} g</strong></span>
                  <span>脂肪 <strong>${round1(meal.totals.fat)} g</strong></span>
                </div>
                ${actionsHtml}
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    if (showActions) {
      listEl.querySelectorAll(".fav-meal-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const meal = state.meals.find((m) => m.id === btn.dataset.id);
          if (meal) addFavoriteFromMealObject(meal);
        });
      });

      listEl.querySelectorAll(".edit-meal-btn").forEach((btn) => {
        btn.addEventListener("click", () => startEditMeal(btn.dataset.id));
      });

      listEl.querySelectorAll(".delete-meal-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.id;
          state.meals = state.meals.filter((m) => m.id !== id);
          if (editingMealId === id) {
            resetUploadForm();
          }
          persist();
          if (ns.Cloud && ns.Cloud.isSignedIn()) {
            ns.Cloud.deleteMeal(id).catch((err) => showToast(`刪除同步失敗：${err.message}`));
          }
          renderDashboard();
          renderUploadMealsList();
          showToast("已刪除該筆紀錄");
        });
      });
    }
  }

  function renderMealsList(dayMeals) {
    renderMealsIntoContainer("mealsList", "mealCountLabel", dayMeals, "點擊「新增紀錄 →」拍下你吃的食物或飲品吧", false);
  }

  function addFavoriteFromMealObject(meal) {
    const fav = {
      id: `fav_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      category: meal.category === "飲料" ? "飲品" : meal.category || "午餐",
      title: meal.title || "常用餐飲",
      photoThumb: meal.photoThumb || null,
      items: (meal.items || []).map((it) => ({
        name: it.name || "未命名食物",
        portion: it.portion || "1 份",
        calories: Math.max(0, Number(it.calories) || 0),
        protein: Math.max(0, Number(it.protein) || 0),
        carbs: Math.max(0, Number(it.carbs) || 0),
        fat: Math.max(0, Number(it.fat) || 0)
      })),
      totals: {
        calories: Math.round(meal.totals?.calories || 0),
        protein: round1(meal.totals?.protein || 0),
        carbs: round1(meal.totals?.carbs || 0),
        fat: round1(meal.totals?.fat || 0)
      }
    };
    state.favoriteMeals = state.favoriteMeals || [];
    state.favoriteMeals.push(fav);
    persist();
    if (ns.Cloud && ns.Cloud.isSignedIn()) {
      ns.Cloud.saveFavoriteMeal(fav).catch((err) => showToast(`常用餐飲同步失敗：${err.message}`));
    }
    renderFavoritesList();
    showToast(`已將「${fav.title}」加入常用餐飲`);
  }

  function saveCurrentEditorAsFavorite() {
    const validItems = editorItems.filter((it) => it.name.trim() || it.calories > 0 || it.protein > 0);
    if (validItems.length === 0) {
      showToast("請先辨識或輸入至少一項餐點再存為常用");
      return;
    }
    const totals = updateEditorTotals();
    const category = document.getElementById("mealCategory").value;
    const itemNames = validItems.map((it) => it.name.trim()).filter(Boolean);
    const title = itemNames.length > 0 ? itemNames.slice(0, 3).join("、") : `${category}餐點`;

    addFavoriteFromMealObject({
      category,
      title,
      photoThumb: stagedPhoto ? stagedPhoto.thumbDataUrl : null,
      items: validItems,
      totals
    });
  }

  function applyFavoriteMeal(favId) {
    const fav = (state.favoriteMeals || []).find((f) => f.id === favId);
    if (!fav) return;

    editingMealId = null;
    editorSource = "favorite";
    setMealCategoryUI(fav.category);

    if (fav.photoThumb) {
      stagedPhoto = {
        apiBase64: null,
        mimeType: "image/jpeg",
        thumbDataUrl: fav.photoThumb,
        fileName: "favorite.jpg"
      };
      document.getElementById("photoPreview").src = fav.photoThumb;
      document.getElementById("dropzonePlaceholder").classList.add("hidden");
      document.getElementById("photoPreviewWrap").classList.remove("hidden");
      document.getElementById("analyzeBtn").disabled = true;
    } else {
      stagedPhoto = null;
      document.getElementById("dropzonePlaceholder").classList.remove("hidden");
      document.getElementById("photoPreviewWrap").classList.add("hidden");
      document.getElementById("analyzeBtn").disabled = true;
    }

    editorItems = (fav.items || []).map((it) => ({
      name: it.name || "",
      portion: it.portion || "1 份",
      calories: Number(it.calories) || 0,
      protein: Number(it.protein) || 0,
      carbs: Number(it.carbs) || 0,
      fat: Number(it.fat) || 0
    }));

    document.getElementById("aiTipBox").classList.add("hidden");
    const modeBadge = document.getElementById("resultModeBadge");
    modeBadge.textContent = "常用帶入";
    modeBadge.className = "badge";
    modeBadge.classList.remove("hidden");
    document.getElementById("resultSubtitle").textContent = "已帶入常用餐飲的照片與營養明細，確認無誤後即可儲存";
    document.getElementById("saveMealBtn").textContent = "儲存到飲食紀錄";

    renderEditorItems();
    showEditorState("editor");
    document.getElementById("favoritesStrip").classList.add("hidden");
    showToast(`已帶入「${fav.title}」`);
  }

  function renderFavoritesList() {
    const listEl = document.getElementById("favoritesList");
    const countEl = document.getElementById("favoritesCountHint");
    if (!listEl) return;

    const favs = state.favoriteMeals || [];
    if (countEl) countEl.textContent = `${favs.length} 項`;

    if (favs.length === 0) {
      listEl.innerHTML = `<span class="favorites-empty">尚無常用餐飲（辨識完按「☆ 存為常用」或點下方已紀錄餐點的「☆ 常用」即可建立）</span>`;
      return;
    }

    listEl.innerHTML = favs
      .map((fav) => {
        const thumb = fav.photoThumb
          ? `<img class="fav-chip-thumb" src="${fav.photoThumb}" alt="${escapeHtml(fav.title)}" />`
          : `<span class="fav-chip-thumb">${fav.category === "飲品" || fav.category === "飲料" ? "🥤" : "🍱"}</span>`;
        return `
          <div class="fav-chip" data-id="${fav.id}" title="點擊帶入：${escapeHtml(fav.title)}">
            ${thumb}
            <span class="fav-chip-title">${escapeHtml(fav.title)}</span>
            <span class="fav-chip-meta">${Math.round(fav.totals?.calories || 0)} kcal · 蛋白 ${round1(fav.totals?.protein || 0)}g</span>
            <button type="button" class="fav-chip-del" data-id="${fav.id}" title="移除常用">✕</button>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".fav-chip").forEach((chip) => {
      chip.addEventListener("click", (e) => {
        if (e.target.closest(".fav-chip-del")) return;
        applyFavoriteMeal(chip.dataset.id);
      });
    });

    listEl.querySelectorAll(".fav-chip-del").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        state.favoriteMeals = (state.favoriteMeals || []).filter((f) => f.id !== id);
        persist();
        if (ns.Cloud && ns.Cloud.isSignedIn()) {
          ns.Cloud.deleteFavoriteMeal(id).catch((err) => showToast(`刪除同步失敗：${err.message}`));
        }
        renderFavoritesList();
        showToast("已移除該項常用餐飲");
      });
    });
  }

  function renderUploadMealsList() {
    const dayMeals = state.meals.filter((m) => m.date === selectedDate);
    renderMealsIntoContainer("uploadMealsList", "uploadMealCountLabel", dayMeals, "可在上方上傳照片或手動輸入新增紀錄", true);
  }

  // TAB 2: Upload & Recognition
  async function handlePhotoFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      showToast("請選擇有效的圖片檔案");
      return;
    }
    try {
      stagedPhoto = await ns.Gemini.preparePhoto(file);
      document.getElementById("photoPreview").src = stagedPhoto.thumbDataUrl;
      document.getElementById("dropzonePlaceholder").classList.add("hidden");
      document.getElementById("photoPreviewWrap").classList.remove("hidden");
      document.getElementById("analyzeBtn").disabled = false;
    } catch (err) {
      showToast(err.message || "處理圖片失敗");
    }
  }

  function showEditorState(mode) {
    document.getElementById("resultEmpty").classList.toggle("hidden", mode !== "empty");
    document.getElementById("resultLoading").classList.toggle("hidden", mode !== "loading");
    document.getElementById("resultEditor").classList.toggle("hidden", mode !== "editor");
  }

  function renderEditorItems() {
    const container = document.getElementById("recognizedItemsList");
    container.innerHTML = editorItems
      .map(
        (item, idx) => `
      <div class="item-edit-row" data-index="${idx}">
        <div class="item-edit-top">
          <input type="text" class="edit-name" value="${escapeHtml(item.name)}" placeholder="食物或飲品名稱" />
          <button type="button" class="icon-btn remove-item-btn" title="移除此項">✕</button>
        </div>
        <div class="item-edit-macros">
          <label class="mini-field">
            <span>熱量 (kcal)</span>
            <input type="number" class="edit-cal" min="0" step="1" value="${item.calories}" />
          </label>
          <label class="mini-field">
            <span>蛋白質 (g)</span>
            <input type="number" class="edit-pro" min="0" step="0.5" value="${item.protein}" />
          </label>
          <label class="mini-field">
            <span>碳水 (g)</span>
            <input type="number" class="edit-carbs" min="0" step="0.5" value="${item.carbs}" />
          </label>
          <label class="mini-field">
            <span>脂肪 (g)</span>
            <input type="number" class="edit-fat" min="0" step="0.5" value="${item.fat}" />
          </label>
        </div>
      </div>
    `
      )
      .join("");

    container.querySelectorAll(".item-edit-row").forEach((row) => {
      const idx = Number(row.dataset.index);
      row.querySelector(".edit-name").addEventListener("input", (e) => {
        editorItems[idx].name = e.target.value;
      });
      row.querySelector(".edit-cal").addEventListener("input", (e) => {
        editorItems[idx].calories = Math.max(0, Number(e.target.value) || 0);
        updateEditorTotals();
      });
      row.querySelector(".edit-pro").addEventListener("input", (e) => {
        editorItems[idx].protein = Math.max(0, Number(e.target.value) || 0);
        updateEditorTotals();
      });
      row.querySelector(".edit-carbs").addEventListener("input", (e) => {
        editorItems[idx].carbs = Math.max(0, Number(e.target.value) || 0);
        updateEditorTotals();
      });
      row.querySelector(".edit-fat").addEventListener("input", (e) => {
        editorItems[idx].fat = Math.max(0, Number(e.target.value) || 0);
        updateEditorTotals();
      });
      row.querySelector(".remove-item-btn").addEventListener("click", () => {
        editorItems.splice(idx, 1);
        renderEditorItems();
      });
    });

    updateEditorTotals();
  }

  function updateEditorTotals() {
    const totals = editorItems.reduce(
      (acc, it) => {
        acc.calories += Number(it.calories) || 0;
        acc.protein += Number(it.protein) || 0;
        acc.carbs += Number(it.carbs) || 0;
        acc.fat += Number(it.fat) || 0;
        return acc;
      },
      { calories: 0, protein: 0, carbs: 0, fat: 0 }
    );

    document.getElementById("editorTotalCalories").textContent = `${Math.round(totals.calories)} kcal`;
    document.getElementById("editorTotalProtein").textContent = `${round1(totals.protein)} g`;
    document.getElementById("editorTotalCarbs").textContent = `${round1(totals.carbs)} g`;
    document.getElementById("editorTotalFat").textContent = `${round1(totals.fat)} g`;
    return totals;
  }

  async function runPhotoAnalysis() {
    if (!stagedPhoto) {
      showToast("請先上傳餐點或飲料照片");
      return;
    }

    const category = document.getElementById("mealCategory").value;
    const note = document.getElementById("mealNote").value.trim();
    const analyzeBtn = document.getElementById("analyzeBtn");

    analyzeBtn.disabled = true;
    showEditorState("loading");

    try {
      const result = await ns.Gemini.analyzeMealPhoto({
        apiBase64: stagedPhoto.apiBase64,
        mimeType: stagedPhoto.mimeType,
        category,
        note,
        apiKey: state.settings.apiKey,
        model: getEffectiveModel(),
        demoMode: state.settings.demoMode
      });

      editorItems = result.items;
      editorSource = result.source;

      const tipBox = document.getElementById("aiTipBox");
      if (result.tip) {
        document.getElementById("aiTipText").textContent = result.tip;
        tipBox.classList.remove("hidden");
      } else {
        tipBox.classList.add("hidden");
      }

      const modeBadge = document.getElementById("resultModeBadge");
      modeBadge.classList.remove("hidden");
      if (result.source === "gemini") {
        modeBadge.textContent = "Gemini AI 辨識";
        modeBadge.className = "badge";
      } else {
        modeBadge.textContent = "演示模擬結果";
        modeBadge.className = "badge badge-warn";
      }

      document.getElementById("resultSubtitle").textContent = "可直接在下方微調份量、熱量或蛋白質後儲存";
      renderEditorItems();
      showEditorState("editor");
      showToast(result.source === "gemini" ? "AI 辨識完成！" : "已產生演示辨識結果");
    } catch (err) {
      showEditorState("empty");
      showToast(`辨識失敗：${err.message}`);
    } finally {
      analyzeBtn.disabled = false;
    }
  }

  function startManualEntry() {
    editingMealId = null;
    editorSource = "manual";
    editorItems = [{ name: "", portion: "1 份", calories: 0, protein: 0, carbs: 0, fat: 0 }];
    document.getElementById("aiTipBox").classList.add("hidden");
    const modeBadge = document.getElementById("resultModeBadge");
    modeBadge.textContent = "手動輸入";
    modeBadge.className = "badge badge-protein";
    modeBadge.classList.remove("hidden");
    document.getElementById("resultSubtitle").textContent = "手動填寫食物、熱量與蛋白質";
    document.getElementById("saveMealBtn").textContent = "儲存到飲食紀錄";
    renderEditorItems();
    showEditorState("editor");
  }

  function resetUploadForm() {
    editingMealId = null;
    stagedPhoto = null;
    editorItems = [];
    document.getElementById("photoInput").value = "";
    document.getElementById("cameraInput").value = "";
    document.getElementById("mealNote").value = "";
    document.getElementById("dropzonePlaceholder").classList.remove("hidden");
    document.getElementById("photoPreviewWrap").classList.add("hidden");
    document.getElementById("analyzeBtn").disabled = true;
    document.getElementById("resultModeBadge").classList.add("hidden");
    document.getElementById("resultSubtitle").textContent = "上傳照片並點擊辨識，或點左側「不傳照片，直接手動輸入」";
    document.getElementById("saveMealBtn").textContent = "儲存到飲食紀錄";
    showEditorState("empty");
  }

  function saveMealRecord() {
    const validItems = editorItems.filter((it) => it.name.trim() || it.calories > 0 || it.protein > 0);
    if (validItems.length === 0) {
      showToast("請至少保留一項有效的食物或飲品");
      return;
    }

    const totals = updateEditorTotals();
    const dateVal = selectedDate || formatDate(new Date());
    const category = document.getElementById("mealCategory").value;
    const itemNames = validItems.map((it) => it.name.trim()).filter(Boolean);
    const title = itemNames.length > 0 ? itemNames.slice(0, 3).join("、") : `${category}紀錄`;
    const mappedItems = validItems.map((it) => ({
      name: it.name.trim() || "未命名食物",
      portion: (it.portion || "1 份").trim(),
      calories: Math.max(0, Number(it.calories) || 0),
      protein: Math.max(0, Number(it.protein) || 0),
      carbs: Math.max(0, Number(it.carbs) || 0),
      fat: Math.max(0, Number(it.fat) || 0)
    }));
    const mappedTotals = {
      calories: Math.round(totals.calories),
      protein: round1(totals.protein),
      carbs: round1(totals.carbs),
      fat: round1(totals.fat)
    };

    if (editingMealId) {
      const existing = state.meals.find((m) => m.id === editingMealId);
      if (existing) {
        existing.date = dateVal;
        existing.category = category;
        existing.title = title;
        existing.photoThumb = stagedPhoto ? stagedPhoto.thumbDataUrl : existing.photoThumb;
        existing.items = mappedItems;
        existing.totals = mappedTotals;
        if (ns.Cloud && ns.Cloud.isSignedIn()) {
          ns.Cloud.saveMeal(existing).catch((err) => showToast(`雲端更新失敗：${err.message}`));
        }
      }
      persist();
      selectedDate = dateVal;
      resetUploadForm();
      renderDashboard();
      renderUploadMealsList();
      showToast(`已更新「${title}」（${mappedTotals.calories} kcal · 蛋白質 ${mappedTotals.protein}g）`);
      return;
    }

    const now = new Date();
    const timeLabel = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    const record = {
      id: `meal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      date: dateVal,
      timeLabel,
      createdAt: now.toISOString(),
      category,
      title,
      source: editorSource,
      photoThumb: stagedPhoto ? stagedPhoto.thumbDataUrl : null,
      items: mappedItems,
      totals: mappedTotals
    };

    state.meals.push(record);
    persist();
    if (ns.Cloud && ns.Cloud.isSignedIn()) {
      ns.Cloud.saveMeal(record).catch((err) => showToast(`雲端儲存失敗：${err.message}`));
    }
    selectedDate = dateVal;
    resetUploadForm();
    renderDashboard();
    renderUploadMealsList();
    showToast(`已紀錄「${title}」（${record.totals.calories} kcal · 蛋白質 ${record.totals.protein}g）`);
  }

  // TAB 3: TDEE & Plans
  function renderTdeeTab() {
    const p = state.profile;
    document.getElementById("genderInput").value = p.gender;
    document.getElementById("ageInput").value = p.age;
    document.getElementById("heightInput").value = p.height;
    document.getElementById("weightInput").value = p.weight;
    document.getElementById("activityInput").value = p.activityLevel;

    const calc = ns.TDEE.calculateAll(p);

    document.getElementById("bmrValue").textContent = calc.bmr;
    document.getElementById("tdeeValue").textContent = calc.tdee;
    document.getElementById(
      "activityMultiplierDesc"
    ).textContent = `${calc.activity.label}（${calc.activity.desc} · 係數 ×${calc.activity.multiplier}）`;

    document.getElementById("bmiValue").textContent = calc.bmi.value;
    document.getElementById("bmiCategory").textContent = calc.bmi.category;
    document.getElementById("healthyWeightRange").textContent = `健康體重參考：${calc.bmi.healthyRange}`;

    const planOrder = ["maintain", "bulk", "cut"];
    const grid = document.getElementById("plansGrid");
    grid.innerHTML = planOrder
      .map((key) => {
        const plan = calc.plans[key];
        const isActive = state.profile.selectedGoal === key;
        const tipsHtml = plan.tips.map((t) => `<li>${escapeHtml(t)}</li>`).join("");

        let sliderHtml = "";
        if (plan.adjustable) {
          const adj = plan.adjustable;
          sliderHtml = `
            <div class="plan-slider-box">
              <div class="plan-slider-top">
                <span>${escapeHtml(adj.label)}</span>
                <strong>${adj.sign}${adj.value} kcal</strong>
              </div>
              <input
                type="range"
                class="plan-range-input ${adj.sliderClass}"
                data-field="${adj.field}"
                min="${adj.min}"
                max="${adj.max}"
                step="${adj.step}"
                value="${adj.value}"
              />
              <div class="plan-slider-scale">
                <span>${adj.sign}${adj.min}</span>
                <span>建議區間</span>
                <span>${adj.sign}${adj.max} kcal</span>
              </div>
              <p class="plan-slider-hint ${adj.warn ? "warn" : ""}">${escapeHtml(adj.hint)}</p>
            </div>
          `;
        }

        return `
          <div class="plan-card ${isActive ? "active-plan" : ""}">
            <div class="plan-head">
              <span class="plan-title">${escapeHtml(plan.name)}</span>
              <span class="badge ${key === "bulk" ? "badge-protein" : key === "cut" ? "badge-warn" : ""}">
                ${escapeHtml(plan.tag)}
              </span>
            </div>
            <div class="plan-cal">${plan.calories} <span>kcal / 天</span></div>
            <div class="plan-delta">${escapeHtml(plan.deltaText)}</div>
            ${sliderHtml}
            <div class="plan-macros-grid">
              <div>
                <span>蛋白質 (${plan.proteinPerKg})</span>
                <strong style="color: var(--protein)">${plan.protein} g</strong>
              </div>
              <div>
                <span>碳水化合物</span>
                <strong style="color: var(--carbs)">${plan.carbs} g</strong>
              </div>
              <div>
                <span>健康脂肪</span>
                <strong style="color: var(--fat)">${plan.fat} g</strong>
              </div>
            </div>
            <ul class="plan-tips">${tipsHtml}</ul>
            <button type="button" class="btn ${isActive ? "btn-secondary" : "btn-primary"} select-plan-btn" data-plan="${key}">
              ${isActive ? "✓ 目前使用中" : "設為目前目標"}
            </button>
          </div>
        `;
      })
      .join("");

    grid.querySelectorAll(".plan-range-input").forEach((slider) => {
      slider.addEventListener("change", (e) => {
        const field = e.target.dataset.field;
        state.profile[field] = Number(e.target.value);
        persist();
        syncProfileMetaToCloud();
        renderTdeeTab();
      });
      slider.addEventListener("input", (e) => {
        const field = e.target.dataset.field;
        state.profile[field] = Number(e.target.value);
        // Live update the label while dragging without losing slider focus
        const box = e.target.closest(".plan-slider-box");
        const valStrong = box?.querySelector(".plan-slider-top strong");
        if (valStrong) {
          const sign = field === "bulkSurplus" ? "+" : "-";
          valStrong.textContent = `${sign}${e.target.value} kcal`;
        }
      });
    });

    grid.querySelectorAll(".select-plan-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.profile.selectedGoal = btn.dataset.plan;
        persist();
        syncProfileMetaToCloud();
        renderTdeeTab();
        showToast(`已切換為「${calc.plans[btn.dataset.plan].name}」`);
      });
    });
  }

  // TAB 4: Task Management (任務管理)
  function getDayTaskSummary(dateStr) {
    const fixed = state.fixedTasks || [];
    const doneIds = new Set((state.taskCompletions && state.taskCompletions[dateStr]) || []);
    const extras = (state.extraTasks && state.extraTasks[dateStr]) || [];

    const fixedDone = fixed.filter((t) => doneIds.has(t.id)).length;
    const extraDone = extras.filter((t) => t.done).length;
    const fixedTotal = fixed.length;
    const extraTotal = extras.length;
    const total = fixedTotal + extraTotal;
    const done = fixedDone + extraDone;
    return { total, done, fixedTotal, fixedDone, extraTotal, extraDone };
  }

  function renderCalendarTab() {
    syncDateInputs();
    renderTasksForSelectedDate();
  }

  function renderTasksForSelectedDate() {
    const todayStr = formatDate(new Date());
    const dateSuffix = selectedDate === todayStr ? "（今天）" : "";
    document.getElementById("taskSelectedDateTitle").textContent = `${selectedDate}${dateSuffix} 任務清單`;
    document.getElementById("extraTaskDateHint").textContent = `僅顯示於 ${selectedDate} 的額外待辦事項`;

    const summary = getDayTaskSummary(selectedDate);
    const pct = summary.total > 0 ? Math.round((summary.done / summary.total) * 100) : 0;
    document.getElementById("taskProgressSubtitle").textContent = `已完成 ${summary.done} / ${summary.total} 項`;
    document.getElementById("taskProgressPct").textContent = `${pct}%`;
    document.getElementById("taskProgressBar").style.width = `${pct}%`;

    const fixedPct = summary.fixedTotal > 0 ? Math.round((summary.fixedDone / summary.fixedTotal) * 100) : 0;
    const extraPct = summary.extraTotal > 0 ? Math.round((summary.extraDone / summary.extraTotal) * 100) : 0;
    document.getElementById("manageFixedStat").textContent = `${summary.fixedDone} / ${summary.fixedTotal}`;
    document.getElementById("manageFixedPct").textContent = `${fixedPct}%`;
    document.getElementById("manageFixedBar").style.width = `${fixedPct}%`;
    document.getElementById("manageExtraStat").textContent = `${summary.extraDone} / ${summary.extraTotal}`;
    document.getElementById("manageExtraPct").textContent = `${extraPct}%`;
    document.getElementById("manageExtraBar").style.width = `${extraPct}%`;

    // Render Fixed Tasks
    const fixed = state.fixedTasks || [];
    const doneArr = (state.taskCompletions && state.taskCompletions[selectedDate]) || [];
    const doneSet = new Set(doneArr);
    const fixedEl = document.getElementById("fixedTasksList");

    if (fixed.length === 0) {
      fixedEl.innerHTML = `<div class="task-empty">尚未設定每日固定任務，可在下方新增</div>`;
    } else {
      fixedEl.innerHTML = fixed
        .map((t) => {
          const checked = doneSet.has(t.id);
          return `
            <div class="task-item ${checked ? "done" : ""}">
              <label>
                <input type="checkbox" class="fixed-task-cb" data-id="${t.id}" ${checked ? "checked" : ""} />
                <span class="task-text">${escapeHtml(t.title)}</span>
              </label>
              <button type="button" class="icon-btn delete-fixed-task-btn" data-id="${t.id}" title="移除固定任務">✕</button>
            </div>
          `;
        })
        .join("");

      fixedEl.querySelectorAll(".fixed-task-cb").forEach((cb) => {
        cb.addEventListener("change", () => toggleFixedTask(selectedDate, cb.dataset.id, cb.checked));
      });

      fixedEl.querySelectorAll(".delete-fixed-task-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.id;
          state.fixedTasks = (state.fixedTasks || []).filter((t) => t.id !== id);
          persist();
          syncProfileMetaToCloud();
          renderCalendarTab();
          renderDashboardTasks();
          showToast("已移除該項每日固定任務");
        });
      });
    }

    // Render Extra Tasks
    const extras = (state.extraTasks && state.extraTasks[selectedDate]) || [];
    const extraEl = document.getElementById("extraTasksList");

    if (extras.length === 0) {
      extraEl.innerHTML = `<div class="task-empty">${selectedDate} 尚無額外任務，可在下方新增</div>`;
    } else {
      extraEl.innerHTML = extras
        .map(
          (t) => `
          <div class="task-item ${t.done ? "done" : ""}">
            <label>
              <input type="checkbox" class="extra-task-cb" data-id="${t.id}" ${t.done ? "checked" : ""} />
              <span class="task-text">${escapeHtml(t.title)}</span>
            </label>
            <button type="button" class="icon-btn delete-extra-task-btn" data-id="${t.id}" title="刪除額外任務">✕</button>
          </div>
        `
        )
        .join("");

      extraEl.querySelectorAll(".extra-task-cb").forEach((cb) => {
        cb.addEventListener("change", () => toggleExtraTask(selectedDate, cb.dataset.id, cb.checked));
      });

      extraEl.querySelectorAll(".delete-extra-task-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.id;
          state.extraTasks[selectedDate] = ((state.extraTasks && state.extraTasks[selectedDate]) || []).filter(
            (item) => item.id !== id
          );
          persist();
          syncDayTasksToCloud(selectedDate);
          renderCalendarTab();
          renderDashboardTasks();
          showToast("已刪除該項額外任務");
        });
      });
    }
  }

  // TAB 5: Settings
  function renderSettingsTab() {
    document.getElementById("apiKeyInput").value = state.settings.apiKey || "";
    document.getElementById("modelSelect").value = state.settings.model || "gemini-3.5-flash-lite";
    document.getElementById("customModelInput").value = state.settings.customModel || "";
    document.getElementById("demoModeCheckbox").checked = Boolean(state.settings.demoMode);
  }

  // Event Binding
  function initEvents() {
    // Nav tabs
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Helper to bind any top-right date switcher
    function bindDateSwitcher(prevId, pickerId, nextId, todayId) {
      document.getElementById(prevId).addEventListener("click", () => setSelectedDate(shiftDate(selectedDate, -1)));
      document.getElementById(nextId).addEventListener("click", () => setSelectedDate(shiftDate(selectedDate, 1)));
      document.getElementById(todayId).addEventListener("click", () => setSelectedDate(formatDate(new Date())));
      const picker = document.getElementById(pickerId);
      picker.addEventListener("change", (e) => {
        if (e.target.value) setSelectedDate(e.target.value);
      });
      picker.addEventListener("click", () => {
        if (typeof picker.showPicker === "function") {
          try {
            picker.showPicker();
          } catch (_) {}
        }
      });
    }

    // Dashboard, Upload, and Task Management date switchers (all synced)
    bindDateSwitcher("prevDateBtn", "datePicker", "nextDateBtn", "todayBtn");
    bindDateSwitcher("uploadPrevDateBtn", "uploadDatePicker", "uploadNextDateBtn", "uploadTodayBtn");
    bindDateSwitcher("taskPrevDateBtn", "taskDatePicker", "taskNextDateBtn", "taskTodayBtn");

    document.getElementById("addMealInlineBtn").addEventListener("click", () => {
      syncDateInputs();
      switchTab("upload");
    });
    document.getElementById("goToTdeeBtn").addEventListener("click", () => switchTab("tdee"));
    document.getElementById("goToTasksBtn").addEventListener("click", () => switchTab("calendar"));

    // Upload controls
    const mealCategoryInput = document.getElementById("mealCategory");
    document.querySelectorAll("#mealCategoryGroup .category-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        mealCategoryInput.value = btn.dataset.category;
        document.querySelectorAll("#mealCategoryGroup .category-pill").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
      });
    });

    const photoInput = document.getElementById("photoInput");
    const cameraInput = document.getElementById("cameraInput");
    const dropzone = document.getElementById("dropzone");

    document.getElementById("cameraCaptureBtn").addEventListener("click", () => cameraInput.click());
    document.getElementById("choosePhotoBtn").addEventListener("click", () => photoInput.click());
    document.getElementById("changePhotoBtn").addEventListener("click", () => photoInput.click());
    document.getElementById("toggleFavoritesBtn").addEventListener("click", () => {
      const strip = document.getElementById("favoritesStrip");
      strip.classList.toggle("hidden");
    });
    document.getElementById("closeFavoritesBtn").addEventListener("click", () => {
      document.getElementById("favoritesStrip").classList.add("hidden");
    });
    photoInput.addEventListener("change", (e) => {
      if (e.target.files?.[0]) handlePhotoFile(e.target.files[0]);
    });
    cameraInput.addEventListener("change", (e) => {
      if (e.target.files?.[0]) handlePhotoFile(e.target.files[0]);
    });

    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      if (e.dataTransfer.files?.[0]) handlePhotoFile(e.dataTransfer.files[0]);
    });

    document.getElementById("analyzeBtn").addEventListener("click", runPhotoAnalysis);
    document.getElementById("manualEntryBtn").addEventListener("click", startManualEntry);
    document.getElementById("addItemRowBtn").addEventListener("click", () => {
      editorItems.push({ name: "", portion: "1 份", calories: 0, protein: 0, carbs: 0, fat: 0 });
      renderEditorItems();
    });
    document.getElementById("saveMealBtn").addEventListener("click", saveMealRecord);
    document.getElementById("saveFavoriteBtn").addEventListener("click", saveCurrentEditorAsFavorite);
    document.getElementById("resetUploadBtn").addEventListener("click", resetUploadForm);

    // Profile / TDEE form
    document.getElementById("profileForm").addEventListener("submit", (e) => {
      e.preventDefault();
      state.profile.gender = document.getElementById("genderInput").value;
      state.profile.age = Number(document.getElementById("ageInput").value) || 26;
      state.profile.height = Number(document.getElementById("heightInput").value) || 175;
      state.profile.weight = Number(document.getElementById("weightInput").value) || 70;
      state.profile.activityLevel = document.getElementById("activityInput").value;
      persist();
      syncProfileMetaToCloud();
      renderTdeeTab();
      showToast("身體數據已儲存，TDEE 與飲食方案已更新");
    });

    // Task Management events
    document.getElementById("addFixedTaskForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("fixedTaskInput");
      const title = input.value.trim();
      if (!title) return;
      state.fixedTasks = state.fixedTasks || [];
      state.fixedTasks.push({
        id: `ft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title
      });
      input.value = "";
      persist();
      syncProfileMetaToCloud();
      renderCalendarTab();
      renderDashboardTasks();
      showToast("已新增每日固定任務");
    });

    document.getElementById("addExtraTaskForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("extraTaskInput");
      const title = input.value.trim();
      if (!title) return;
      state.extraTasks = state.extraTasks || {};
      state.extraTasks[selectedDate] = state.extraTasks[selectedDate] || [];
      state.extraTasks[selectedDate].push({
        id: `et_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title,
        done: false
      });
      input.value = "";
      persist();
      syncDayTasksToCloud(selectedDate);
      renderCalendarTab();
      renderDashboardTasks();
      showToast(`已新增 ${selectedDate} 額外任務`);
    });

    // Cloud / Google Sign-In events
    const triggerGoogleSignIn = async () => {
      try {
        await ns.Cloud.signInWithGoogle();
        showToast("Google 帳號登入成功，已開始雲端同步！");
      } catch (err) {
        showToast(err.message || "Google 登入失敗");
        if (!ns.Cloud.isConfigured()) {
          switchTab("settings");
          document.getElementById("firebaseConfigDetails").open = true;
        }
      }
    };
    document.getElementById("sidebarSignInBtn").addEventListener("click", triggerGoogleSignIn);
    document.getElementById("googleSignInBtn").addEventListener("click", triggerGoogleSignIn);

    document.getElementById("googleSignOutBtn").addEventListener("click", async () => {
      await ns.Cloud.signOut();
      showToast("已登出 Google 帳號，切換回本機模式");
    });

    document.getElementById("saveFirebaseConfigBtn").addEventListener("click", () => {
      const raw = document.getElementById("firebaseConfigInput").value;
      try {
        const parsed = ns.Cloud.parseConfigInput(raw);
        if (!parsed) {
          showToast("請貼上有效的 Firebase 設定檔");
          return;
        }
        ns.Cloud.saveConfig(parsed);
        initCloudSync();
        showToast("Firebase 設定已儲存，現在可以點擊 Google 登入了！");
      } catch (err) {
        showToast(`設定格式錯誤：${err.message}`);
      }
    });

    // Settings
    document.getElementById("toggleKeyVisBtn").addEventListener("click", (e) => {
      const input = document.getElementById("apiKeyInput");
      const isPwd = input.type === "password";
      input.type = isPwd ? "text" : "password";
      e.target.textContent = isPwd ? "隱藏" : "顯示";
    });

    document.getElementById("saveSettingsBtn").addEventListener("click", () => {
      state.settings.apiKey = document.getElementById("apiKeyInput").value.trim();
      state.settings.model = document.getElementById("modelSelect").value;
      state.settings.customModel = document.getElementById("customModelInput").value.trim();
      state.settings.demoMode = document.getElementById("demoModeCheckbox").checked;
      ns.Storage.saveSettingsOnly(state.settings);
      persist();
      syncProfileMetaToCloud();
      updateModeIndicators();
      showToast("設定已儲存");
    });

    document.getElementById("exportDataBtn").addEventListener("click", () => {
      ns.Storage.exportJson(state);
      showToast("已匯出 JSON 備份檔案");
    });

    document.getElementById("importDataInput").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const imported = JSON.parse(ev.target.result);
          if (imported.profile) {
            state.profile = { ...state.profile, ...imported.profile };
          }
          if (Array.isArray(imported.meals)) {
            state.meals = imported.meals;
          }
          if (Array.isArray(imported.favoriteMeals)) {
            state.favoriteMeals = imported.favoriteMeals;
          }
          if (Array.isArray(imported.fixedTasks)) {
            state.fixedTasks = imported.fixedTasks;
          }
          if (imported.taskCompletions && typeof imported.taskCompletions === "object") {
            state.taskCompletions = imported.taskCompletions;
          }
          if (imported.extraTasks && typeof imported.extraTasks === "object") {
            state.extraTasks = imported.extraTasks;
          }
          if (ns.Cloud && ns.Cloud.isSignedIn()) {
            ns.Cloud.uploadLocalStateToCloud(state).catch((err) =>
              showToast(`匯入後雲端同步失敗：${err.message}`)
            );
          } else {
            persist();
          }
          renderDashboard();
          renderTdeeTab();
          renderCalendarTab();
          showToast("備份資料匯入成功！");
        } catch (_) {
          showToast("匯入失敗：JSON 檔案格式無效");
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    document.getElementById("clearDataBtn").addEventListener("click", async () => {
      if (!confirm("確定要清空所有飲食紀錄和身體數據嗎？此操作無法復原（建議先匯出備份）。")) {
        return;
      }
      const keepSettings = { ...state.settings };
      state = ns.Storage.cloneDefaults();
      state.settings = keepSettings;
      if (ns.Cloud && ns.Cloud.isSignedIn()) {
        await ns.Cloud.clearCloudData(keepSettings);
        showToast("已清空雲端紀錄");
      } else {
        persist();
        showToast("已清空本機紀錄");
      }
      renderDashboard();
      renderUploadMealsList();
      renderTdeeTab();
      renderCalendarTab();
    });
  }

  // Boot
  document.addEventListener("DOMContentLoaded", () => {
    syncDateInputs();
    initEvents();
    updateModeIndicators();
    renderDashboard();
    renderFavoritesList();
    initCloudSync();
  });
})(window.NutriLens);
