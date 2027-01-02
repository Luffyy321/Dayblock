// Page « Arène » : affichage, combats animés et sauvegarde.
import { STATS, FIGHTERS, REWARD, RARITIES } from "./arena-data.js";
import * as engine from "./arena-engine.js";
import { sprite, setAction, loadCustomSprites } from "./arena-sprites.js";

const KEY = "dayblock-arena-v1";

const el = (tag, className = "", text = "") => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
const button = (label, className, action) => {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
};
const plural = (count, word) => `${count} ${word}${count > 1 ? "s" : ""}`;

export function createArena({ supabase, getTasks, getStreak, today, toast, onDirty }) {
  let saved = read();
  let shown = saved.state?.active || "apprenti";
  let log = [];
  let notice = "";
  const root = document.querySelector("#arena");
  const dialog = document.querySelector("#battle-dialog");
  let timer;

  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY));
      if (value?.state) return value;
    } catch {
      // Sauvegarde illisible : on la recrée.
    }
    return { state: null, dirty: false, owner: null };
  }

  const store = () => localStorage.setItem(KEY, JSON.stringify(saved));

  function changed() {
    saved.state.updatedAt = new Date().toISOString();
    saved.dirty = true;
    store();
    onDirty();
  }

  function ensure() {
    if (saved.state) return;
    saved.state = engine.createState(today(), crypto.getRandomValues(new Uint32Array(1))[0]);
    saved.dirty = true;
    store();
  }

  // À appeler après une validation. Renvoie les gains pour le message.
  function reconcile() {
    if (!saved.state) return [];
    const result = engine.reconcile(saved.state, getTasks());
    if (result.changed) changed();
    result.gains
      .filter((gain) => gain.unlocked)
      .forEach((gain) => toast(`${FIGHTERS.find((f) => f.id === gain.unlocked).name} rejoint ton équipe.`));
    render();
    return result.gains;
  }

  function describe(gains) {
    const gain = gains.find((item) => item.stat);
    if (!gain) return "";
    const stat = STATS.find((item) => item.id === gain.stat).name;
    return `+${String(gain.value).replace(".", ",")} ${stat}, 1 combat disponible`;
  }

  // --- synchronisation

  const missingTable = (error) => ["42P01", "PGRST205"].includes(error?.code);

  async function pull(userId) {
    const { data, error } = await supabase.from("arena").select("state").eq("user_id", userId).maybeSingle();
    if (error && !missingTable(error)) return error;
    notice = error ? "Arène gardée sur cet appareil seulement. Lance supabase/arena.sql pour la synchroniser." : "";
    const remote = data?.state;
    const sameOwner = saved.owner === userId;
    if (remote && (!saved.state || !saved.dirty || !sameOwner || remote.updatedAt > saved.state.updatedAt)) {
      saved = { state: remote, dirty: false, owner: userId };
    } else saved.owner = userId;
    ensure();
    store();
    render();
    return null;
  }

  async function push(userId) {
    if (!saved.dirty || !saved.state || saved.owner !== userId) return null;
    const stamp = saved.state.updatedAt;
    const { error } = await supabase
      .from("arena")
      .upsert({ user_id: userId, state: saved.state, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) return missingTable(error) ? null : error;
    if (saved.state.updatedAt === stamp) {
      saved.dirty = false;
      store();
    }
    return null;
  }

  // --- affichage

  function render() {
    if (root.closest(".page").hidden) return;
    root.replaceChildren();
    const state = saved.state;
    if (!state) {
      root.append(el("p", "muted", "Chargement de l'arène…"));
      return;
    }
    if (!state.fighters[shown]) shown = "apprenti";
    const waiting = Object.values(state.fighters).reduce((sum, fighter) => sum + fighter.fights, 0);

    const head = el("div", "arena-head");
    const tower = el("div", "tower surface-card");
    const enemy = engine.enemyFor(state.floor);
    const info = el("div");
    info.append(el("h2", "", `Étage ${state.floor}`), el("p", "muted", `${enemy.name} t'attend.`));
    tower.append(sprite(enemy.id, "foe"), info);
    const all = button(`Tout combattre (${waiting})`, "primary-button", fightAll);
    all.disabled = !waiting;
    tower.append(all);
    head.append(tower);
    if (notice) head.append(el("p", "muted", notice));
    const streak = getStreak();
    head.append(el("p", "muted", `Série en cours : ${plural(streak, "jour")}.`));
    root.append(head);

    const roster = el("div", "roster");
    const total = Object.keys(state.ledger).length;
    FIGHTERS.forEach((definition) => {
      const fighter = state.fighters[definition.id];
      const tab = button("", "roster-tab", () => {
        shown = definition.id;
        render();
      });
      tab.disabled = !fighter;
      tab.setAttribute("aria-pressed", String(shown === definition.id));
      tab.append(sprite(definition.id));
      tab.append(el("strong", "", fighter ? definition.name : "À débloquer"));
      tab.append(el("small", "", fighter ? `Niv. ${fighter.level}, ${plural(fighter.fights, "combat")}` : `${total} / ${definition.at} tâches`));
      if (fighter && engine.offerFor(state, definition.id)) tab.classList.add("has-reward");
      roster.append(tab);
    });
    root.append(roster, card(state, shown));
    if (log.length) root.append(history());
  }

  function card(state, id) {
    const definition = FIGHTERS.find((item) => item.id === id);
    const fighter = state.fighters[id];
    const panel = el("article", "fighter surface-card");

    const title = el("div", "fighter-title");
    const names = el("div");
    names.append(el("h2", "", definition.name), el("p", "muted", `${definition.passive}.`));
    title.append(sprite(id, "big"), names);
    panel.append(title);

    const need = engine.xpForNext(fighter.level);
    const bar = el("div", "xp-bar");
    const fill = el("span");
    fill.style.width = `${Math.min(100, (fighter.xp / need) * 100)}%`;
    bar.append(fill);
    panel.append(bar, el("p", "muted", `Niveau ${fighter.level}, ${Math.floor(fighter.xp)} / ${need} XP, ${plural(fighter.wins, "victoire")}`));

    const offer = engine.offerFor(state, id);
    if (offer) {
      const box = el("div", "offer");
      box.append(el("h3", "", offer.chest ? "Coffre de la tour : choisis une récompense" : "Niveau gagné : choisis une récompense"));
      offer.options.forEach((item) => {
        const choice = button("", `reward rarity-${item.rarity}`, () => {
          if (!engine.takeReward(state, id, item.id)) return;
          changed();
          render();
        });
        choice.append(el("strong", "", item.name), el("span", "", item.text), el("small", "", RARITIES[item.rarity].name));
        box.append(choice);
      });
      panel.append(box);
    }

    const stats = engine.statsOf(state, id);
    const list = el("dl", "stat-list");
    STATS.forEach((stat) => {
      const row = el("div");
      row.append(el("dt", "", stat.name), el("dd", "", String(stats[stat.id]).replace(".", ",")));
      list.append(row);
    });
    panel.append(list);

    const owned = fighter.items.map((item) => REWARD[item]).filter((item) => item && item.kind !== "stat");
    const gear = el("div", "gear");
    owned.forEach((item) => {
      const chip = el("span", `chip rarity-${item.rarity}`, item.name);
      chip.title = item.text;
      gear.append(chip);
    });
    if (!owned.length) gear.append(el("span", "muted", "Pas encore d'arme, de technique ni de compagnon."));
    panel.append(gear);

    const actions = el("div", "fighter-actions");
    const one = button(`Combattre (${fighter.fights})`, "primary-button", () => {
      const result = engine.fight(state, id);
      if (!result) return;
      log = [result, ...log].slice(0, 20);
      changed();
      render();
      play(result);
    });
    one.disabled = !fighter.fights;
    actions.append(one);
    if (state.active === id) actions.append(el("span", "chip", "Reçoit l'entraînement"));
    else {
      actions.append(
        button("Entraîner celui-ci", "secondary-button", () => {
          state.active = id;
          changed();
          render();
        }),
      );
    }
    panel.append(actions);
    if (!fighter.fights) panel.append(el("p", "muted", "Valide une tâche pour gagner un combat."));
    return panel;
  }

  function fightAll() {
    const results = [];
    for (const id of Object.keys(saved.state.fighters)) {
      let result;
      while ((result = engine.fight(saved.state, id))) results.push(result);
    }
    if (!results.length) return;
    log = [...results.reverse(), ...log].slice(0, 20);
    changed();
    const won = results.filter((result) => result.won).length;
    toast(`${plural(won, "victoire")} sur ${plural(results.length, "combat")}.`);
    render();
  }

  function history() {
    const box = el("div", "battle-log surface-card");
    box.append(el("h3", "", "Derniers combats"));
    log.forEach((result) => {
      const name = FIGHTERS.find((item) => item.id === result.fighter).name;
      const row = button("", "log-row", () => play(result));
      row.append(
        el("span", "", `${name}, étage ${result.floor}`),
        el("strong", result.won ? "won" : "lost", result.won ? "Victoire" : "Défaite"),
        el("span", "muted", "Revoir"),
      );
      box.append(row);
    });
    return box;
  }

  // --- combat animé

  function play(result) {
    clearTimeout(timer);
    const stage = dialog.querySelector("#battle-stage");
    const caption = dialog.querySelector("#battle-caption");
    const skip = dialog.querySelector("#battle-skip");
    stage.replaceChildren();
    const sides = [el("div", "side allies"), el("div", "side enemies")];
    const units = result.roster.map((unit) => {
      const box = el("div", `combatant${unit.main ? "" : " pet"}`);
      const life = el("div", "life");
      const fill = el("span");
      life.append(fill);
      const figure = sprite(unit.sprite, unit.side ? "foe" : "");
      box.append(life, figure, el("small", "", unit.name));
      sides[unit.side].append(box);
      return { box, fill, figure, max: unit.max };
    });
    stage.append(...sides);
    caption.textContent = `Étage ${result.floor}`;
    skip.textContent = "Passer";

    const apply = (event) =>
      event.hp.forEach((value, index) => {
        units[index].fill.style.width = `${Math.min(100, (value / units[index].max) * 100)}%`;
        units[index].box.classList.toggle("down", value <= 0);
      });
    units.forEach((unit) => (unit.fill.style.width = "100%"));

    const finish = () => {
      clearTimeout(timer);
      if (result.events.length) apply(result.events.at(-1));
      units.forEach((unit) => setAction(unit.figure, unit.box.classList.contains("down") ? "ko" : "idle"));
      caption.textContent = `${result.won ? "Victoire" : "Défaite"} : +${result.xp} XP${result.levelUp ? ", niveau gagné" : ""}.`;
      skip.textContent = "Fermer";
    };
    let step = 0;
    const speed = Math.max(220, Math.min(650, 16000 / Math.max(1, result.events.length)));
    const next = () => {
      const event = result.events[step++];
      if (!event) return finish();
      units.forEach((unit) => {
        unit.box.classList.remove("acting", "hit");
        unit.box.querySelector(".float")?.remove();
      });
      const actor = units[event.actor];
      const target = units[event.target];
      apply(event);
      if (["hit", "crit"].includes(event.type)) {
        actor.box.classList.add("acting");
        target.box.classList.add("hit");
        setAction(actor.figure, "attack");
        setAction(target.figure, "hurt");
        target.box.append(el("b", `float ${event.type}`, `−${event.amount}`));
      } else if (event.type === "dodge") target.box.append(el("b", "float", "Esquive"));
      else if (event.type === "heal") target.box.append(el("b", "float heal", `+${event.amount}`));
      caption.textContent = event.text;
      timer = setTimeout(next, speed);
    };
    skip.onclick = () => (skip.textContent === "Fermer" ? dialog.close() : finish());
    dialog.showModal();
    timer = setTimeout(next, 400);
  }
  dialog.addEventListener("close", () => clearTimeout(timer));

  loadCustomSprites().then(render);

  return {
    render,
    reconcile,
    describe,
    pull,
    push,
    ensure,
    get dirty() {
      return saved.dirty;
    },
    getTraining: (key) => saved.state?.training[key] || "",
    setTraining(key, stat) {
      if (!saved.state || (saved.state.training[key] || "") === stat) return;
      if (stat) saved.state.training[key] = stat;
      else delete saved.state.training[key];
      changed();
    },
  };
}
