// Règles de l'arène, sans interface : progression, récompenses et combats.
import { STATS, FIGHTERS, REWARDS, REWARD, RARITIES, MONSTERS, GUARDIANS, FLOOR_CHESTS } from "./arena-data.js";

export const MAX_FIGHTS = 10;
export const MAX_TASKS_PER_DAY = 6;
export const MIN_TASK_MINUTES = 15;
const DIFFICULTY_XP = { easy: 0, medium: 1, hard: 2 };
const KEYWORDS = [
  ["for", /sport|muscu|volley|course|courir|running|foot|vélo|velo|natation|gym|entrainement|entraînement/i],
  ["tec", /cours|révis|revis|projet|étude|etude|devoir|exam|dev|code|sae|td|tp|stage|travail/i],
  ["vit", /ménage|menage|rangement|ranger|linge|vaisselle|cuisine|santé|sante|repas|sommeil|courses/i],
  ["agi", /dessin|créa|crea|design|figma|musique|jeu|loisir|lecture|photo|vidéo|video|pixel/i],
];

export function guessStat(title = "", category = "") {
  const text = `${category} ${title}`;
  return KEYWORDS.find(([, pattern]) => pattern.test(text))?.[0] || "spd";
}

export function hash(text) {
  let value = 2166136261;
  for (const char of String(text)) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}

// Tirage reproductible à partir d'une graine.
export function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const newFighter = (fights = 0) => ({ level: 1, xp: 0, fights, debt: 0, items: [], chosen: 0, chests: [], wins: 0, losses: 0 });

export function createState(since, seed) {
  return { v: 1, since, seed, active: "apprenti", floor: 1, training: {}, ledger: {}, fighters: { apprenti: newFighter() }, updatedAt: "" };
}

export const xpForNext = (level) => 5 + 2 * level;
export const pendingLevels = (fighter) => fighter.level - 1 - fighter.chosen;

export function gainXp(state, id, amount) {
  const fighter = state.fighters[id];
  const best = Math.max(...Object.values(state.fighters).map((item) => item.level));
  // Un nouveau combattant rattrape les autres deux fois plus vite.
  fighter.xp += amount * (fighter.level < best / 2 ? 2 : 1) * (id === "apprenti" ? 1.1 : 1);
  while (fighter.xp >= xpForNext(fighter.level)) {
    fighter.xp -= xpForNext(fighter.level);
    fighter.level += 1;
  }
  fighter.xp = Math.round(fighter.xp * 10) / 10;
}

function grantFight(fighter) {
  if (fighter.debt > 0) fighter.debt -= 1;
  else if (fighter.fights < MAX_FIGHTS) fighter.fights += 1;
  else return false;
  return true;
}

// Aligne l'arène sur les validations. Renvoie les gains nouveaux.
export function reconcile(state, tasks) {
  const gains = [];
  let changed = false;
  for (const task of tasks) {
    const entry = state.ledger[task.key];
    const done = task.status === "done" || task.status === "partial";
    const value = task.status === "partial" ? 0.5 : 1;
    if (entry && !done) {
      // Validation annulée : on reprend le point et le combat.
      for (const id of entry.g) {
        const fighter = state.fighters[id];
        if (fighter.fights > 0) fighter.fights -= 1;
        else fighter.debt += 1;
      }
      const fighter = state.fighters[entry.f];
      fighter.xp = Math.max(0, fighter.xp - entry.x);
      delete state.ledger[task.key];
      changed = true;
    } else if (entry && entry.n !== value) {
      entry.n = value;
      changed = true;
    } else if (!entry && done && task.date >= state.since && task.info) {
      const { title, category, difficulty, minutes, trainingKey } = task.info;
      const today = Object.keys(state.ledger).filter((key) => key.endsWith(`:${task.date}`)).length;
      if (minutes < MIN_TASK_MINUTES || today >= MAX_TASKS_PER_DAY) continue;
      const stat = state.training[trainingKey] || guessStat(title, category);
      const bonusXp = DIFFICULTY_XP[difficulty] || 0;
      const granted = Object.keys(state.fighters).filter((id) => grantFight(state.fighters[id]));
      state.ledger[task.key] = { s: stat, n: value, x: bonusXp, f: state.active, g: granted };
      if (bonusXp) gainXp(state, state.active, bonusXp);
      gains.push({ stat, value, fighter: state.active, bonusXp });
      changed = true;
    }
  }
  const total = Object.keys(state.ledger).length;
  for (const fighter of FIGHTERS) {
    if (!state.fighters[fighter.id] && total >= fighter.at) {
      state.fighters[fighter.id] = newFighter(1);
      gains.push({ unlocked: fighter.id });
      changed = true;
    }
  }
  return { changed, gains };
}

