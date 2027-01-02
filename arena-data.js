// Tout le contenu de l'arène. Les chiffres sont faits pour être réglés.
export const STATS = [
  { id: "vit", name: "Vitalité", short: "VIT" },
  { id: "for", name: "Force", short: "FOR" },
  { id: "agi", name: "Agilité", short: "AGI" },
  { id: "spd", name: "Vitesse", short: "VIT." },
  { id: "tec", name: "Technique", short: "TEC" },
];

export const FIGHTERS = [
  { id: "apprenti", name: "L'Apprenti", at: 0, bonus: { vit: 1, for: 1, agi: 1, spd: 1, tec: 1 }, passive: "Gagne 10 % d'XP en plus" },
  { id: "bretteuse", name: "La Bretteuse", at: 25, bonus: { agi: 3 }, passive: "Riposte parfois après une esquive" },
  { id: "colosse", name: "Le Colosse", at: 75, bonus: { vit: 4, for: 2 }, passive: "Réduit les dégâts reçus de 10 %" },
  { id: "alchimiste", name: "L'Alchimiste", at: 150, bonus: { tec: 4 }, passive: "Techniques plus fréquentes" },
  { id: "messagere", name: "La Messagère", at: 300, bonus: { spd: 4 }, passive: "Joue toujours en premier" },
];

const weapon = (id, name, rarity, damage, effect, text) => ({ id, kind: "weapon", name, rarity, damage, effect, text });
const skill = (id, name, rarity, text) => ({ id, kind: "skill", name, rarity, text });
const pet = (id, name, rarity, hp, damage, text, extra = {}) => ({ id, kind: "pet", name, rarity, hp, damage, text, ...extra });
const bonus = (id, name, stats) => ({ id, kind: "stat", name, rarity: "common", stats, text: "Statistiques", repeatable: true });

export const REWARDS = [
  weapon("regle", "Règle en fer", "common", 6, null, "6 dégâts"),
  weapon("baton", "Bâton", "common", 7, "dodge", "7 dégâts, +5 % d'esquive"),
  weapon("poele", "Poêle", "common", 8, "stun", "8 dégâts, étourdit parfois"),
  weapon("dague", "Dague", "common", 5, "double", "5 dégâts, frappe 2 fois"),
  weapon("epee", "Épée courte", "common", 9, null, "9 dégâts"),
  weapon("arc", "Arc", "rare", 8, "first", "8 dégâts, attaque tôt"),
  weapon("marteau", "Marteau", "rare", 14, "slow", "14 dégâts, lent"),
  weapon("lance", "Lance", "rare", 10, "counter", "10 dégâts, contre-attaque"),
  weapon("fouet", "Fouet", "rare", 8, "disarm", "8 dégâts, désarme parfois"),
  weapon("grimoire", "Grimoire", "epic", 7, "focus", "7 dégâts, plus de techniques"),
  weapon("faux", "Faux", "epic", 13, "leech", "13 dégâts, soigne"),
  weapon("stylo", "Stylo géant", "legendary", 18, "crit", "18 dégâts, plus de critiques"),

  skill("peau", "Peau dure", "common", "Dégâts reçus −10 %"),
  skill("reflexes", "Réflexes", "common", "+8 % d'esquive"),
  skill("echauffement", "Échauffement", "common", "Commence à moitié prêt"),
  skill("souffle", "Second souffle", "common", "Rend 25 % de vie, une fois"),
  skill("charge", "Coup chargé", "common", "Dégâts × 2, puis récupère"),
  skill("concentration", "Concentration", "common", "Prochain coup critique"),
  skill("contre", "Contre", "rare", "20 % de riposte"),
  skill("enchainement", "Enchaînement", "rare", "15 % de rejouer"),
  skill("voleur", "Voleur", "rare", "Prend une arme adverse, une fois"),
  skill("cri", "Cri", "rare", "Fait fuir un compagnon adverse"),
  skill("pluie", "Pluie d'outils", "epic", "Lance toutes ses armes, une fois"),
  skill("focus", "Mode focus", "epic", "3 tours : +30 % de dégâts"),
  skill("increvable", "Increvable", "epic", "Survit à 1 point de vie, une fois"),
  skill("nuit", "Nuit blanche", "legendary", "Agit 2 fois pendant 3 tours"),

  pet("chat", "Chat", "common", 20, 4, "Esquive souvent", { dodge: 0.3 }),
  pet("pigeon", "Pigeon", "common", 12, 3, "Très rapide", { spd: 18 }),
  pet("chien", "Chien", "common", 30, 6, "Protège son maître", { guard: true }),
  pet("herisson", "Hérisson", "common", 25, 3, "Blesse qui le frappe", { thorns: 3 }),
  pet("renard", "Renard", "rare", 30, 7, "Désarme parfois", { disarm: 0.2 }),
  pet("tortue", "Tortue", "rare", 60, 3, "Encaisse les coups", { spd: 2 }),
  pet("hibou", "Hibou", "epic", 35, 6, "+10 % de technique au maître", { boost: 0.1 }),
  pet("dragon", "Petit dragon", "legendary", 60, 12, "Souffle sur tous les ennemis", { area: true }),

  bonus("s-vit", "+3 Vitalité", { vit: 3 }),
  bonus("s-for", "+3 Force", { for: 3 }),
  bonus("s-agi", "+3 Agilité", { agi: 3 }),
  bonus("s-spd", "+3 Vitesse", { spd: 3 }),
  bonus("s-tec", "+3 Technique", { tec: 3 }),
  bonus("s-duo1", "+2 Force, +2 Vitalité", { for: 2, vit: 2 }),
  bonus("s-duo2", "+2 Agilité, +2 Vitesse", { agi: 2, spd: 2 }),
  bonus("s-all", "+1 partout", { vit: 1, for: 1, agi: 1, spd: 1, tec: 1 }),
];

