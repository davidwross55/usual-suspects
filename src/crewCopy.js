/*
 * The entourage game ("Assemble the crew" in code): the words, in one place so copy is easy to change. Pure; imported
 * by src/crew.js (labels) and src/crewPage.js (everything else). Player-facing copy says "entourage" for the group and
 * "actor" / "director" for the person it's built around ("anchor" is a code name only); "crew" stays only in its film
 * sense (composer, cinematographer, editor…).
 */

/* Connection labels: real films together between a pick and the actor (not capped points), highest threshold first.
   All five thresholds stay here; the UI names only the extremes (SHOWN_LABELS) and otherwise shows the count. */
export const CONNECTION_LABELS = [
  { min: 10, label: 'Longtime partner' },
  { min: 7, label: 'Go-to' },
  { min: 4, label: 'Regular' },
  { min: 2, label: 'Repeat' },
  { min: 1, label: 'One-off' },
];
export const SHOWN_LABELS = new Set(['One-off', 'Longtime partner']);
export const connectionLabel = (films) => (CONNECTION_LABELS.find((l) => films >= l.min) || { label: '' }).label;
/* the label the UI shows, or null: "One-off" (1 film), "Longtime partner" (10+) */
export const shownLabel = (films) => (SHOWN_LABELS.has(connectionLabel(films)) ? connectionLabel(films) : null);
/* "3 films", "1 film · One-off", "12 films · Longtime partner" */
export const connectionLine = (films) => films + ' film' + (films === 1 ? '' : 's') + (shownLabel(films) ? ' · ' + shownLabel(films) : '');

export const CLOSEST = {
  chip: 'Closest collaborator',
  placed: (who) => 'That’s ' + who + '’s closest collaborator.',
  missed: (name, films) => 'Your entourage missed their closest collaborator: ' + name + ' (' + films + ' film' + (films === 1 ? '' : 's') + ').',
};

/* One line per level: the picker, the game header and How to play. */
export const LEVEL_LINE = {
  easy: 'Easy: their best-known films on the card, no points off for misses, hints 1 point each, as many as you like.',
  standard: 'Standard: a miss costs 1 point; 3 hints at 1, 2 and 3 points. Same rules as the daily.',
  expert: 'Expert: a miss costs 2 points; one hint (1 point); no posters.',
};

/* How to play (the "?" in the game header). Each step: a heading and one or two sentences. */
export const HOW_TO = {
  title: 'How to play',
  steps: [
    ['Build the entourage', 'Search for the people the actor keeps working with: co-stars, a director, a composer and other crew. We place each pick in the right square. Four squares are required; four are bonus. In free play you can build a director’s entourage too.'],
    ['Picks lock in', 'Tap a name and it’s in. There’s no undo, so check the face and the film under each name.'],
    ['Points are films together', 'Each pick scores the films they made with the actor, up to 10. One film together is a One-off; 10 or more, a Longtime partner.'],
    ['The closest collaborator', 'Every actor has one: the person they made the most films with. Find them if you can.'],
    ['Crossovers', 'Two of your picks who also made a film together without the actor: +1 per film, up to +3 a pair.'],
    ['Hints cost points', 'A hint shows one of the actor’s films that some of their regulars were in. On Standard the three hints cost 1, 2 and 3 points.'],
    ['Misses cost points', 'Someone who never worked with the actor is a miss: 1 point on Standard, 2 on Expert, never more than 6 in all.'],
    ['Levels', 'Easy shows the actor’s best-known films and never charges for misses. Expert allows one hint and charges 2 a miss. The daily is always Standard.'],
  ],
};

/* The results page */
export const RESULTS = {
  hint: (hover) => (hover ? 'Hover' : 'Tap') + ' a person to see their films and crossovers',
  vs: (pct) => pct + '% of the strongest entourage we found',
  mine: 'Your entourage',
  bench: 'Strongest entourage',
  challengeSub: (who, level) => 'They get ' + who + ' at ' + level + ' and see your score, not your picks.',
  listNote: 'Copy my list copies the names you picked, so whoever reads it sees your answers.',
  list: (who, tag, names) => 'My entourage for ' + who + (tag ? ' (' + tag + ')' : '') + ': ' + names.join(', '),
};
