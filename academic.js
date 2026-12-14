const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const motionState = {
  paused: reducedMotion.matches
};

function setupMotionPreference() {
  const handlePreferenceChange = (event) => {
    motionState.paused = event.matches;
    window.dispatchEvent(new CustomEvent("motionchange", { detail: { paused: motionState.paused } }));
  };

  if (typeof reducedMotion.addEventListener === "function") {
    reducedMotion.addEventListener("change", handlePreferenceChange);
  } else if (typeof reducedMotion.addListener === "function") {
    reducedMotion.addListener(handlePreferenceChange);
  }
}

function setupSectionDock() {
  const dock = document.querySelector(".section-dock");
  const toggle = document.querySelector(".section-dock-toggle");
  const header = document.querySelector(".site-header");
  if (!dock || !toggle || !header) return;
  const updateHeaderHeight = () => {
    document.documentElement.style.setProperty("--header-height", `${header.getBoundingClientRect().height}px`);
  };
  updateHeaderHeight();
  if ("ResizeObserver" in window) new ResizeObserver(updateHeaderHeight).observe(header);
  else window.addEventListener("resize", updateHeaderHeight);
  toggle.addEventListener("click", () => {
    const pinned = dock.classList.toggle("is-pinned");
    toggle.setAttribute("aria-pressed", String(pinned));
    toggle.setAttribute("aria-label", pinned ? "Unpin section navigation" : "Pin section navigation");
    toggle.title = pinned ? "Unpin section navigation" : "Pin section navigation";
  });
}

function setupTextReveal() {
  const targets = [...document.querySelectorAll("[data-text-reveal]")];
  if (!targets.length || reducedMotion.matches || !("IntersectionObserver" in window)) return;

  let observer;
  const show = (target, animate = true) => {
    target.classList.remove("text-reveal-pending");
    if (animate) target.classList.add("text-reveal-visible");
    observer?.unobserve(target);
  };

  try {
    observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) show(entry.target);
      });
    }, { rootMargin: "0px 0px -28% 0px", threshold: 0.1 });

    targets.forEach((target) => {
      const rect = target.getBoundingClientRect();
      // Reveal text already in the reading area immediately; keep distant headings quiet.
      if (rect.top < window.innerHeight * .72 && rect.bottom > 0) {
        target.classList.add("text-reveal-visible");
      } else {
        target.classList.add("text-reveal-pending");
        observer.observe(target);
      }
    });

    window.addEventListener("motionchange", (event) => {
      if (!event.detail.paused) return;
      targets.forEach((target) => show(target, false));
      observer.disconnect();
    });
  } catch (_) {
    observer?.disconnect();
    targets.forEach((target) => target.classList.remove("text-reveal-pending"));
  }
}

// The display type grows slightly more substantial as a heading approaches the reader.
function setupEditorialTypography() {
  const headings = [...document.querySelectorAll("#hero-title, .section-heading h2")];
  let frame = null;

  const update = () => {
    frame = null;
    if (motionState.paused) {
      headings.forEach((heading) => heading.style.removeProperty("--editorial-weight"));
      return;
    }
    headings.forEach((heading) => {
      const rect = heading.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) return;
      const progress = Math.max(0, Math.min(1, 1 - rect.top / window.innerHeight));
      heading.style.setProperty("--editorial-weight", String(Math.round(380 + progress * 180)));
    });
  };
  const schedule = () => {
    if (frame === null) frame = requestAnimationFrame(update);
  };
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  window.addEventListener("motionchange", schedule);
  schedule();
}

