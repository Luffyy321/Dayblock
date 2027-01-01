import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  VAPID_PUBLIC_KEY,
} from "./supabase-config.js";
import { GAMIFICATION } from "./gamification-config.js";
import { createPlanner, durationLabel, toMinutes, toTime } from "./planner.js";
import { addOperations, applyOperations, diffPlanning } from "./sync.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const STORAGE_KEY = "dayblock-planning-v1";
// Créer un formateur de date coûte cher : on n'en crée qu'un de chaque.
const PARIS_DATE = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const PARIS_TIME = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const validPages = ["aujourd-hui", "semaine", "progression", "reglages"];
const pages = document.querySelectorAll(".page");
const pageTitle = document.querySelector("#page-title");
const navigationLinks = document.querySelectorAll("[data-page]");
const weekLabel = document.querySelector("#week-label");
const editor = document.querySelector("#block-editor");
const form = document.querySelector("#block-form");
const formError = document.querySelector("#form-error");

let planning = loadPlanning();
let courses = JSON.parse(localStorage.getItem("dayblock-courses") || "[]");
let weekStart = startOfWeek(todayInParis());
let planner;
const sheet = document.querySelector("#block-sheet");
const isTemplate = (block) => block.repeatType === "weekly" && !block.days?.length;
const templateKey = (block) => `${block.type}|${block.title.trim().toLowerCase()}`;
const COLORS = {
  task: ["#6c5ce7", "#2f80ed", "#0f9d9d", "#27a35a", "#d9508a", "#e0575b", "#a34fd6", "#b7860b"],
  moment: ["#d9883d", "#8a9656", "#a87b66", "#7b8794"],
};
const ICONS = ["•", "📚", "💻", "🎨", "🎮", "🏐", "🏃", "🍽️", "😴", "🚌", "🛒", "🧹"];
const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const OUTBOX_KEY = "dayblock-outbox-v1";
const BACKUP_KEY = "dayblock-planning-backup";
let savedPlanning = structuredClone(planning);
const FAVORITES_KEY = "dayblock-favorites-v1";
const PUSH_DELAY_MS = 800;
const PULL_MIN_GAP_MS = 15000;
let favorites = readFavorites();
let syncRunning = null;
let syncWanted = false;
let pullWanted = false;
let pushTimer;
let lastPull = 0;
let currentUserId = null;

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
  const operations = diffPlanning(savedPlanning, planning);
  savedPlanning = structuredClone(planning);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(planning));
  if (!operations.length) return;
  writeOutbox(addOperations(readOutbox(), operations));
  schedulePush();
}

// Regroupe les changements rapprochés en un seul envoi, en arrière-plan.
function schedulePush() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => synchronize(false), PUSH_DELAY_MS);
}

function readFavorites() {
  try {
    const saved = JSON.parse(localStorage.getItem("dayblock-favorites-v1"));
    if (Array.isArray(saved?.keys)) return saved;
  } catch {
    // Préférence illisible : on repart de zéro.
  }
  return { keys: [], pending: false };
}

function writeFavorites(value) {
  favorites = value;
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(value));
}

const isFavorite = (block) => favorites.keys.includes(templateKey(block));

function toggleFavorite(template) {
  const key = templateKey(template);
  const keys = isFavorite(template) ? favorites.keys.filter((item) => item !== key) : [...favorites.keys, key];
  writeFavorites({ keys, pending: true });
  renderWeek();
  schedulePush();
}

function readOutbox() {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX_KEY)) || [];
  } catch {
    return [];
  }
}

function writeOutbox(queue) {
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(queue));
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
    start: row.start_time.slice(0, 5),
    end: row.end_time.slice(0, 5),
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

// Une seule synchronisation à la fois ; les demandes arrivées entre-temps sont fusionnées.
// pull = false : on envoie seulement les changements locaux, sans rien recharger.
function synchronize(pull = true) {
  syncWanted = true;
  pullWanted ||= Boolean(pull);
  syncRunning ||= (async () => {
    while (syncWanted) {
      const withPull = pullWanted;
      syncWanted = false;
      pullWanted = false;
      try {
        await runSync(withPull);
      } catch (error) {
        console.error("Synchronisation échouée.", error);
        setSyncStatus("Erreur", error.message);
      }
    }
    syncRunning = null;
  })();
  return syncRunning;
}

const ROW_BUILDERS = { blocks: blockToRow, exceptions: exceptionToRow, completions: completionToRow };

