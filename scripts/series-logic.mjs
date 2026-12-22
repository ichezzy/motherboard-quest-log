/**
 * Quest series: quests tied together as next quests (A → B → C), without Foundry globals,
 * so `node --test` can check it. How a series is shown: series.mjs.
 */

/**
 * The series among these quests. A quest's part is one more than the highest part leading to it;
 * quests that come in the same place (completed → B, failed → C) share a part. A link that would
 * lead back round in a circle counts for nothing. Quests without any link are in no series.
 *
 * Pass only the quests someone may see: then the series says nothing about the others.
 * @param {Array<{uuid: string, name: string, series?: string, next?: Array<{quest: string}>}>} quests
 *        in the order quests of the same part are listed
 * @returns {Map<string, {name: string, custom: string, part: number, steps: object[][]}>}
 *          by quest uuid; quests of one series share `steps`, the quests part by part
 */
export function questSeries(quests = []) {
  const known = new Map(quests.map(quest => [quest.uuid, quest]));
  const links = new Map(quests.map(quest => [
    quest.uuid,
    [...new Set((quest.next ?? []).map(row => row.quest))].filter(uuid => uuid !== quest.uuid && known.has(uuid))
  ]));

  // Depth first, starting with the quests nothing leads to; links back into the open path are dropped.
  const led = new Set([...links.values()].flat());
  const state = new Map();
  const order = [];
  const visit = uuid => {
    state.set(uuid, "open");
    const kept = [];
    for (const to of links.get(uuid)) {
      if (state.get(to) === "open") continue;
      if (!state.has(to)) visit(to);
      kept.push(to);
    }
    links.set(uuid, kept);
    state.set(uuid, "done");
    order.unshift(uuid); // every quest before the ones it leads to
  };
  for (const { uuid } of [...quests.filter(q => !led.has(q.uuid)), ...quests]) if (!state.has(uuid)) visit(uuid);

  const part = new Map(quests.map(quest => [quest.uuid, 1]));
  const ties = new Map(quests.map(quest => [quest.uuid, new Set()]));
  for (const uuid of order) {
    for (const to of links.get(uuid)) {
      part.set(to, Math.max(part.get(to), part.get(uuid) + 1));
      ties.get(uuid).add(to);
      ties.get(to).add(uuid);
    }
  }

  const result = new Map();
  for (const { uuid } of quests) {
    if (result.has(uuid) || !ties.get(uuid).size) continue;
    const members = new Set([uuid]);
    for (const id of members) for (const tie of ties.get(id)) members.add(tie); // grows while it runs
    const steps = [];
    for (const quest of quests) if (members.has(quest.uuid)) (steps[part.get(quest.uuid) - 1] ??= []).push(quest);
    const custom = steps.flat().map(quest => quest.series?.trim()).find(Boolean) ?? "";
    for (const id of members) result.set(id, { name: custom || steps[0][0].name, custom, part: part.get(id), steps });
  }
  return result;
}

/**
 * Give a series a name of its own (or none: ""). It is kept on the first quest, so it stays when
 * a quest is added at the end; names left on others are cleared.
 * @param {object[][]} steps   a series' quests, part by part
 * @returns {Array<{uuid: string, series: string}>}   the quests to change
 */
export function nameSeries(steps = [], name = "") {
  const value = name.trim();
  return steps.flat()
    .map((quest, i) => ({ uuid: quest.uuid, series: i === 0 ? value : "", was: quest.series ?? "" }))
    .filter(change => change.series !== change.was)
    .map(({ uuid, series }) => ({ uuid, series }));
}