// Resolve content images whenever they return to the viewport.
function setupImagePixelReveal() {
  if (!("IntersectionObserver" in window)) return;

  const images = [...document.querySelectorAll(
    ".hero-portrait img, .publication-image img, .journey-mobile-frame .journey-mobile-scene"
  )];
  const active = new Map();
  const waiting = new WeakSet();
  let played = new WeakSet();
  const visible = new WeakSet();
  const steps = [8, 16, 32, 48, 96, 144];
  const interval = 110;
  let observer;

  const finish = (image) => {
    const state = active.get(image);
    if (!state) return;
    cancelAnimationFrame(state.frame);
    state.canvas.remove();
    image.classList.remove("image-is-revealing");
    active.delete(image);
  };

  const start = (image) => {
    if (motionState.paused || active.has(image) || played.has(image) || !image.naturalWidth) return;
    const frame = image.parentElement;
    if (!frame || !frame.clientWidth || !frame.clientHeight) return;
    const canvas = document.createElement("canvas");
    canvas.className = "image-pixel-reveal";
    canvas.setAttribute("aria-hidden", "true");
    let context;
    try { context = canvas.getContext("2d"); } catch (_) { observer.unobserve(image); return; }
    if (!context) { observer.unobserve(image); return; }

    const draw = (width) => {
      const box = image.getBoundingClientRect();
      const frameBox = frame.getBoundingClientRect();
      if (!box.width || !box.height) throw new Error("Image has no size");
      canvas.style.left = `${box.left - frameBox.left - frame.clientLeft}px`;
      canvas.style.top = `${box.top - frameBox.top - frame.clientTop}px`;
      canvas.style.width = `${box.width}px`;
      canvas.style.height = `${box.height}px`;
      if (canvas.isConnected) {
        const overlay = canvas.getBoundingClientRect();
        canvas.style.left = `${parseFloat(canvas.style.left) + box.left - overlay.left}px`;
        canvas.style.top = `${parseFloat(canvas.style.top) + box.top - overlay.top}px`;
      }
      canvas.width = width;
      canvas.height = Math.max(1, Math.round(width * box.height / box.width));
      context.imageSmoothingEnabled = false;

      const fit = getComputedStyle(image).objectFit;
      if (fit === "cover") {
        const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
        const cropWidth = canvas.width / scale;
        const cropHeight = canvas.height / scale;
        const x = (image.naturalWidth - cropWidth) / 2;
        const y = image.classList.contains("journey-mobile-scene--top") ? 0 : (image.naturalHeight - cropHeight) / 2;
        context.drawImage(image, x, y, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
      } else if (fit === "contain") {
        const scale = Math.min(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
        const drawWidth = image.naturalWidth * scale;
        const drawHeight = image.naturalHeight * scale;
        context.drawImage(image, (canvas.width - drawWidth) / 2, (canvas.height - drawHeight) / 2, drawWidth, drawHeight);
      } else {
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
      }
    };
    try {
      draw(steps[0]);
      frame.appendChild(canvas);
      draw(steps[0]);
      image.classList.add("image-is-revealing");
      played.add(image);
      const state = { canvas, frame: null, startedAt: null, lastStep: 0 };
      active.set(image, state);
      const tick = (time) => {
        if (motionState.paused || !canvas.isConnected) return finish(image);
        if (state.startedAt === null) state.startedAt = time;
        const step = Math.floor((time - state.startedAt) / interval);
        if (step >= steps.length) return finish(image);
        if (step !== state.lastStep) {
          try { draw(steps[step]); } catch (_) { return finish(image); }
          state.lastStep = step;
        }
        state.frame = requestAnimationFrame(tick);
      };
      state.frame = requestAnimationFrame(tick);
    } catch (_) {
      canvas.remove();
      image.classList.remove("image-is-revealing");
      observer.unobserve(image);
    }
  };

  observer = new IntersectionObserver((entries) => {
    entries.forEach(({ target: image, isIntersecting, intersectionRatio }) => {
      if (!isIntersecting) {
        visible.delete(image);
        played.delete(image);
        finish(image);
        return;
      }
      if (intersectionRatio < .15) {
        visible.delete(image);
        return;
      }
      visible.add(image);
      if (motionState.paused || played.has(image)) return;
      if (image.complete) {
        if (image.naturalWidth) start(image);
        else observer.unobserve(image);
      } else if (!waiting.has(image)) {
        waiting.add(image);
        image.addEventListener("load", () => {
          waiting.delete(image);
          if (visible.has(image)) start(image);
        }, { once: true });
        image.addEventListener("error", () => observer.unobserve(image), { once: true });
      }
    });
  }, { threshold: [0, .15] });
  if (!motionState.paused) images.forEach((image) => observer.observe(image));
  window.addEventListener("motionchange", (event) => {
    if (event.detail.paused) {
      observer.disconnect();
      [...active.keys()].forEach(finish);
      played = new WeakSet();
    } else {
      images.forEach((image) => observer.observe(image));
    }
  });
}

function setupNavigation() {
  const links = [...document.querySelectorAll(".section-nav a[href^='#']")];
  const sections = links.map((link) => document.querySelector(link.getAttribute("href")));
  const listeners = new AbortController();
  let frame = null;

  const updateActiveSection = () => {
    frame = null;
    const headerHeight = document.querySelector(".site-header")?.getBoundingClientRect().height || 0;
    const readingLine = headerHeight + window.innerHeight * .25;
    let active = 0;
    sections.forEach((section, index) => {
      if (section && section.getBoundingClientRect().top <= readingLine) active = index;
    });
    // Contact can be shorter than the viewport, so include it at the page end.
    if (sections.at(-1) && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
      active = sections.length - 1;
    }
    links.forEach((link, index) => {
      const current = index === active;
      link.classList.toggle("is-current", current);
      if (current) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  };
  const scheduleUpdate = () => {
    if (frame === null) frame = requestAnimationFrame(updateActiveSection);
  };
  window.addEventListener("scroll", scheduleUpdate, { passive: true, signal: listeners.signal });
  window.addEventListener("resize", scheduleUpdate, { signal: listeners.signal });
  scheduleUpdate();

  return {
    destroy() {
      listeners.abort();
      if (frame !== null) cancelAnimationFrame(frame);
    }
  };
}

function setupPublicationMetrics() {
  const numberFormatter = new Intl.NumberFormat("en-US");
  const repositories = [...document.querySelectorAll("[data-repo]")];
  const papers = [...document.querySelectorAll("[data-scholar-paper]")];
  const refreshInterval = 10 * 60 * 1000;
  let lastRefresh = 0;
  let refreshInProgress = false;

  const setLoading = (element) => {
    element.classList.remove("is-live", "is-unavailable");
    element.classList.add("is-loading");
    element.setAttribute("aria-busy", "true");
  };

  const setLiveValue = (element, outputSelector, value, source, sourceUpdatedAt = null) => {
    const output = element.querySelector(outputSelector);
    if (!output || !Number.isFinite(value)) throw new TypeError(`Invalid ${source} metric`);
    output.textContent = numberFormatter.format(value);
    element.classList.remove("is-loading", "is-unavailable");
    element.classList.add("is-live");
    element.removeAttribute("aria-busy");
    const updatedAt = sourceUpdatedAt
      ? new Date(sourceUpdatedAt).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" })
      : new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    element.title = `${source} · updated ${updatedAt}`;
  };

  const setUnavailable = (element, outputSelector, source) => {
    const output = element.querySelector(outputSelector);
    if (output) output.textContent = "—";
    element.classList.remove("is-loading", "is-live");
    element.classList.add("is-unavailable");
    element.removeAttribute("aria-busy");
    element.title = `${source} live data is temporarily unavailable`;
  };

  const fetchJson = async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...options.headers
      }
    });
    if (!response.ok) throw new Error(`Metric request failed with ${response.status}`);
    return response.json();
  };

  const refreshRepository = async (element) => {
    setLoading(element);
    try {
      const repository = await fetchJson(`https://api.github.com/repos/${element.dataset.repo}?_=${Date.now()}`, {
        headers: { Accept: "application/vnd.github+json" }
      });
      setLiveValue(element, "[data-star-count]", repository.stargazers_count, "GitHub");
    } catch {
      setUnavailable(element, "[data-star-count]", "GitHub");
    }
  };

  const refreshScholarPapers = async () => {
    papers.forEach(setLoading);
    try {
      const scholarData = await fetchJson(`./assets/scholar-metrics.json?_=${Date.now()}`);
      papers.forEach((element) => {
        const paper = scholarData.papers?.[element.dataset.scholarPaper];
        setLiveValue(element, "[data-citation-count]", paper?.citations, "Google Scholar", scholarData.updatedAt);
      });
    } catch {
      papers.forEach((element) => setUnavailable(element, "[data-citation-count]", "Google Scholar"));
    }
  };

  const refreshAll = async () => {
    if (refreshInProgress || document.hidden) return;
    refreshInProgress = true;
    await Promise.all([
      ...repositories.map(refreshRepository),
      refreshScholarPapers()
    ]);
    lastRefresh = Date.now();
    refreshInProgress = false;
  };

  refreshAll();
  window.setInterval(refreshAll, refreshInterval);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastRefresh >= refreshInterval) refreshAll();
  });
}

