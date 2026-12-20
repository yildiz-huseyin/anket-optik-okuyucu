(() => {
  // === KAĞIT BOYUTLARI & KOORDİNAT SİSTEMİ ===
  const PAPER_SIZES = {
    a4: { label: "A4", w: 794, h: 1123, css: "A4 portrait" },
    a4_land: { label: "A4 Yatay", w: 1123, h: 794, css: "A4 landscape" },
    a5: { label: "A5", w: 559, h: 794, css: "A5 portrait" },
    letter: { label: "Letter", w: 816, h: 1056, css: "letter portrait" },
  };

  let PAGE_W = 794;
  let PAGE_H = 1123;
  const MARKER_MARGIN = 36;
  const MARKER_SIZE = 28;
  let MARKER_CENTERS = [];

  function updatePageDimensions(sizeKey) {
    const spec = PAPER_SIZES[sizeKey] || PAPER_SIZES.a4;
    PAGE_W = spec.w;
    PAGE_H = spec.h;
    MARKER_CENTERS = [
      { x: MARKER_MARGIN + MARKER_SIZE / 2, y: MARKER_MARGIN + MARKER_SIZE / 2 },
      { x: PAGE_W - MARKER_MARGIN - MARKER_SIZE / 2, y: MARKER_MARGIN + MARKER_SIZE / 2 },
      { x: PAGE_W - MARKER_MARGIN - MARKER_SIZE / 2, y: PAGE_H - MARKER_MARGIN - MARKER_SIZE / 2 },
      { x: MARKER_MARGIN + MARKER_SIZE / 2, y: PAGE_H - MARKER_MARGIN - MARKER_SIZE / 2 },
    ];
    if (previewCanvas) {
      previewCanvas.width = PAGE_W;
      previewCanvas.height = PAGE_H;
    }
    if (warpedCanvas) {
      warpedCanvas.width = PAGE_W;
      warpedCanvas.height = PAGE_H;
    }
    const badge = document.getElementById("paperBadge");
    if (badge) badge.textContent = spec.label;

    let styleEl = document.getElementById("dynamicPrintPageStyle");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "dynamicPrintPageStyle";
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@media print { @page { size: ${spec.css}; margin: 0; } }`;
  }

  const CORNER_COLORS = ["#ef4444", "#2563eb", "#16a34a", "#f59e0b"];
  const CORNER_LABELS = ["Sol Üst", "Sağ Üst", "Sağ Alt", "Sol Alt"];

  const STORAGE_KEY_TEMPLATE = "anket_omr_template_v1";
  const STORAGE_KEY_RESULTS = "anket_omr_results_v1";

  const DEFAULT_DEMOGRAPHICS = [
    { id: "cinsiyet", label: "Cinsiyet", enabled: true, options: ["Kadın", "Erkek", "Belirtmek İst."] },
    { id: "yas", label: "Yaş Grubu", enabled: true, options: ["18-24", "25-34", "35-44", "45-54", "55+"] },
    { id: "egitim", label: "Eğitim", enabled: true, options: ["Lise", "Ön Lisans", "Lisans", "Lisansüstü"] },
  ];

  // === DURUM ===
  let template = loadJson(STORAGE_KEY_TEMPLATE, {
    title: "Müşteri Memnuniyet Anketi",
    subtitle: "Bu anket tamamen anonimdir. Lütfen uygun seçeneği koyu şekilde doldurunuz.",
    questionCount: 15,
    optionCount: 5,
    optionStyle: "letters",
    columnsCount: 2,
    questionPrefix: "S",
    paperSize: "a4",
    appMode: "survey",
    answerKey: "",
    themeColor: "#0f172a",
    fontFamily: "system-ui, -apple-system, sans-serif",
    bubbleShape: "circle",
    headerAlign: "center",
    showBorder: true,
    showZebra: true,
    showColLines: true,
    showNotice: true,
    footerText: "Anonim Optik Anket Formu",
    headerOffset: { x: 0, y: 0 },
    demoOffset: { x: 0, y: 0 },
    questionsOffset: { x: 0, y: 0 },
    demographics: DEFAULT_DEMOGRAPHICS,
  });
  if (!template.headerOffset) template.headerOffset = { x: 0, y: 0 };
  if (!template.demoOffset) template.demoOffset = { x: 0, y: 0 };
  if (!template.questionsOffset) template.questionsOffset = { x: 0, y: 0 };
  let dragMode = false;
  let activeDragBlock = null;
  let dragStart = { x: 0, y: 0 };
  let dragOrigOffset = { x: 0, y: 0 };
  let activeGuides = { vCenter: false, hCenter: false };
  let loadedLogoImg = null;
  if (template.logoDataUrl) {
    const img = new Image();
    img.onload = () => {
      loadedLogoImg = img;
      renderFormPreview();
    };
    img.src = template.logoDataUrl;
  }
  if (!Array.isArray(template.demographics)) {
    template.demographics = DEFAULT_DEMOGRAPHICS;
  }

  let results = loadJson(STORAGE_KEY_RESULTS, []);
  let photoQueue = []; // { name, img, corners, answers }
  let activePhotoIdx = -1;
  let draggingCorner = -1;
  let currentAnswers = []; // array of arrays of selected option indices

  // === DOM ===
  const $ = (id) => document.getElementById(id);
  const previewCanvas = $("formPreviewCanvas");
  const originalCanvas = $("originalCanvas");
  const warpedCanvas = $("warpedCanvas");

  // === YARDIMCI ===
  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY_TEMPLATE, JSON.stringify(template));
      localStorage.setItem(STORAGE_KEY_RESULTS, JSON.stringify(results));
    } catch (err) {
      console.warn("Depolama uyarısı:", err);
      toast("Depolama alanı dolu olabilir; sonuçları Excel/JSON olarak yedekleyin.");
    }
    $("badgeCount").textContent = results.length;
  }

  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  function getOptionLabels() {
    const n = template.optionStyle === "yesno" ? 2 : Number(template.optionCount);
    if (template.optionStyle === "yesno") return ["E", "H"];
    if (template.optionStyle === "numbers" || template.optionStyle === "likert") {
      return Array.from({ length: n }, (_, i) => String(i + 1));
    }
    const letters = "ABCDEFGHIJ";
    return Array.from({ length: n }, (_, i) => letters[i] || String(i + 1));
  }

  // === FORM YERLEŞİM HESABI (Hem çizim hem okuma bunu kullanır) ===
  function computeLayout(tpl) {
    const qCount = Math.max(1, Math.min(60, Number(tpl.questionCount) || 15));
    const labels = getOptionLabels();
    const oCount = labels.length;
    const cols = Math.max(1, Math.min(3, Number(tpl.columnsCount) || 2));
    const rowsPerCol = Math.ceil(qCount / cols);

    const areaLeft = 78;
    const areaRight = PAGE_W - 78;
    const areaW = areaRight - areaLeft;
    const hOff = tpl.headerOffset || { x: 0, y: 0 };
    const dOff = tpl.demoOffset || { x: 0, y: 0 };
    const qOff = tpl.questionsOffset || { x: 0, y: 0 };

    // Genel Bilgiler (Anonim)
    const activeDemos = (tpl.demographics || []).filter(
      (d) => d.enabled && Array.isArray(d.options) && d.options.length > 0
    );
    const demoLeft = areaLeft + dOff.x;
    const demoTop = 188 + dOff.y;
    const demoRowH = 34;
    const demoHeaderH = 0;
    const demoBoxH = activeDemos.length ? activeDemos.length * demoRowH + 14 : 0;
    const demoItems = [];

    activeDemos.forEach((d, idx) => {
      const y = demoTop + 7 + idx * demoRowH + demoRowH / 2;
      const labelW = 108;
      const optAreaW = areaW - labelW - 24;
      const opts = d.options.slice(0, 6);
      const step = optAreaW / Math.max(opts.length, 1);
      const bubbles = opts.map((optLabel, j) => ({
        x: demoLeft + labelW + step * j + 16,
        y,
        r: 9,
        label: String(optLabel).trim(),
      }));
      demoItems.push({
        id: d.id,
        name: d.label || `Alan ${idx + 1}`,
        x: demoLeft + 12,
        y,
        isDemo: true,
        bubbles,
      });
    });

    // Anket Soruları
    const qLeft = areaLeft + qOff.x;
    const baseTop = activeDemos.length ? 188 + demoBoxH + 22 : 192;
    const areaTop = baseTop + qOff.y;
    const areaBottom = Math.min(PAGE_H - 84, areaTop + Math.max(180, PAGE_H - 92 - baseTop));
    const areaH = Math.max(160, areaBottom - areaTop);

    const colGap = 24;
    const colW = (areaW - colGap * (cols - 1)) / cols;
    const rowStep = Math.min(44, Math.max(22, areaH / Math.max(rowsPerCol, 1)));
    const bubbleRadius = Math.min(11.5, Math.max(7.2, rowStep * 0.32));
    const labelSpace = 44;
    const optAreaW = Math.max(40, colW - labelSpace - 10);
    const optStep = optAreaW / Math.max(oCount, 1);

    const questions = [];
    for (let i = 0; i < qCount; i++) {
      const col = Math.floor(i / rowsPerCol);
      const row = i % rowsPerCol;
      const x0 = qLeft + col * (colW + colGap);
      const y = areaTop + row * rowStep + rowStep / 2;
      const bubbles = [];
      for (let j = 0; j < oCount; j++) {
        const bx = x0 + labelSpace + optStep * j + optStep / 2;
        bubbles.push({ x: bx, y, r: bubbleRadius, label: labels[j] });
      }
      questions.push({
        index: i,
        name: `${tpl.questionPrefix ?? "S"}${i + 1}`,
        x: x0,
        y,
        col,
        row,
        isDemo: false,
        bubbles,
      });
    }

    return {
      hOff,
      dOff,
      qOff,
      demoItems,
      demoLeft,
      demoTop,
      demoBoxH,
      demoHeaderH,
      questions,
      labels,
      cols,
      colW,
      colGap,
      areaLeft: qLeft,
      areaRight: qLeft + areaW,
      areaW,
      areaTop,
      areaBottom,
      rowStep,
      bubbleRadius,
    };
  }

  function drawBubblePath(ctx, x, y, r, shape) {
    ctx.beginPath();
    if (shape === "square") {
      const s = r * 1.85;
      const rad = 3.5;
      const x0 = x - s / 2;
      const y0 = y - s / 2;
      ctx.roundRect(x0, y0, s, s, rad);
    } else if (shape === "pill") {
      const w = r * 2.25;
      const h = r * 1.65;
      ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
    } else {
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
  }

  // === FORM ÖNİZLEME ÇİZİMİ (1x veya 2x HD) ===
  function renderFormPreview(targetCanvas = previewCanvas, scale = 1) {
    const ctx = targetCanvas.getContext("2d");
    ctx.save();
    if (scale !== 1) ctx.scale(scale, scale);
    const theme = template.themeColor || "#0f172a";
    const font = template.fontFamily || "system-ui, -apple-system, sans-serif";
    const shape = template.bubbleShape || "circle";
    const align = template.headerAlign || "center";

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    // 4 köşe hizalama karesi (fiducial markers)
    ctx.fillStyle = "#000000";
    for (const c of MARKER_CENTERS) {
      ctx.fillRect(c.x - MARKER_SIZE / 2, c.y - MARKER_SIZE / 2, MARKER_SIZE, MARKER_SIZE);
    }

    // Dış ince çerçeve
    if (template.showBorder !== false) {
      ctx.strokeStyle = theme;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(72, 76, PAGE_W - 144, PAGE_H - 152);
      ctx.globalAlpha = 1;
    }

    const layout = computeLayout(template);

    // Başlık & Anonim bilgisi
    const titleX = (align === "left" ? 88 : PAGE_W / 2) + layout.hOff.x;
    const titleY = 116 + layout.hOff.y;
    if (loadedLogoImg) {
      const maxH = 42;
      const ratio = Math.min(1, maxH / loadedLogoImg.height);
      const lw = loadedLogoImg.width * ratio;
      const lh = loadedLogoImg.height * ratio;
      const lx = align === "left" ? PAGE_W - 88 - lw + layout.hOff.x : 88 + layout.hOff.x;
      ctx.drawImage(loadedLogoImg, lx, titleY - 26, lw, lh);
    }
    ctx.fillStyle = theme;
    ctx.textAlign = align;
    ctx.font = `bold 23px ${font}`;
    ctx.fillText(template.title || "Anket Formu", titleX, titleY);

    ctx.fillStyle = "#475569";
    ctx.font = `12.5px ${font}`;
    ctx.fillText(
      template.subtitle || "Bu anket tamamen anonimdir. Lütfen uygun seçeneği koyu şekilde doldurunuz.",
      titleX,
      titleY + 24
    );

    // Küçük uyarı şeridi
    if (template.showNotice !== false) {
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(88 + layout.hOff.x, titleY + 36, PAGE_W - 176, 22);
      ctx.fillStyle = theme;
      ctx.textAlign = "center";
      ctx.font = `bold 10px ${font}`;
      ctx.fillText(
        "Anonim Katılım  •  İsim yazmanıza gerek yoktur  •  Seçeneğinizi koyu şekilde doldurunuz",
        PAGE_W / 2 + layout.hOff.x,
        titleY + 51
      );
    }

    // Genel Bilgiler (Temiz, sade kutu)
    if (layout.demoItems.length > 0) {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(layout.demoLeft, layout.demoTop, layout.areaW, layout.demoBoxH);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.strokeRect(layout.demoLeft, layout.demoTop, layout.areaW, layout.demoBoxH);

      for (const d of layout.demoItems) {
        ctx.fillStyle = "#0f172a";
        ctx.textAlign = "left";
        ctx.font = `bold 11.5px ${font}`;
        ctx.fillText(d.name, d.x, d.y + 4);

        for (const b of d.bubbles) {
          drawBubblePath(ctx, b.x, b.y, b.r, shape);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = theme;
          ctx.stroke();

          ctx.fillStyle = "#334155";
          ctx.textAlign = "left";
          ctx.font = `10.5px ${font}`;
          ctx.fillText(b.label, b.x + b.r + 6, b.y + 3.8);
        }
      }
    }

    // Sütun ayırıcı çizgiler
    if (template.showColLines !== false) {
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1;
      for (let c = 1; c < layout.cols; c++) {
        const lx = layout.areaLeft + c * (layout.colW + layout.colGap) - layout.colGap / 2;
        ctx.beginPath();
        ctx.moveTo(lx, layout.areaTop);
        ctx.lineTo(lx, layout.areaBottom);
        ctx.stroke();
      }
    }

    // Sorular ve baloncuklar
    for (const q of layout.questions) {
      if (template.showZebra !== false && q.row % 2 === 1) {
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(q.x - 4, q.y - layout.rowStep / 2 + 2, layout.colW + 4, layout.rowStep - 4);
      }

      ctx.fillStyle = "#0f172a";
      ctx.textAlign = "left";
      ctx.font = `bold 13px ${font}`;
      ctx.fillText(q.name, q.x + 2, q.y + 4.5);

      for (const b of q.bubbles) {
        drawBubblePath(ctx, b.x, b.y, b.r, shape);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = theme;
        ctx.stroke();

        ctx.fillStyle = "#475569";
        ctx.textAlign = "center";
        ctx.font = `bold ${Math.max(8.5, Math.round(b.r * 0.9))}px ${font}`;
        ctx.fillText(b.label, b.x, b.y + b.r * 0.33);
      }
    }

    // Alt bilgi (boş bırakılırsa gizlenir)
    const footerPrefix = template.footerText ?? "Anonim Optik Anket Formu";
    if (footerPrefix) {
      ctx.fillStyle = "#64748b";
      ctx.textAlign = "center";
      ctx.font = `10.5px ${font}`;
      ctx.fillText(
        `${footerPrefix}  •  ${template.questionCount} Soru  •  ${layout.labels.join(" / ")}`,
        PAGE_W / 2,
        PAGE_H - 58
      );
    }

    // Canva tarzı hizalama kılavuz çizgileri (sadece sürüklerken görünür)
    if (activeDragBlock) {
      ctx.save();
      ctx.strokeStyle = "#ec4899";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      if (activeGuides.vCenter) {
        ctx.beginPath();
        ctx.moveTo(PAGE_W / 2, 30);
        ctx.lineTo(PAGE_W / 2, PAGE_H - 30);
        ctx.stroke();
      }
      if (activeGuides.hCenter) {
        ctx.beginPath();
        ctx.moveTo(30, PAGE_H / 2);
        ctx.lineTo(PAGE_W - 30, PAGE_H / 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // === DEMOGRAFİK ALAN YÖNETİCİSİ ===
  function renderDemoList() {
    const wrap = $("demoList");
    if (!wrap) return;
    wrap.innerHTML = "";
    template.demographics.forEach((d, idx) => {
      const item = document.createElement("div");
      item.className = "demo-item";
      item.innerHTML = `
        <div class="demo-item-top">
          <input type="checkbox" ${d.enabled ? "checked" : ""} data-dchk="${idx}" title="Formda göster" />
          <input type="text" value="${d.label}" data-dname="${idx}" placeholder="Alan adı (örn: Cinsiyet)" />
          <button type="button" class="demo-move" data-dup="${idx}" title="Yukarı taşı">↑</button>
          <button type="button" class="demo-move" data-ddown="${idx}" title="Aşağı taşı">↓</button>
          <button type="button" class="demo-remove" data-ddel="${idx}" title="Kaldır">×</button>
        </div>
        <input type="text" class="demo-opts" value="${d.options.join(", ")}" data-dopts="${idx}" placeholder="Seçenekler (virgülle ayırın)" />
      `;
      wrap.appendChild(item);
    });

    wrap.querySelectorAll("[data-dchk]").forEach((el) =>
      el.addEventListener("change", () => {
        template.demographics[Number(el.dataset.dchk)].enabled = el.checked;
        saveState();
        renderFormPreview();
      })
    );
    wrap.querySelectorAll("[data-dname]").forEach((el) =>
      el.addEventListener("input", () => {
        template.demographics[Number(el.dataset.dname)].label = el.value.trim();
        saveState();
        renderFormPreview();
      })
    );
    wrap.querySelectorAll("[data-dopts]").forEach((el) =>
      el.addEventListener("input", () => {
        template.demographics[Number(el.dataset.dopts)].options = el.value
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 6);
        saveState();
        renderFormPreview();
      })
    );
    wrap.querySelectorAll("[data-ddel]").forEach((el) =>
      el.addEventListener("click", () => {
        template.demographics.splice(Number(el.dataset.ddel), 1);
        saveState();
        renderDemoList();
        renderFormPreview();
      })
    );
    wrap.querySelectorAll("[data-dup]").forEach((el) =>
      el.addEventListener("click", () => {
        const i = Number(el.dataset.dup);
        if (i <= 0) return;
        [template.demographics[i - 1], template.demographics[i]] = [template.demographics[i], template.demographics[i - 1]];
        saveState();
        renderDemoList();
        renderFormPreview();
      })
    );
    wrap.querySelectorAll("[data-ddown]").forEach((el) =>
      el.addEventListener("click", () => {
        const i = Number(el.dataset.ddown);
        if (i >= template.demographics.length - 1) return;
        [template.demographics[i + 1], template.demographics[i]] = [template.demographics[i], template.demographics[i + 1]];
        saveState();
        renderDemoList();
        renderFormPreview();
      })
    );
  }

  $("btnAddDemo").addEventListener("click", () => {
    template.demographics.push({
      id: "alan_" + Date.now(),
      label: "Yeni Bilgi",
      enabled: true,
      options: ["Seçenek 1", "Seçenek 2", "Seçenek 3"],
    });
    saveState();
    renderDemoList();
    renderFormPreview();
  });

  // === FORM AYARLARI BAĞLANTILARI ===
  function syncInputsFromTemplate() {
    $("formTitle").value = template.title;
    $("formSubtitle").value = template.subtitle;
    $("questionCount").value = template.questionCount;
    $("optionCount").value = template.optionCount;
    $("optionStyle").value = template.optionStyle;
    $("columnsCount").value = template.columnsCount;
    $("questionPrefix").value = template.questionPrefix ?? "S";
    $("paperSize").value = template.paperSize || "a4";
    updatePageDimensions(template.paperSize || "a4");
    $("appMode").value = template.appMode || "survey";
    $("answerKeyInput").value = template.answerKey || "";
    $("answerKeyBox").classList.toggle("hidden", $("appMode").value !== "test");
    $("themeColor").value = template.themeColor || "#0f172a";
    $("themePreset").value = template.themeColor || "#0f172a";
    $("fontFamily").value = template.fontFamily || "system-ui, -apple-system, sans-serif";
    $("bubbleShape").value = template.bubbleShape || "circle";
    $("headerAlign").value = template.headerAlign || "center";
    $("showBorder").checked = template.showBorder !== false;
    $("showZebra").checked = template.showZebra !== false;
    $("showColLines").checked = template.showColLines !== false;
    $("showNotice").checked = template.showNotice !== false;
    $("footerText").value = template.footerText ?? "Anonim Optik Anket Formu";
  }

  function updateTemplateFromInputs() {
    template.title = $("formTitle").value.trim() || "Anket Formu";
    template.subtitle = $("formSubtitle").value.trim();
    template.questionCount = Math.max(1, Math.min(60, Number($("questionCount").value) || 15));
    template.optionCount = Number($("optionCount").value) || 5;
    template.optionStyle = $("optionStyle").value;
    template.columnsCount = Number($("columnsCount").value) || 2;
    template.questionPrefix = $("questionPrefix").value.trim();
    template.paperSize = $("paperSize").value || "a4";
    updatePageDimensions(template.paperSize);
    template.appMode = $("appMode").value || "survey";
    template.answerKey = $("answerKeyInput").value.trim().toUpperCase();
    $("answerKeyBox").classList.toggle("hidden", template.appMode !== "test");
    template.themeColor = $("themeColor").value;
    template.fontFamily = $("fontFamily").value;
    template.bubbleShape = $("bubbleShape").value;
    template.headerAlign = $("headerAlign").value;
    template.showBorder = $("showBorder").checked;
    template.showZebra = $("showZebra").checked;
    template.showColLines = $("showColLines").checked;
    template.showNotice = $("showNotice").checked;
    template.footerText = $("footerText").value.trim();
    saveState();
    renderFormPreview();
    if (activePhotoIdx >= 0) processActivePhoto(false);
  }

  $("themePreset").addEventListener("change", (e) => {
    $("themeColor").value = e.target.value;
    updateTemplateFromInputs();
  });

  [
    "formTitle",
    "formSubtitle",
    "questionCount",
    "optionCount",
    "optionStyle",
    "columnsCount",
    "questionPrefix",
    "paperSize",
    "appMode",
    "answerKeyInput",
    "themeColor",
    "fontFamily",
    "bubbleShape",
    "headerAlign",
    "showBorder",
    "showZebra",
    "showColLines",
    "showNotice",
    "footerText",
  ].forEach((id) => $(id).addEventListener("input", updateTemplateFromInputs));

  $("btnPrintForm").addEventListener("click", () => window.print());

  $("btnDownloadPng").addEventListener("click", () => {
    const hdCanvas = document.createElement("canvas");
    hdCanvas.width = PAGE_W * 2;
    hdCanvas.height = PAGE_H * 2;
    renderFormPreview(hdCanvas, 2);
    const a = document.createElement("a");
    a.download = `${(template.title || "anket-formu").toLowerCase().replace(/\s+/g, "-")}-HD.png`;
    a.href = hdCanvas.toDataURL("image/png");
    a.click();
    toast("Yüksek kalite (2x HD) optik form PNG olarak indirildi.");
  });

  $("inputLogo").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      template.logoDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        loadedLogoImg = img;
        saveState();
        renderFormPreview();
        toast("Logo forma eklendi.");
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

  $("btnRemoveLogo").addEventListener("click", () => {
    delete template.logoDataUrl;
    loadedLogoImg = null;
    $("inputLogo").value = "";
    saveState();
    renderFormPreview();
    toast("Logo kaldırıldı.");
  });

  $("btnExportTemplate").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(template, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "anket-sablonu.json";
    a.click();
    toast("Form şablonu kaydedildi.");
  });

  $("inputImportTemplate").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        template = { ...template, ...parsed };
        syncInputsFromTemplate();
        saveState();
        renderFormPreview();
        toast("Şablon başarıyla yüklendi.");
      } catch {
        toast("Geçersiz JSON dosyası.");
      }
    };
    reader.readAsText(file);
  });

  // === SEKME GEÇİŞLERİ ===
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(`tab-${btn.dataset.tab}`).classList.add("active");
      if (btn.dataset.tab === "results") renderResults();
    });
  });

  // === KOYU TEMA & FLAŞ ===
  if (localStorage.getItem("anket_dark_mode") === "1") {
    document.body.classList.add("dark");
    $("btnThemeToggle").textContent = "☀️";
  }
  $("btnThemeToggle").addEventListener("click", () => {
    const isDark = document.body.classList.toggle("dark");
    $("btnThemeToggle").textContent = isDark ? "☀️" : "🌙";
    localStorage.setItem("anket_dark_mode", isDark ? "1" : "0");
  });

  // === CANLI KAMERA TARAYICI ===
  let liveStream = null;
  let torchOn = false;
  function stopLiveCamera() {
    torchOn = false;
    $("btnToggleTorch").classList.add("hidden");
    if (liveStream) {
      liveStream.getTracks().forEach((t) => t.stop());
      liveStream = null;
    }
    $("cameraModal").classList.add("hidden");
  }

  $("btnOpenLiveCamera").addEventListener("click", async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $("inputCamera").click();
      return;
    }
    try {
      liveStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      $("cameraVideo").srcObject = liveStream;
      $("cameraModal").classList.remove("hidden");
      const track = liveStream.getVideoTracks()[0];
      if (track && track.getCapabilities && track.getCapabilities().torch) {
        $("btnToggleTorch").classList.remove("hidden");
      }
    } catch {
      $("inputCamera").click();
    }
  });

  $("btnToggleTorch").addEventListener("click", async () => {
    if (!liveStream) return;
    const track = liveStream.getVideoTracks()[0];
    if (!track) return;
    torchOn = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: torchOn }] });
      $("btnToggleTorch").textContent = torchOn ? "🔦 Flaş: Açık" : "🔦 Flaş";
    } catch {}
  });

  $("btnCloseCamera").addEventListener("click", stopLiveCamera);

  $("btnCaptureFrame").addEventListener("click", () => {
    const video = $("cameraVideo");
    if (!video.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext("2d").drawImage(video, 0, 0);
    c.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `kamera-${Date.now()}.jpg`, { type: "image/jpeg" });
      stopLiveCamera();
      if (navigator.vibrate) navigator.vibrate(40);
      handleFiles([file]);
    }, "image/jpeg", 0.92);
  });

  // === FOTOĞRAF YÜKLEME ===
  function handleFiles(files) {
    const arr = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!arr.length) return;
    let loaded = 0;
    arr.forEach((file) => {
      const img = new Image();
      img.onload = () => {
        photoQueue.push({ name: file.name, img, corners: null, saved: false });
        loaded++;
        if (loaded === arr.length) {
          $("photoQueueWrap").classList.remove("hidden");
          if (activePhotoIdx === -1) activePhotoIdx = 0;
          else activePhotoIdx = photoQueue.length - arr.length;
          renderQueue();
          processActivePhoto(true);
          $("btnAutoDetect").disabled = false;
          $("btnReprocess").disabled = false;
          toast(`${arr.length} fotoğraf yüklendi.`);
        }
      };
      img.src = URL.createObjectURL(file);
    });
  }

  $("inputPhotos").addEventListener("change", (e) => handleFiles(e.target.files));
  $("inputCamera").addEventListener("change", (e) => handleFiles(e.target.files));

  const uploadZone = $("uploadZone");
  uploadZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    uploadZone.classList.add("dragover");
  });
  uploadZone.addEventListener("dragleave", () => uploadZone.classList.remove("dragover"));
  uploadZone.addEventListener("drop", (e) => {
    e.preventDefault();
    uploadZone.classList.remove("dragover");
    handleFiles(e.dataTransfer.files);
  });

  function renderQueue() {
    $("queueCount").textContent = photoQueue.length;
    const wrap = $("photoQueue");
    wrap.innerHTML = "";
    photoQueue.forEach((item, idx) => {
      const div = document.createElement("div");
      div.className = "queue-item" + (idx === activePhotoIdx ? " active" : "");
      div.innerHTML = `<span>${idx + 1}. ${item.name}</span><span style="display:flex;align-items:center;gap:6px">${item.saved ? "✅" : "⏳"} <button type="button" class="demo-remove" data-qdel="${idx}" title="Fotoğrafı sil" style="width:22px;height:22px;font-size:12px">×</button></span>`;
      div.addEventListener("click", (e) => {
        if (e.target.closest("[data-qdel]")) return;
        activePhotoIdx = idx;
        renderQueue();
        processActivePhoto(false);
      });
      wrap.appendChild(div);
    });

    wrap.querySelectorAll("[data-qdel]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const delIdx = Number(btn.dataset.qdel);
        photoQueue.splice(delIdx, 1);
        if (!photoQueue.length) {
          activePhotoIdx = -1;
          $("photoQueueWrap").classList.add("hidden");
          $("reviewPanel").classList.add("hidden");
          $("btnAutoDetect").disabled = true;
          $("btnReprocess").disabled = true;
          $("scanStatus").textContent = "Fotoğraf bekleniyor";
          originalCanvas.getContext("2d").clearRect(0, 0, originalCanvas.width, originalCanvas.height);
          warpedCanvas.getContext("2d").clearRect(0, 0, warpedCanvas.width, warpedCanvas.height);
        } else {
          activePhotoIdx = Math.min(activePhotoIdx, photoQueue.length - 1);
          processActivePhoto(false);
        }
        renderQueue();
      });
    });
  }

  // === GÖRÜNTÜ İŞLEME: 4 KÖŞE OTOMATİK TESPİT (Düşük Kalite & Küçük Foto Uyumlu) ===
  function detectCorners(img) {
    // Çok küçük fotoğrafları bile en az 320px çalışma boyutuna ölçekle
    const maxDim = Math.max(img.width, img.height);
    const scale = maxDim < 320 ? 320 / Math.max(1, maxDim) : Math.min(1, 360 / maxDim);
    const sw = Math.max(60, Math.round(img.width * scale));
    const sh = Math.max(60, Math.round(img.height * scale));
    const c = document.createElement("canvas");
    c.width = sw;
    c.height = sh;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;

    // Gri tonlama + Kontrast Germe (Düşük kaliteli/soluk fotoğraflar için)
    const rawGray = new Uint8Array(sw * sh);
    let minG = 255;
    let maxG = 0;
    for (let i = 0; i < sw * sh; i++) {
      const g = Math.round(data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114);
      rawGray[i] = g;
      if (g < minG) minG = g;
      if (g > maxG) maxG = g;
    }
    const range = Math.max(25, maxG - minG);
    const gray = new Uint8Array(sw * sh);
    let sum = 0;
    for (let i = 0; i < sw * sh; i++) {
      const norm = Math.min(255, Math.max(0, Math.round(((rawGray[i] - minG) / range) * 255)));
      gray[i] = norm;
      sum += norm;
    }
    const mean = sum / (sw * sh);
    const darkThresh = Math.min(115, Math.max(40, mean * 0.52));

    // Her 4 çeyrekte en koyu blok merkezini ara
    const padX = Math.floor(sw * 0.34);
    const padY = Math.floor(sh * 0.32);
    const win = Math.max(6, Math.round(Math.min(sw, sh) * 0.032));

    const regions = [
      { x0: 2, x1: padX, y0: 2, y1: padY, fx: 0.06, fy: 0.05 }, // TL
      { x0: sw - padX, x1: sw - 2, y0: 2, y1: padY, fx: 0.94, fy: 0.05 }, // TR
      { x0: sw - padX, x1: sw - 2, y0: sh - padY, y1: sh - 2, fx: 0.94, fy: 0.95 }, // BR
      { x0: 2, x1: padX, y0: sh - padY, y1: sh - 2, fx: 0.06, fy: 0.95 }, // BL
    ];

    return regions.map((r) => {
      let bestScore = -1;
      let bestX = r.fx * img.width;
      let bestY = r.fy * img.height;
      const half = Math.floor(win / 2);

      for (let y = r.y0 + half; y < r.y1 - half; y += 2) {
        for (let x = r.x0 + half; x < r.x1 - half; x += 2) {
          let darkCount = 0;
          let total = 0;
          for (let dy = -half; dy <= half; dy += 2) {
            for (let dx = -half; dx <= half; dx += 2) {
              if (gray[(y + dy) * sw + (x + dx)] < darkThresh) darkCount++;
              total++;
            }
          }
          const density = darkCount / total;
          if (density > bestScore) {
            bestScore = density;
            bestX = x / scale;
            bestY = y / scale;
          }
        }
      }
      return bestScore > 0.45 ? { x: bestX, y: bestY } : { x: r.fx * img.width, y: r.fy * img.height };
    });
  }

  // === HOMOGRAFİ ÇÖZÜCÜ (4 nokta -> 4 nokta perspektif düzeltme) ===
  function solveHomography(src, dst) {
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i];
      const { x: u, y: v } = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      b.push(v);
    }
    const n = 8;
    for (let i = 0; i < n; i++) {
      let maxRow = i;
      for (let k = i + 1; k < n; k++) {
        if (Math.abs(A[k][i]) > Math.abs(A[maxRow][i])) maxRow = k;
      }
      [A[i], A[maxRow]] = [A[maxRow], A[i]];
      [b[i], b[maxRow]] = [b[maxRow], b[i]];
      for (let k = i + 1; k < n; k++) {
        const f = A[k][i] / (A[i][i] || 1e-12);
        for (let j = i; j < n; j++) A[k][j] -= f * A[i][j];
        b[k] -= f * b[i];
      }
    }
    const h = new Array(8).fill(0);
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i];
      for (let j = i + 1; j < n; j++) s -= A[i][j] * h[j];
      h[i] = s / (A[i][i] || 1e-12);
    }
    return [...h, 1];
  }

  function warpImageToCanvas(img, corners) {
    const srcC = document.createElement("canvas");
    srcC.width = img.width;
    srcC.height = img.height;
    const sCtx = srcC.getContext("2d");
    sCtx.drawImage(img, 0, 0);
    const srcData = sCtx.getImageData(0, 0, img.width, img.height).data;

    // Hedef (PAGE_W x PAGE_H) -> Kaynak ters homografi
    const H = solveHomography(MARKER_CENTERS, corners);
    const wCtx = warpedCanvas.getContext("2d");
    const dstImg = wCtx.createImageData(PAGE_W, PAGE_H);
    const dstData = dstImg.data;
    const sw = img.width;
    const sh = img.height;

    for (let y = 0; y < PAGE_H; y++) {
      for (let x = 0; x < PAGE_W; x++) {
        const denom = H[6] * x + H[7] * y + H[8];
        const fx = (H[0] * x + H[1] * y + H[2]) / denom;
        const fy = (H[3] * x + H[4] * y + H[5]) / denom;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const di = (y * PAGE_W + x) * 4;
        if (x0 >= 0 && x0 < sw - 1 && y0 >= 0 && y0 < sh - 1) {
          const dx = fx - x0;
          const dy = fy - y0;
          const w00 = (1 - dx) * (1 - dy);
          const w10 = dx * (1 - dy);
          const w01 = (1 - dx) * dy;
          const w11 = dx * dy;
          const i00 = (y0 * sw + x0) * 4;
          const i10 = i00 + 4;
          const i01 = i00 + sw * 4;
          const i11 = i01 + 4;
          dstData[di] = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
          dstData[di + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
          dstData[di + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
          dstData[di + 3] = 255;
        } else {
          dstData[di] = 255;
          dstData[di + 1] = 255;
          dstData[di + 2] = 255;
          dstData[di + 3] = 255;
        }
      }
    }
    wCtx.putImageData(dstImg, 0, 0);
    return dstImg;
  }

  // === BALONCUK DOLULUK OKUMA ===
  function analyzeBubbles(warpedImgData) {
    const data = warpedImgData.data;
    const layout = computeLayout(template);
    const thresh = Number($("thresholdSlider").value);
    const wCtx = warpedCanvas.getContext("2d");

    // Düşük kaliteli / bulanık fotoğraflar için merkez ağırlıklı parlaklık ölçümü
    const sampleBrightness = (cx, cy, rInner, rOuter) => {
      let sum = 0;
      let weightSum = 0;
      const r2i = rInner * rInner;
      const r2o = rOuter * rOuter;
      for (let dy = -Math.ceil(rOuter); dy <= Math.ceil(rOuter); dy++) {
        for (let dx = -Math.ceil(rOuter); dx <= Math.ceil(rOuter); dx++) {
          const d2 = dx * dx + dy * dy;
          if (d2 >= r2i && d2 <= r2o) {
            const px = Math.round(cx + dx);
            const py = Math.round(cy + dy);
            if (px >= 0 && px < PAGE_W && py >= 0 && py < PAGE_H) {
              const i = (py * PAGE_W + px) * 4;
              const gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
              // Merkeze yakın piksellere daha yüksek ağırlık (bulanıklığa karşı)
              const w = rInner === 0 ? 1 / (1 + d2 * 0.08) : 1;
              sum += gray * w;
              weightSum += w;
            }
          }
        }
      }
      return weightSum ? sum / weightSum : 255;
    };

    const allItems = [...layout.demoItems, ...layout.questions];
    const answers = [];
    for (const q of allItems) {
      // Satır içi adaptif kontrast analizi (gölge ve ışık farklarına karşı)
      const scores = q.bubbles.map((b) => {
        const inner = sampleBrightness(b.x, b.y, 0, b.r * 0.72);
        const bg = sampleBrightness(b.x, b.y, b.r * 1.25, b.r * 1.75);
        return Math.max(0, (bg - inner) / Math.max(55, bg));
      });
      const minScore = Math.min(...scores);
      const selected = [];

      for (let j = 0; j < q.bubbles.length; j++) {
        const b = q.bubbles[j];
        // Satırın en boş baloncuğuna göre göreli koyuluk + mutlak eşik
        const relativeDarkness = scores[j] - minScore * 0.45;
        const isFilled = scores[j] >= thresh && relativeDarkness >= thresh * 0.65;
        if (isFilled) selected.push(j);

        // Görsel işaretleme çiz
        wCtx.beginPath();
        wCtx.arc(b.x, b.y, b.r + 2, 0, Math.PI * 2);
        wCtx.lineWidth = isFilled ? 2.6 : 1.1;
        wCtx.strokeStyle = isFilled ? "#16a34a" : "rgba(100,116,139,0.55)";
        wCtx.stroke();
      }
      answers.push(selected);
    }
    return answers;
  }

  // === ORİJİNAL FOTOĞRAF VE SÜRÜKLENEBİLİR KÖŞELER ===
  function drawOriginalWithCorners(item) {
    const maxW = 680;
    const scale = Math.min(1, maxW / item.img.width);
    const dw = Math.round(item.img.width * scale);
    const dh = Math.round(item.img.height * scale);
    originalCanvas.width = dw;
    originalCanvas.height = dh;
    originalCanvas._scale = scale;

    const ctx = originalCanvas.getContext("2d");
    ctx.drawImage(item.img, 0, 0, dw, dh);

    // Çerçeve çizgisi
    ctx.beginPath();
    item.corners.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x * scale, p.y * scale);
      else ctx.lineTo(p.x * scale, p.y * scale);
    });
    ctx.closePath();
    ctx.strokeStyle = "rgba(37, 99, 235, 0.85)";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 4 tutamaç
    item.corners.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(p.x * scale, p.y * scale, 11, 0, Math.PI * 2);
      ctx.fillStyle = CORNER_COLORS[i];
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 10px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(String(i + 1), p.x * scale, p.y * scale + 3.5);
    });
  }

  function processActivePhoto(forceAuto) {
    if (activePhotoIdx < 0 || !photoQueue[activePhotoIdx]) return;
    try {
      const item = photoQueue[activePhotoIdx];
      if (forceAuto || !item.corners) {
        item.corners = detectCorners(item.img);
      }
      drawOriginalWithCorners(item);
      const warpedImg = warpImageToCanvas(item.img, item.corners);
      currentAnswers = analyzeBubbles(warpedImg);
      renderReviewGrid();
      $("reviewPanel").classList.remove("hidden");
      $("scanStatus").textContent = `Okundu: ${item.name}`;
    } catch (err) {
      console.error(err);
      $("scanStatus").textContent = "Okuma hatası";
      toast("Fotoğraf işlenirken bir hata oluştu. Köşeleri elle düzeltmeyi deneyin.");
    }
  }

  // Köşe sürükleme olayları (fare + dokunmatik)
  function getCanvasPos(e) {
    const rect = originalCanvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const rx = originalCanvas.width / rect.width;
    const ry = originalCanvas.height / rect.height;
    return { x: (clientX - rect.left) * rx, y: (clientY - rect.top) * ry };
  }

  function onPointerDown(e) {
    if (activePhotoIdx < 0) return;
    const pos = getCanvasPos(e);
    const scale = originalCanvas._scale || 1;
    const corners = photoQueue[activePhotoIdx].corners;
    for (let i = 0; i < 4; i++) {
      const dx = corners[i].x * scale - pos.x;
      const dy = corners[i].y * scale - pos.y;
      if (Math.hypot(dx, dy) < 22) {
        draggingCorner = i;
        e.preventDefault();
        return;
      }
    }
  }

  function onPointerMove(e) {
    if (draggingCorner < 0 || activePhotoIdx < 0) return;
    e.preventDefault();
    const pos = getCanvasPos(e);
    const scale = originalCanvas._scale || 1;
    const item = photoQueue[activePhotoIdx];
    item.corners[draggingCorner] = {
      x: Math.max(0, Math.min(item.img.width, pos.x / scale)),
      y: Math.max(0, Math.min(item.img.height, pos.y / scale)),
    };
    drawOriginalWithCorners(item);
  }

  function onPointerUp() {
    if (draggingCorner >= 0) {
      draggingCorner = -1;
      processActivePhoto(false);
    }
  }

  originalCanvas.addEventListener("mousedown", onPointerDown);
  window.addEventListener("mousemove", onPointerMove);
  window.addEventListener("mouseup", onPointerUp);
  originalCanvas.addEventListener("touchstart", onPointerDown, { passive: false });
  window.addEventListener("touchmove", onPointerMove, { passive: false });
  window.addEventListener("touchend", onPointerUp);

  $("btnAutoDetect").addEventListener("click", () => processActivePhoto(true));
  $("btnReprocess").addEventListener("click", () => processActivePhoto(false));
  $("thresholdSlider").addEventListener("input", (e) => {
    $("thresholdVal").textContent = Number(e.target.value).toFixed(2);
    if (activePhotoIdx >= 0) processActivePhoto(false);
  });

  $("btnViewOriginal").addEventListener("click", () => {
    $("btnViewOriginal").classList.add("active");
    $("btnViewWarped").classList.remove("active");
    originalCanvas.classList.remove("hidden");
    warpedCanvas.classList.add("hidden");
  });
  $("btnViewWarped").addEventListener("click", () => {
    $("btnViewWarped").classList.add("active");
    $("btnViewOriginal").classList.remove("active");
    warpedCanvas.classList.remove("hidden");
    originalCanvas.classList.add("hidden");
  });

  // === OKUNAN CEVAPLARI KONTROL ET / DÜZENLE ===
  function renderReviewGrid() {
    const grid = $("reviewGrid");
    grid.innerHTML = "";
    const layout = computeLayout(template);
    const allItems = [...layout.demoItems, ...layout.questions];

    if (layout.demoItems.length > 0) {
      const t1 = document.createElement("div");
      t1.className = "review-section-title";
      t1.textContent = "Bölüm 1: Genel Bilgiler (Anonim)";
      grid.appendChild(t1);
    }

    let questionHeaderAdded = false;
    let okCount = 0;
    let blankCount = 0;
    let multiCount = 0;
    allItems.forEach((item, qi) => {
      const arr = currentAnswers[qi] || [];
      if (arr.length === 1) okCount++;
      else if (arr.length === 0) blankCount++;
      else multiCount++;
      if (!item.isDemo && !questionHeaderAdded && layout.demoItems.length > 0) {
        const t2 = document.createElement("div");
        t2.className = "review-section-title";
        t2.textContent = "Bölüm 2: Anket Soruları";
        grid.appendChild(t2);
        questionHeaderAdded = true;
      }

      const selectedArr = currentAnswers[qi] || [];
      const row = document.createElement("div");
      const cls = selectedArr.length === 0 ? "blank" : selectedArr.length > 1 ? "multi" : "";
      row.className = `review-row ${cls}`;
      if (item.isDemo) row.style.gridColumn = "1 / -1";

      const lbl = document.createElement("span");
      lbl.className = "q-label";
      lbl.textContent = item.name;
      row.appendChild(lbl);

      const opts = document.createElement("div");
      opts.className = "opt-buttons";
      item.bubbles.forEach((bubble, oi) => {
        const b = document.createElement("button");
        b.className = "opt-btn" + (selectedArr.includes(oi) ? " selected" : "");
        b.textContent = bubble.label;
        if (item.isDemo) {
          b.style.width = "auto";
          b.style.borderRadius = "999px";
          b.style.padding = "0 9px";
        }
        b.addEventListener("click", () => {
          if (!currentAnswers[qi]) currentAnswers[qi] = [];
          const idx = currentAnswers[qi].indexOf(oi);
          if (idx >= 0) currentAnswers[qi].splice(idx, 1);
          else currentAnswers[qi].push(oi);
          currentAnswers[qi].sort((a, c) => a - c);
          renderReviewGrid();
        });
        opts.appendChild(b);
      });
      row.appendChild(opts);
      grid.appendChild(row);
    });

    const qInfo = $("scanQualityInfo");
    if (qInfo) {
      qInfo.textContent = `Net: ${okCount} • Boş: ${blankCount} • Çoklu: ${multiCount}`;
    }
  }

  $("btnSaveScan").addEventListener("click", () => {
    if (activePhotoIdx < 0) return;
    const layout = computeLayout(template);
    const demoCount = layout.demoItems.length;
    const demographics = {};
    layout.demoItems.forEach((d, idx) => {
      demographics[d.name] = (currentAnswers[idx] || []).map((i) => d.bubbles[i].label).join(",");
    });
    const answers = layout.questions.map((q, idx) =>
      (currentAnswers[demoCount + idx] || []).map((i) => q.bubbles[i].label).join(",")
    );

    const record = {
      id: Date.now(),
      timestamp: new Date().toLocaleString("tr-TR"),
      demographics,
      answers,
    };
    results.push(record);
    photoQueue[activePhotoIdx].saved = true;
    saveState();
    renderQueue();
    toast(`Form #${results.length} sonuçlara eklendi.`);

    // Sıradaki kaydedilmemiş fotoğrafa geç
    const nextIdx = photoQueue.findIndex((p, i) => !p.saved && i !== activePhotoIdx);
    if (nextIdx >= 0) {
      activePhotoIdx = nextIdx;
      renderQueue();
      processActivePhoto(true);
    }
  });

  $("btnBatchProcess").addEventListener("click", () => {
    const pending = photoQueue.filter((p) => !p.saved);
    if (!pending.length) return toast("Kaydedilmemiş fotoğraf yok.");
    const layout = computeLayout(template);
    const demoCount = layout.demoItems.length;
    let added = 0;

    photoQueue.forEach((item) => {
      if (item.saved) return;
      if (!item.corners) item.corners = detectCorners(item.img);
      const warpedImg = warpImageToCanvas(item.img, item.corners);
      const ans = analyzeBubbles(warpedImg);
      const demographics = {};
      layout.demoItems.forEach((d, idx) => {
        demographics[d.name] = (ans[idx] || []).map((i) => d.bubbles[i].label).join(",");
      });
      const answers = layout.questions.map((q, idx) =>
        (ans[demoCount + idx] || []).map((i) => q.bubbles[i].label).join(",")
      );
      results.push({
        id: Date.now() + added,
        timestamp: new Date().toLocaleString("tr-TR"),
        demographics,
        answers,
      });
      item.saved = true;
      added++;
    });

    saveState();
    renderQueue();
    processActivePhoto(false);
    toast(`⚡ ${added} adet anket otomatik okundu ve sonuçlara eklendi!`);
  });

  function getParsedAnswerKey() {
    const raw = (template.answerKey || "").trim().toUpperCase();
    if (!raw) return [];
    return raw.includes(",")
      ? raw.split(",").map((s) => s.trim()).filter(Boolean)
      : raw.replace(/\s+/g, "").split("");
  }

  function evaluateTestRecord(r) {
    const key = getParsedAnswerKey();
    if (template.appMode !== "test" || !key.length) return null;
    let d = 0, y = 0, b = 0;
    key.forEach((ans, idx) => {
      const given = (r.answers[idx] || "").trim().toUpperCase();
      if (!given) b++;
      else if (given === ans) d++;
      else y++;
    });
    const net = Number((d - y / 4).toFixed(2));
    return { d, y, b, net };
  }

  function getFilteredResults() {
    const fField = $("filterField") ? $("filterField").value : "";
    const fVal = $("filterValue") ? $("filterValue").value : "";
    if (!fField || !fVal) return results;
    return results.filter((r) => (r.demographics && r.demographics[fField] === fVal));
  }

  // === SONUÇLAR & ÖZET & EXCEL ===
  function renderResults() {
    $("totalFormsCount").textContent = results.length;
    if (!results.length) {
      $("emptyResults").classList.remove("hidden");
      $("resultsContent").classList.add("hidden");
      $("filterBar").classList.add("hidden");
      return;
    }
    $("emptyResults").classList.add("hidden");
    $("resultsContent").classList.remove("hidden");
    $("filterBar").classList.remove("hidden");

    const demoKeys = Array.from(
      new Set([
        ...(template.demographics || []).filter((d) => d.enabled).map((d) => d.label),
        ...results.flatMap((r) => Object.keys(r.demographics || {})),
      ])
    );

    // Filtre seçeneklerini güncelle
    const fFieldEl = $("filterField");
    const prevField = fFieldEl.value;
    fFieldEl.innerHTML = `<option value="">Tümü (Filtre Yok)</option>`;
    demoKeys.forEach((k) => {
      const opt = document.createElement("option");
      opt.value = k;
      opt.textContent = k;
      fFieldEl.appendChild(opt);
    });
    if (demoKeys.includes(prevField)) fFieldEl.value = prevField;

    const filtered = getFilteredResults();
    $("filterCountInfo").textContent =
      filtered.length !== results.length ? `Gösterilen: ${filtered.length} / ${results.length}` : "";

    const qCount = Math.max(
      Number(template.questionCount) || 0,
      ...results.map((r) => r.answers.length)
    );
    const prefix = template.questionPrefix ?? "S";
    const labels = getOptionLabels();

    // Tablo
    const isTest = template.appMode === "test" && getParsedAnswerKey().length > 0;
    const table = $("resultsTable");
    let thead = `<thead><tr><th>Katılımcı (Anonim)</th>`;
    demoKeys.forEach((k) => (thead += `<th>${k}</th>`));
    if (isTest) thead += `<th>Doğru</th><th>Yanlış</th><th>Boş</th><th>Net</th>`;
    for (let i = 0; i < qCount; i++) thead += `<th>${prefix}${i + 1}</th>`;
    thead += `<th>İşlem</th></tr></thead>`;

    let tbody = `<tbody>`;
    filtered.forEach((r) => {
      const realIdx = results.indexOf(r);
      const score = isTest ? evaluateTestRecord(r) : null;
      tbody += `<tr><td><strong>Form #${realIdx + 1}</strong></td>`;
      demoKeys.forEach((k) => (tbody += `<td>${(r.demographics && r.demographics[k]) || "-"}</td>`));
      if (score) {
        tbody += `<td style="color:#16a34a;font-weight:700">${score.d}</td><td style="color:#dc2626">${score.y}</td><td>${score.b}</td><td style="font-weight:700">${score.net}</td>`;
      }
      for (let i = 0; i < qCount; i++) {
        tbody += `<td>${r.answers[i] || "-"}</td>`;
      }
      tbody += `<td><button class="btn btn-danger" style="padding:4px 8px;font-size:12px" data-del="${realIdx}">Sil</button></td></tr>`;
    });
    tbody += `</tbody>`;
    table.innerHTML = thead + tbody;

    table.querySelectorAll("[data-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        results.splice(Number(btn.dataset.del), 1);
        saveState();
        renderResults();
      });
    });

    // Soru bazlı özet
    const summaryGrid = $("summaryGrid");
    summaryGrid.innerHTML = "";
    const denom = Math.max(1, filtered.length);
    const chartLabels = [];
    const chartData = [];
    for (let i = 0; i < qCount; i++) {
      const counts = {};
      labels.forEach((l) => (counts[l] = 0));
      let blanks = 0;
      filtered.forEach((r) => {
        const val = r.answers[i] || "";
        if (!val) blanks++;
        else {
          val.split(",").forEach((v) => {
            if (counts[v] !== undefined) counts[v]++;
            else counts[v] = 1;
          });
        }
      });
      chartLabels.push(`${prefix}${i + 1}`);
      chartData.push(Math.round(((denom - blanks) / denom) * 100));

      const card = document.createElement("div");
      card.className = "summary-card";
      let html = `<h4>${prefix}${i + 1}</h4>`;
      Object.entries(counts).forEach(([k, v]) => {
        const pct = Math.round((v / denom) * 100);
        html += `<div class="bar-row"><span>${k}</span><div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div><span>${v} (%${pct})</span></div>`;
      });
      if (blanks > 0) {
        const pct = Math.round((blanks / denom) * 100);
        html += `<div class="bar-row"><span>Boş</span><div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:#94a3b8"></div></div><span>${blanks} (%${pct})</span></div>`;
      }
      card.innerHTML = html;
      summaryGrid.appendChild(card);
    }

    // Chart.js interaktif grafik
    if (typeof Chart !== "undefined" && $("resultsChart")) {
      if (window._omrChart) window._omrChart.destroy();
      window._omrChart = new Chart($("resultsChart").getContext("2d"), {
        type: "bar",
        data: {
          labels: chartLabels,
          datasets: [{
            label: "Soru Yanıtlanma Oranı (%)",
            data: chartData,
            backgroundColor: "rgba(79, 70, 229, 0.78)",
            borderRadius: 6,
          }],
        },
        options: {
          responsive: true,
          scales: { y: { beginAtZero: true, max: 100 } },
        },
      });
    }
  }

  $("filterField").addEventListener("change", () => {
    const field = $("filterField").value;
    const valEl = $("filterValue");
    if (!field) {
      valEl.classList.add("hidden");
      valEl.innerHTML = `<option value="">Değer seçin</option>`;
      renderResults();
      return;
    }
    const vals = Array.from(
      new Set(results.map((r) => (r.demographics && r.demographics[field]) || "").filter(Boolean))
    );
    valEl.innerHTML = `<option value="">Tümü</option>`;
    vals.forEach((v) => {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = v;
      valEl.appendChild(opt);
    });
    valEl.classList.remove("hidden");
    renderResults();
  });

  $("filterValue").addEventListener("change", renderResults);

  function buildExportRows() {
    const qCount = Math.max(
      Number(template.questionCount) || 0,
      ...results.map((r) => r.answers.length)
    );
    const prefix = template.questionPrefix ?? "S";
    const demoKeys = Array.from(
      new Set([
        ...(template.demographics || []).filter((d) => d.enabled).map((d) => d.label),
        ...results.flatMap((r) => Object.keys(r.demographics || {})),
      ])
    );
    const isTest = template.appMode === "test" && getParsedAnswerKey().length > 0;
    const rows = results.map((r, idx) => {
      const obj = { Form_No: idx + 1, Tarih: r.timestamp };
      demoKeys.forEach((k) => (obj[k] = (r.demographics && r.demographics[k]) || ""));
      if (isTest) {
        const s = evaluateTestRecord(r);
        obj["Doğru"] = s.d;
        obj["Yanlış"] = s.y;
        obj["Boş"] = s.b;
        obj["Net"] = s.net;
      }
      for (let i = 0; i < qCount; i++) obj[`${prefix}${i + 1}`] = r.answers[i] || "";
      return obj;
    });
    return { rows, qCount, prefix };
  }

  $("btnExportExcel").addEventListener("click", () => {
    if (!results.length) return toast("Dışa aktarılacak veri yok.");
    if (typeof XLSX === "undefined") {
      toast("Excel kütüphanesi yüklenemedi, CSV indiriliyor.");
      $("btnExportCsv").click();
      return;
    }
    const { rows, qCount, prefix } = buildExportRows();
    const labels = getOptionLabels();

    const summaryRows = [];
    for (let i = 0; i < qCount; i++) {
      const s = { Soru: `${prefix}${i + 1}` };
      labels.forEach((l) => (s[l] = 0));
      s["Boş"] = 0;
      results.forEach((r) => {
        const val = r.answers[i] || "";
        if (!val) s["Boş"]++;
        else {
          val.split(",").forEach((v) => {
            s[v] = (s[v] || 0) + 1;
          });
        }
      });
      summaryRows.push(s);
    }

    const wb = XLSX.utils.book_new();
    const wsRaw = XLSX.utils.json_to_sheet(rows);
    const wsSum = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(wb, wsRaw, "Ham Veriler");
    XLSX.utils.book_append_sheet(wb, wsSum, "Özet İstatistik");
    XLSX.writeFile(wb, `${(template.title || "anket-sonuclari").toLowerCase().replace(/\s+/g, "-")}.xlsx`);
    toast("Excel (.xlsx) dosyası indirildi.");
  });

  $("btnExportCsv").addEventListener("click", () => {
    if (!results.length) return toast("Dışa aktarılacak veri yok.");
    const { rows } = buildExportRows();
    const headers = Object.keys(rows[0]);
    const csv = [
      headers.join(";"),
      ...rows.map((r) => headers.map((h) => `"${String(r[h]).replace(/"/g, '""')}"`).join(";")),
    ].join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "anket-sonuclari.csv";
    a.click();
    toast("CSV dosyası indirildi.");
  });

  $("btnExportResultsJson").addEventListener("click", () => {
    if (!results.length) return toast("Yedeklenecek veri yok.");
    const blob = new Blob([JSON.stringify(results, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "anket-sonuclari-yedek.json";
    a.click();
    toast("Sonuç yedeği (.json) indirildi.");
  });

  $("inputImportResultsJson").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!Array.isArray(parsed)) throw new Error("Geçersiz format");
        results = parsed;
        saveState();
        renderResults();
        toast(`${results.length} adet anket sonucu geri yüklendi.`);
      } catch {
        toast("Geçersiz yedek dosyası.");
      }
    };
    reader.readAsText(file);
  });

  $("btnClearResults").addEventListener("click", () => {
    if (!results.length) return;
    if (confirm("Kaydedilmiş tüm anonim anket sonuçları silinsin mi?")) {
      results = [];
      saveState();
      renderResults();
      toast("Tüm sonuçlar temizlendi.");
    }
  });

  // === ÖNİZLEME ÜZERİNDE ELLE YERLEŞTİRME (SÜRÜKLE-BIRAK) ===
  $("btnToggleDrag").addEventListener("click", () => {
    dragMode = !dragMode;
    $("btnToggleDrag").textContent = dragMode ? "✋ Elle Yerleştir: Açık" : "✋ Elle Yerleştir: Kapalı";
    $("btnToggleDrag").classList.toggle("btn-drag-active", dragMode);
    $("dragHint").classList.toggle("hidden", !dragMode);
    previewCanvas.classList.toggle("drag-mode", dragMode);
  });

  $("btnCenterBlocks").addEventListener("click", () => {
    template.headerOffset = { x: 0, y: template.headerOffset?.y || 0 };
    template.demoOffset = { x: 0, y: template.demoOffset?.y || 0 };
    template.questionsOffset = { x: 0, y: template.questionsOffset?.y || 0 };
    saveState();
    renderFormPreview();
    if (activePhotoIdx >= 0) processActivePhoto(false);
    toast("Tüm bloklar yatayda ortalandı.");
  });

  $("btnResetLayout").addEventListener("click", () => {
    template.headerOffset = { x: 0, y: 0 };
    template.demoOffset = { x: 0, y: 0 };
    template.questionsOffset = { x: 0, y: 0 };
    saveState();
    renderFormPreview();
    toast("Form yerleşimi varsayılana sıfırlandı.");
  });

  function getPreviewPos(e) {
    const rect = previewCanvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * PAGE_W,
      y: ((clientY - rect.top) / rect.height) * PAGE_H,
    };
  }

  function onPreviewDown(e) {
    if (!dragMode) return;
    const p = getPreviewPos(e);
    const layout = computeLayout(template);
    const hTop = 85 + layout.hOff.y;
    const hBot = 175 + layout.hOff.y;

    if (p.y >= hTop && p.y <= hBot) {
      activeDragBlock = "headerOffset";
    } else if (layout.demoItems.length > 0 && p.y >= layout.demoTop && p.y <= layout.demoTop + layout.demoBoxH) {
      activeDragBlock = "demoOffset";
    } else if (p.y >= layout.areaTop - 10 && p.y <= layout.areaBottom + 10) {
      activeDragBlock = "questionsOffset";
    } else {
      return;
    }

    e.preventDefault();
    dragStart = p;
    dragOrigOffset = { ...(template[activeDragBlock] || { x: 0, y: 0 }) };
  }

  function onPreviewMove(e) {
    if (!activeDragBlock) return;
    e.preventDefault();
    const p = getPreviewPos(e);
    let nx = Math.max(-60, Math.min(60, Math.round(dragOrigOffset.x + (p.x - dragStart.x))));
    let ny = Math.max(-120, Math.min(450, Math.round(dragOrigOffset.y + (p.y - dragStart.y))));

    // Canva tarzı merkeze mıknatıslanma (snap)
    activeGuides.vCenter = false;
    activeGuides.hCenter = false;
    if (Math.abs(nx) <= 9) {
      nx = 0;
      activeGuides.vCenter = true;
    }
    if (Math.abs(ny) <= 9) {
      ny = 0;
      activeGuides.hCenter = true;
    }

    template[activeDragBlock] = { x: nx, y: ny };
    renderFormPreview();
  }

  function onPreviewUp() {
    if (!activeDragBlock) return;
    activeDragBlock = null;
    activeGuides.vCenter = false;
    activeGuides.hCenter = false;
    renderFormPreview();
    saveState();
    if (activePhotoIdx >= 0) processActivePhoto(false);
  }

  previewCanvas.addEventListener("mousedown", onPreviewDown);
  window.addEventListener("mousemove", onPreviewMove);
  window.addEventListener("mouseup", onPreviewUp);
  previewCanvas.addEventListener("touchstart", onPreviewDown, { passive: false });
  window.addEventListener("touchmove", onPreviewMove, { passive: false });
  window.addEventListener("touchend", onPreviewUp);

  // === BAŞLANGIÇ ===
  syncInputsFromTemplate();
  renderDemoList();
  saveState();
  renderFormPreview();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
})();
