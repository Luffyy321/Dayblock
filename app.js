import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase-config.js";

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

function loadPlanning() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.blocks) && Array.isArray(saved.exceptions)) {
      return normalizePlanning(saved);
    }
  } catch (error) {
    console.error("Impossible de lire le planning local.", error);
  }

  return { blocks: [], exceptions: [] };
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
  return { blocks, exceptions };
}

function savePlanning() {
  planning = normalizePlanning(planning);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(planning));
  syncPlanningToSupabase();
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

async function syncPlanningToSupabase() {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    setSyncStatus("Local");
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

  const results = await Promise.all([
    blockRows.length
      ? supabase.from("blocks").upsert(blockRows, { onConflict: "id" })
      : Promise.resolve({ error: null }),
    exceptionRows.length
      ? supabase.from("exceptions").upsert(exceptionRows, { onConflict: "id" })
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

async function loadPlanningFromSupabase() {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    setSyncStatus("Local");
    return;
  }

  setSyncStatus("Synchronisation...");
  const [blockResult, exceptionResult] = await Promise.all([
    supabase.from("blocks").select("*").eq("user_id", user.id),
    supabase.from("exceptions").select("*").eq("user_id", user.id),
  ]);
  if (blockResult.error || exceptionResult.error) {
    console.error("Chargement Supabase échoué.", blockResult.error || exceptionResult.error);
    setSyncStatus("Erreur", blockResult.error?.message || exceptionResult.error?.message);
    return;
  }

  const remoteBlocks = blockResult.data.map(rowToBlock);
  const remoteExceptions = exceptionResult.data.map(rowToException);
  const mergedBlocks = mergeByUpdatedAt(planning.blocks, remoteBlocks, "id");
  const mergedExceptions = mergeByUpdatedAt(planning.exceptions, remoteExceptions, "id");

  planning = { blocks: mergedBlocks, exceptions: mergedExceptions };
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
    element.addEventListener("click", () => openEditor(block, date));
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
form.querySelectorAll('[name="repeatType"]').forEach((radio) => {
  radio.addEventListener("change", updateRepeatVisibility);
});
form.addEventListener("submit", submitBlock);
showPageFromHash();
initializeAuth();
loadCourses();
