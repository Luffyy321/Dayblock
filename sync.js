// Synchronisation : le serveur fait foi, et seuls les changements locaux sont envoyés.
export const TABLES = {
  blocks: { list: "blocks", columns: ["id"], key: (item) => item.id },
  exceptions: { list: "exceptions", columns: ["block_id", "date"], key: (item) => `${item.blockId}:${item.date}` },
  completions: { list: "completions", columns: ["block_id", "date"], key: (item) => `${item.blockId}:${item.date}` },
};

const match = (table, item) =>
  table === "blocks" ? { id: item.id } : { block_id: item.blockId, date: item.date };

// Compare deux états du planning et renvoie les opérations à envoyer.
export function diffPlanning(before, after) {
  const operations = [];
  for (const [table, { list, key }] of Object.entries(TABLES)) {
    const previous = new Map(before[list].map((item) => [key(item), item]));
    const current = new Map(after[list].map((item) => [key(item), item]));
    for (const [id, item] of current) {
      if (JSON.stringify(previous.get(id)) !== JSON.stringify(item)) {
        operations.push({ table, key: id, type: "upsert", item });
      }
    }
    for (const [id, item] of previous) {
      if (!current.has(id)) operations.push({ table, key: id, type: "delete", match: match(table, item) });
    }
  }
  return operations;
}

// Une seule opération en attente par élément : la plus récente remplace l'ancienne.
export function addOperations(queue, operations) {
  const merged = new Map(queue.map((op) => [`${op.table}|${op.key}`, op]));
  operations.forEach((op) => merged.set(`${op.table}|${op.key}`, { ...op, stamp: `${Date.now()}-${Math.random()}` }));
  return [...merged.values()];
}

// Rejoue sur les données du serveur les changements pas encore envoyés.
export function applyOperations(planning, queue) {
  const result = { ...planning };
  for (const [table, { list, key }] of Object.entries(TABLES)) {
    const items = new Map(result[list].map((item) => [key(item), item]));
    queue.filter((op) => op.table === table).forEach((op) => {
      if (op.type === "delete") items.delete(op.key);
      else items.set(op.key, op.item);
    });
    result[list] = [...items.values()];
  }
  return result;
}
