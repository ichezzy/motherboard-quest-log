/**
 * Quest series: quests tied together as next quests (next-quests.mjs) are the parts of a series.
 * The quest view shows them as a strip (A → B → C), the quest list says "Part 2".
 * Players only get the parts they may see - nothing tells them that more is to come. The GM sees
 * all of them, hidden ones faded. A series is called after its first quest, or has a name of its own.
 */
import { STATUS_ICONS } from "./constants.mjs";
import { questSeries, nameSeries } from "./series-logic.mjs";
import { allQuests, canSee } from "./visibility.mjs";

const L = key => game.i18n.localize(key);
const F = (key, data) => game.i18n.format(key, data);

/** The series among the quests this user may see (questSeries), older quests first within a part. */
export function visibleSeries(user = game.user) {
  const quests = allQuests()
    .filter(page => canSee(page, user))
    .sort((a, b) => (a._stats?.createdTime ?? 0) - (b._stats?.createdTime ?? 0) || a.name.localeCompare(b.name))
    .map(page => ({ uuid: page.uuid, name: page.name, status: page.system.status, series: page.system.series, next: page.system.next }));
  return questSeries(quests);
}

/**
 * The strip of a quest's series for the quest view.
 * @returns {{name: string, steps: Array<{quests: object[]}>}|null}   null if the quest is in none
 */
export function seriesContext(page, user = game.user) {
  const series = visibleSeries(user).get(page.uuid);
  if (!series) return null;
  const all = series.steps.flat();
  return {
    name: series.name,
    steps: series.steps.map(quests => ({
      quests: quests.map(quest => {
        const status = L(`MQL.Status.${quest.status}`);
        // GM: what has to happen for this one to come (players would learn about the other ways on)
        const after = user.isGM
          ? all.flatMap(other => (other.next ?? []).filter(row => row.quest === quest.uuid).map(row => F(`MQL.Edit.AfterQuest.${row.when}`, { name: other.name })))
          : [];
        return {
          uuid: quest.uuid,
          name: quest.name,
          status: quest.status,
          icon: STATUS_ICONS[quest.status],
          current: quest.uuid === page.uuid,
          hidden: quest.status === "hidden",
          tooltip: after.length ? F("MQL.View.SeriesAfter", { status, list: after.join(", ") }) : status
        };
      })
    }))
  };
}

/** The series' name in the edit window: its own one, and what it is called without. Null: no series. */
export function seriesField(page) {
  const series = visibleSeries().get(page.uuid);
  return series ? { value: series.custom, first: series.steps[0][0].name } : null;
}

/** GM: give the series of this quest a name of its own ("" = called after its first quest). */
export async function renameSeries(page, name) {
  if (!game.user.isGM) return;
  const series = visibleSeries().get(page.uuid);
  for (const { uuid, series: value } of nameSeries(series?.steps, name)) await fromUuidSync(uuid)?.update({ "system.series": value });
}
