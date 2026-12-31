import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  VAPID_PUBLIC_KEY,
} from "./supabase-config.js";
import { GAMIFICATION } from "./gamification-config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const STORAGE_KEY = "dayblock-planning-v1";
const validPages = ["aujourd-hui", "semaine", "progression", "reglages"];
const pages = document.querySelectorAll(".page");
const pageTitle = document.querySelector("#page-title");
const navigationLinks = document.querySelectorAll("[data-page]");
const weekGrid = document.querySelector("#week-grid");
const weekLabel = document.querySelector("#week-label");
const editor = document.querySelector("#block-editor");
const form = document.querySelector("#block-form");
const formError = document.querySelector("#form-error");

let planning = loadPlanning();
let courses = [];
let weekStart = startOfWeek(todayInParis());
let longPressTimer;
let longPressBlockId;
let isLongPressMove = false;
const OFFLINE_COMPLETION_KEY = "dayblock-offline-completions";

function loadPlanning() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.blocks) && Array.isArray(saved.exceptions)) {
      return normalizePlanning(saved);
    }
  } catch (error) {
    console.error("Impossible de lire le planning local.", error);
  }

  return { blocks: [], exceptions: [], completions: [] };
}

function normalizePlanning(value) {
  const blocks = value.blocks.map((block) => ({
    ...block,
    updatedAt: block.updatedAt || new Date().toISOString(),
  }));
  const exceptions = value.exceptions.map((exception) => ({
    ...exception,
    id: exception.id || crypto.randomUUID(),
    updatedAt: exception.updatedAt || new Date().toISOString(),
  }));
  const completions = (value.completions || []).map((completion) => ({
    ...completion,
    updatedAt: completion.updatedAt || new Date().toISOString(),
  }));
  return { blocks, exceptions, completions };
}

function savePlanning() {
  planning = normalizePlanning(planning);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(planning));
  syncPlanningToSupabase();
}

async function syncOfflineCompletions() {
  let queued = [];
  try {
    queued = JSON.parse(localStorage.getItem(OFFLINE_COMPLETION_KEY) || "[]");
  } catch {
    queued = [];
  }
  if (!queued.length) return;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const { error } = await supabase
    .from("completions")
    .upsert(queued.map((completion) => ({ ...completionToRow(completion), user_id: user.id })),
      { onConflict: "id" });
  if (!error) localStorage.removeItem(OFFLINE_COMPLETION_KEY);
}

function blockToRow(block) {
  return {
    id: block.id,
    title: block.title,
    type: block.type,
    start_time: block.start,
    end_time: block.end,
    category: block.category,
    color: block.color,
    icon: block.icon,
    difficulty: block.difficulty || null,
    repeat_type: block.repeatType,
    days: block.days || [],
    date: block.repeatType === "date" ? block.date : null,
    updated_at: block.updatedAt || new Date().toISOString(),
  };
}

function rowToBlock(row) {
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    start: row.start_time,
    end: row.end_time,
    category: row.category,
    color: row.color,
    icon: row.icon,
    difficulty: row.difficulty || "",
    repeatType: row.repeat_type,
    days: row.days || [],
    date: row.date || "",
    updatedAt: row.updated_at,
  };
}

function exceptionToRow(exception) {
  return {
    id: exception.id || crypto.randomUUID(),
    block_id: exception.blockId,
    date: exception.date,
    deleted: Boolean(exception.deleted),
    block_data: exception.deleted ? null : exception.block,
    updated_at: exception.updatedAt || new Date().toISOString(),
  };
}

function rowToException(row) {
  return {
    id: row.id,
    blockId: row.block_id,
    date: row.date,
    deleted: row.deleted,
    block: row.block_data || undefined,
    updatedAt: row.updated_at,
  };
}

function completionToRow(completion) {
  return {
    id: completion.id,
    block_id: completion.blockId,
    date: completion.date,
    status: completion.status,
    xp: completion.xp,
    updated_at: completion.updatedAt,
  };
}

function rowToCompletion(row) {
  return {
    id: row.id,
    blockId: row.block_id,
    date: row.date,
    status: row.status,
    xp: row.xp,
    updatedAt: row.updated_at,
  };
}

