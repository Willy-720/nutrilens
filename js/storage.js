window.NutriLens = window.NutriLens || {};

(function (ns) {
  const STORAGE_KEY = "nutrilens_state_v1";

  const DEFAULT_STATE = {
    profile: {
      gender: "male",
      age: 26,
      height: 175,
      weight: 70,
      activityLevel: "moderate",
      selectedGoal: "maintain",
      bulkSurplus: 300,
      cutDeficit: 400
    },
    settings: {
      apiKey: "",
      model: "gemini-3.5-flash-lite",
      customModel: "",
      demoMode: false
    },
    meals: [],
    fixedTasks: [
      { id: "ft_water", title: "喝水 2000 ml" },
      { id: "ft_protein", title: "達成今日蛋白質目標" },
      { id: "ft_exercise", title: "運動或伸展 30 分鐘" }
    ],
    taskCompletions: {},
    extraTasks: {}
  };

  function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneDefaults();
      const parsed = JSON.parse(raw);
      const settings = { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) };
      if (settings.model === "gemini-2.5-flash" || settings.model === "gemini-2.0-flash") {
        settings.model = "gemini-3.5-flash-lite";
      }
      return {
        profile: { ...DEFAULT_STATE.profile, ...(parsed.profile || {}) },
        settings,
        meals: Array.isArray(parsed.meals) ? parsed.meals : [],
        fixedTasks: Array.isArray(parsed.fixedTasks)
          ? parsed.fixedTasks
          : JSON.parse(JSON.stringify(DEFAULT_STATE.fixedTasks)),
        taskCompletions:
          parsed.taskCompletions && typeof parsed.taskCompletions === "object"
            ? parsed.taskCompletions
            : {},
        extraTasks:
          parsed.extraTasks && typeof parsed.extraTasks === "object"
            ? parsed.extraTasks
            : {}
      };
    } catch (err) {
      console.warn("Failed to load state from LocalStorage:", err);
      return cloneDefaults();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      console.error("Failed to save state:", err);
      return false;
    }
  }

  function exportJson(state) {
    const safeCopy = {
      exportedAt: new Date().toISOString(),
      profile: state.profile,
      meals: state.meals,
      fixedTasks: state.fixedTasks,
      taskCompletions: state.taskCompletions,
      extraTasks: state.extraTasks
    };
    const blob = new Blob([JSON.stringify(safeCopy, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `nutrilens-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  ns.Storage = {
    loadState,
    saveState,
    exportJson,
    cloneDefaults
  };
})(window.NutriLens);
