window.NutriLens = window.NutriLens || {};

(function (ns) {
  function resizeImage(file, maxDim, quality) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("讀取圖片失敗"));
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => reject(new Error("圖片格式不受支援"));
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/jpeg", quality);
          resolve({
            dataUrl,
            base64: dataUrl.split(",")[1],
            mimeType: "image/jpeg"
          });
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function preparePhoto(file) {
    const [forApi, forThumb] = await Promise.all([
      resizeImage(file, 1024, 0.82),
      resizeImage(file, 320, 0.65)
    ]);
    return {
      apiBase64: forApi.base64,
      mimeType: forApi.mimeType,
      thumbDataUrl: forThumb.dataUrl,
      fileName: file.name || "meal.jpg"
    };
  }

  const DEMO_PRESETS = {
    飲料: [
      {
        mealName: "半糖珍珠奶茶（中杯）",
        tip: "手搖飲品碳水與添加糖較高、蛋白質偏低，減脂期建議改選無糖純茶或鮮奶拿鐵。",
        items: [
          { name: "奶茶基底（半糖）", portion: "約 450ml", calories: 230, protein: 4, carbs: 36, fat: 8 },
          { name: "黑糖珍珠", portion: "約 60g", calories: 145, protein: 0.5, carbs: 35, fat: 0.5 }
        ]
      },
      {
        mealName: "冰拿鐵咖啡（無糖）",
        tip: "無糖拿鐵可提供一定乳蛋白，熱量適中，適合作為上午或訓練前飲品。",
        items: [
          { name: "濃縮咖啡 + 全脂鮮奶", portion: "約 350ml", calories: 145, protein: 8, carbs: 11, fat: 7.5 }
        ]
      }
    ],
    早餐: [
      {
        mealName: "全麥雞蛋三明治配無糖豆漿",
        tip: "早餐包含優質蛋白與複合碳水，飽足感佳，營養均衡。",
        items: [
          { name: "全麥吐司", portion: "2 片 (約 75g)", calories: 185, protein: 7, carbs: 33, fat: 2.5 },
          { name: "煎雞蛋", portion: "2 顆 (約 100g)", calories: 155, protein: 13, carbs: 1, fat: 11 },
          { name: "無糖豆漿", portion: "1 杯 (約 300ml)", calories: 95, protein: 9, carbs: 4, fat: 4.5 }
        ]
      }
    ],
    午餐: [
      {
        mealName: "香煎雞胸肉糙米飯配花椰菜",
        tip: "高蛋白低脂肪的經典健身餐搭配，碳水釋放平緩，適合減脂與增肌期。",
        items: [
          { name: "香煎雞胸肉", portion: "約 160g", calories: 255, protein: 48, carbs: 0, fat: 5.5 },
          { name: "糙米飯", portion: "約 150g（熟）", calories: 175, protein: 4, carbs: 37, fat: 1.5 },
          { name: "水煮花椰菜與小番茄", portion: "約 150g", calories: 50, protein: 4, carbs: 9, fat: 0.5 }
        ]
      },
      {
        mealName: "紅燒牛肉麵加滷蛋",
        tip: "碳水充足、蛋白質中等，建議少喝高油高鈉湯頭，並額外搭配一份燙青菜。",
        items: [
          { name: "麵條（熟）", portion: "約 220g", calories: 290, protein: 9, carbs: 58, fat: 2 },
          { name: "燉牛肉塊", portion: "約 90g", calories: 195, protein: 24, carbs: 2, fat: 10 },
          { name: "滷蛋", portion: "1 顆", calories: 78, protein: 6.5, carbs: 1, fat: 5.5 },
          { name: "紅燒湯頭油花", portion: "適量", calories: 85, protein: 1, carbs: 3, fat: 7.5 }
        ]
      }
    ],
    晚餐: [
      {
        mealName: "清蒸鮭魚配烤蔬菜與地瓜",
        tip: "富含 Omega-3 優質脂肪與高生物價蛋白，晚餐這樣搭配輕盈無負擔。",
        items: [
          { name: "清蒸鮭魚排", portion: "約 150g", calories: 310, protein: 31, carbs: 0, fat: 20 },
          { name: "烤地瓜", portion: "約 150g", calories: 135, protein: 2, carbs: 31, fat: 0.3 },
          { name: "烤蘆筍與蘑菇", portion: "約 140g", calories: 55, protein: 4, carbs: 7, fat: 1.5 }
        ]
      }
    ],
    點心: [
      {
        mealName: "乳清蛋白奶昔配香蕉",
        tip: "訓練後快速補充蛋白質與肌肝醣的高效組合。",
        items: [
          { name: "乳清蛋白粉（1 匙）", portion: "約 30g", calories: 120, protein: 24, carbs: 3, fat: 1.5 },
          { name: "香蕉", portion: "1 根中號 (約 110g)", calories: 98, protein: 1.2, carbs: 25, fat: 0.3 }
        ]
      }
    ]
  };

  function runDemoAnalysis(category, note) {
    return new Promise((resolve) => {
      setTimeout(() => {
        const text = `${note || ""}`.toLowerCase();
        let picked = null;

        if (text.includes("奶茶") || text.includes("珍珠")) {
          picked = DEMO_PRESETS["飲料"][0];
        } else if (text.includes("咖啡") || text.includes("拿鐵") || text.includes("美式")) {
          picked = DEMO_PRESETS["飲料"][1];
        } else if (text.includes("牛肉麵") || text.includes("牛肉面") || text.includes("麵")) {
          picked = DEMO_PRESETS["午餐"][1];
        } else if (text.includes("蛋白") || text.includes("香蕉")) {
          picked = DEMO_PRESETS["點心"][0];
        } else {
          const catKey = category === "飲品" ? "飲料" : category;
          const list = DEMO_PRESETS[catKey] || DEMO_PRESETS["午餐"];
          picked = list[Math.floor(Math.random() * list.length)];
        }

        resolve({
          mealName: picked.mealName,
          tip: picked.tip,
          items: picked.items.map((item) => ({ ...item })),
          source: "demo"
        });
      }, 900);
    });
  }

  function extractJson(text) {
    const trimmed = (text || "").trim();
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
    return JSON.parse(candidate);
  }

  async function analyzeWithGemini({ apiBase64, mimeType, category, note, apiKey, model }) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model || "gemini-3.5-flash-lite"
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const prompt = [
      "你是一位專業的註冊營養師。請仔細觀察這張餐點或飲品照片，辨識其中的餐點或飲品品項，並合理估算其熱量（kcal）、蛋白質（g）、碳水化合物（g）和脂肪（g）。",
      "【重要規則】請以『完整品項（每道獨立餐點或每杯飲品）』為單位放入 items，絕對不要把單一料理拆解成個別食材或原料！",
      "舉例：照片裡是一份櫛瓜起司蛋餅，items 只能有 1 項『櫛瓜起司蛋餅』（計算整份加總後的熱量與營養素），不要拆成蛋餅皮、雞蛋、起司、櫛瓜；紅燒牛肉麵只列 1 項『紅燒牛肉麵』；珍珠奶茶只列 1 項『珍珠奶茶』。只有照片中同時有多道獨立品項（例如一份蛋餅＋一杯豆漿）時，才分別列為 2 項。",
      `餐次類別：${category || "餐點"}`,
      note ? `使用者補充說明（請務必納入估算）：${note}` : "使用者未提供額外說明，請依照片中可見份量估算。",
      "請一律使用繁體中文，且嚴格僅輸出合法的 JSON 物件，不要包含多餘解釋，格式如下：",
      `{
  "mealName": "這頓餐點或飲品的簡短繁體中文名稱",
  "tip": "一句簡短實用的繁體中文營養點評（30字以內）",
  "items": [
    {
      "name": "完整餐點或飲品名稱（例如：櫛瓜起司蛋餅）",
      "portion": "估算份量，例如 1份 或 1杯(500ml)",
      "calories": 380,
      "protein": 18,
      "carbs": 32,
      "fat": 19
    }
  ]
}`,
      "注意：所有數值必須為非負數字（可保留1位小數）。"
    ].join("\n");

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: mimeType || "image/jpeg",
                  data: apiBase64
                }
              }
            ]
          }
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json"
        }
      })
    });

    if (!response.ok) {
      let errMsg = `Gemini API 請求失敗 (${response.status})`;
      try {
        const errJson = await response.json();
        if (errJson?.error?.message) {
          errMsg = errJson.error.message;
        }
      } catch (_) {}
      throw new Error(errMsg);
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new Error("AI 未回傳有效辨識內容，請換一張清晰照片重試。");
    }

    const parsed = extractJson(rawText);
    const items = Array.isArray(parsed.items)
      ? parsed.items.map((item) => ({
          name: String(item.name || "未命名食物"),
          portion: String(item.portion || "1 份"),
          calories: Math.max(0, Number(item.calories) || 0),
          protein: Math.max(0, Number(item.protein) || 0),
          carbs: Math.max(0, Number(item.carbs) || 0),
          fat: Math.max(0, Number(item.fat) || 0)
        }))
      : [];

    if (items.length === 0) {
      throw new Error("未能從照片中辨識出明確的食物，請重試或使用手動輸入。");
    }

    return {
      mealName: String(parsed.mealName || `${category || "餐點"}紀錄`),
      tip: String(parsed.tip || ""),
      items,
      source: "gemini"
    };
  }

  async function analyzeMealPhoto(options) {
    const useDemo = options.demoMode || !options.apiKey;
    if (useDemo) {
      return runDemoAnalysis(options.category, options.note);
    }
    return analyzeWithGemini(options);
  }

  ns.Gemini = {
    preparePhoto,
    analyzeMealPhoto
  };
})(window.NutriLens);
