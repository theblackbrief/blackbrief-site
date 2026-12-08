// Is a content-finder run due? (Dec 8, 2026)
// GitHub's timer is unreliable on this repo: scheduled runs come hours late or
// not at all (the 6-hourly housekeeping fires about twice a day). So the
// finder is woken every hour and this decides whether to go ahead: yes when
// the last shortlist run is older than the most recent slot below. A missed
// slot is then caught up within an hour or two instead of being lost.
// Prints "due=true" or "due=false" for GitHub Actions.
const fs = require('fs');
const path = require('path');

const SLOTS_UTC = [13, 23]; // 6 am and 4 pm Arizona time (Arizona is UTC-7 all year)

const now = new Date();
let latest = null; // most recent slot at or before now
for (let back = 0; back < 2 && !latest; back++) {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - back));
  for (const h of [...SLOTS_UTC].sort((a, b) => b - a)) {
    const t = new Date(day.getTime() + h * 36e5);
    if (t <= now) { latest = t; break; }
  }
}
let last = 0;
try {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shortlist', 'data.json'), 'utf8'));
  last = Date.parse((d.runs && d.runs[0] && d.runs[0].at) || '') || 0;
} catch (e) {}
const due = last < latest.getTime();
console.log('last run ' + (last ? new Date(last).toISOString() : 'never') + ', last slot ' + latest.toISOString() + ' → due: ' + due);
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'due=' + due + '\n');
