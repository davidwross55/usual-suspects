/*
 * "Assemble the crew": the words, in one place so copy is easy to change. Pure; imported by src/crew.js (labels) and
 * src/crewPage.js (everything else).
 */

/* Connection labels: real films together between a pick and the anchor (not capped points), highest threshold first.
   Shown with the count: "7 films · Go-to". */
export const CONNECTION_LABELS = [
  { min: 10, label: 'Longtime partner' },
  { min: 7, label: 'Go-to' },
  { min: 4, label: 'Regular' },
  { min: 2, label: 'Repeat' },
  { min: 1, label: 'One-off' },
];
export const connectionLabel = (films) => (CONNECTION_LABELS.find((l) => films >= l.min) || { label: '' }).label;
/* "7 films · Go-to" */
export const connectionLine = (films) => films + ' film' + (films === 1 ? '' : 's') + (films ? ' · ' + connectionLabel(films) : '');

export const CLOSEST = {
  chip: 'Closest collaborator',
  placed: (anchor) => 'That’s ' + anchor + '’s closest collaborator.',
  missed: (name, films) => 'Your crew missed their closest collaborator: ' + name + ' (' + films + ' film' + (films === 1 ? '' : 's') + ').',
};

/* One line per level: the picker, the game header and How to play. */
export const LEVEL_LINE = {
  easy: 'Easy: the anchor’s best-known films on their card, no points off for misses, hints 1 point each, as many as you like.',
  standard: 'Standard: a miss costs 1 point; 3 hints at 1, 2 and 3 points. Same rules as the daily.',
  expert: 'Expert: a miss costs 2 points; one hint (1 point); no posters.',
};

/* How to play (the "?" in the game header). Each step: a heading and one or two sentences. */
export const HOW_TO = {
  title: 'How to play',
  steps: [
    ['Build the anchor’s crew', 'Search for the people they keep working with: co-stars, a director, a composer and other crew. We place each pick in the right square. Four squares are required; four are bonus.'],
    ['Picks lock in', 'Tap a name and it’s in. There’s no undo, so check the face and the film under each name.'],
    ['Points are films together', 'Each pick scores the films they made with the anchor, up to 10. Labels say how close they are: One-off (1 film), Repeat (2–3), Regular (4–6), Go-to (7–9), Longtime partner (10+).'],
    ['The closest collaborator', 'Every anchor has one: the person they made the most films with. Find them if you can.'],
    ['Crossovers', 'Two of your picks who also made a film together without the anchor: +1 per film, up to +3 a pair.'],
    ['Hints cost points', 'A hint shows one of the anchor’s films that some of their regulars were in. On Standard the three hints cost 1, 2 and 3 points.'],
    ['Misses cost points', 'Someone who never worked with the anchor is a miss: 1 point on Standard, 2 on Expert, never more than 6 in all.'],
    ['Levels', 'Easy shows the anchor’s best-known films and never charges for misses. Expert allows one hint and charges 2 a miss. The daily is always Standard.'],
  ],
};
