// Bot difficulty rebalance: Easy must be genuinely easy, and every level must feel different.
// Root cause: rubber-banding only helped a player who was ALREADY faster than the bots (a bot ahead
// eased off only after 110 m and by at most 16 %), and Easy still drove at 70–76 % of the player's top
// speed with full corner entry — so a beginner lost on every level and all four felt equally hard.
// Now each level has explicit ease-off (bot ahead of the player) and chase (player ahead) numbers,
// and Easy is much slower, lifts in bends, reacts late at the start and backs off as soon as it leads.
const fs = require('fs');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
function patch(file, pairs) {
  let s = fs.readFileSync(file, 'utf8');
  for (const [a, b, label] of pairs) {
    const n = s.split(a).length - 1;
    must(n === 1, `${file}: anchor [${label}] found ${n}x`);
    s = s.split(a).join(b);
  }
  fs.writeFileSync(file, s);
  console.log('patched', file);
}

// ---- catalog.js: BOT_LEVELS ----
const cat = fs.readFileSync('src/core/catalog.js', 'utf8');
const bStart = cat.indexOf('// Bot difficulty: speed is a fraction');
const bEnd = cat.indexOf('export const BOT_LEVEL_IDS');
must(bStart > 0 && bEnd > bStart, 'BOT_LEVELS block anchors');
const NEW_BOTS = `// Bot difficulty. Every level is a full profile, so the four settings drive clearly differently:
//   speed (+ i·spread per bot, + up to 2.5 % roll)  base pace as a fraction of the player's top speed
//   corner    cornering confidence — bots lift by  curvature · 0.42 · corner  (° of bend ahead)
//   jitter    throttle wobble (speed noise),  wobble  lateral lane sway,  aggro  contact/lane push-back
//   launch    start-reaction multiplier (bigger = slower off the line)
//   easeStart / easeMax / easeRate    bot AHEAD of the player by easeStart metres → sheds up to easeMax
//                                     of its speed, growing by easeRate per extra metre
//   chaseStart / chaseMax / chaseRate player AHEAD by chaseStart metres → bot adds up to chaseMax
// Easy therefore backs right off when it leads and barely chases; Ultra barely backs off at all.
export const BOT_LEVELS = [
  { id: 'easy', name: 'Easy', tag: 'Cruise', speed: 0.58, spread: 0.025, jitter: 0.05, corner: 0.55, aggro: 0.5, wobble: 1.9, launch: 1.7,
    easeStart: 20, easeMax: 0.42, easeRate: 0.0016, chaseStart: 80, chaseMax: 0.02, chaseRate: 0.0002,
    desc: 'Slow, wobbly rivals that lift in every bend, react late at the start and ease right off once they lead — made for learning the routes.' },
  { id: 'medium', name: 'Medium', tag: 'Rival', speed: 0.8, spread: 0.03, jitter: 0.03, corner: 1, aggro: 1, wobble: 1.3, launch: 1,
    easeStart: 65, easeMax: 0.2, easeRate: 0.0007, chaseStart: 55, chaseMax: 0.13, chaseRate: 0.0005,
    desc: 'The classic grid — a real fight, but they still back off when they pull away.' },
  { id: 'hard', name: 'Hard', tag: 'Pro', speed: 0.9, spread: 0.028, jitter: 0.018, corner: 1.15, aggro: 1.35, wobble: 0.95, launch: 0.8,
    easeStart: 110, easeMax: 0.09, easeRate: 0.00035, chaseStart: 50, chaseMax: 0.15, chaseRate: 0.0006,
    desc: 'Fast, consistent bots that rarely lift and hunt you down when you lead.' },
  { id: 'ultra', name: 'Ultra Hard', tag: 'Insane', speed: 0.98, spread: 0.02, jitter: 0.008, corner: 1.28, aggro: 1.7, wobble: 0.6, launch: 0.6,
    easeStart: 180, easeMax: 0.03, easeRate: 0.00015, chaseStart: 45, chaseMax: 0.12, chaseRate: 0.0006,
    desc: 'Near your top speed, almost no wobble and no mercy when you are ahead. Use nitro, shortcuts and jumps.' },
];
`;
const catNew = cat.slice(0, bStart) + NEW_BOTS + cat.slice(bEnd);
fs.writeFileSync('src/core/catalog.js', catNew);
console.log('catalog.js: BOT_LEVELS rewritten');

// ---- gameEngine.js ----
patch('src/game/gameEngine.js', [
  [
    `        launchDelay: 0.08 + i * 0.16, // staggered bot launch — no frame-1 pile-up`,
    `        launchDelay: (0.08 + i * 0.16) * (botLevel.launch || 1), // staggered bot launch — no frame-1 pile-up (Easy reacts slower)`,
    'launchDelay',
  ],
  [
    `      // Target speed from the bot's difficulty profile, with rubber-banding so races stay close
      const lv = r.bot || { speed: 0.82, jitter: 0.03, rubberUp: 0.13, rubberDown: 0.1, corner: 1, aggro: 1, wobble: 1.3 };
      let target = this.devFreezeBots ? 0 : r.baseSpeed;
      const gap = playerDist - r.raceDist;
      if (gap > 60) target *= 1 + Math.min(0.13 + 0.05 * (lv.rubberUp - 0.13) / 0.05, (gap - 60) * 0.0005 * (lv.rubberUp / 0.13));
      else if (gap < -110) target *= 1 - Math.min(0.16, (-gap - 110) * 0.0004 * (lv.rubberDown / 0.1));`,
    `      // Target speed from the bot's difficulty profile. Rubber-banding is asymmetric per level:
      // a bot that is AHEAD eases off (strongly on Easy, barely on Ultra), a bot that is BEHIND
      // chases only up to its chaseMax — so Easy never runs away from a struggling player.
      const lv = r.bot || { speed: 0.8, jitter: 0.03, corner: 1, aggro: 1, wobble: 1.3, easeStart: 65, easeMax: 0.2, easeRate: 0.0007, chaseStart: 55, chaseMax: 0.13, chaseRate: 0.0005 };
      let target = this.devFreezeBots ? 0 : r.baseSpeed;
      const gap = playerDist - r.raceDist; // > 0: player leads · < 0: bot leads
      const easeStart = lv.easeStart ?? 110, easeMax = lv.easeMax ?? 0.16, easeRate = lv.easeRate ?? 0.0004;
      const chaseStart = lv.chaseStart ?? 60, chaseMax = lv.chaseMax ?? 0.13, chaseRate = lv.chaseRate ?? 0.0005;
      if (gap < -easeStart) {
        // Bot leads by more than easeStart metres → it backs off progressively (up to easeMax)
        target *= 1 - Math.min(easeMax, (-gap - easeStart) * easeRate);
      } else if (gap > chaseStart) {
        // Player leads by more than chaseStart metres → the bot tries to keep up (up to chaseMax)
        target *= 1 + Math.min(chaseMax, (gap - chaseStart) * chaseRate);
      }`,
    'rubber band',
  ],
]);
console.log('p17 done');