export function statsOf(state, id) {
  const definition = FIGHTERS.find((item) => item.id === id);
  const stats = Object.fromEntries(STATS.map((stat) => [stat.id, 5 + (definition.bonus[stat.id] || 0)]));
  Object.values(state.ledger).forEach((entry) => {
    if (entry.f === id) stats[entry.s] += entry.n;
  });
  state.fighters[id].items.forEach((item) => {
    Object.entries(REWARD[item]?.stats || {}).forEach(([stat, value]) => (stats[stat] += value));
  });
  // Chaque niveau rend un peu plus solide.
  stats.vit += state.fighters[id].level - 1;
  return stats;
}

// --- récompenses

function draw(rng, pool, count) {
  const picked = [];
  let choices = [...pool];
  while (picked.length < count && choices.length) {
    const rarities = [...new Set(choices.map((item) => item.rarity))];
    let roll = rng() * rarities.reduce((sum, rarity) => sum + RARITIES[rarity].weight, 0);
    const rarity = rarities.find((name) => (roll -= RARITIES[name].weight) <= 0) || rarities[0];
    const group = choices.filter((item) => item.rarity === rarity);
    const item = group[Math.floor(rng() * group.length)];
    picked.push(item);
    choices = choices.filter((other) => other !== item);
  }
  return picked;
}

function available(fighter) {
  const pets = fighter.items.filter((id) => REWARD[id]?.kind === "pet").length;
  return REWARDS.filter((item) => item.repeatable || (!fighter.items.includes(item.id) && !(item.kind === "pet" && pets >= 3)));
}

// Même graine, même proposition : recharger la page ne relance pas le tirage.
export function offerFor(state, id) {
  const fighter = state.fighters[id];
  const chest = fighter.chests[0];
  if (chest) {
    const pool = available(fighter).filter((item) => item.kind === chest.kind && item.rarity === chest.rarity);
    if (pool.length) return { chest: true, options: draw(random(hash(`${state.seed}:${id}:chest:${fighter.items.length}`)), pool, 3) };
    fighter.chests.shift();
  }
  if (pendingLevels(fighter) <= 0) return null;
  return { chest: false, options: draw(random(hash(`${state.seed}:${id}:${fighter.chosen}`)), available(fighter), 2) };
}

export function takeReward(state, id, rewardId) {
  const offer = offerFor(state, id);
  if (!offer?.options.some((item) => item.id === rewardId)) return false;
  const fighter = state.fighters[id];
  fighter.items.push(rewardId);
  if (offer.chest) fighter.chests.shift();
  else fighter.chosen += 1;
  return true;
}

// --- combats

function fighterUnits(state, id) {
  const definition = FIGHTERS.find((item) => item.id === id);
  const stats = statsOf(state, id);
  const items = state.fighters[id].items.map((item) => REWARD[item]).filter(Boolean);
  const pets = items.filter((item) => item.kind === "pet");
  const main = {
    side: 0,
    sprite: id,
    name: definition.name,
    main: true,
    hp: 50 + 5 * stats.vit,
    str: stats.for,
    agi: stats.agi,
    spd: stats.spd,
    tec: stats.tec + stats.tec * pets.reduce((sum, item) => sum + (item.boost || 0), 0),
    weapons: items.filter((item) => item.kind === "weapon"),
    skills: new Set(items.filter((item) => item.kind === "skill").map((item) => item.id)),
    first: id === "messagere",
    riposte: id === "bretteuse" ? 0.15 : 0,
    armor: id === "colosse" ? 0.1 : 0,
    trigger: id === "alchimiste" ? 1.2 : 1,
  };
  return [
    main,
    ...pets.map((item) => ({ ...item, side: 0, sprite: item.id, skills: new Set(), weapons: [], str: 0, agi: 5, spd: item.spd || 8, tec: 3 })),
  ];
}

export function enemyFor(floor) {
  const guardian = GUARDIANS[floor] || (floor > 50 && floor % 10 === 0 ? GUARDIANS[50] : null);
  if (guardian) return guardian;
  const pool = MONSTERS.filter((monster) => floor >= monster.from && floor <= monster.to);
  return pool[(floor * 7) % pool.length];
}

function enemyUnits(floor) {
  const type = enemyFor(floor);
  const boss = floor % 10 === 0 ? 1.45 : 1;
  const unit = {
    ...type,
    side: 1,
    sprite: type.id,
    main: true,
    hp: Math.round((38 + 7.5 * floor) * (type.hp || 1) * boss),
    str: (1 + 0.85 * floor) * (type.atk || 1) * (boss > 1 ? 1.15 : 1),
    damage: 3 * (type.atk || 1),
    agi: 3 + 0.55 * floor,
    spd: (4 + 0.5 * floor) * (type.spd || 1),
    tec: 2 + 0.4 * floor,
    weapons: [],
    skills: new Set(),
  };
  return Array.from({ length: type.count || 1 }, () => ({ ...unit }));
}