const rlWorldPalette = {
  paper: [245, 240, 229],
  paperAlt: [237, 232, 220],
  ink: [29, 40, 36],
  grid: [102, 118, 109],
  wall: [39, 90, 74],
  agent: [23, 55, 47],
  trail: [109, 143, 161],
  reward: [214, 168, 77],
  hazard: [167, 70, 57],
  light: [255, 250, 236]
};

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function colorString(color, alpha = 1) {
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let output = state;
    output = Math.imul(output ^ (output >>> 15), output | 1);
    output ^= output + Math.imul(output ^ (output >>> 7), output | 61);
    return ((output ^ (output >>> 14)) >>> 0) / 4294967296;
  };
}


function setupWorldBackground() {
  const canvas = document.querySelector("[data-world-background]");
  const context = canvas?.getContext("2d", { alpha: false });
  if (!canvas || !context) return;

  let columns = 19;
  let rows = 14;
  let start = { x: 2, y: 11 };
  let goal = { x: 16, y: 2 };
  const actions = [
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 }
  ];
  let wallCells = [];
  let hazardCells = [];
  let checkpointCells = [];
  let walls = new Set();
  let hazards = new Set();
  let checkpointBits = new Map();
  const qValues = new Map();
  const random = createRandom(97277);

  let pixelSize = 4;
  let width = 1;
  let height = 1;
  let cellSize = 12;
  let originX = 0;
  let originY = 0;
  let elapsed = 0;
  let lastFrame = performance.now();
  let lastDraw = 0;
  let needsDraw = true;
  let pageVisible = document.visibilityState !== "hidden";
  let pointerCanvasX = -1;
  let pointerCanvasY = -1;
  let hoveredCell = null;
  let agent = { ...start };
  let checkpointMask = 0;
  let lastAction = 1;
  let trail = [{ ...start }];
  let episode = 1;
  let successes = 0;
  let episodeSteps = 0;
  let nextStepAt = .6;
  let pendingReset = false;
  let statusMessage = "";
  let statusUntil = 0;

  function buildWorld(nextColumns, nextRows) {
    columns = nextColumns;
    rows = nextRows;
    start = { x: 2, y: rows - 3 };
    goal = { x: columns - 3, y: 2 };

    const wallKeys = new Set();
    const addWall = (x, y) => {
      const cell = { x, y };
      const inside = x > 0 && x < columns - 1 && y >= 0 && y < rows;
      if (!inside || isGoal(cell) || (x === start.x && y === start.y)) return;
      wallKeys.add(`${x},${y}`);
    };
    const addVertical = (x, fromY, toY) => {
      for (let y = fromY; y <= toY; y += 1) addWall(x, y);
    };
    const addHorizontal = (y, fromX, toX) => {
      for (let x = fromX; x <= toX; x += 1) addWall(x, y);
    };

    const firstX = Math.round(columns * .22);
    const secondX = Math.round(columns * .38);
    const thirdX = Math.round(columns * .69);
    const fourthX = Math.round(columns * .86);
    addVertical(firstX, 0, Math.floor(rows * .28));
    addVertical(firstX, Math.ceil(rows * .62), rows - 3);
    addHorizontal(Math.round(rows * .27), Math.round(columns * .37), Math.round(columns * .58));
    addVertical(secondX, Math.round(rows * .54), rows - 1);
    addHorizontal(Math.round(rows * .49), Math.round(columns * .52), Math.round(columns * .81));
    addVertical(thirdX, 0, Math.floor(rows * .3));
    addVertical(fourthX, Math.round(rows * .64), rows - 2);
    addHorizontal(Math.round(rows * .76), Math.round(columns * .53), Math.round(columns * .68));

    wallCells = [...wallKeys].map((key) => key.split(",").map(Number));
    walls = new Set(wallKeys);

    const checkpointCandidates = [
      [Math.round(columns * .3), rows - 5],
      [Math.round(columns * .48), Math.round(rows * .43)],
      [Math.round(columns * .76), Math.round(rows * .36)]
    ];
    checkpointCells = checkpointCandidates.filter(([x, y], index, entries) => {
      const key = `${x},${y}`;
      const cell = { x, y };
      return !walls.has(key)
        && !isGoal(cell)
        && !(x === start.x && y === start.y)
        && entries.findIndex(([entryX, entryY]) => entryX === x && entryY === y) === index;
    });
    checkpointBits = new Map(checkpointCells.map(([x, y], index) => [`${x},${y}`, 1 << index]));

    const hazardCandidates = [
      [Math.round(columns * .14), Math.round(rows * .34)],
      [Math.round(columns * .52), Math.round(rows * .6)],
      [Math.round(columns * .74), Math.round(rows * .68)]
    ];
    hazardCells = hazardCandidates.filter(([x, y]) => {
      const cell = { x, y };
      const key = cellKey(cell);
      return !walls.has(key)
        && !checkpointBits.has(key)
        && !isGoal(cell)
        && !(x === start.x && y === start.y);
    });
    hazards = new Set(hazardCells.map(([x, y]) => `${x},${y}`));

    qValues.clear();
    agent = { ...start };
    checkpointMask = 0;
    trail = [{ ...start }];
    episode = 1;
    successes = 0;
    episodeSteps = 0;
    pendingReset = false;
    statusMessage = "";
    nextStepAt = elapsed + .5;
    pretrain();
  }

  function cellKey(cell) {
    return `${cell.x},${cell.y}`;
  }

  function valuesFor(cell, mask = checkpointMask) {
    const key = `${cellKey(cell)}|${mask}`;
    if (!qValues.has(key)) qValues.set(key, [0, 0, 0, 0]);
    return qValues.get(key);
  }

  function isGoal(cell) {
    return cell.x === goal.x && cell.y === goal.y;
  }

  function pageProgress() {
    const documentHeight = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
    return clamp(window.scrollY / documentHeight);
  }

  function explorationRate() {
    const learnedRate = .08 + .3 * Math.exp(-(episode - 1) * .075);
    return clamp(learnedRate - pageProgress() * .045, .04, .38);
  }

  function transition(cell, actionIndex, mask) {
    const direction = actions[actionIndex];
    const candidate = { x: cell.x + direction.x, y: cell.y + direction.y };
    const outside = candidate.x <= 0 || candidate.x >= columns - 1 || candidate.y < 0 || candidate.y >= rows;
    if (outside || walls.has(cellKey(candidate))) {
      return { next: { ...cell }, reward: -.22, done: false, checkpointMask: mask, checkpointBit: 0 };
    }
    if (hazards.has(cellKey(candidate))) {
      return { next: candidate, reward: -1, done: true, checkpointMask: mask, checkpointBit: 0 };
    }
    if (isGoal(candidate)) {
      return { next: candidate, reward: 1, done: true, checkpointMask: mask, checkpointBit: 0 };
    }
    const checkpointBit = checkpointBits.get(cellKey(candidate)) || 0;
    const collectedNow = checkpointBit && !(mask & checkpointBit);
    return {
      next: candidate,
      reward: collectedNow ? .2 : -.018,
      done: false,
      checkpointMask: mask | checkpointBit,
      checkpointBit: collectedNow ? checkpointBit : 0
    };
  }

  function chooseAction(cell, exploration, mask) {
    if (random() < exploration) return Math.floor(random() * actions.length);
    const values = valuesFor(cell, mask);
    const bestValue = Math.max(...values);
    const bestActions = values
      .map((value, index) => ({ value, index }))
      .filter((entry) => Math.abs(entry.value - bestValue) < .0001);
    return bestActions[Math.floor(random() * bestActions.length)].index;
  }

  function learn(cell, exploration, mask = checkpointMask) {
    const actionIndex = chooseAction(cell, exploration, mask);
    const result = transition(cell, actionIndex, mask);
    const values = valuesFor(cell, mask);
    const nextBest = result.done ? 0 : Math.max(...valuesFor(result.next, result.checkpointMask));
    const target = result.reward + .93 * nextBest;
    values[actionIndex] += .32 * (target - values[actionIndex]);
    return { ...result, actionIndex };
  }

  function pretrain() {
    for (let trainingEpisode = 0; trainingEpisode < 960; trainingEpisode += 1) {
      let state = { ...start };
      let trainingCheckpointMask = 0;
      const exploration = Math.max(.06, .84 * Math.exp(-trainingEpisode / 185));
      for (let step = 0; step < 210; step += 1) {
        const result = learn(state, exploration, trainingCheckpointMask);
        state = result.next;
        trainingCheckpointMask = result.checkpointMask;
        if (result.done) break;
      }
    }
  }

  function updateHoveredCell() {
    const x = Math.floor((pointerCanvasX - originX) / cellSize);
    const y = Math.floor((pointerCanvasY - originY) / cellSize);
    const inWorld = x >= 0 && x < columns && y >= 0 && y < rows;
    hoveredCell = inWorld && !walls.has(`${x},${y}`) ? { x, y } : null;
  }

  function resize() {
    pixelSize = window.innerWidth <= 600 ? 4 : 5;
    width = Math.max(1, Math.ceil(window.innerWidth / pixelSize));
    height = Math.max(1, Math.ceil(window.innerHeight / pixelSize));
    canvas.width = width;
    canvas.height = height;
    context.imageSmoothingEnabled = false;
    const nextColumns = window.innerWidth <= 600
      ? clamp(Math.ceil(width / 13) + 2, 9, 13)
      : window.innerWidth <= 940
        ? 15
        : clamp(Math.ceil(width / 16) + 1, 19, 21);
    const nextCellSize = Math.max(8, Math.ceil(width / (nextColumns - 1)));
    const nextRows = Math.max(10, Math.ceil(height / nextCellSize) + 1);
    const worldChanged = nextColumns !== columns || nextRows !== rows;
    cellSize = nextCellSize;
    originX = -Math.floor(cellSize * 1.5);
    originY = -Math.floor(cellSize / 2);
    if (worldChanged || !wallCells.length) buildWorld(nextColumns, nextRows);
    updateHoveredCell();
    needsDraw = true;
  }

  function cellCenter(cell) {
    return {
      x: originX + cell.x * cellSize + Math.floor(cellSize / 2),
      y: originY + cell.y * cellSize + Math.floor(cellSize / 2)
    };
  }

  function drawArrow(centerX, centerY, actionIndex, alpha, color = rlWorldPalette.wall) {
    const direction = actions[actionIndex];
    const endX = centerX + direction.x * 3;
    const endY = centerY + direction.y * 3;
    context.globalAlpha = alpha;
    context.fillStyle = colorString(color);
    if (direction.x === 0) {
      context.fillRect(centerX, Math.min(centerY, endY), 1, Math.abs(endY - centerY) + 1);
      context.fillRect(endX - 1, endY + (direction.y > 0 ? -1 : 1), 3, 1);
    } else {
      context.fillRect(Math.min(centerX, endX), centerY, Math.abs(endX - centerX) + 1, 1);
      context.fillRect(endX + (direction.x > 0 ? -1 : 1), endY - 1, 1, 3);
    }
    context.globalAlpha = 1;
  }

  function drawGrid() {
    context.fillStyle = colorString(rlWorldPalette.paper);
    context.fillRect(0, 0, width, height);

    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < columns; x += 1) {
        if ((x + y) % 2 === 0) {
          context.globalAlpha = .06;
          context.fillStyle = colorString(rlWorldPalette.paperAlt);
          context.fillRect(originX + x * cellSize + 1, originY + y * cellSize + 1, cellSize - 1, cellSize - 1);
        }
      }
    }

    context.globalAlpha = .065;
    context.strokeStyle = colorString(rlWorldPalette.grid);
    context.lineWidth = 1;
    context.beginPath();
    for (let x = 0; x <= columns; x += 1) {
      const lineX = originX + x * cellSize + .5;
      context.moveTo(lineX, originY);
      context.lineTo(lineX, originY + rows * cellSize);
    }
    for (let y = 0; y <= rows; y += 1) {
      const lineY = originY + y * cellSize + .5;
      context.moveTo(originX, lineY);
      context.lineTo(originX + columns * cellSize, lineY);
    }
    context.stroke();

    context.globalAlpha = 1;
  }

  function drawWalls() {
    wallCells.forEach(([x, y], index) => {
      const left = originX + x * cellSize;
      const top = originY + y * cellSize;
      context.globalAlpha = .055;
      context.fillStyle = colorString(rlWorldPalette.wall);
      context.fillRect(left + 2, top + 2, cellSize - 3, cellSize - 3);
      context.globalAlpha = .1;
      context.fillRect(left + 2, top + 2, cellSize - 3, 1);
      context.fillRect(left + 2, top + cellSize - 2, cellSize - 3, 1);
      if (index % 2 === 0) context.fillRect(left + Math.floor(cellSize / 2), top + 3, 1, cellSize - 5);
    });
    context.globalAlpha = 1;
  }

  function drawPolicy() {
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < columns; x += 1) {
        const cell = { x, y };
        if (walls.has(cellKey(cell)) || hazards.has(cellKey(cell)) || isGoal(cell)) continue;
        if ((x + y * 2) % 3 !== 0) continue;
        const values = valuesFor(cell);
        const bestAction = values.indexOf(Math.max(...values));
        const center = cellCenter(cell);
        drawArrow(center.x, center.y, bestAction, .03);
      }
    }

    if (!hoveredCell) return;
    const center = cellCenter(hoveredCell);
    const values = valuesFor(hoveredCell);
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    const range = Math.max(maximum - minimum, .001);
    context.globalAlpha = .11;
    context.fillStyle = colorString(rlWorldPalette.trail);
    context.fillRect(
      originX + hoveredCell.x * cellSize + 1,
      originY + hoveredCell.y * cellSize + 1,
      cellSize - 1,
      cellSize - 1
    );
    values.forEach((value, actionIndex) => {
      const strength = (value - minimum) / range;
      const isBest = actionIndex === values.indexOf(maximum);
      drawArrow(center.x, center.y, actionIndex, .18 + strength * .48, isBest ? rlWorldPalette.wall : rlWorldPalette.trail);
    });
    context.globalAlpha = 1;
  }

  function drawHazards(time) {
    const pulse = .16 + Math.floor(time * 3) % 2 * .07;
    hazardCells.forEach(([x, y]) => {
      const center = cellCenter({ x, y });
      context.globalAlpha = pulse;
      context.fillStyle = colorString(rlWorldPalette.hazard);
      context.fillRect(center.x - 3, center.y - 1, 7, 2);
      context.fillRect(center.x - 1, center.y - 3, 2, 7);
      context.fillRect(center.x - 2, center.y - 2, 1, 1);
      context.fillRect(center.x + 2, center.y - 2, 1, 1);
      context.fillRect(center.x - 2, center.y + 2, 1, 1);
      context.fillRect(center.x + 2, center.y + 2, 1, 1);
    });
    context.globalAlpha = 1;
  }

  function drawCheckpoints(time) {
    const pulse = .34 + Math.floor(time * 4) % 2 * .12;
    checkpointCells.forEach(([x, y]) => {
      const bit = checkpointBits.get(`${x},${y}`) || 0;
      if (checkpointMask & bit) return;
      const center = cellCenter({ x, y });
      context.globalAlpha = pulse;
      context.fillStyle = colorString(rlWorldPalette.reward);
      context.fillRect(center.x, center.y - 3, 1, 1);
      context.fillRect(center.x - 1, center.y - 2, 3, 1);
      context.fillRect(center.x - 2, center.y - 1, 5, 3);
      context.fillRect(center.x - 1, center.y + 2, 3, 1);
      context.fillRect(center.x, center.y + 3, 1, 1);
      context.globalAlpha = .78;
      context.fillStyle = colorString(rlWorldPalette.light);
      context.fillRect(center.x, center.y, 1, 1);
    });
    context.globalAlpha = 1;
  }

  function drawGoal(time) {
    const center = cellCenter(goal);
    const ring = 7 + Math.floor(time * 2) % 3;
    context.globalAlpha = .1;
    context.strokeStyle = colorString(rlWorldPalette.reward);
    context.strokeRect(center.x - ring, center.y - ring, ring * 2, ring * 2);
    context.globalAlpha = .64;
    context.fillStyle = colorString(rlWorldPalette.reward);
    context.fillRect(center.x - 3, center.y - 5, 7, 11);
    context.fillRect(center.x - 6, center.y - 2, 13, 5);
    context.globalAlpha = .9;
    context.fillStyle = colorString(rlWorldPalette.light);
    context.fillRect(center.x - 1, center.y - 1, 3, 3);
    context.globalAlpha = 1;
  }

  function drawTrail() {
    trail.forEach((cell, index) => {
      const center = cellCenter(cell);
      context.globalAlpha = cell.rewarded ? .32 : .02 + index / Math.max(1, trail.length) * .12;
      context.fillStyle = colorString(cell.rewarded ? rlWorldPalette.reward : rlWorldPalette.trail);
      context.fillRect(center.x - 1, center.y - 1, 3, 3);
    });
    context.globalAlpha = 1;
  }

  function drawAgent(time) {
    const center = cellCenter(agent);
    const footOffset = Math.floor(time * 5) % 2;
    context.globalAlpha = .74;
    context.fillStyle = colorString(rlWorldPalette.agent);
    context.fillRect(center.x - 3, center.y - 3, 7, 6);
    context.fillRect(center.x - 2, center.y - 5, 5, 2);
    context.fillRect(center.x - 4, center.y - 1, 1, 3);
    context.fillRect(center.x + 4, center.y - 1, 1, 3);
    context.fillRect(center.x - 2, center.y + 3, 2, 2 + footOffset);
    context.fillRect(center.x + 2, center.y + 3, 2, 3 - footOffset);
    context.globalAlpha = .95;
    context.fillStyle = colorString(rlWorldPalette.reward);
    context.fillRect(center.x - 2, center.y - 2, 1, 1);
    context.fillRect(center.x + 2, center.y - 2, 1, 1);
    context.globalAlpha = .62;
    context.fillStyle = colorString(rlWorldPalette.light);
    const direction = actions[lastAction];
    context.fillRect(center.x + direction.x * 4, center.y + direction.y * 4, 1, 1);
    context.globalAlpha = 1;

    if (statusMessage && time < statusUntil) {
      context.globalAlpha = .64;
      context.fillStyle = colorString(statusMessage.startsWith("+") ? rlWorldPalette.reward : rlWorldPalette.hazard);
      context.font = '5px "Courier New", monospace';
      context.fillText(statusMessage, center.x - 7, center.y - 12);
      context.globalAlpha = 1;
    }
  }

  function draw(time) {
    if (!width || !height) return;
    drawGrid();
    drawPolicy();
    drawWalls();
    drawHazards(time);
    drawCheckpoints(time);
    drawTrail();
    drawGoal(time);
    drawAgent(time);
  }

  function resetEpisode() {
    agent = { ...start };
    checkpointMask = 0;
    trail = [{ ...start }];
    episodeSteps = 0;
    pendingReset = false;
    statusMessage = "";
  }

  function stepWorld(time) {
    if (time < nextStepAt) return;
    if (pendingReset) {
      resetEpisode();
      nextStepAt = time + .36;
      needsDraw = true;
      return;
    }

    const result = learn(agent, explorationRate(), checkpointMask);
    agent = result.next;
    checkpointMask = result.checkpointMask;
    lastAction = result.actionIndex;
    episodeSteps += 1;
    trail.push({ ...agent, rewarded: Boolean(result.checkpointBit) });
    if (trail.length > 20) trail.shift();

    if (result.done && result.reward > 0) {
      successes += 1;
      episode += 1;
      statusMessage = "+1 REWARD";
      statusUntil = time + 1;
      pendingReset = true;
      nextStepAt = time + 1.1;
    } else if (result.done) {
      episode += 1;
      statusMessage = "-1 RESET";
      statusUntil = time + .75;
      pendingReset = true;
      nextStepAt = time + .82;
    } else if (result.checkpointBit) {
      statusMessage = "+0.2";
      statusUntil = time + .65;
      nextStepAt = time + .34;
    } else if (episodeSteps >= 110) {
      episode += 1;
      statusMessage = "TIMEOUT";
      statusUntil = time + .65;
      pendingReset = true;
      nextStepAt = time + .72;
    } else {
      nextStepAt = time + .27;
    }
    needsDraw = true;
  }

  function frame(now) {
    const delta = Math.min(100, now - lastFrame);
    lastFrame = now;
    if (!motionState.paused && pageVisible) {
      elapsed += delta / 1000;
      stepWorld(elapsed);
    }

    if (needsDraw || (!motionState.paused && pageVisible && now - lastDraw >= 110)) {
      draw(elapsed);
      lastDraw = now;
      needsDraw = false;
    }
    window.requestAnimationFrame(frame);
  }

  let resizeTimer;
  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 100);
  });
  window.addEventListener("scroll", () => { needsDraw = true; }, { passive: true });
  window.addEventListener("pointermove", (event) => {
    pointerCanvasX = event.clientX / pixelSize;
    pointerCanvasY = event.clientY / pixelSize;
    updateHoveredCell();
    needsDraw = true;
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => {
    hoveredCell = null;
    needsDraw = true;
  });
  window.addEventListener("motionchange", () => { needsDraw = true; });
  document.addEventListener("visibilitychange", () => {
    pageVisible = document.visibilityState !== "hidden";
    lastFrame = performance.now();
  });

  resize();
  draw(0);
  window.requestAnimationFrame(frame);
}

document.getElementById("year").textContent = new Date().getFullYear();
setupMotionPreference();
setupSectionDock();
setupEditorialTypography();
setupNavigation();

// Wait until the opening has cleared so the first content reveals can be seen.
const startupScreen = document.querySelector(".startup-screen");
let startupFinished = false;
const finishStartup = () => {
  if (startupFinished) return;
  startupFinished = true;
  document.documentElement.classList.remove("startup-enabled");
  setupTextReveal();
  setupImagePixelReveal();
};
if (startupScreen && document.documentElement.classList.contains("startup-enabled")) {
  startupScreen.addEventListener("animationend", (event) => {
    if (event.target === startupScreen && event.animationName === "startup-exit") finishStartup();
  });
  window.addEventListener("motionchange", (event) => {
    if (event.detail.paused) finishStartup();
  });
  window.setTimeout(finishStartup, 2600);
} else {
  finishStartup();
}
setupPublicationMetrics();
setupWorldBackground();