function sendOperations(operations, userId) {
  const [{ table, type }] = operations;
  if (type === "delete") {
    const query = supabase.from(table).delete();
    return table === "blocks"
      ? query.in("id", operations.map((op) => op.match.id))
      : query.match(operations[0].match);
  }
  return supabase.from(table).upsert(
    operations.map((op) => ({ ...ROW_BUILDERS[table](op.item), user_id: userId })),
    { onConflict: table === "blocks" ? "id" : "block_id,date" },
  );
}

// Envoie les changements par lots, en parallèle. Renvoie la première erreur rencontrée.
async function pushOutbox(userId) {
  const batches = new Map();
  readOutbox().forEach((op, index) => {
    // Les suppressions d'exceptions et de validations se font une par une (clé double).
    const single = op.type === "delete" && op.table !== "blocks";
    const name = single ? `single-${index}` : `${op.table}-${op.type}`;
    batches.set(name, [...(batches.get(name) || []), op]);
  });

  let failure = null;
  const acknowledge = (operations) => {
    // Ne retirer que la version envoyée : une modification plus récente reste en attente.
    const sent = new Set(operations.map((op) => op.stamp));
    writeOutbox(readOutbox().filter((item) => !sent.has(item.stamp)));
  };
  await Promise.all(
    [...batches.values()].map(async (operations) => {
      const { error } = await sendOperations(operations, userId);
      if (!error) return acknowledge(operations);
      // Un lot refusé ne doit pas bloquer les autres changements : on réessaie un par un.
      for (const op of operations) {
        const result = await sendOperations([op], userId);
        if (result.error) failure = result.error;
        else acknowledge([op]);
      }
    }),
  );
  return failure;
}

async function pushFavorites() {
  if (!favorites.pending) return null;
  const { keys } = favorites;
  const { error } = await supabase.auth.updateUser({ data: { dayblock_favorites: keys } });
  if (!error && favorites.keys === keys) writeFavorites({ keys, pending: false });
  return error;
}

// Empreinte de ce qui s'affiche, pour ne redessiner que si quelque chose a changé.
function fingerprint(value) {
  const clean = (item) =>
    Array.isArray(item)
      ? item.map(clean)
      : item && typeof item === "object"
        ? Object.fromEntries(
            Object.keys(item)
              .filter((key) => !["id", "updatedAt"].includes(key) && ![undefined, null, ""].includes(item[key]))
              .sort()
              .map((key) => [key, clean(item[key])]),
          )
        : item;
  const lines = (list, key) => list.map((item) => `${key(item)}=${JSON.stringify(clean(item))}`).sort();
  const byDay = (item) => `${item.blockId}:${item.date}`;
  return JSON.stringify([
    lines(value.blocks, (item) => item.id),
    lines(value.exceptions, byDay),
    lines(value.completions, byDay),
  ]);
}

async function runSync(pull) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    setSyncStatus("Local");
    return;
  }
  if (!navigator.onLine) {
    setSyncStatus("En attente");
    return;
  }
  if (!pull && !readOutbox().length && !favorites.pending) return;
  setSyncStatus("Envoi…");

  // 1. Envoyer les changements locaux.
  let failure = await pushOutbox(session.user.id);
  failure = (await pushFavorites()) || failure;

  // 2. Récupérer l'état du serveur (au démarrage, au retour sur l'app, ou à la demande).
  if (pull) await pullServer(session.user.id);

  if (failure) setSyncStatus("Erreur", failure.message);
  else setSyncStatus("Synchronisé");
}

async function pullServer(userId) {
  const [account, ...results] = await Promise.all([
    supabase.auth.getUser(),
    ...["blocks", "exceptions", "completions"].map((table) =>
      supabase.from(table).select("*").eq("user_id", userId),
    ),
  ]);
  const readError = results.find((result) => result.error)?.error;
  if (readError) throw readError;
  const [blocks, exceptions, completions] = results;
  lastPull = Date.now();

  if (!localStorage.getItem(BACKUP_KEY)) {
    localStorage.setItem(BACKUP_KEY, JSON.stringify(planning));
  }
  const before = fingerprint(planning) + JSON.stringify(favorites.keys);
  planning = normalizePlanning(
    applyOperations(
      {
        blocks: blocks.data.map(rowToBlock),
        exceptions: exceptions.data.map(rowToException),
        completions: completions.data.map(rowToCompletion),
      },
      readOutbox(),
    ),
  );
  savedPlanning = structuredClone(planning);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(planning));

  const remote = account.data?.user?.user_metadata?.dayblock_favorites;
  if (!favorites.pending && Array.isArray(remote)) writeFavorites({ keys: remote, pending: false });

  if (before !== fingerprint(planning) + JSON.stringify(favorites.keys)) renderAll();
  seedReserve();
}

