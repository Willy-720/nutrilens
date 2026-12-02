window.NutriLens = window.NutriLens || {};

(function (ns) {
  const ACTIVITY_LEVELS = {
    sedentary: {
      label: "久坐少動",
      desc: "每週 0–1 次輕度活動",
      multiplier: 1.2
    },
    light: {
      label: "輕度運動",
      desc: "每週 1–3 次輕 / 中度運動",
      multiplier: 1.375
    },
    moderate: {
      label: "中度運動",
      desc: "每週 3–5 次中等強度運動",
      multiplier: 1.55
    },
    active: {
      label: "高度運動",
      desc: "每週 6–7 次高強度訓練",
      multiplier: 1.725
    },
    very_active: {
      label: "極高強度",
      desc: "每天高強度訓練或重體力勞動",
      multiplier: 1.9
    }
  };

  function calculateBMR(profile) {
    const weight = Number(profile.weight) || 70;
    const height = Number(profile.height) || 175;
    const age = Number(profile.age) || 26;
    const base = 10 * weight + 6.25 * height - 5 * age;
    return Math.round(profile.gender === "female" ? base - 161 : base + 5);
  }

  function calculateBMI(heightCm, weightKg) {
    const h = (Number(heightCm) || 175) / 100;
    const w = Number(weightKg) || 70;
    const bmi = w / (h * h);
    let category = "正常範圍";
    if (bmi < 18.5) category = "過輕";
    else if (bmi < 24) category = "正常範圍";
    else if (bmi < 27) category = "過重";
    else category = "肥胖";

    const minHealthy = Math.round(18.5 * h * h * 10) / 10;
    const maxHealthy = Math.round(23.9 * h * h * 10) / 10;

    return {
      value: bmi.toFixed(1),
      category,
      healthyRange: `${minHealthy} – ${maxHealthy} kg`
    };
  }

  function buildPlanMacros(calories, proteinG, fatRatio) {
    const protein = Math.round(proteinG);
    const fat = Math.round((calories * fatRatio) / 9);
    const remainingForCarbs = calories - protein * 4 - fat * 9;
    const carbs = Math.max(40, Math.round(remainingForCarbs / 4));
    return { calories: Math.round(calories), protein, carbs, fat };
  }

  function clamp(val, min, max, fallback) {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  }

  function calculateAll(profile) {
    const weight = Number(profile.weight) || 70;
    const height = Number(profile.height) || 175;
    const activity = ACTIVITY_LEVELS[profile.activityLevel] || ACTIVITY_LEVELS.moderate;

    const bmr = calculateBMR(profile);
    const tdee = Math.round(bmr * activity.multiplier);
    const bmi = calculateBMI(height, weight);

    const bulkSurplus = clamp(profile.bulkSurplus, 100, 500, 300);
    const cutDeficit = clamp(profile.cutDeficit, 100, 500, 400);

    // 1. 正常維持飲食
    const maintainMacros = buildPlanMacros(tdee, weight * 1.5, 0.25);

    // 2. 增肌飲食 (可調區間 +100 ~ +500 kcal，建議 +200 ~ +350)
    const bulkCalories = tdee + bulkSurplus;
    const bulkMacros = buildPlanMacros(bulkCalories, weight * 2.0, 0.25);
    const bulkWeeklyKg = ((bulkSurplus * 7) / 7700).toFixed(2);
    let bulkHint = "建議區間（+200 ~ +350 kcal）：乾淨增肌，最能減少多餘脂肪囤積。";
    let bulkWarn = false;
    if (bulkSurplus < 200) {
      bulkHint = "極溫和盈餘：適合體脂偏高或想同步體態重組（Recomp）者。";
    } else if (bulkSurplus > 400) {
      bulkHint = "盈餘偏高：增重速度快，但較容易伴隨脂肪增加，建議搭配高強度重量訓練。";
      bulkWarn = true;
    }

    // 3. 減脂飲食 (可調區間 -100 ~ -500 kcal，建議 -300 ~ -500)
    const cutCalories = Math.max(1000, tdee - cutDeficit);
    const cutMacros = buildPlanMacros(cutCalories, weight * 2.0, 0.25);
    const cutWeeklyKg = ((cutDeficit * 7) / 7700).toFixed(2);
    const belowBmr = cutCalories < bmr;
    let cutHint = "建議區間（-300 ~ -500 kcal）：穩健減脂、較不易掉肌肉與感到過度飢餓。";
    let cutWarn = false;
    if (belowBmr) {
      cutHint = `提醒：目前熱量低於基礎代謝 BMR（${bmr} kcal），長期可能影響代謝與肌肉量，建議縮小缺口。`;
      cutWarn = true;
    } else if (cutDeficit < 250) {
      cutHint = "溫和缺口：體感輕鬆、容易長期堅持，適合微調體脂或剛開始減脂者。";
    }

    const plans = {
      maintain: {
        id: "maintain",
        name: "正常維持飲食",
        tag: "均衡穩態",
        deltaText: "熱量與 TDEE 持平（±0 kcal）",
        ...maintainMacros,
        proteinPerKg: "1.5 g/kg",
        tips: [
          "三餐均衡搭配優質蛋白、全穀物主食與當季蔬菜",
          "優先選擇原型食物，減少精緻糖與高油零食",
          "每日飲水約 2000–2500 ml，維持穩定代謝"
        ]
      },
      bulk: {
        id: "bulk",
        name: "增肌飲食方案",
        tag: `熱量盈餘 +${bulkSurplus}`,
        deltaText: `TDEE + ${bulkSurplus} kcal（預估每週增重約 ${bulkWeeklyKg} kg）`,
        adjustable: {
          field: "bulkSurplus",
          label: "自訂增肌熱量盈餘",
          sign: "+",
          value: bulkSurplus,
          min: 100,
          max: 500,
          step: 50,
          hint: bulkHint,
          warn: bulkWarn,
          sliderClass: "bulk-slider"
        },
        ...bulkMacros,
        proteinPerKg: "2.0 g/kg",
        tips: [
          "訓練前 1–2 小時補充複合碳水，訓練後補充快吸收蛋白",
          "將每日蛋白質平均分配到 3–4 餐中，提升合成效率",
          "配合漸進超負荷重量訓練與 7–8 小時優質睡眠"
        ]
      },
      cut: {
        id: "cut",
        name: "減脂飲食方案",
        tag: `熱量缺口 -${cutDeficit}`,
        deltaText: `TDEE - ${cutDeficit} kcal（預估每週減重約 ${cutWeeklyKg} kg）`,
        adjustable: {
          field: "cutDeficit",
          label: "自訂減脂熱量缺口",
          sign: "-",
          value: cutDeficit,
          min: 100,
          max: 500,
          step: 50,
          hint: cutHint,
          warn: cutWarn,
          sliderClass: "cut-slider"
        },
        ...cutMacros,
        proteinPerKg: "2.0 g/kg",
        tips: [
          "維持高蛋白攝取（2.0 g/kg），最大化保留肌肉與飽足感",
          "進餐順序建議：先吃蔬菜 → 再吃蛋白質 → 最後吃主食",
          "以無糖茶、黑咖啡或氣泡水取代含糖飲料，避免隱形熱量"
        ]
      }
    };

    return {
      bmr,
      tdee,
      activity,
      bmi,
      plans
    };
  }

  ns.TDEE = {
    ACTIVITY_LEVELS,
    calculateAll
  };
})(window.NutriLens);