async function syncPlanningToSupabase() {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    setSyncStatus("Local");
    return;
  }
  if (!navigator.onLine) {
    queueOfflineCompletions();
    setSyncStatus("En attente");
    return;
  }

  setSyncStatus("Synchronisation...");
  const blockRows = planning.blocks.map((block) => ({
    ...blockToRow(block),
    user_id: user.id,
  }));
  const exceptionRows = planning.exceptions.map((exception) => ({
    ...exceptionToRow(exception),
    user_id: user.id,
  }));
  const exceptionIds = new Set();
  const exceptionRowsByKey = exceptionRows.filter((exception) => {
    const key = `${exception.block_id}:${exception.date}`;
    if (exceptionIds.has(key)) return false;
    exceptionIds.add(key);
    return true;
  });
  const completionRows = planning.completions.map((completion) => ({
    ...completionToRow(completion),
    user_id: user.id,
  }));

  const results = await Promise.all([
    blockRows.length
      ? supabase.from("blocks").upsert(blockRows, { onConflict: "id" })
      : Promise.resolve({ error: null }),
    exceptionRowsByKey.length
      ? supabase
          .from("exceptions")
          .upsert(exceptionRowsByKey, { onConflict: "block_id,date" })
      : Promise.resolve({ error: null }),
    completionRows.length
      ? supabase.from("completions").upsert(completionRows, { onConflict: "id" })
      : Promise.resolve({ error: null }),
  ]);
  if (results.some((result) => result.error)) {
    console.error("Synchronisation Supabase échouée.", results);
    const error = results.find((result) => result.error)?.error;
    setSyncStatus("Erreur", error?.message);
    return;
  }
  setSyncStatus("Synchronisé");
}

function queueOfflineCompletions() {
  const queued = planning.completions.filter(
    (completion) => completion.updatedAt,
  );
  localStorage.setItem(OFFLINE_COMPLETION_KEY, JSON.stringify(queued));
}

async function loadPlanningFromSupabase() {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    setSyncStatus("Local");
    return;
  }

  setSyncStatus("Synchronisation...");
  const [blockResult, exceptionResult, completionResult] = await Promise.all([
    supabase.from("blocks").select("*").eq("user_id", user.id),
    supabase.from("exceptions").select("*").eq("user_id", user.id),
    supabase.from("completions").select("*").eq("user_id", user.id),
  ]);
  if (blockResult.error || exceptionResult.error || completionResult.error) {
    const error =
      blockResult.error || exceptionResult.error || completionResult.error;
    console.error("Chargement Supabase échoué.", error);
    setSyncStatus("Erreur", error.message);
    return;
  }

  const remoteBlocks = blockResult.data.map(rowToBlock);
  const remoteExceptions = exceptionResult.data.map(rowToException);
  const remoteCompletions = completionResult.data.map(rowToCompletion);
  const mergedBlocks = mergeByUpdatedAt(planning.blocks, remoteBlocks, "id");
  const mergedExceptions = mergeByUpdatedAt(planning.exceptions, remoteExceptions, "id");
  const mergedCompletions = mergeByUpdatedAt(
    planning.completions,
    remoteCompletions,
    "id",
  );

  const remoteBlockIds = new Set(remoteBlocks.map((block) => block.id));
  const remoteExceptionIds = new Set(remoteExceptions.map((exception) => exception.id));
  const remoteCompletionIds = new Set(remoteCompletions.map((completion) => completion.id));

  planning = {
    blocks: remoteBlockIds.size
      ? mergedBlocks.filter((block) => remoteBlockIds.has(block.id))
      : planning.blocks.filter((block) => !block.updatedAt),
    exceptions: remoteExceptionIds.size
      ? mergedExceptions.filter((exception) => remoteExceptionIds.has(exception.id))
      : planning.exceptions.filter((exception) => !exception.updatedAt),
    completions: remoteCompletionIds.size
      ? mergedCompletions.filter((completion) => remoteCompletionIds.has(completion.id))
      : planning.completions.filter((completion) => !completion.updatedAt),
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(planning));
  await syncPlanningToSupabase();
  renderWeek();
  renderToday();
}

function mergeByUpdatedAt(localItems, remoteItems, key) {
  const merged = new Map();
  [...localItems, ...remoteItems].forEach((item) => {
    const current = merged.get(item[key]);
    if (!current || new Date(item.updatedAt || 0) > new Date(current.updatedAt || 0)) {
      merged.set(item[key], item);
    }
  });
  return [...merged.values()];
}

function setSyncStatus(text, detail = "") {
  const status = document.querySelector("#sync-status");
  status.textContent = text;
  status.title = detail;
}

async function synchronizeNow() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    setSyncStatus("Connexion requise");
    document.querySelector("#auth-dialog").showModal();
    return;
  }
  setSyncStatus("Synchronisation...");
  await loadPlanningFromSupabase();
}

async function deleteRemoteBlock(blockId) {
  const { error } = await supabase.from("blocks").delete().eq("id", blockId);
  if (error) console.error("Suppression distante échouée.", error);
}

async function deleteRemoteException(exceptionId) {
  const { error } = await supabase.from("exceptions").delete().eq("id", exceptionId);
  if (error) console.error("Suppression d'exception distante échouée.", error);
}