// Au retour sur l'application, on évite de recharger deux fois de suite.
function refresh() {
  synchronize(Date.now() - lastPull > PULL_MIN_GAP_MS);
}

function setSyncStatus(text, detail = "") {
  const status = document.querySelector("#sync-status");
  status.textContent = text;
  status.dataset.state = text === "Synchronisé" ? "ok" : text === "Erreur" ? "error" : "wait";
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
  await synchronize();
}

function dateInParis(value) {
  const values = Object.fromEntries(PARIS_DATE.formatToParts(value).map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function todayInParis() {
  return dateInParis(new Date());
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
    const next = data.courses || [];
    if (JSON.stringify(next) === JSON.stringify(courses) && !forceRefresh) return;
    courses = next;
    localStorage.setItem("dayblock-courses", JSON.stringify(courses));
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

  const courseBlocks = coursesByDate().get(dateString) || [];

  const exceptionOnly = planning.exceptions
    .filter((exception) => exception.date === dateString && exception.isStandalone)
    .map((exception) => exception.block);

  return [...localBlocks, ...courseBlocks, ...exceptionOnly].sort((a, b) =>
    a.start.localeCompare(b.start),
  );
}

function courseTimeInParis(value) {
  return PARIS_TIME.format(new Date(value));
}

// Les cours sont convertis une seule fois, puis rangés par jour.
let courseIndex = { source: null, days: new Map() };
function coursesByDate() {
  if (courseIndex.source === courses) return courseIndex.days;
  const days = new Map();
  courses.forEach((course) => {
    const date = dateInParis(new Date(course.start));
    if (!days.has(date)) days.set(date, []);
    days.get(date).push({
      id: `course-${course.start}-${course.title}`,
      title: course.title,
      type: "course",
      start: courseTimeInParis(course.start),
      end: courseTimeInParis(course.end),
      category: course.room || "Cours",
      color: "#7d9cc8",
      icon: "▤",
      readonly: true,
    });
  });
  courseIndex = { source: courses, days };
  return days;
}

function renderWeek() {
  const endDate = addDays(weekStart, 6);
  weekLabel.textContent = `${formatDate(weekStart, { day: "numeric", month: "short" })} – ${formatDate(endDate, {
    day: "numeric",
    month: "short",
  })}`;
  planner?.render();
}

function nowMinutes() {
  return toMinutes(courseTimeInParis(new Date()));
}

function statusOf(block, date) {
  const { status } = getCompletion(block.id, date);
  return status === "todo" && isPassed(block, date) ? "passed" : status;
}

// Réserve : uniquement les modèles, qu'on peut donc supprimer sans toucher au planning.
function getTemplates() {
  const seen = new Map();
  planning.blocks.filter(isTemplate).forEach((block) => {
    if (!seen.has(templateKey(block))) seen.set(templateKey(block), block);
  });
  return [...seen.values()].sort(
    (a, b) =>
      isFavorite(b) - isFavorite(a) || a.type.localeCompare(b.type) * -1 || a.title.localeCompare(b.title, "fr"),
  );
}

function asTemplate(block) {
  const length = toMinutes(block.end) - toMinutes(block.start);
  return {
    ...block,
    id: crypto.randomUUID(),
    start: "09:00",
    end: toTime(Math.min(23 * 60 + 59, 9 * 60 + length)),
    repeatType: "weekly",
    days: [],
    date: "",
    updatedAt: new Date().toISOString(),
  };
}

function addToReserve(block) {
  if (!planning.blocks.some((item) => isTemplate(item) && templateKey(item) === templateKey(block))) {
    planning.blocks.push(asTemplate(block));
  }
}

// Une seule fois : remplit la réserve avec les blocs déjà présents dans le planning.
function seedReserve() {
  if (localStorage.getItem("dayblock-reserve-v1") || !planning.blocks.length) return;
  localStorage.setItem("dayblock-reserve-v1", "1");
  planning.blocks.filter((block) => !isTemplate(block)).forEach(addToReserve);
  savePlanning();
}

// Couleur la moins utilisée parmi celles prévues pour ce type.
function nextColor(type) {
  const used = getTemplates().filter((block) => block.type === type).map((block) => block.color);
  const count = (color) => used.filter((item) => item === color).length;
  return COLORS[type].reduce((best, color) => (count(color) < count(best) ? color : best));
}

function recolorBlocks() {
  const chosen = new Map();
  const ranks = { task: 0, moment: 0 };
  const colorFor = (block) => {
    const key = templateKey(block);
    if (!chosen.has(key)) chosen.set(key, COLORS[block.type][ranks[block.type]++ % COLORS[block.type].length]);
    return chosen.get(key);
  };
  const updatedAt = new Date().toISOString();
  planning.blocks.forEach((block) => Object.assign(block, { color: colorFor(block), updatedAt }));
  planning.exceptions.forEach((exception) => {
    if (exception.block) Object.assign(exception, { block: { ...exception.block, color: colorFor(exception.block) }, updatedAt });
  });
  savePlanning();
  renderAll();
  toast("Nouvelles couleurs appliquées.");
}

function removeBlock(blockId, date, onlyThisDay) {
  if (date && onlyThisDay) {
    const previous = planning.exceptions.find((item) => item.blockId === blockId && item.date === date);
    planning.exceptions = planning.exceptions.filter((item) => item !== previous);
    planning.exceptions.push({
      id: previous?.id || crypto.randomUUID(),
      blockId,
      date,
      deleted: true,
      updatedAt: new Date().toISOString(),
    });
  } else {
    const target = planning.blocks.find((item) => item.id === blockId);
    // Supprimer un bloc de réserve retire aussi ses doublons.
    const removed = (item) =>
      item.id === blockId || (target && isTemplate(target) && isTemplate(item) && templateKey(item) === templateKey(target));
    planning.blocks = planning.blocks.filter((item) => !removed(item));
    planning.exceptions = planning.exceptions.filter((item) => item.blockId !== blockId);
  }
  savePlanning();
  renderAll();
  toast("Bloc supprimé.");
}

function editScope() {
  return document.querySelector('[name="scope"]:checked').value;
}

function findConflict(dates, start, end, ignoredId) {
  for (const date of dates) {
    const other = getBlocksForDate(date).find(
      (item) => item.id !== ignoredId && toMinutes(item.start) < end && toMinutes(item.end) > start,
    );
    if (other) return other;
  }
  return null;
}

function weekDateFor(day) {
  return addDays(weekStart, day === 0 ? 6 : day - 1);
}

function placeTemplate(template, date, start, end) {
  const conflict = findConflict([date], start, end);
  if (conflict) return toast(`Déjà pris par « ${conflict.title} ».`);
  const weekly = editScope() === "series";
  planning.blocks.push({
    ...template,
    id: crypto.randomUUID(),
    start: toTime(start),
    end: toTime(end),
    repeatType: weekly ? "weekly" : "date",
    days: weekly ? [parseDate(date).getDay()] : [],
    date: weekly ? "" : date,
    updatedAt: new Date().toISOString(),
  });
  savePlanning();
  renderAll();
  toast(weekly ? `« ${template.title} » ajouté chaque semaine.` : `« ${template.title} » ajouté ce jour.`);
}

// Déplacement ou changement de durée depuis la grille.
function changeBlock(shown, sourceDate, targetDate, start, end) {
  const block = planning.blocks.find((item) => item.id === shown.id);
  if (!block) return;
  const moved = sourceDate !== targetDate;
  if (!moved && start === toMinutes(shown.start) && end === toMinutes(shown.end)) return;
  if (moved && ["done", "partial"].includes(getCompletion(block.id, sourceDate).status)) {
    return toast("Annule la validation avant de changer cette tâche de jour.");
  }
  const series = block.repeatType === "weekly" && editScope() === "series";
  const sourceDay = parseDate(sourceDate).getDay();
  const targetDay = parseDate(targetDate).getDay();
  const days = series ? [...new Set([...block.days.filter((day) => day !== sourceDay), targetDay])] : [];
  const dates = series ? days.map(weekDateFor) : [targetDate];
  const conflict = findConflict(dates, start, end, block.id);
  if (conflict) return toast(`Déjà pris par « ${conflict.title} ».`);

  const times = { start: toTime(start), end: toTime(end) };
  const updatedAt = new Date().toISOString();
  const previous = planning.exceptions.find((item) => item.blockId === block.id && item.date === sourceDate);
  const others = planning.exceptions.filter((item) => item !== previous);

  if (block.repeatType === "date") {
    Object.assign(block, times, { date: targetDate, updatedAt });
  } else if (series) {
    Object.assign(block, times, { days, updatedAt });
    planning.exceptions = others.filter(
      (item) => !moved || item.blockId !== block.id || parseDate(item.date).getDay() !== sourceDay,
    );
  } else if (moved) {
    planning.blocks.push({
      ...block,
      ...previous?.block,
      ...times,
      id: crypto.randomUUID(),
      repeatType: "date",
      date: targetDate,
      days: [],
      updatedAt,
    });
    planning.exceptions = [
      ...others,
      { id: previous?.id || crypto.randomUUID(), blockId: block.id, date: sourceDate, deleted: true, updatedAt },
    ];
  } else {
    const { title, type, category, color, icon, difficulty } = shown;
    planning.exceptions = [
      ...others,
      {
        id: previous?.id || crypto.randomUUID(),
        blockId: block.id,
        date: sourceDate,
        updatedAt,
        block: { title, type, category, color, icon, difficulty, ...times },
      },
    ];
  }
  savePlanning();
  renderAll();
}

function renderAll() {
  renderWeek();
  renderToday();
  renderProgression();
}

let toastTimer;
function toast(message) {
  const node = document.querySelector("#toast");
  node.textContent = message;
  node.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("is-visible"), 3500);
}

function openSheet(shown, date) {
  const isTask = shown.type === "task";
  const status = isTask ? statusOf(shown, date) : "";
  const labels = { todo: "À faire", done: "Fait", partial: "Partiel", passed: "Passé" };
  sheet.style.setProperty("--block-color", shown.color);
  document.querySelector("#sheet-title").textContent = `${shown.icon} ${shown.title}`;
  document.querySelector("#sheet-time").textContent =
    `${formatDate(date, { weekday: "long", day: "numeric", month: "long" })}, ${shown.start} – ${shown.end}`;
  document.querySelector("#sheet-meta").textContent = [shown.category, labels[status]].filter(Boolean).join(", ");
  const actions = document.querySelector("#sheet-actions");
  actions.replaceChildren();
  const add = (label, className, action, keepOpen = false) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", () => {
      if (!keepOpen) sheet.close();
      action();
    });
    actions.append(button);
  };
  if (isTask) {
    if (status === "done" || status === "partial") {
      add("Annuler la validation", "secondary-button", () => cancelCompletion(shown.id, date));
    } else if (canValidateTask(shown, date)) {
      add("Fait", "primary-button", () => setCompletion(shown, date, "done"));
      add("À moitié", "secondary-button", () => setCompletion(shown, date, "partial"));
    }
    add("Reporter", "secondary-button", () => reportTask(shown, date));
  }
  if (!shown.readonly) {
    add("Modifier", "secondary-button", () => openEditor(shown, date));
    const weekly = planning.blocks.find((item) => item.id === shown.id)?.repeatType === "weekly";
    add("Supprimer", "danger-button", () => {
      actions.replaceChildren();
      document.querySelector("#sheet-meta").textContent = "Que veux-tu supprimer ?";
      if (weekly) {
        add("Seulement ce jour", "danger-button", () => removeBlock(shown.id, date, true));
        add("Toute la répétition", "danger-button", () => removeBlock(shown.id, date, false));
      } else {
        add("Supprimer ce bloc", "danger-button", () => removeBlock(shown.id, date, false));
      }
      add("Garder", "secondary-button", () => {});
    }, true);
  }
  sheet.showModal();
}

