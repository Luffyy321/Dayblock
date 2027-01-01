// Grille horaire de la semaine : réserve de blocs, glisser-déposer et redimensionnement.
const HOUR = 56; // hauteur d'une heure, en pixels
const SNAP = 15;
const LAST = 23 * 60 + 59;

export const toMinutes = (value) => {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
};
export const toTime = (value) =>
  `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
export const durationLabel = (minutes) => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${String(rest).padStart(2, "0")}` : `${hours} h`;
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Place côte à côte les blocs qui se chevauchent (ex. un cours arrivé sur une tâche).
function layout(blocks) {
  const sorted = [...blocks].sort((a, b) => a.start.localeCompare(b.start));
  const result = [];
  let group = [];
  let groupEnd = 0;
  const flush = () => {
    const lanes = [];
    const placed = group.map((block) => {
      let lane = lanes.findIndex((end) => end <= toMinutes(block.start));
      if (lane < 0) lane = lanes.length;
      lanes[lane] = toMinutes(block.end);
      return { block, lane };
    });
    placed.forEach((item) => result.push({ ...item, lanes: lanes.length }));
    group = [];
  };
  sorted.forEach((block) => {
    if (group.length && toMinutes(block.start) >= groupEnd) flush();
    group.push(block);
    groupEnd = Math.max(groupEnd, toMinutes(block.end));
  });
  if (group.length) flush();
  return result;
}

