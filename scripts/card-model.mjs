/**
 * Group Board: the data of its journal pages (see group-board.mjs).
 * Every card and every string is a page of its own, so two players never overwrite each other.
 */
import { CARD_KINDS } from "./constants.mjs";

const { StringField, NumberField } = foundry.data.fields;

const text = () => new StringField({ required: true, blank: true, initial: "" });
const coordinate = () => new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 });

/** One card. The page name is its title. */
export class CardData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      kind: new StringField({ required: true, blank: false, initial: "note", choices: CARD_KINDS }),
      // Top-left corner on the board, in pixels.
      x: coordinate(),
      y: coordinate(),
      // A note's text.
      text: text(),
      // Clue and link cards: the document behind the card. Clue cards also: which quest and clue.
      uuid: text(),
      quest: text(),
      clue: text()
    };
  }
}

/** One string between two cards (page ids). */
export class StringData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      from: text(),
      to: text()
    };
  }
}