export function simulate(state, id, floor, seed) {
  const rng = random(seed);
  const chance = (p) => rng() < p;
  const units = [...fighterUnits(state, id), ...enemyUnits(floor)];
  units.forEach((unit, index) => {
    Object.assign(unit, { index, max: unit.hp, used: new Set(), turns: 0 });
    unit.gauge = unit.first ? 100 : unit.skills.has("echauffement") || unit.weapons.some((w) => w.effect === "first") ? 60 : rng() * 20;
  });
  const roster = units.map(({ index, side, name, sprite, max, main }) => ({ index, side, name, sprite, max, main: Boolean(main) }));
  const events = [];
  const alive = (side) => units.filter((unit) => unit.side === side && unit.hp > 0);
  const log = (actor, target, type, text, amount) =>
    events.push({ actor: actor.index, target: target.index, type, text, amount, hp: units.map((unit) => Math.max(0, unit.hp)) });

  function damage(target, amount) {
    const reduction = (target.armor || 0) + (target.skills.has("peau") ? 0.1 : 0);
    const value = Math.max(1, Math.round(amount * (1 - reduction)));
    target.hp -= value;
    if (target.hp <= 0 && target.skills.has("increvable") && !target.used.has("increvable")) {
      target.used.add("increvable");
      target.hp = 1;
    }
    return value;
  }

  function afterDamage(target) {
    if (target.hp > 0) return;
    log(target, target, "ko", `${target.name} est K.-O.`);
    if (target.split && !target.used.has("split")) {
      target.used.add("split");
      target.hp = Math.round(target.max * 0.35);
      log(target, target, "heal", `${target.name} se dédouble !`, target.hp);
    }
  }

  function strike(actor, target, { weapon, multiplier = 1, sure = false, reaction = false } = {}) {
    if (actor.hp <= 0 || target.hp <= 0) return;
    const dodge = Math.min(
      0.4,
      0.05 + Math.max(0, target.agi - actor.agi) * 0.02 + (target.dodge || 0) +
        (target.skills.has("reflexes") ? 0.08 : 0) + (target.weapons.some((w) => w.effect === "dodge") ? 0.05 : 0),
    );
    if (chance(dodge)) {
      log(actor, target, "dodge", `${target.name} esquive`);
      if (!reaction && target.riposte && chance(target.riposte)) strike(target, actor, { reaction: true });
      return;
    }
    const critical = sure || chance(Math.min(0.35, 0.05 + actor.tec * 0.01) + (weapon?.effect === "crit" ? 0.2 : 0));
    const base = (weapon?.damage ?? actor.damage ?? 3) + actor.str;
    const value = damage(target, base * (0.85 + rng() * 0.3) * multiplier * (critical ? 1.5 : 1));
    log(actor, target, critical ? "crit" : "hit", `${actor.name} ${weapon ? `: ${weapon.name}` : "frappe"}`, value);
    if (weapon?.effect === "leech") actor.hp = Math.min(actor.max, actor.hp + Math.round(value * 0.25));
    if (weapon?.effect === "stun" && chance(0.1)) target.stunned = true;
    if (weapon?.effect === "disarm" && target.weapons.length && chance(0.15)) target.weapons = target.weapons.slice(1);
    if (actor.disarm && target.weapons.length && chance(actor.disarm)) target.weapons = target.weapons.slice(1);
    if (actor.stun && chance(actor.stun)) target.stunned = true;
    if (target.thorns) damage(actor, target.thorns);
    afterDamage(target);
    if (actor.hp <= 0) afterDamage(actor);
    const counter = (target.skills.has("contre") ? 0.2 : 0) + (target.weapons.some((w) => w.effect === "counter") ? 0.15 : 0);
    if (!reaction && target.hp > 0 && chance(counter)) strike(target, actor, { reaction: true });
  }

  const pickTarget = (actor) => {
    const foes = alive(1 - actor.side);
    const guard = foes.find((unit) => unit.guard);
    if (guard && chance(0.4)) return guard;
    return foes[Math.floor(rng() * foes.length)];
  };

  function act(actor) {
    const target = pickTarget(actor);
    if (!target) return;
    const foes = alive(1 - actor.side);
    const silenced = foes.some((unit) => unit.silence);
    const usable = [...actor.skills].filter((name) => {
      if (actor.used.has(name)) return false;
      if (name === "souffle") return actor.hp < actor.max * 0.5;
      if (name === "voleur") return target.weapons.length > 0;
      if (name === "cri") return foes.some((unit) => !unit.main);
      if (name === "pluie") return actor.weapons.length > 1;
      return ["charge", "concentration", "focus", "nuit"].includes(name);
    });
    const grimoire = actor.weapons.some((w) => w.effect === "focus") ? 0.15 : 0;
    if (!silenced && usable.length && chance((0.22 + grimoire) * (actor.trigger || 1))) {
      const name = usable[Math.floor(rng() * usable.length)];
      const label = REWARD[name].name;
      if (["souffle", "voleur", "cri", "pluie", "focus", "nuit"].includes(name)) actor.used.add(name);
      if (name === "souffle") {
        const amount = Math.round(actor.max * 0.25);
        actor.hp = Math.min(actor.max, actor.hp + amount);
        log(actor, actor, "heal", label, amount);
      } else if (name === "charge") {
        log(actor, actor, "skill", label);
        strike(actor, target, { weapon: actor.weapons[0], multiplier: 2 });
        actor.gauge -= 100;
      } else if (name === "concentration") {
        log(actor, actor, "skill", label);
        actor.sure = true;
      } else if (name === "voleur") {
        actor.weapons = [...actor.weapons, target.weapons[0]];
        target.weapons = target.weapons.slice(1);
        log(actor, target, "skill", label);
      } else if (name === "cri") {
        const beast = foes.find((unit) => !unit.main);
        beast.hp = 0;
        log(actor, beast, "ko", `${label} : ${beast.name} s'enfuit`);
      } else if (name === "pluie") {
        log(actor, actor, "skill", label);
        actor.weapons.forEach((weapon) => strike(actor, pickTarget(actor) || target, { weapon, multiplier: 0.7 }));
      } else {
        log(actor, actor, "skill", label);
        actor[name] = 3;
      }
      return;
    }
    const weapon = actor.weapons.length ? actor.weapons[Math.floor(rng() * actor.weapons.length)] : undefined;
    const multiplier = (actor.focus > 0 ? 1.3 : 1) * (1 + (actor.rage || 0) * actor.turns);
    const options = { weapon, multiplier, sure: actor.sure };
    actor.sure = false;
    if (actor.area) return foes.forEach((foe) => strike(actor, foe, { multiplier: 0.8 }));
    strike(actor, target, options);
    if (weapon?.effect === "double") strike(actor, target, options);
  }

  for (let turn = 0; turn < 70 && alive(0).some((u) => u.main) && alive(1).length; turn += 1) {
    let actor;
    while (!actor) {
      actor = units.filter((unit) => unit.hp > 0 && unit.gauge >= 100).sort((a, b) => b.gauge - a.gauge)[0];
      if (!actor) {
        alive(0).concat(alive(1)).forEach((unit) => {
          const slow = unit.weapons.some((w) => w.effect === "slow") ? 0.8 : 1;
          unit.gauge += (10 + unit.spd) * slow;
        });
      }
    }
    actor.gauge -= 100;
    actor.turns += 1;
    const hypnotised = !actor.main && alive(1 - actor.side).some((unit) => unit.hypnosis) && chance(0.4);
    if (actor.stunned || hypnotised) {
      actor.stunned = false;
      log(actor, actor, "skill", `${actor.name} perd son tour`);
      continue;
    }
    if (actor.regen) actor.hp = Math.min(actor.max, actor.hp + Math.round(actor.max * actor.regen));
    if (actor.drain) {
      alive(0).forEach((unit) => {
        unit.str *= 1 - actor.drain;
        unit.agi *= 1 - actor.drain;
      });
    }
    act(actor);
    if (actor.nuit > 0) act(actor);
    else if (actor.skills.has("enchainement") && chance(0.15)) act(actor);
    if (actor.focus > 0) actor.focus -= 1;
    if (actor.nuit > 0) actor.nuit -= 1;
  }

  const ratio = (side) =>
    units.filter((unit) => unit.side === side && unit.main).reduce((sum, unit) => sum + Math.max(0, unit.hp) / unit.max, 0);
  const heroAlive = units[0].hp > 0;
  const enemyCount = units.filter((unit) => unit.side === 1).length;
  const won = heroAlive && (alive(1).length === 0 || ratio(0) > ratio(1) / enemyCount);
  return { won, roster, events };
}

// Dépense un combat contre l'étage actuel et applique le résultat.
export function fight(state, id) {
  const fighter = state.fighters[id];
  if (!fighter || fighter.fights <= 0) return null;
  const floor = state.floor;
  const result = simulate(state, id, floor, hash(`${state.seed}:${id}:${fighter.wins}:${fighter.losses}:${floor}`));
  fighter.fights -= 1;
  const level = fighter.level;
  const xp = result.won ? 3 : 1;
  gainXp(state, id, xp);
  if (result.won) {
    fighter.wins += 1;
    state.floor += 1;
    if (FLOOR_CHESTS[floor]) fighter.chests.push({ ...FLOOR_CHESTS[floor] });
  } else fighter.losses += 1;
  return { ...result, fighter: id, floor, xp, levelUp: fighter.level > level };
}