export const REWARD = Object.fromEntries(REWARDS.map((item) => [item.id, item]));
export const RARITIES = {
  common: { name: "Commun", weight: 60 },
  rare: { name: "Rare", weight: 28 },
  epic: { name: "Épique", weight: 10 },
  legendary: { name: "Légendaire", weight: 2 },
};

export const MONSTERS = [
  { id: "flemmard", name: "Flemmard", from: 1, to: 10, hp: 1.3, spd: 0.7 },
  { id: "notif", name: "Notif", from: 1, to: 20, hp: 0.4, spd: 1.2, atk: 0.55, count: 2 },
  { id: "chaussette", name: "Chaussette orpheline", from: 5, to: 20, dodge: 0.18 },
  { id: "scrolleur", name: "Scrolleur", from: 11, to: 30, stun: 0.15 },
  { id: "snooze", name: "Snooze", from: 11, to: 30, regen: 0.03 },
  { id: "linge", name: "Tas de linge", from: 21, to: 40, armor: 0.2, spd: 0.8 },
  { id: "onglet", name: "Onglet infini", from: 31, to: 999, split: true },
  { id: "page", name: "Page blanche", from: 31, to: 999, silence: true },
];

export const GUARDIANS = {
  10: { id: "canape", name: "Le Canapé", stun: 0.2 },
  20: { id: "ecran", name: "L'Écran géant", hypnosis: true },
  30: { id: "deadline", name: "La Deadline", rage: 0.08 },
  40: { id: "burnout", name: "Le Burn-out", drain: 0.03 },
  50: { id: "flemme", name: "La Grande Flemme", stun: 0.12, hypnosis: true, rage: 0.04, drain: 0.015 },
};

export const FLOOR_CHESTS = {
  10: { kind: "weapon", rarity: "rare" },
  30: { kind: "skill", rarity: "epic" },
  50: { kind: "pet", rarity: "legendary" },
};
