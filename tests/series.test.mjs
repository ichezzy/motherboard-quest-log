import { test } from "node:test";
import assert from "node:assert/strict";
import { questSeries, nameSeries } from "../scripts/series-logic.mjs";

const q = (uuid, next = [], extra = {}) => ({ uuid, name: `Quest ${uuid}`, next: next.map(quest => ({ quest, when: "completed" })), ...extra });
const names = series => series.steps.map(step => step.map(quest => quest.uuid));

test("series: quests in a row are its parts, named after the first; a lone quest is in none", () => {
  const series = questSeries([q("C"), q("B", ["C"]), q("A", ["B"]), q("X")]);
  assert.equal(series.has("X"), false);
  assert.deepEqual(names(series.get("A")), [["A"], ["B"], ["C"]]);
  assert.deepEqual(["A", "B", "C"].map(id => series.get(id).part), [1, 2, 3]);
  assert.equal(series.get("C").name, "Quest A");
  assert.equal(series.get("A").steps, series.get("C").steps);
});

test("series: branches share a part and may come together again", () => {
  const series = questSeries([q("A", ["B", "C"]), q("B", ["D"]), q("C", ["D"]), q("D")]);
  assert.deepEqual(names(series.get("D")), [["A"], ["B", "C"], ["D"]]);
  // A short cut doesn't pull a quest forward: D stays after B
  assert.equal(questSeries([q("A", ["B", "D"]), q("B", ["D"]), q("D")]).get("D").part, 3);
  // Two beginnings
  assert.deepEqual(names(questSeries([q("A", ["C"]), q("B", ["C"]), q("C")]).get("C")), [["A", "B"], ["C"]]);
});

test("series: circles, links to itself, to nothing and to quests one can't see", () => {
  assert.deepEqual(names(questSeries([q("A", ["B"]), q("B", ["A"])]).get("B")), [["A"], ["B"]]);
  // A circle with a way in: the way in comes first
  assert.deepEqual(names(questSeries([q("B", ["C"]), q("C", ["B"]), q("A", ["B"])]).get("A")), [["A"], ["B"], ["C"]]);
  assert.equal(questSeries([q("A", ["A", "", "gone"])]).size, 0);
  // Without the hidden B, a player can't tell that A and C belong together, or that more is to come
  assert.equal(questSeries([q("A", ["B"]), q("C")]).size, 0);
});

test("series: a name of its own, kept on the first quest", () => {
  const quests = [q("A", ["B"]), q("B", [], { series: "Rust and Signal" })];
  const { steps, name, custom } = questSeries(quests).get("A");
  assert.deepEqual([name, custom], ["Rust and Signal", "Rust and Signal"]);
  assert.deepEqual(nameSeries(steps, " Deadband "), [{ uuid: "A", series: "Deadband" }, { uuid: "B", series: "" }]);
  assert.deepEqual(nameSeries(steps, ""), [{ uuid: "B", series: "" }]);
  assert.deepEqual(nameSeries([[q("A", [], { series: "X" })]], "X"), [], "nothing to change");
});