function todayInParis() {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function parseDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

function toDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(dateString, amount) {
  const date = parseDate(dateString);
  date.setDate(date.getDate() + amount);
  return toDateString(date);
}

function startOfWeek(dateString) {
  const date = parseDate(dateString);
  const day = date.getDay();
  date.setDate(date.getDate() - (day === 0 ? 6 : day - 1));
  return toDateString(date);
}

function formatDate(dateString, options) {
  return new Intl.DateTimeFormat("fr-FR", options).format(parseDate(dateString));
}

function showPage(pageId) {
  const selectedPage = validPages.includes(pageId) ? pageId : validPages[0];

  pages.forEach((page) => {
    const isSelected = page.id === selectedPage;
    page.hidden = !isSelected;
    page.classList.toggle("is-active", isSelected);
  });

  navigationLinks.forEach((link) => {
    const isSelected = link.dataset.page === selectedPage;
    link.classList.toggle("is-active", isSelected);
    if (isSelected) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });

  const activePage = document.getElementById(selectedPage);
  pageTitle.textContent = activePage.dataset.title;
  document.title = `${activePage.dataset.title} · Dayblock`;

  if (selectedPage === "semaine") renderWeek();
  if (selectedPage === "aujourd-hui") renderToday();
  if (selectedPage === "progression") renderProgression();
}

async function loadCourses(forceRefresh = false) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    courses = [];
    return;
  }

  try {
    const response = await fetch(`/api/courses${forceRefresh ? "?refresh=1" : ""}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || `HTTP ${response.status}`);
    }
    courses = data.courses || [];
  } catch (error) {
    console.error("Chargement des cours échoué.", error);
  }
  renderWeek();
  renderToday();
}

function showPageFromHash() {
  showPage(window.location.hash.slice(1));
}

function getBlockForDate(block, dateString) {
  const exception = planning.exceptions.find(
    (item) => item.blockId === block.id && item.date === dateString,
  );
  if (exception?.deleted) return null;
  return exception ? { ...block, ...exception.block } : block;
}

function getBlocksForDate(dateString) {
  const dayIndex = parseDate(dateString).getDay();
  const localBlocks = planning.blocks
    .filter((block) => {
      if (block.repeatType === "date") return block.date === dateString;
      return block.days.includes(dayIndex);
    })
    .map((block) => getBlockForDate(block, dateString))
    .filter(Boolean);

  const courseBlocks = courses
    .filter((course) => courseDateInParis(course.start) === dateString)
    .map((course) => ({
      id: `course-${course.start}-${course.title}`,
      title: course.title,
      type: "course",
      start: courseTimeInParis(course.start),
      end: courseTimeInParis(course.end),
      category: course.room || "Cours",
      color: "#7d9cc8",
      icon: "▤",
      readonly: true,
    }));

  const exceptionOnly = planning.exceptions
    .filter((exception) => exception.date === dateString && exception.isStandalone)
    .map((exception) => exception.block);

  return [...localBlocks, ...courseBlocks, ...exceptionOnly].sort((a, b) =>
    a.start.localeCompare(b.start),
  );
}

function courseDateInParis(value) {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function courseTimeInParis(value) {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

function renderWeek() {
  const endDate = addDays(weekStart, 6);
  weekLabel.textContent = `${formatDate(weekStart, { day: "numeric", month: "short" })} – ${formatDate(endDate, {
    day: "numeric",
    month: "short",
    year: "numeric",
  })}`;
  weekGrid.replaceChildren();

  for (let index = 0; index < 7; index += 1) {
    const date = addDays(weekStart, index);
    const dayColumn = document.createElement("section");
    dayColumn.className = "day-column";
    dayColumn.dataset.date = date;
    dayColumn.addEventListener("dragover", (event) => {
      event.preventDefault();
      dayColumn.classList.add("drag-over");
    });
    dayColumn.addEventListener("dragleave", () => dayColumn.classList.remove("drag-over"));
    dayColumn.addEventListener("drop", (event) => {
      event.preventDefault();
      dayColumn.classList.remove("drag-over");
      moveBlock(event.dataTransfer.getData("text/plain"), date);
    });

    const heading = document.createElement("header");
    heading.className = "day-heading";
    heading.innerHTML = `<span>${formatDate(date, { weekday: "short" })}</span><strong>${formatDate(date, { day: "numeric" })}</strong>`;
    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.className = "day-add";
    addButton.textContent = "+";
    addButton.setAttribute("aria-label", `Ajouter un bloc le ${formatDate(date, { dateStyle: "full" })}`);
    addButton.addEventListener("click", () => openEditor(null, date));
    heading.append(addButton);
    dayColumn.append(heading);

    const blockList = document.createElement("div");
    blockList.className = "day-blocks";
    getBlocksForDate(date).forEach((block) => {
      blockList.append(createBlockElement(block, date));
    });
    dayColumn.append(blockList);
    weekGrid.append(dayColumn);
  }
}

function createBlockElement(block, date) {
  const element = document.createElement("article");
  element.className = `planning-block type-${block.type}`;
  element.draggable = true;
  element.dataset.blockId = block.id;
  element.style.setProperty("--block-color", block.color);
  element.innerHTML = `
    <div class="planning-block-time">${escapeHtml(block.start)}–${escapeHtml(block.end)}</div>
    <strong>${escapeHtml(block.icon)} ${escapeHtml(block.title)}</strong>
    <span>${escapeHtml(block.category)}</span>
  `;
  if (block.readonly) {
    element.draggable = false;
    element.classList.add("readonly-block");
  } else {
    element.addEventListener("click", (event) => {
      if (!event.target.closest("button")) openEditor(block, date);
    });
  }

  if (block.type === "task") {
    markPassed(block, date);
    const completion = getCompletion(block.id, date);
    const actions = document.createElement("div");
    actions.className = "task-actions";
    const status = document.createElement("span");
    status.className = `task-status status-${completion.status}`;
    status.textContent = completion.status === "todo"
      ? "À faire"
      : completion.status === "done"
        ? "Fait"
        : completion.status === "partial"
          ? "Partiel"
          : "Passé";
    actions.append(status);

    const validateButton = document.createElement("button");
    validateButton.type = "button";
    validateButton.textContent = completion.status === "todo" ? "Valider" : "Annuler";
    validateButton.addEventListener("click", () => {
      if (completion.status === "todo") openValidation(block, date);
      else cancelCompletion(block.id, date);
    });
    actions.append(validateButton);

    const reportButton = document.createElement("button");
    reportButton.type = "button";
    reportButton.textContent = "Reporter";
    reportButton.addEventListener("click", () => reportTask(block, date));
    actions.append(reportButton);
    element.append(actions);
  }
  element.addEventListener("dragstart", (event) => {
    event.dataTransfer.setData("text/plain", block.id);
  });
  element.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse") return;
    longPressBlockId = block.id;
    isLongPressMove = false;
    longPressTimer = window.setTimeout(() => {
      isLongPressMove = true;
      element.classList.add("long-press");
    }, 550);
  });
  element.addEventListener("pointermove", (event) => {
    if (!isLongPressMove) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".day-column");
    document.querySelectorAll(".drag-over").forEach((item) => item.classList.remove("drag-over"));
    target?.classList.add("drag-over");
  });
  element.addEventListener("pointerup", (event) => {
    window.clearTimeout(longPressTimer);
    if (!isLongPressMove) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".day-column");
    element.classList.remove("long-press");
    document.querySelectorAll(".drag-over").forEach((item) => item.classList.remove("drag-over"));
    if (target) moveBlock(longPressBlockId, target.dataset.date);
  });
  element.addEventListener("pointercancel", () => {
    window.clearTimeout(longPressTimer);
    element.classList.remove("long-press");
  });
  return element;
}

function markPassed(block, date) {
  const existing = planning.completions.find(
    (completion) => completion.blockId === block.id && completion.date === date,
  );
  const now = new Date();
  const deadline = parseDate(addDays(date, 1));
  const [hour, minute] = block.end.split(":").map(Number);
  deadline.setHours(hour, minute, 59, 999);
  if (now <= deadline) return;
  if (existing) {
    if (existing.status !== "todo") return;
    existing.status = "passed";
    existing.xp = 0;
    existing.updatedAt = new Date().toISOString();
  } else {
    planning.completions.push({
      id: crypto.randomUUID(),
      blockId: block.id,
      date,
      status: "passed",
      xp: 0,
      updatedAt: new Date().toISOString(),
    });
  }
  savePlanning();
}

function getCompletion(blockId, date) {
  return planning.completions.find(
    (completion) => completion.blockId === blockId && completion.date === date,
  ) || {
    id: `${blockId}-${date}`,
    blockId,
    date,
    status: "todo",
    xp: 0,
  };
}

function openValidation(block, date) {
  if (!canValidateTask(block, date)) {
    window.alert("Cette tâche ne peut être validée qu'à partir de son heure de début jusqu'à la fin du lendemain.");
    return;
  }
  const choice = window.prompt(
    "Choisissez « fait » ou « partiel ».",
    "fait",
  );
  if (!choice) return;
  const normalized = choice.trim().toLowerCase();
  if (normalized !== "fait" && normalized !== "partiel") {
    window.alert("Choix invalide : saisissez fait ou partiel.");
    return;
  }
  setCompletion(block, date, normalized === "fait" ? "done" : "partial");
}

function canValidateTask(block, date) {
  const now = new Date();
  const start = parseDate(date);
  const [startHour, startMinute] = block.start.split(":").map(Number);
  start.setHours(startHour, startMinute, 0, 0);
  const end = addDays(date, 1);
  const nextDay = parseDate(end);
  const [endHour, endMinute] = block.end.split(":").map(Number);
  nextDay.setHours(endHour, endMinute, 59, 999);
  return now >= start && now <= nextDay;
}

function setCompletion(block, date, status) {
  const previous = getCompletion(block.id, date);
  const difficulty = block.difficulty || "easy";
  const baseXp = GAMIFICATION.xpByDifficulty[difficulty] || GAMIFICATION.xpByDifficulty.easy;
  const xp = status === "partial" ? Math.round(baseXp * GAMIFICATION.partialMultiplier) : baseXp;
  const completion = {
    id: planning.completions.some((item) => item.id === previous.id)
      ? previous.id
      : crypto.randomUUID(),
    blockId: block.id,
    date,
    status,
    xp,
    updatedAt: new Date().toISOString(),
  };
  planning.completions = planning.completions.filter(
    (item) => !(item.blockId === block.id && item.date === date),
  );
  planning.completions.push(completion);
  savePlanning();
  renderWeek();
  renderToday();
  renderProgression();
  animateValidation();
}

function renderProgression() {
  const completions = planning.completions.filter((completion) => completion.xp > 0);
  const totalXp = completions.reduce((sum, completion) => sum + completion.xp, 0);
  let level = 1;
  let xpForLevel = 0;
  while (totalXp >= xpForLevel + level * GAMIFICATION.levelXpMultiplier) {
    xpForLevel += level * GAMIFICATION.levelXpMultiplier;
    level += 1;
  }
  const xpInLevel = totalXp - xpForLevel;
  const xpNeeded = level * GAMIFICATION.levelXpMultiplier;

  document.querySelector("#level-value").textContent = String(level);
  document.querySelector("#xp-label").textContent =
    `${xpInLevel} / ${xpNeeded} XP`;
  document.querySelector("#xp-bar-fill").style.width =
    `${Math.min(100, (xpInLevel / xpNeeded) * 100)}%`;
  document.querySelector("#pixel-character").textContent =
    level >= 20 ? "◆" : level >= 10 ? "■" : level >= 5 ? "▣" : "▦";

  const statsByCategory = completions.reduce((stats, completion) => {
    const block = planning.blocks.find((item) => item.id === completion.blockId);
    if (!block) return stats;
    stats[block.category] = (stats[block.category] || 0) + completion.xp;
    return stats;
  }, {});
  const categoryContainer = document.querySelector("#category-stats");
  categoryContainer.replaceChildren();
  Object.entries(statsByCategory).forEach(([category, xp]) => {
    const row = document.createElement("div");
    row.className = "category-stat";
    row.innerHTML = `<strong>${escapeHtml(category)}</strong><span>${xp} XP</span>`;
    categoryContainer.append(row);
  });
  if (!Object.keys(statsByCategory).length) {
    categoryContainer.innerHTML = '<p class="muted">Aucune statistique pour le moment.</p>';
  }

  document.querySelector("#streak-value").textContent =
    `${calculateStreak()} jour${calculateStreak() > 1 ? "s" : ""}`;
  document.querySelector("#joker-label").textContent =
    "1 joker disponible cette semaine";
}

function calculateStreak() {
  let streak = 0;
  let jokerUsed = false;
  for (let offset = 0; offset < 366; offset += 1) {
    const date = addDays(todayInParis(), -offset);
    const tasks = getBlocksForDate(date).filter((block) => block.type === "task");
    if (!tasks.length) continue;

    const successful = tasks.reduce((score, block) => {
      const status = getCompletion(block.id, date).status;
      return score + (status === "done" ? 1 : status === "partial" ? 0.5 : 0);
    }, 0);
    const succeeded = successful / tasks.length >= GAMIFICATION.successfulDayMinimum;
    if (succeeded) {
      streak += 1;
      continue;
    }
    if (!jokerUsed && isInCurrentWeek(date)) {
      jokerUsed = true;
      continue;
    }
    break;
  }
  return streak;
}

function isInCurrentWeek(date) {
  const currentWeek = startOfWeek(todayInParis());
  return date >= currentWeek && date <= addDays(currentWeek, 6);
}

function cancelCompletion(blockId, date) {
  const previous = getCompletion(blockId, date);
  planning.completions = planning.completions.filter(
    (item) => !(item.blockId === blockId && item.date === date),
  );
  planning.completions.push({
    ...previous,
    status: "todo",
    xp: 0,
    updatedAt: new Date().toISOString(),
  });
  savePlanning();
  renderWeek();
  renderToday();
  renderProgression();
}

function animateValidation() {
  const character = document.querySelector("#pixel-character");
  character.classList.remove("celebrate");
  requestAnimationFrame(() => character.classList.add("celebrate"));
}

function reportTask(block, date) {
  const nextDate = findNextTaskDate(block, date);
  if (!nextDate) {
    window.alert("Aucun créneau libre trouvé pour reporter cette tâche.");
    return;
  }
  const nextSlot = findNextFreeSlot(block, nextDate);
  if (!nextSlot) {
    window.alert("Aucun créneau libre trouvé pour reporter cette tâche.");
    return;
  }
  const [start, end] = nextSlot.split("–");
  const moved = {
    ...block,
    id: crypto.randomUUID(),
    start,
    end,
    repeatType: "date",
    date: nextDate,
    days: [],
    updatedAt: new Date().toISOString(),
  };
  planning.blocks.push(moved);
  savePlanning();
  renderWeek();
  renderToday();
  window.alert(`Tâche reportée le ${formatDate(nextDate, { dateStyle: "full" })} à ${start}.`);
}

function findNextTaskDate(block, date) {
  for (let offset = 0; offset < 8; offset += 1) {
    const candidate = addDays(date, offset);
    const conflicts = getBlocksForDate(candidate).filter(
      (item) => item.id !== block.id && item.start < block.end && item.end > block.start,
    );
    if (!conflicts.length) return candidate;
  }
  return null;
}

function renderToday() {
  const date = todayInParis();
  const blocks = getBlocksForDate(date);
  const summary = document.querySelector("#today-summary");
  summary.replaceChildren();

  if (!blocks.length) {
    summary.innerHTML = '<p class="muted">Aucun bloc aujourd’hui.</p>';
  } else {
    blocks.forEach((block) => {
      const item = document.createElement("div");
      item.className = "today-block";
      item.style.setProperty("--block-color", block.color);
      item.innerHTML = `<strong>${escapeHtml(block.start)} · ${escapeHtml(block.icon)} ${escapeHtml(block.title)}</strong><span>${escapeHtml(block.category)}</span>`;
      summary.append(item);
    });
  }

  const now = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
  const current = blocks.find((block) => block.start <= now && block.end >= now);
  const next = blocks.find((block) => block.start > now);
  document.querySelector("#current-block").textContent = current
    ? `${current.icon} ${current.title}`
    : "Aucun bloc pour le moment";
  document.querySelector("#next-block").textContent = next
    ? `${next.start} · ${next.icon} ${next.title}`
    : "À venir";
}

function openEditor(block = null, date = null) {
  form.reset();
  formError.textContent = "";
  document.querySelector("#block-id").value = block?.id || "";
  document.querySelector("#exception-date").value = date || "";
  document.querySelector("#editor-title").textContent = block ? "Modifier un bloc" : "Ajouter un bloc";
  document.querySelector("#delete-block").hidden = !block;
  document.querySelector("#duplicate-block").hidden = !block;

  const typeSelect = document.querySelector("#block-type");
  const difficultyField = document.querySelector("#difficulty-field");
  const difficulty = document.querySelector("#block-difficulty");
  const repeatField = document.querySelector("#repeat-field");
  const exceptionOption = document.querySelector("#exception-option");
  const exceptionOnly = document.querySelector("#exception-only");
  exceptionOption.hidden = true;

  if (block) {
    document.querySelector("#block-title").value = block.title;
    document.querySelector("#block-category").value = block.category;
    document.querySelector("#block-start").value = block.start;
    document.querySelector("#block-end").value = block.end;
    document.querySelector("#block-color").value = block.color;
    document.querySelector("#block-icon").value = block.icon;
    typeSelect.value = block.type;
    difficulty.value = block.difficulty || "";
    document.querySelector(`input[name="repeatType"][value="${block.repeatType}"]`).checked = true;
    document.querySelector("#block-date").value = block.date || date || "";
    document.querySelectorAll("#weekday-picker input").forEach((checkbox) => {
      checkbox.checked = block.days?.includes(Number(checkbox.value)) || false;
    });
    exceptionOption.hidden = block.repeatType !== "weekly";
    exceptionOnly.checked = block.repeatType === "weekly";
  } else {
    document.querySelector("#block-start").value = "09:00";
    document.querySelector("#block-end").value = "10:00";
    document.querySelector("#block-category").value = "";
    document.querySelector("#block-icon").value = "•";
    document.querySelector("#block-date").value = date || todayInParis();
    document.querySelectorAll("#weekday-picker input").forEach((checkbox) => {
      checkbox.checked = checkbox.value === String(parseDate(date || todayInParis()).getDay());
    });
    repeatField.queryHidden = false;
  }

  difficultyField.hidden = typeSelect.value !== "task";
  document.querySelector("#single-date-field").hidden =
    form.querySelector('[name="repeatType"]:checked').value !== "date";
  editor.showModal();
}

function closeEditor() {
  editor.close();
}

function updateRepeatVisibility() {
  const repeatType = form.querySelector('[name="repeatType"]:checked').value;
  document.querySelector("#single-date-field").hidden = repeatType !== "date";
  document.querySelector("#weekday-picker").hidden = repeatType !== "weekly";
}

function setDifficultyVisibility() {
  const isTask = document.querySelector("#block-type").value === "task";
  document.querySelector("#difficulty-field").hidden = !isTask;
  if (!isTask) document.querySelector("#block-difficulty").value = "";
}

function submitBlock(event) {
  event.preventEvent?.();
  event.preventDefault();
  const data = new FormData(form);
  const start = data.get("start");
  const end = data.get("end");
  if (start >= end) {
    formError.textContent = "La fin doit être après le début.";
    return;
  }

  const blockId = data.get("id");
  const exceptionDate = data.get("exceptionDate");
  const repeatType = data.get("repeatType");
  const days = [...document.querySelectorAll("#weekday-picker input:checked")].map(
    (checkbox) => Number(checkbox.value),
  );
  if (repeatType === "weekly" && days.length === 0) {
    formError.textContent = "Choisissez au moins un jour.";
    return;
  }
  if (repeatType === "date" && !data.get("date")) {
    formError.textContent = "Choisissez une date.";
    return;
  }

  const block = {
    id: blockId || crypto.randomUUID(),
    title: data.get("title").trim(),
    type: data.get("type"),
    start,
    end,
    category: data.get("category").trim(),
    color: data.get("color"),
    icon: data.get("icon").trim(),
    difficulty: data.get("type") === "task" ? data.get("difficulty") : "",
    repeatType,
    days,
    date: repeatType === "date" ? data.get("date") : "",
    updatedAt: new Date().toISOString(),
  };

  const datesToCheck =
    repeatType === "date"
      ? [block.date]
      : block.days.map((day) => {
          const date = parseDate(weekStart);
          const difference = day === 0 ? 6 : day - 1;
          date.setDate(date.getDate() + difference);
          return toDateString(date);
        });
  const conflicts = datesToCheck.flatMap((date) =>
    getBlocksForDate(date).filter(
      (existing) =>
        existing.id !== blockId &&
        existing.start < block.end &&
        existing.end > block.start,
    ),
  );
  if (conflicts.length) {
    const nextSlot = findNextFreeSlot(block, datesToCheck[0]);
    formError.textContent = nextSlot
      ? `Chevauchement avec ${conflicts[0].title}. Prochain créneau libre : ${nextSlot}.`
      : `Chevauchement avec ${conflicts[0].title}. Aucun créneau libre sur cette journée.`;
    return;
  }

  if (exceptionDate && document.querySelector("#exception-only").checked && blockId) {
    planning.exceptions = planning.exceptions.filter(
      (item) => !(item.blockId === blockId && item.date === exceptionDate),
    );
    planning.exceptions.push({
      id: crypto.randomUUID(),
      blockId,
      date: exceptionDate,
      updatedAt: new Date().toISOString(),
      block: {
        title: block.title,
        type: block.type,
        start: block.start,
        end: block.end,
        category: block.category,
        color: block.color,
        icon: block.icon,
        difficulty: block.difficulty,
      },
    });
  } else {
    const existingIndex = planning.blocks.findIndex((item) => item.id === blockId);
    if (existingIndex >= 0) planning.blocks[existingIndex] = block;
    else planning.blocks.push(block);
  }

  savePlanning();
  closeEditor();
  renderWeek();
  renderToday();
}

function findNextFreeSlot(block, date) {
  const occupied = getBlocksForDate(date).filter((item) => item.id !== block.id);
  const duration =
    timeToMinutes(block.end) - timeToMinutes(block.start);
  for (let start = timeToMinutes(block.start); start + duration <= 23 * 60 + 59; start += 30) {
    const end = start + duration;
    const candidateStart = minutesToTime(start);
    const candidateEnd = minutesToTime(end);
    const conflict = occupied.some(
      (item) => item.start < candidateEnd && item.end > candidateStart,
    );
    if (!conflict) return `${candidateStart}–${candidateEnd}`;
  }
  return null;
}

function timeToMinutes(value) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function minutesToTime(value) {
  const hour = String(Math.floor(value / 60)).padStart(2, "0");
  const minute = String(value % 60).padStart(2, "0");
  return `${hour}:${minute}`;
}

function deleteBlock() {
  const blockId = document.querySelector("#block-id").value;
  const exceptionDate = document.querySelector("#exception-date").value;
  if (!blockId) return;

  if (exceptionDate && document.querySelector("#exception-only").checked) {
    const removedException = planning.exceptions.find(
      (item) => item.blockId === blockId && item.date === exceptionDate,
    );
    planning.exceptions = planning.exceptions.filter(
      (item) => !(item.blockId === blockId && item.date === exceptionDate),
    );
    planning.exceptions.push({
      id: removedException?.id || crypto.randomUUID(),
      blockId,
      date: exceptionDate,
      deleted: true,
      updatedAt: new Date().toISOString(),
    });
  } else {
    const removedExceptions = planning.exceptions.filter(
      (item) => item.blockId === blockId,
    );
    planning.blocks = planning.blocks.filter((block) => block.id !== blockId);
    planning.exceptions = planning.exceptions.filter((item) => item.blockId !== blockId);
    deleteRemoteBlock(blockId);
    removedExceptions
      .filter((exception) => exception.id)
      .forEach((exception) => deleteRemoteException(exception.id));
  }
  savePlanning();
  closeEditor();
  renderWeek();
  renderToday();
}

function duplicateBlock() {
  const blockId = document.querySelector("#block-id").value;
  const block = planning.blocks.find((item) => item.id === blockId);
  if (!block) return;
  planning.blocks.push({ ...block, id: crypto.randomUUID() });
  planning.blocks[planning.blocks.length - 1].updatedAt = new Date().toISOString();
  savePlanning();
  closeEditor();
  renderWeek();
  renderToday();
}

function moveBlock(blockId, targetDate) {
  const block = planning.blocks.find((item) => item.id === blockId);
  if (!block) return;

  if (block.repeatType === "date") {
    block.date = targetDate;
  } else {
    block.days = [parseDate(targetDate).getDay()];
  }
  block.updatedAt = new Date().toISOString();

  planning.exceptions = planning.exceptions.filter((item) => item.blockId !== blockId);
  savePlanning();
  renderWeek();
  renderToday();
}

function escapeHtml(value) {
  const element = document.createElement("div");
  element.textContent = value ?? "";
  return element.innerHTML;
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const authError = document.querySelector("#auth-error");
  authError.textContent = "";
  const email = document.querySelector("#auth-email").value;
  const password = document.querySelector("#auth-password").value;
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    authError.textContent = "Connexion impossible. Vérifiez l'e-mail et le mot de passe.";
    return;
  }
  document.querySelector("#auth-dialog").close();
}

async function handleAccountButton() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session) {
    await supabase.auth.signOut();
    setSyncStatus("Local");
    document.querySelector("#account-button").textContent = "Se connecter";
    return;
  }
  document.querySelector("#auth-email").value = "clemv490@gmail.com";
  document.querySelector("#auth-dialog").showModal();
}

async function initializeAuth() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session) {
    document.querySelector("#account-button").textContent = "Se déconnecter";
    await loadPlanningFromSupabase();
  } else {
    setSyncStatus("Local");
  }

  supabase.auth.onAuthStateChange(async (event, nextSession) => {
    document.querySelector("#account-button").textContent = nextSession
      ? "Se déconnecter"
      : "Se connecter";
    if (event === "SIGNED_IN") {
      await loadPlanningFromSupabase();
    } else if (event === "SIGNED_OUT") {
      setSyncStatus("Local");
    }
  });
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
}

async function toggleNotifications() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    window.alert("Les notifications Web Push ne sont pas disponibles sur cet appareil.");
    return;
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    document.querySelector("#auth-dialog").showModal();
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    window.alert("Autorisation de notification refusée.");
    return;
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  const subscriptionJson = subscription.toJSON();
  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      user_id: user.id,
      endpoint: subscription.endpoint,
      p256dh: subscriptionJson.keys.p256dh,
      auth: subscriptionJson.keys.auth,
    },
    { onConflict: "endpoint" },
  );
  if (error) {
    console.error("Abonnement Web Push échoué.", error);
    window.alert("Impossible d'enregistrer l'abonnement.");
    return;
  }
  await supabase.from("settings").upsert(
    {
      user_id: user.id,
      notifications_enabled: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  document.querySelector("#notification-status").textContent =
    "Les notifications sont activées.";
  document.querySelector("#notification-toggle").textContent =
    "Notifications activées";
}

async function refreshNotificationStatus() {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const { data, error } = await supabase
    .from("settings")
    .select("notifications_enabled")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) {
    console.error("Lecture des réglages de notification échouée.", error);
    return;
  }
  if (!data?.notifications_enabled) return;
  document.querySelector("#notification-status").textContent =
    "Les notifications sont activées.";
  document.querySelector("#notification-toggle").textContent =
    "Notifications activées";
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("/sw.js");
  } catch (error) {
    console.error("Enregistrement du service worker échoué.", error);
  }
}

window.addEventListener("hashchange", showPageFromHash);
document.querySelector("#previous-week").addEventListener("click", () => {
  weekStart = addDays(weekStart, -7);
  renderWeek();
});
document.querySelector("#next-week").addEventListener("click", () => {
  weekStart = addDays(weekStart, 7);
  renderWeek();
});
document.querySelector("#add-block").addEventListener("click", () => openEditor());
document.querySelector("#refresh-courses").addEventListener("click", () => loadCourses(true));
document.querySelector("#close-editor").addEventListener("click", closeEditor);
document.querySelector("#delete-block").addEventListener("click", deleteBlock);
document.querySelector("#duplicate-block").addEventListener("click", duplicateBlock);
document.querySelector("#block-type").addEventListener("change", setDifficultyVisibility);
document.querySelector("#account-button").addEventListener("click", handleAccountButton);
document.querySelector("#sync-button").addEventListener("click", synchronizeNow);
document.querySelector("#close-auth").addEventListener("click", () =>
  document.querySelector("#auth-dialog").close(),
);
document.querySelector("#auth-form").addEventListener("submit", handleAuthSubmit);
document.querySelector("#notification-toggle").addEventListener("click", toggleNotifications);
form.querySelectorAll('[name="repeatType"]').forEach((radio) => {
  radio.addEventListener("change", updateRepeatVisibility);
});
form.addEventListener("submit", submitBlock);
window.addEventListener("online", syncOfflineCompletions);
showPageFromHash();
initializeAuth();
loadCourses();
registerServiceWorker();
refreshNotificationStatus();
