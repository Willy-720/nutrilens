window.NutriLens = window.NutriLens || {};

(function (ns) {
  const CONFIG_STORAGE_KEY = "nutrilens_firebase_config_v1";

  let app = null;
  let auth = null;
  let db = null;
  let currentUser = null;
  let unsubscribers = [];
  let listeners = {
    onAuthChange: null,
    onDataChange: null,
    onSyncStatus: null
  };

  let cloudCache = {
    profileLoaded: false,
    mealsLoaded: false,
    daysLoaded: false,
    profileExists: false,
    profile: null,
    settings: null,
    fixedTasks: null,
    meals: [],
    taskCompletions: {},
    extraTasks: {}
  };
  let autoMigratedUid = null;

  function isValidConfig(cfg) {
    return Boolean(cfg && cfg.apiKey && cfg.authDomain && cfg.projectId);
  }

  function getStoredConfig() {
    if (isValidConfig(window.NUTRILENS_FIREBASE_CONFIG)) {
      return window.NUTRILENS_FIREBASE_CONFIG;
    }
    try {
      const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return isValidConfig(parsed) ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function saveConfig(cfg) {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  }

  function parseConfigInput(rawText) {
    const text = (rawText || "").trim();
    if (!text) return null;
    // Allow pasting either pure JSON or JS object snippet from Firebase Console
    let candidate = text;
    const braceStart = candidate.indexOf("{");
    const braceEnd = candidate.lastIndexOf("}");
    if (braceStart !== -1 && braceEnd > braceStart) {
      candidate = candidate.slice(braceStart, braceEnd + 1);
    }
    // Quote unquoted JS keys and convert single quotes to double quotes
    const jsonLike = candidate
      .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
      .replace(/'/g, '"')
      .replace(/,\s*}/g, "}");
    const parsed = JSON.parse(jsonLike);
    if (!isValidConfig(parsed)) {
      throw new Error("設定檔缺少 apiKey、authDomain 或 projectId");
    }
    return {
      apiKey: String(parsed.apiKey).trim(),
      authDomain: String(parsed.authDomain).trim(),
      projectId: String(parsed.projectId).trim(),
      storageBucket: String(parsed.storageBucket || "").trim(),
      messagingSenderId: String(parsed.messagingSenderId || "").trim(),
      appId: String(parsed.appId || "").trim()
    };
  }

  function clearSubscriptions() {
    unsubscribers.forEach((fn) => {
      try {
        fn();
      } catch (_) {}
    });
    unsubscribers = [];
  }

  function emitSyncStatus(status, text) {
    if (listeners.onSyncStatus) listeners.onSyncStatus(status, text);
  }

  function emitDataChange() {
    if (listeners.onDataChange) listeners.onDataChange({ ...cloudCache });
  }

  async function maybeAutoMigrateLocal(uid) {
    if (autoMigratedUid === uid) return;
    if (!cloudCache.profileLoaded || !cloudCache.mealsLoaded || !cloudCache.daysLoaded) return;
    autoMigratedUid = uid;

    const cloudIsEmpty =
      !cloudCache.profileExists &&
      cloudCache.meals.length === 0 &&
      Object.keys(cloudCache.extraTasks).length === 0 &&
      Object.keys(cloudCache.taskCompletions).length === 0;

    if (!cloudIsEmpty) return;

    const localData = ns.Storage.loadState();
    const localHasData =
      (localData.meals && localData.meals.length > 0) ||
      Object.keys(localData.taskCompletions || {}).length > 0 ||
      Object.keys(localData.extraTasks || {}).length > 0 ||
      Boolean(localData.settings && localData.settings.apiKey);

    if (localHasData) {
      try {
        await uploadLocalStateToCloud(localData);
      } catch (err) {
        console.error("Auto-migrate local data failed:", err);
      }
    }
  }

  function startRealtimeSync(uid) {
    clearSubscriptions();
    if (!db) return;

    emitSyncStatus("syncing", "正在同步雲端資料...");
    const userRef = db.collection("users").doc(uid);

    // 1. Listen to meta/profile (profile, fixedTasks, settings)
    const unsubProfile = userRef
      .collection("meta")
      .doc("profile")
      .onSnapshot(
        (doc) => {
          cloudCache.profileLoaded = true;
          cloudCache.profileExists = doc.exists;
          if (doc.exists) {
            const data = doc.data() || {};
            cloudCache.profile = data.profile || null;
            cloudCache.fixedTasks = Array.isArray(data.fixedTasks) ? data.fixedTasks : null;
            cloudCache.settings = data.settings || null;
          }
          emitSyncStatus("synced", "雲端已同步");
          emitDataChange();
          maybeAutoMigrateLocal(uid);
        },
        (err) => {
          console.error("Firestore profile sync error:", err);
          emitSyncStatus("error", "同步失敗：請確認 Firestore 規則已發布");
        }
      );

    // 2. Listen to meals subcollection (each meal is its own doc)
    const unsubMeals = userRef.collection("meals").onSnapshot(
      (snap) => {
        cloudCache.mealsLoaded = true;
        const list = [];
        snap.forEach((doc) => list.push({ id: doc.id, ...doc.data() }));
        cloudCache.meals = list;
        emitSyncStatus("synced", "雲端已同步");
        emitDataChange();
        maybeAutoMigrateLocal(uid);
      },
      (err) => {
        console.error("Firestore meals sync error:", err);
        emitSyncStatus("error", "餐飲同步失敗：請確認 Firestore 規則");
      }
    );

    // 3. Listen to days subcollection (taskCompletions + extraTasks per YYYY-MM-DD)
    const unsubDays = userRef.collection("days").onSnapshot(
      (snap) => {
        cloudCache.daysLoaded = true;
        const completions = {};
        const extras = {};
        snap.forEach((doc) => {
          const data = doc.data() || {};
          if (Array.isArray(data.completedFixedIds)) {
            completions[doc.id] = data.completedFixedIds;
          }
          if (Array.isArray(data.extraTasks)) {
            extras[doc.id] = data.extraTasks;
          }
        });
        cloudCache.taskCompletions = completions;
        cloudCache.extraTasks = extras;
        emitSyncStatus("synced", "雲端已同步");
        emitDataChange();
        maybeAutoMigrateLocal(uid);
      },
      (err) => {
        console.error("Firestore days sync error:", err);
        emitSyncStatus("error", "任務同步失敗：請確認 Firestore 規則");
      }
    );

    unsubscribers = [unsubProfile, unsubMeals, unsubDays];
  }

  function init(callbacks) {
    listeners = { ...listeners, ...(callbacks || {}) };
    const cfg = getStoredConfig();
    if (!cfg) {
      return { configured: false };
    }
    if (typeof window.firebase === "undefined") {
      return { configured: false, error: "Firebase SDK 載入失敗（請確認網路連線）" };
    }

    try {
      app = window.firebase.apps.length ? window.firebase.app() : window.firebase.initializeApp(cfg);
      auth = window.firebase.auth();
      db = window.firebase.firestore();

      auth.onAuthStateChanged((user) => {
        currentUser = user || null;
        if (currentUser) {
          startRealtimeSync(currentUser.uid);
        } else {
          clearSubscriptions();
          autoMigratedUid = null;
          cloudCache = {
            profileLoaded: false,
            mealsLoaded: false,
            daysLoaded: false,
            profileExists: false,
            profile: null,
            settings: null,
            fixedTasks: null,
            meals: [],
            taskCompletions: {},
            extraTasks: {}
          };
          emitSyncStatus("offline", "本機模式");
        }
        if (listeners.onAuthChange) listeners.onAuthChange(currentUser);
      });

      return { configured: true };
    } catch (err) {
      console.error("Firebase init failed:", err);
      return { configured: false, error: err.message };
    }
  }

  async function signInWithGoogle() {
    if (window.location.protocol === "file:") {
      throw new Error("Google 登入需透過 https:// 網址開啟（請先將資料夾部署至 Netlify 或 Firebase Hosting）");
    }
    if (!auth) {
      throw new Error("尚未設定 Firebase 專案，請先在「設定」貼上 Firebase 設定檔");
    }
    const provider = new window.firebase.auth.GoogleAuthProvider();
    try {
      await auth.signInWithPopup(provider);
    } catch (err) {
      if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") {
        await auth.signInWithRedirect(provider);
      } else {
        throw err;
      }
    }
  }

  async function signOut() {
    if (auth) {
      await auth.signOut();
    }
  }

  function isSignedIn() {
    return Boolean(currentUser && db);
  }

  function getUser() {
    return currentUser;
  }

  function isConfigured() {
    return Boolean(getStoredConfig());
  }

  // Granular Cloud Writers
  async function saveProfileMeta({ profile, fixedTasks, settings }) {
    if (!isSignedIn()) return;
    emitSyncStatus("syncing", "同步中...");
    await db
      .collection("users")
      .doc(currentUser.uid)
      .collection("meta")
      .doc("profile")
      .set(
        {
          profile,
          fixedTasks,
          settings,
          updatedAt: window.firebase.firestore.FieldValue.serverTimestamp()
        },
        { merge: true }
      );
    emitSyncStatus("synced", "雲端已同步");
  }

  async function saveMeal(meal) {
    if (!isSignedIn() || !meal?.id) return;
    emitSyncStatus("syncing", "同步中...");
    await db
      .collection("users")
      .doc(currentUser.uid)
      .collection("meals")
      .doc(meal.id)
      .set(meal);
    emitSyncStatus("synced", "雲端已同步");
  }

  async function deleteMeal(mealId) {
    if (!isSignedIn() || !mealId) return;
    emitSyncStatus("syncing", "同步中...");
    await db
      .collection("users")
      .doc(currentUser.uid)
      .collection("meals")
      .doc(mealId)
      .delete();
    emitSyncStatus("synced", "雲端已同步");
  }

  async function saveDayTasks(dateStr, completedFixedIds, extraTasks) {
    if (!isSignedIn() || !dateStr) return;
    emitSyncStatus("syncing", "同步中...");
    await db
      .collection("users")
      .doc(currentUser.uid)
      .collection("days")
      .doc(dateStr)
      .set(
        {
          completedFixedIds: Array.isArray(completedFixedIds) ? completedFixedIds : [],
          extraTasks: Array.isArray(extraTasks) ? extraTasks : [],
          updatedAt: window.firebase.firestore.FieldValue.serverTimestamp()
        },
        { merge: true }
      );
    emitSyncStatus("synced", "雲端已同步");
  }

  async function uploadLocalStateToCloud(localState) {
    if (!isSignedIn()) throw new Error("請先登入 Google 帳號");
    emitSyncStatus("syncing", "正在上傳本機資料...");
    const userRef = db.collection("users").doc(currentUser.uid);

    await userRef
      .collection("meta")
      .doc("profile")
      .set(
        {
          profile: localState.profile,
          fixedTasks: localState.fixedTasks || [],
          settings: localState.settings || {},
          updatedAt: window.firebase.firestore.FieldValue.serverTimestamp()
        },
        { merge: true }
      );

    const meals = Array.isArray(localState.meals) ? localState.meals : [];
    for (const meal of meals) {
      if (meal?.id) {
        await userRef.collection("meals").doc(meal.id).set(meal);
      }
    }

    const allDates = new Set([
      ...Object.keys(localState.taskCompletions || {}),
      ...Object.keys(localState.extraTasks || {})
    ]);
    for (const dateStr of allDates) {
      await userRef
        .collection("days")
        .doc(dateStr)
        .set(
          {
            completedFixedIds: (localState.taskCompletions && localState.taskCompletions[dateStr]) || [],
            extraTasks: (localState.extraTasks && localState.extraTasks[dateStr]) || [],
            updatedAt: window.firebase.firestore.FieldValue.serverTimestamp()
          },
          { merge: true }
        );
    }

    emitSyncStatus("synced", "雲端已同步");
  }

  async function clearCloudData(keepSettings) {
    if (!isSignedIn()) return;
    emitSyncStatus("syncing", "正在清空雲端資料...");
    const userRef = db.collection("users").doc(currentUser.uid);

    const mealsSnap = await userRef.collection("meals").get();
    for (const doc of mealsSnap.docs) {
      await doc.ref.delete();
    }
    const daysSnap = await userRef.collection("days").get();
    for (const doc of daysSnap.docs) {
      await doc.ref.delete();
    }
    const defaults = ns.Storage.cloneDefaults();
    await userRef
      .collection("meta")
      .doc("profile")
      .set({
        profile: defaults.profile,
        fixedTasks: defaults.fixedTasks,
        settings: keepSettings || defaults.settings,
        updatedAt: window.firebase.firestore.FieldValue.serverTimestamp()
      });
    emitSyncStatus("synced", "雲端已同步");
  }

  ns.Cloud = {
    init,
    getStoredConfig,
    saveConfig,
    parseConfigInput,
    isConfigured,
    isSignedIn,
    getUser,
    signInWithGoogle,
    signOut,
    saveProfileMeta,
    saveMeal,
    deleteMeal,
    saveDayTasks,
    uploadLocalStateToCloud,
    clearCloudData
  };
})(window.NutriLens);
