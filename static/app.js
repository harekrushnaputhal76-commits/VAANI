(() => {
  const SAMPLE_TEXT = `India's digital public infrastructure has transformed how millions of citizens access banking, identity, and healthcare every day.
Built on open protocols like Unified Payments Interface, small street vendors and large enterprises alike settle transactions in seconds.
When a reader pauses on an unfamiliar economic term, an artificial intelligence tutor can immediately clarify the concept in plain language.
This combination of natural Indian-accented English narration and instant line-by-line explanation makes complex documents effortless to understand.`;

  const state = {
    lines: [],
    currentIndex: 0,
    isPlaying: false,
    speed: 1.0,
    voice: "en-IN-NeerjaNeural",
    apiKey: localStorage.getItem("vaani_openrouter_key") || "",
    apiBase: (localStorage.getItem("vaani_api_base") || "").replace(/\/+$/, ""),
    audioCache: new Map(), // key: `${voice}::${index}` -> objectURL
    activeAudioKey: null,
    explainCache: new Map(), // key: index -> explanation string
  };

  const audio = new Audio();
  audio.preservesPitch = true;

  // Elements
  const sourceView = document.getElementById("sourceView");
  const readerView = document.getElementById("readerView");
  const playerBar = document.getElementById("playerBar");
  const btnNewDoc = document.getElementById("btnNewDoc");
  const btnApiKey = document.getElementById("btnApiKey");
  const apiKeyDot = document.getElementById("apiKeyDot");
  const themeBtns = document.querySelectorAll(".theme-btn");
  const sourceStatus = document.getElementById("sourceStatus");

  const tabBtns = document.querySelectorAll(".tab-btn");
  const panels = {
    file: document.getElementById("panelFile"),
    text: document.getElementById("panelText"),
    url: document.getElementById("panelUrl"),
  };

  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("fileInput");
  const pasteInput = document.getElementById("pasteInput");
  const btnReadText = document.getElementById("btnReadText");
  const urlInput = document.getElementById("urlInput");
  const btnFetchUrl = document.getElementById("btnFetchUrl");
  const btnLoadSample = document.getElementById("btnLoadSample");

  const docBadge = document.getElementById("docBadge");
  const docTitle = document.getElementById("docTitle");
  const docLineCount = document.getElementById("docLineCount");
  const linesContainer = document.getElementById("linesContainer");

  const voiceSelect = document.getElementById("voiceSelect");
  const lineCounter = document.getElementById("lineCounter");
  const btnPrev = document.getElementById("btnPrev");
  const btnPlayPause = document.getElementById("btnPlayPause");
  const playPauseIcon = document.getElementById("playPauseIcon");
  const btnNext = document.getElementById("btnNext");
  const speedSlider = document.getElementById("speedSlider");
  const speedReadout = document.getElementById("speedReadout");
  const speedPills = document.querySelectorAll(".speed-pill");
  const progressTrack = document.getElementById("progressTrack");
  const progressFill = document.getElementById("progressFill");
  const btnExplainNow = document.getElementById("btnExplainNow");

  const autoExplainToggle = document.getElementById("autoExplainToggle");
  const aiQuoteBox = document.getElementById("aiQuoteBox");
  const aiQuoteText = document.getElementById("aiQuoteText");
  const aiBody = document.getElementById("aiBody");
  const aiFollowupForm = document.getElementById("aiFollowupForm");
  const aiFollowupInput = document.getElementById("aiFollowupInput");

  const apiKeyDialog = document.getElementById("apiKeyDialog");
  const apiKeyForm = document.getElementById("apiKeyForm");
  const apiKeyInput = document.getElementById("apiKeyInput");
  const apiBaseInput = document.getElementById("apiBaseInput");
  const btnCloseModal = document.getElementById("btnCloseModal");
  const btnClearKey = document.getElementById("btnClearKey");

  function apiUrl(path) {
    return `${state.apiBase}${path}`;
  }

  function updateApiKeyIndicator(hasServerKey = false) {
    apiKeyDot.classList.toggle("connected", Boolean(state.apiKey) || hasServerKey);
  }

  fetch(apiUrl("/api/config"))
    .then((r) => (r.ok ? r.json() : {}))
    .then((cfg) => updateApiKeyIndicator(Boolean(cfg.has_server_key)))
    .catch(() => updateApiKeyIndicator(false));

  function showStatus(msg, isError = false) {
    sourceStatus.textContent = msg;
    sourceStatus.hidden = false;
    sourceStatus.style.borderStyle = isError ? "solid" : "dashed";
  }

  function clearStatus() {
    sourceStatus.hidden = true;
    sourceStatus.textContent = "";
  }

  // Tab Switching
  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      tabBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      Object.entries(panels).forEach(([key, panel]) => {
        panel.hidden = key !== target;
        panel.classList.toggle("active", key === target);
      });
      clearStatus();
    });
  });

  // File Upload & Drag-and-Drop
  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });

  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("drag-over");
  });

  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("drag-over");
  });

  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("drag-over");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileUpload(file);
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) handleFileUpload(file);
    fileInput.value = "";
  });

  async function handleFileUpload(file) {
    clearStatus();
    const isPdf = file.name.toLowerCase().endsWith(".pdf");
    const endpoint = isPdf ? "/api/extract/pdf" : "/api/extract/image";
    showStatus(isPdf ? `Extracting text from ${file.name}...` : `Reading text from photo ${file.name}...`);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("api_key", state.apiKey);

    try {
      const res = await fetch(apiUrl(endpoint), { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Extraction failed");
      loadDocument(data);
    } catch (err) {
      showStatus(err.message, true);
    }
  }

  btnReadText.addEventListener("click", async () => {
    const text = pasteInput.value.trim();
    if (!text) return showStatus("Please paste or type some English text first.", true);
    clearStatus();
    showStatus("Preparing document...");
    try {
      const res = await fetch(apiUrl("/api/extract/text"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, title: "Pasted Text" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to process text");
      loadDocument(data);
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  btnFetchUrl.addEventListener("click", async () => {
    const url = urlInput.value.trim();
    if (!url) return showStatus("Please enter a web page URL.", true);
    clearStatus();
    showStatus("Fetching page content...");
    try {
      const res = await fetch(apiUrl("/api/extract/url"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to fetch URL");
      loadDocument(data);
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  btnLoadSample.addEventListener("click", async () => {
    pasteInput.value = SAMPLE_TEXT;
    clearStatus();
    try {
      const res = await fetch(apiUrl("/api/extract/text"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: SAMPLE_TEXT,
          title: "Digital Public Infrastructure in India",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to load sample");
      loadDocument(data);
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  function revokeAllAudio() {
    for (const url of state.audioCache.values()) {
      URL.revokeObjectURL(url);
    }
    state.audioCache.clear();
    state.activeAudioKey = null;
  }

  function loadDocument(data) {
    stopAudio();
    revokeAllAudio();
    state.explainCache.clear();

    state.lines = data.lines || [];
    state.currentIndex = 0;

    docBadge.textContent = (data.source_type || "TEXT").toUpperCase();
    docTitle.textContent = data.title || "Untitled Document";
    docLineCount.textContent = `${state.lines.length} line${state.lines.length === 1 ? "" : "s"}`;

    renderLines();
    updateProgressUI();

    sourceView.hidden = true;
    readerView.hidden = false;
    playerBar.hidden = false;
    btnNewDoc.hidden = false;

    aiQuoteBox.hidden = true;
    aiFollowupForm.hidden = true;
    aiBody.innerHTML = `<div class="ai-empty"><p>Press <strong>Play</strong> to listen in Indian English. Pause anytime—or click <strong>Explain</strong> on any line—for an AI breakdown.</p></div>`;
  }

  function renderLines() {
    linesContainer.innerHTML = "";
    state.lines.forEach((lineObj, idx) => {
      const row = document.createElement("div");
      row.className = "line-item";
      row.dataset.index = String(idx);
      row.setAttribute("role", "listitem");

      const num = document.createElement("span");
      num.className = "line-num";
      num.textContent = String(idx + 1).padStart(2, "0");

      const textEl = document.createElement("span");
      textEl.className = "line-text";
      textEl.textContent = lineObj.text;

      const explainBtn = document.createElement("button");
      explainBtn.type = "button";
      explainBtn.className = "line-explain-btn";
      explainBtn.textContent = "Explain";
      explainBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.currentIndex = idx;
        highlightActiveLine(false);
        updateProgressUI();
        explainLine(idx);
      });

      row.addEventListener("click", () => {
        playLine(idx, true);
      });

      row.append(num, textEl, explainBtn);
      linesContainer.appendChild(row);
    });
    highlightActiveLine(false);
  }

  function highlightActiveLine(shouldScroll = true) {
    const items = linesContainer.querySelectorAll(".line-item");
    items.forEach((el, idx) => {
      const isActive = idx === state.currentIndex;
      el.classList.toggle("active", isActive);
      el.classList.toggle("playing", isActive && state.isPlaying);
      if (isActive && shouldScroll) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  }

  function updateProgressUI() {
    const total = state.lines.length;
    const current = total ? state.currentIndex + 1 : 0;
    lineCounter.textContent = `Line ${current} / ${total}`;
    const pct = total ? (current / total) * 100 : 0;
    progressFill.style.width = `${pct}%`;
    playPauseIcon.textContent = state.isPlaying ? "⏸" : "▶";
    btnPlayPause.setAttribute("aria-label", state.isPlaying ? "Pause" : "Play");
  }

  async function fetchLineAudioUrl(index) {
    if (index < 0 || index >= state.lines.length) return null;
    const key = `${state.voice}::${index}`;
    if (state.audioCache.has(key)) return state.audioCache.get(key);

    const res = await fetch(apiUrl("/api/tts"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: state.lines[index].text,
        voice: state.voice,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || "TTS synthesis failed");
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    state.audioCache.set(key, url);
    return url;
  }

  function prefetchNext(index) {
    if (index + 1 < state.lines.length) {
      fetchLineAudioUrl(index + 1).catch(() => {});
    }
  }

  async function playLine(index, restart = false) {
    if (!state.lines.length) return;
    if (index < 0 || index >= state.lines.length) {
      stopAudio();
      return;
    }

    const key = `${state.voice}::${index}`;
    const isSameLoaded = state.activeAudioKey === key && audio.src && !restart;

    state.currentIndex = index;
    state.isPlaying = true;
    highlightActiveLine(true);
    updateProgressUI();

    try {
      if (!isSameLoaded) {
        const url = await fetchLineAudioUrl(index);
        // Check if user paused or switched lines while fetching
        if (!state.isPlaying || state.currentIndex !== index) return;
        audio.src = url;
        state.activeAudioKey = key;
      }
      audio.playbackRate = state.speed;
      audio.preservesPitch = true;
      await audio.play();
      prefetchNext(index);
    } catch (err) {
      state.isPlaying = false;
      highlightActiveLine(false);
      updateProgressUI();
      console.error(err);
    }
  }

  function pauseAudio(triggerExplain = true) {
    audio.pause();
    state.isPlaying = false;
    highlightActiveLine(false);
    updateProgressUI();

    if (triggerExplain && autoExplainToggle.checked && state.lines.length) {
      explainLine(state.currentIndex);
    }
  }

  function stopAudio() {
    audio.pause();
    audio.removeAttribute("src");
    state.isPlaying = false;
    state.activeAudioKey = null;
    highlightActiveLine(false);
    updateProgressUI();
  }

  audio.addEventListener("ended", () => {
    if (state.currentIndex + 1 < state.lines.length) {
      playLine(state.currentIndex + 1, true);
    } else {
      state.isPlaying = false;
      highlightActiveLine(false);
      updateProgressUI();
    }
  });

  btnPlayPause.addEventListener("click", () => {
    if (!state.lines.length) return;
    if (state.isPlaying) {
      pauseAudio(true);
    } else {
      playLine(state.currentIndex, false);
    }
  });

  btnPrev.addEventListener("click", () => {
    if (!state.lines.length) return;
    const prevIdx = Math.max(0, state.currentIndex - 1);
    playLine(prevIdx, true);
  });

  btnNext.addEventListener("click", () => {
    if (!state.lines.length) return;
    const nextIdx = Math.min(state.lines.length - 1, state.currentIndex + 1);
    playLine(nextIdx, true);
  });

  progressTrack.addEventListener("click", (e) => {
    if (!state.lines.length) return;
    const rect = progressTrack.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const targetIdx = Math.min(state.lines.length - 1, Math.floor(ratio * state.lines.length));
    playLine(targetIdx, true);
  });

  function setSpeed(val) {
    const speed = Math.min(2.5, Math.max(0.5, Number(val) || 1));
    state.speed = speed;
    audio.playbackRate = speed;
    audio.preservesPitch = true;
    speedSlider.value = String(speed);
    speedReadout.textContent = `${speed.toFixed(2)}x`;

    speedPills.forEach((pill) => {
      pill.classList.toggle("active", Math.abs(Number(pill.dataset.speed) - speed) < 0.01);
    });
  }

  speedSlider.addEventListener("input", (e) => setSpeed(e.target.value));
  speedPills.forEach((pill) => {
    pill.addEventListener("click", () => setSpeed(pill.dataset.speed));
  });

  voiceSelect.addEventListener("change", () => {
    state.voice = voiceSelect.value;
    if (state.isPlaying) {
      playLine(state.currentIndex, true);
    }
  });

  btnNewDoc.addEventListener("click", () => {
    stopAudio();
    readerView.hidden = true;
    playerBar.hidden = true;
    btnNewDoc.hidden = true;
    sourceView.hidden = false;
    clearStatus();
  });

  // AI Explanation
  function escapeHtml(str) {
    return str
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function formatAiText(raw) {
    const safe = escapeHtml(raw);
    const withBold = safe.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    return withBold
      .split(/\n{2,}/)
      .map((para) => `<p>${para.replaceAll("\n", "<br>")}</p>`)
      .join("");
  }

  async function explainLine(index, question = "") {
    if (!state.lines[index]) return;
    const lineText = state.lines[index].text;
    const prevText = index > 0 ? state.lines[index - 1].text : "";
    const nextText = index + 1 < state.lines.length ? state.lines[index + 1].text : "";

    aiQuoteBox.hidden = false;
    aiQuoteText.textContent = lineText;
    aiFollowupForm.hidden = false;

    if (!question && state.explainCache.has(index)) {
      aiBody.innerHTML = `<div class="ai-content">${formatAiText(state.explainCache.get(index))}</div>`;
      return;
    }

    aiBody.innerHTML = `<p class="ai-loading">Analyzing line with OpenRouter AI...</p>`;

    try {
      const res = await fetch(apiUrl("/api/ai/explain"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          line: lineText,
          prev_line: prevText,
          next_line: nextText,
          question,
          api_key: state.apiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not explain line");

      if (!question && !data.fallback) {
        state.explainCache.set(index, data.explanation);
      }
      aiBody.innerHTML = `<div class="ai-content">${formatAiText(data.explanation)}</div>`;
    } catch (err) {
      aiBody.innerHTML = `<div class="ai-content"><p><strong>Note:</strong> ${escapeHtml(err.message)} Playback continues normally.</p></div>`;
    }
  }

  btnExplainNow.addEventListener("click", () => {
    if (state.lines.length) {
      explainLine(state.currentIndex);
    }
  });

  aiFollowupForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = aiFollowupInput.value.trim();
    if (!q || !state.lines.length) return;
    aiFollowupInput.value = "";
    explainLine(state.currentIndex, q);
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (readerView.hidden) return;
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (e.code === "Space") {
      e.preventDefault();
      btnPlayPause.click();
    } else if (e.code === "ArrowUp") {
      e.preventDefault();
      btnPrev.click();
    } else if (e.code === "ArrowDown") {
      e.preventDefault();
      btnNext.click();
    } else if (e.key === "e" || e.key === "E") {
      e.preventDefault();
      explainLine(state.currentIndex);
    }
  });

  // API Key & Backend URL Modal
  btnApiKey.addEventListener("click", () => {
    apiKeyInput.value = state.apiKey;
    apiBaseInput.value = state.apiBase;
    apiKeyDialog.showModal();
  });

  btnCloseModal.addEventListener("click", () => apiKeyDialog.close());

  apiKeyDialog.addEventListener("click", (e) => {
    if (e.target === apiKeyDialog) apiKeyDialog.close();
  });

  btnClearKey.addEventListener("click", () => {
    state.apiKey = "";
    state.apiBase = "";
    localStorage.removeItem("vaani_openrouter_key");
    localStorage.removeItem("vaani_api_base");
    apiKeyInput.value = "";
    apiBaseInput.value = "";
    updateApiKeyIndicator();
    apiKeyDialog.close();
  });

  apiKeyForm.addEventListener("submit", (e) => {
    e.preventDefault();
    state.apiKey = apiKeyInput.value.trim();
    state.apiBase = apiBaseInput.value.trim().replace(/\/+$/, "");
    if (state.apiKey) {
      localStorage.setItem("vaani_openrouter_key", state.apiKey);
    } else {
      localStorage.removeItem("vaani_openrouter_key");
    }
    if (state.apiBase) {
      localStorage.setItem("vaani_api_base", state.apiBase);
    } else {
      localStorage.removeItem("vaani_api_base");
    }
    updateApiKeyIndicator();
    apiKeyDialog.close();
  });

  function applyTheme(theme) {
    const valid = ["light", "sepia", "dark", "black"];
    const next = valid.includes(theme) ? theme : "light";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("vaani_theme", next);
    themeBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.theme === next);
    });
  }

  themeBtns.forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.theme));
  });

  applyTheme(localStorage.getItem("vaani_theme") || "light");

  updateApiKeyIndicator();
})();
