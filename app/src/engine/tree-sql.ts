/**
 * The one recursive query for a deck tree: a deck and every deck below it. `?` is the root deck's id.
 * It uses UNION, not UNION ALL, so a loop in `parent_id` (a database that was edited by hand) ends instead of running for ever.
 * `from` is a table, a view or an earlier CTE with the columns `id` and `parent_id`. Use it after `WITH RECURSIVE`.
 */
export const subtree = (name = "tree", from = "live_deck") =>
  `${name}(id) AS (SELECT id FROM ${from} WHERE id = ? UNION SELECT child.id FROM ${from} child JOIN ${name} ON child.parent_id = ${name}.id)`;

/** The deck `?` and every deck above it, deleted or not. Same loop guard as `subtree`. */
export const ancestors = (name = "above") =>
  `${name}(id, parent_id) AS (SELECT id, parent_id FROM deck WHERE id = ? UNION SELECT parent.id, parent.parent_id FROM deck parent JOIN ${name} ON parent.id = ${name}.parent_id)`;