function isPassed(block, date) {
  const deadline = parseDate(addDays(date, 1));
  const [hour, minute] = block.end.split(":").map(Number);
  deadline.setHours(hour, minute, 59, 999);
  return new Date() > deadline;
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
  toast(`+${xp} XP`);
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

  const streak = calculateStreak();
  document.querySelector("#streak-value").textContent = `${streak} jour${streak > 1 ? "s" : ""}`;
  document.querySelector("#joker-label").textContent =
    "1 joker disponible cette semaine";
}

function calculateStreak() {
  let streak = 0;
  let jokerUsed = false;
  // Avant la première tâche validée, aucun jour ne peut compter : inutile de remonter plus loin.
  const first = planning.completions
    .filter((item) => ["done", "partial"].includes(item.status))
    .reduce((oldest, item) => (!oldest || item.date < oldest ? item.date : oldest), "");
  if (!first) return 0;
  const today = todayInParis();
  for (let offset = 0; offset < 366; offset += 1) {
    const date = addDays(today, -offset);
    if (date < first) break;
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
    if (offset === 0) continue;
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
  const now = nowMinutes();
  const current = blocks.find((block) => toMinutes(block.start) <= now && toMinutes(block.end) > now);
  const next = blocks.find((block) => toMinutes(block.start) > now);

  const hero = document.querySelector("#now-card");
  hero.style.setProperty("--block-color", current?.color || "var(--accent)");
  document.querySelector("#today-date").textContent = formatDate(date, { weekday: "long", day: "numeric", month: "long" });
  document.querySelector("#current-block").textContent = current ? `${current.icon} ${current.title}` : "Rien de prévu";
  document.querySelector("#current-time").textContent = current
    ? `Encore ${durationLabel(toMinutes(current.end) - now)}, jusqu'à ${current.end}`
    : next
      ? `Libre pendant ${durationLabel(toMinutes(next.start) - now)}`
      : "Ta journée est terminée.";
  const progress = document.querySelector("#current-progress");
  progress.hidden = !current;
  if (current) {
    const length = toMinutes(current.end) - toMinutes(current.start);
    progress.firstElementChild.style.width = `${((now - toMinutes(current.start)) / length) * 100}%`;
  }
  document.querySelector("#next-block").textContent = next ? `Ensuite à ${next.start} : ${next.icon} ${next.title}` : "";
  const validate = document.querySelector("#current-validate");
  validate.hidden = !(current?.type === "task" && statusOf(current, date) === "todo");
  validate.onclick = () => setCompletion(current, date, "done");

  const tasks = blocks.filter((block) => block.type === "task");
  const done = tasks.filter((block) => ["done", "partial"].includes(statusOf(block, date))).length;
  document.querySelector("#today-count").textContent = tasks.length
    ? `${done} sur ${tasks.length} ${tasks.length > 1 ? "tâches faites" : "tâche faite"}`
    : "";

  const summary = document.querySelector("#today-summary");
  summary.replaceChildren();
  if (!blocks.length) {
    summary.innerHTML = '<p class="muted">Aucun bloc aujourd’hui. <a href="#semaine">Remplir ma semaine</a></p>';
    return;
  }
  blocks.forEach((block) => {
    const status = block.type === "task" ? statusOf(block, date) : "";
    const item = document.createElement("button");
    item.type = "button";
    item.className = `today-block type-${block.type} ${status ? `status-${status}` : ""}${toMinutes(block.end) <= now ? " is-past" : ""}${block === current ? " is-current" : ""}`;
    item.style.setProperty("--block-color", block.color);
    const mark = status === "done" ? "✓" : status === "partial" ? "◐" : "";
    item.innerHTML = `<time>${escapeHtml(block.start)}<small>${escapeHtml(block.end)}</small></time><span class="today-title"><strong>${escapeHtml(block.icon)} ${escapeHtml(block.title)}</strong><small>${escapeHtml(block.category)}</small></span><span class="today-mark">${mark}</span>`;
    item.addEventListener("click", () => openSheet(block, date));
    summary.append(item);
  });
}

function choiceChips(container, name, values, selected, decorate) {
  container.replaceChildren(
    ...values.map((value) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = name;
      input.value = value;
      input.checked = value === selected;
      const face = document.createElement("span");
      decorate(face, value, label);
      label.append(input, face);
      return label;
    }),
  );
}