export function createPlanner(api) {
  const grid = document.querySelector("#week-grid");
  const scroller = document.querySelector("#grid-scroll");
  const reserve = document.querySelector("#reserve-list");
  const tabs = document.querySelector("#day-tabs");
  const hint = document.querySelector("#placing-hint");
  let selectedDay = api.today();
  let picked = null; // bloc de la réserve choisi d'un toucher
  let drag = null;
  let ignoreClick = false;
  let pendingRender = false;
  let firstHour = 6;
  let scrolled = false;

  // Empêche le défilement tactile pendant qu'on déplace un bloc.
  document.addEventListener("touchmove", (event) => {
    if (drag?.active) event.preventDefault();
  }, { passive: false });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (drag) finish(true);
    else if (picked) {
      picked = null;
      render();
    }
  });

  function startDrag(event, options) {
    if (event.button > 0 || drag) return;
    const source = event.currentTarget;
    drag = { ...options, source, pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false };
    const touch = event.pointerType !== "mouse";
    if (options.kind === "resize") activate();
    else if (touch) drag.timer = setTimeout(activate, 300);
    drag.touch = touch;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  }

  function activate() {
    if (!drag) return;
    drag.active = true;
    drag.source.classList.add("is-dragging");
    navigator.vibrate?.(15);
    if (drag.kind === "resize") return;
    drag.ghost = el("div", "drag-ghost", drag.block.title);
    drag.ghost.style.setProperty("--block-color", drag.block.color);
    document.body.append(drag.ghost);
    moveGhost(drag.x, drag.y);
  }

  function moveGhost(x, y) {
    if (drag.ghost) drag.ghost.style.transform = `translate(${x + 12}px, ${y - 20}px)`;
  }

  function move(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const distance = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    if (!drag.active) {
      if (distance < 8) return;
      if (drag.touch) return finish(true); // c'est un défilement
      activate();
    }
    moveGhost(event.clientX, event.clientY);
    drag.moved = drag.moved || distance > 4;
    const bounds = scroller.getBoundingClientRect();
    if (event.clientY > bounds.bottom - 40) scroller.scrollTop += 12;
    else if (event.clientY < bounds.top + 40 && event.clientY > bounds.top - 20) scroller.scrollTop -= 12;
    preview(event.clientX, event.clientY);
  }

  function preview(x, y) {
    document.querySelector(".drop-preview")?.remove();
    drag.target = null;
    let column;
    let start;
    let end;
    if (drag.kind === "resize") {
      column = drag.source.closest(".day-lane");
      start = toMinutes(drag.block.start);
      const pointer = firstHour * 60 + ((y - column.getBoundingClientRect().top) / HOUR) * 60;
      end = Math.min(LAST, Math.max(start + SNAP, Math.round(pointer / SNAP) * SNAP));
    } else {
      column = document.elementFromPoint(x, y)?.closest(".day-lane");
      if (!column) return;
      const duration = toMinutes(drag.block.end) - toMinutes(drag.block.start);
      const pointer = firstHour * 60 + ((y - column.getBoundingClientRect().top - drag.offset) / HOUR) * 60;
      start = Math.max(firstHour * 60, Math.min(24 * 60 - duration, Math.round(pointer / SNAP) * SNAP));
      start = Math.max(0, start);
      end = Math.min(LAST, start + duration);
    }
    drag.target = { date: column.dataset.date, start, end };
    const box = el("div", "drop-preview", `${toTime(start)} – ${toTime(end)} · ${durationLabel(end - start)}`);
    place(box, start, end);
    column.append(box);
  }

  function place(node, start, end) {
    node.style.top = `${((start - firstHour * 60) / 60) * HOUR}px`;
    node.style.height = `${Math.max(22, ((end - start) / 60) * HOUR - 2)}px`;
  }

  function up(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    finish(false);
  }
  function cancel(event) {
    if (drag && event.pointerId === drag.pointerId) finish(true);
  }

  function finish(aborted) {
    const current = drag;
    if (!current) return;
    drag = null;
    clearTimeout(current.timer);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    current.ghost?.remove();
    current.source.classList.remove("is-dragging");
    document.querySelector(".drop-preview")?.remove();
    if (current.active) {
      ignoreClick = true;
      setTimeout(() => (ignoreClick = false), 50);
    }
    const target = current.target;
    if (!aborted && current.active && target) {
      if (current.kind === "new") api.onPlace(current.block, target.date, target.start, target.end);
      else api.onChange(current.block, current.date, target.date, target.start, target.end);
    }
    if (pendingRender) render();
  }

  function card(block, date, lane, lanes) {
    const start = toMinutes(block.start);
    const end = toMinutes(block.end);
    const status = block.type === "task" ? api.statusOf(block, date) : "";
    const node = el("div", `tile type-${block.type}${status ? ` status-${status}` : ""}${end - start < 45 ? " is-short" : ""}`);
    node.style.setProperty("--block-color", block.color);
    place(node, start, end);
    node.style.left = `calc(${(lane / lanes) * 100}% + 2px)`;
    node.style.width = `calc(${100 / lanes}% - 4px)`;
    const open = el("button", "tile-body");
    open.type = "button";
    open.setAttribute("aria-label", `${block.title}, ${block.start} à ${block.end}`);
    const mark = status === "done" ? "✓ " : status === "partial" ? "◐ " : "";
    open.append(el("strong", "", `${mark}${block.icon} ${block.title}`), el("span", "", `${block.start} – ${block.end}`));
    open.addEventListener("click", () => {
      if (!ignoreClick) api.onOpen(block, date);
    });
    node.append(open);
    if (!block.readonly) {
      open.addEventListener("pointerdown", (event) => {
        startDrag(event, { kind: "move", block, date, offset: event.clientY - node.getBoundingClientRect().top });
      });
      const handle = el("span", "tile-resize");
      handle.title = "Étirer pour changer la durée";
      handle.addEventListener("pointerdown", (event) => {
        event.stopPropagation();
        startDrag(event, { kind: "resize", block, date });
      });
      node.append(handle);
    }
    return node;
  }

  function renderReserve() {
    reserve.replaceChildren();
    const templates = api.templates();
    if (!templates.length) {
      reserve.append(el("p", "reserve-empty", "Ta réserve est vide. Ajoute un bloc avec le bouton +."));
    }
    templates.forEach((template) => {
      const minutes = toMinutes(template.end) - toMinutes(template.start);
      const item = el("div", `piece type-${template.type}`);
      item.style.setProperty("--block-color", template.color);
      const main = el("button", "piece-main");
      main.type = "button";
      main.setAttribute("aria-pressed", String(picked?.id === template.id));
      main.append(
        el("strong", "", `${template.icon} ${template.title}`),
        el("span", "", `${durationLabel(minutes)}, ${template.type === "task" ? "tâche" : "moment"}`),
      );
      main.addEventListener("pointerdown", (event) => startDrag(event, { kind: "new", block: template, offset: 10 }));
      main.addEventListener("click", () => {
        if (ignoreClick) return;
        picked = picked?.id === template.id ? null : template;
        render();
      });
      item.append(main);
      const favorite = api.isFavorite(template);
      const star = el("button", "piece-star", favorite ? "★" : "☆");
      star.type = "button";
      star.setAttribute("aria-pressed", String(favorite));
      star.setAttribute("aria-label", `Favori : ${template.title}`);
      star.title = favorite ? "Retirer des favoris" : "Mettre en favori";
      star.addEventListener("click", () => api.onToggleFavorite(template));
      const actions = el("div", "piece-actions");
      const edit = el("button", "piece-edit", "✎");
      edit.type = "button";
      edit.setAttribute("aria-label", `Modifier ou retirer ${template.title}`);
      edit.addEventListener("click", () => api.onEditTemplate(template));
      actions.append(star, edit);
      item.append(actions);
      reserve.append(item);
    });
    hint.hidden = !picked;
    if (picked) hint.textContent = `Touche une heure dans la grille pour poser « ${picked.title} ».`;
  }

  function render() {
    if (drag) {
      pendingRender = true;
      return;
    }
    pendingRender = false;
    const dates = api.weekDates();
    const today = api.today();
    if (!dates.includes(selectedDay)) selectedDay = dates.includes(today) ? today : dates[0];
    const byDate = new Map(dates.map((date) => [date, api.blocksFor(date)]));
    const starts = [...byDate.values()].flat().map((block) => toMinutes(block.start));
    firstHour = Math.min(6, ...starts.map((value) => Math.floor(value / 60)));
    const scrollTop = scroller.scrollTop;

    tabs.replaceChildren(...dates.map((date) => {
      const tab = el("button", `day-tab${date === today ? " is-today" : ""}`);
      tab.type = "button";
      tab.setAttribute("aria-pressed", String(date === selectedDay));
      tab.append(el("span", "", api.dayName(date)), el("strong", "", String(Number(date.slice(8)))));
      tab.addEventListener("click", () => {
        selectedDay = date;
        render();
      });
      return tab;
    }));

    grid.replaceChildren();
    grid.style.setProperty("--hour", `${HOUR}px`);
    grid.classList.toggle("is-placing", Boolean(picked));
    const hours = el("div", "hour-column");
    hours.append(el("div", "lane-head"));
    const scale = el("div", "hour-scale");
    for (let hour = firstHour; hour < 24; hour += 1) scale.append(el("span", "", `${hour} h`));
    hours.append(scale);
    grid.append(hours);

    dates.forEach((date) => {
      const column = el("section", `day-column${date === selectedDay ? " is-selected" : ""}${date === today ? " is-today" : ""}`);
      const head = el("header", "lane-head");
      head.append(el("span", "", api.dayName(date)), el("strong", "", String(Number(date.slice(8)))));
      const lane = el("div", "day-lane");
      lane.dataset.date = date;
      lane.style.height = `${(24 - firstHour) * HOUR}px`;
      lane.addEventListener("click", (event) => {
        if (event.target !== lane || ignoreClick) return;
        const offset = event.clientY - lane.getBoundingClientRect().top;
        const start = firstHour * 60 + Math.floor((offset / HOUR) * 2) * 30;
        if (picked) {
          const length = toMinutes(picked.end) - toMinutes(picked.start);
          const template = picked;
          picked = null;
          api.onPlace(template, date, start, Math.min(LAST, start + length));
          render();
        } else {
          api.onCreate(date, start, Math.min(LAST, start + 60));
        }
      });
      layout(byDate.get(date)).forEach(({ block, lane: index, lanes }) => lane.append(card(block, date, index, lanes)));
      if (date === today) {
        const now = api.nowMinutes();
        if (now >= firstHour * 60) {
          const line = el("div", "now-line");
          line.style.top = `${((now - firstHour * 60) / 60) * HOUR}px`;
          lane.append(line);
        }
      }
      column.append(head, lane);
      grid.append(column);
    });

    renderReserve();
    if (!scrolled && grid.offsetParent) {
      scrolled = true;
      scroller.scrollTop = Math.max(0, ((api.nowMinutes() - firstHour * 60) / 60 - 1.5) * HOUR);
    } else {
      scroller.scrollTop = scrollTop;
    }
  }

  return { render };
}
