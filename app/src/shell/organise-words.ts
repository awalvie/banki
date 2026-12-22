import { cardCount } from "./format";

export const starredText = (count: number, starred: boolean) =>
  starred ? (count === 1 ? "Card starred." : `${cardCount(count)} starred.`) : count === 1 ? "Star removed." : `Stars removed from ${cardCount(count)}.`;

export const taggedText = (count: number, added: boolean) =>
  count === 0 ? "Nothing to change." : `${added ? "Tags added to" : "Tag removed from"} ${cardCount(count)}.`;

export const TAGS_FAILED = "banki couldn't change the tags.";
export const STAR_FAILED = "banki couldn't change the star.";