function renderColors(selected) {
  const type = form.elements.type.value;
  const values = selected && !COLORS[type].includes(selected) ? [...COLORS[type], selected] : COLORS[type];
  choiceChips(document.querySelector("#color-choices"), "color", values, selected || nextColor(type), (face, value, label) => {
    label.style.setProperty("--swatch", value);
    face.setAttribute("aria-label", `Couleur ${values.indexOf(value) + 1}`);
  });
}

function renderDurations() {
  const start = form.elements.start.value;
  const end = form.elements.end.value;
  const length = start && end ? toMinutes(end) - toMinutes(start) : 0;
  const values = length > 0 && !DURATIONS.includes(length) ? [...DURATIONS, length].sort((a, b) => a - b) : DURATIONS;
  choiceChips(document.querySelector("#duration-choices"), "duration", values.map(String), String(length), (face, value) => {
    face.textContent = durationLabel(Number(value));
  });
}

function applyDuration(length) {
  if (!form.elements.start.value) return;
  const start = toMinutes(form.elements.start.value);
  form.elements.end.value = toTime(Math.min(23 * 60 + 59, start + length));
}

function openEditor(block = null, date = null, options = {}) {
  const template = options.template || Boolean(block && isTemplate(block));
  form.reset();
  form.dataset.template = template ? "1" : "";
  formError.textContent = "";
  document.querySelector("#block-id").value = block?.id || "";
  document.querySelector("#exception-date").value = date || "";
  document.querySelector("#editor-title").textContent = template
    ? block ? "Modifier un bloc de réserve" : "Nouveau bloc de réserve"
    : block ? "Modifier le bloc" : "Nouveau bloc";

  const type = block?.type === "moment" ? "moment" : "task";
  form.elements.type.value = type;
  form.elements.title.value = block?.title || "";
  form.elements.category.value = block?.category || "";
  form.elements.start.value = block?.start || (options.start !== undefined ? toTime(options.start) : "09:00");
  form.elements.end.value = block?.end || (options.end !== undefined ? toTime(options.end) : "10:00");
  form.elements.difficulty.value = block?.difficulty || "easy";

  const icon = block?.icon || "•";
  const icons = ICONS.includes(icon) ? ICONS : [...ICONS, icon];
  choiceChips(document.querySelector("#icon-choices"), "icon", icons, icon, (face, value) => {
    face.textContent = value === "•" ? "Aucune" : value;
  });
  renderColors(block?.color);
  renderDurations();
  document.querySelector("#category-list").replaceChildren(
    ...[...new Set(planning.blocks.map((item) => item.category).filter(Boolean))].map((value) => new Option(value)),
  );

  form.elements.repeatType.value = block?.repeatType || "weekly";
  form.elements.date.value = block?.date || date || todayInParis();
  const dayOfDate = String(parseDate(date || todayInParis()).getDay());
  document.querySelectorAll("#weekday-picker input").forEach((checkbox) => {
    checkbox.checked = block ? block.days?.includes(Number(checkbox.value)) || false : checkbox.value === dayOfDate;
  });

  const canLimit = Boolean(block && date && !template && block.repeatType === "weekly");
  document.querySelector("#exception-option").hidden = !canLimit;
  document.querySelector("#exception-only").checked = canLimit && editScope() === "once";
  document.querySelector("#repeat-field").hidden = template;
  document.querySelector("#time-row").hidden = template;
  document.querySelector("#delete-block").hidden = !block;
  document.querySelector("#delete-block").textContent = template ? "Retirer" : "Supprimer";
  document.querySelector("#delete-block").dataset.armed = "";
  document.querySelector("#duplicate-block").hidden = !block || template;
  setDifficultyVisibility();
  updateRepeatVisibility();
  editor.showModal();
  form.scrollTop = 0;
  document.querySelector(".editor-body").scrollTop = 0;
}

function closeEditor() {
  editor.close();
}

function updateRepeatVisibility() {
  const repeatType = form.elements.repeatType.value;
  const onlyThisDay = document.querySelector("#exception-only").checked;
  document.querySelector("#repeat-choices").hidden = onlyThisDay;
  document.querySelector("#single-date-field").hidden = onlyThisDay || repeatType !== "date";
  document.querySelector("#weekday-picker").hidden = onlyThisDay || repeatType !== "weekly";
}

function setDifficultyVisibility() {
  document.querySelector("#difficulty-field").hidden = form.elements.type.value !== "task";
}

function submitBlock(event) {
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
  const template = Boolean(form.dataset.template);
  const repeatType = template ? "weekly" : data.get("repeatType");
  const days = template
    ? []
    : [...document.querySelectorAll("#weekday-picker input:checked")].map((checkbox) => Number(checkbox.value));
  if (!template && repeatType === "weekly" && days.length === 0) {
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
    category: data.get("category").trim() || (data.get("type") === "task" ? "Tâche" : "Pause"),
    color: data.get("color"),
    icon: data.get("icon").trim(),
    difficulty: data.get("type") === "task" ? data.get("difficulty") : "",
    repeatType,
    days,
    date: repeatType === "date" ? data.get("date") : "",
    updatedAt: new Date().toISOString(),
  };

  const onlyThisDay = exceptionDate && blockId && document.querySelector("#exception-only").checked;
  const datesToCheck = template
    ? []
    : onlyThisDay
      ? [exceptionDate]
      : repeatType === "date"
        ? [block.date]
        : block.days.map(weekDateFor);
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
    const previous = planning.blocks[existingIndex];
    if (template && previous && isFavorite(previous) && templateKey(previous) !== templateKey(block)) {
      const keys = favorites.keys.map((key) => (key === templateKey(previous) ? templateKey(block) : key));
      writeFavorites({ keys, pending: true });
    }
    if (existingIndex >= 0) planning.blocks[existingIndex] = block;
    else planning.blocks.push(block);
    if (!template && !blockId) addToReserve(block);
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

// Deux appuis pour supprimer, afin d'éviter les erreurs.
function deleteBlock() {
  const button = document.querySelector("#delete-block");
  const blockId = document.querySelector("#block-id").value;
  if (!blockId) return;
  if (!button.dataset.armed) {
    button.dataset.armed = "1";
    button.textContent = "Confirmer ?";
    return;
  }
  closeEditor();
  removeBlock(blockId, document.querySelector("#exception-date").value, document.querySelector("#exception-only").checked);
}

function duplicateBlock() {
  const blockId = document.querySelector("#block-id").value;
  const block = planning.blocks.find((item) => item.id === blockId);
  if (!block) return;
  const date = document.querySelector("#exception-date").value || block.date || todayInParis();
  const copy = { ...block, id: crypto.randomUUID(), updatedAt: new Date().toISOString() };
  const slot = findNextFreeSlot(copy, date);
  if (!slot) {
    formError.textContent = "Aucun créneau libre plus tard dans cette journée.";
    return;
  }
  [copy.start, copy.end] = slot.split("–");
  if (copy.repeatType === "weekly") copy.days = [parseDate(date).getDay()];
  else copy.date = date;
  planning.blocks.push(copy);
  savePlanning();
  closeEditor();
  renderAll();
  toast(`Copie placée à ${copy.start}.`);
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
    document.querySelector("#account-button").textContent = "Connexion";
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
    currentUserId = session.user.id;
    document.querySelector("#account-button").textContent = "Déconnexion";
    await synchronize();
  } else {
    setSyncStatus("Local");
  }

  supabase.auth.onAuthStateChange((event, nextSession) => {
    document.querySelector("#account-button").textContent = nextSession
      ? "Déconnexion"
      : "Connexion";
    if (event === "SIGNED_IN" && nextSession.user.id !== currentUserId) {
      currentUserId = nextSession.user.id;
      setTimeout(() => {
        synchronize();
        loadCourses();
        refreshNotificationStatus();
      }, 0);
    } else if (event === "SIGNED_OUT") {
      currentUserId = null;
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

planner = createPlanner({
  today: todayInParis,
  nowMinutes,
  weekDates: () => Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)),
  dayName: (date) => formatDate(date, { weekday: "short" }),
  blocksFor: getBlocksForDate,
  templates: getTemplates,
  statusOf,
  onOpen: openSheet,
  onPlace: placeTemplate,
  onChange: changeBlock,
  onCreate: (date, start, end) => openEditor(null, date, { start, end }),
  onEditTemplate: (template) => openEditor(template),
  isFavorite,
  onToggleFavorite: toggleFavorite,
});

const themeSelect = document.querySelector("#theme-select");
function applyTheme(theme) {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}
themeSelect.value = localStorage.getItem("dayblock-theme") || "system";
applyTheme(themeSelect.value);
themeSelect.addEventListener("change", () => {
  localStorage.setItem("dayblock-theme", themeSelect.value);
  applyTheme(themeSelect.value);
});
document.querySelector("#export-data").addEventListener("click", () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(planning, null, 2)], { type: "application/json" }));
  link.download = `dayblock-${todayInParis()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
document.querySelector("#new-template").addEventListener("click", () => openEditor(null, null, { template: true }));
document.querySelector("#today-week").addEventListener("click", () => {
  weekStart = startOfWeek(todayInParis());
  renderWeek();
});
document.querySelector("#recolor-blocks").addEventListener("click", recolorBlocks);
document.querySelector("#close-sheet").addEventListener("click", () => sheet.close());
setInterval(() => {
  if (document.visibilityState !== "visible") return;
  renderToday();
  renderWeek();
  refresh();
}, 60000);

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
form.addEventListener("change", (event) => {
  const { name, value, id } = event.target;
  if (name === "type") {
    setDifficultyVisibility();
    renderColors();
  } else if (name === "duration") applyDuration(Number(value));
  else if (name === "start") {
    const chosen = form.querySelector('[name="duration"]:checked');
    if (chosen) applyDuration(Number(chosen.value));
  } else if (name === "end") renderDurations();
  else if (id === "exception-only") updateRepeatVisibility();
});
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
window.addEventListener("online", () => synchronize());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refresh();
  // En quittant l'app, on envoie tout de suite ce qui attend.
  else synchronize(false);
});
showPageFromHash();
supabase.auth.getSession().then(({ data }) => {
  if (data.session) return;
  seedReserve();
  renderAll();
});
initializeAuth();
loadCourses();
registerServiceWorker();
refreshNotificationStatus();
