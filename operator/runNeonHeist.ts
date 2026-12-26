import fs from 'node:fs';
import { blankLog, compete } from './heistPlanner';
import { seats, replay, events, finishHeist, maxPlans, parsePlan } from '../src/neonHeist';
import { maps } from '../src/heist';
import { models } from './blackjackPilot';
import { neonProvider } from './spyNeon';
import assert from 'node:assert/strict';
const dir = 'output/neon-heist';
const offline = process.argv.includes('--offline');
if (!offline) fs.mkdirSync(dir, { recursive: true });
const logs = [];
for (const alert of [false, true])
  for (const [level, m] of maps.entries()) {
    const log = blankLog(level, 0, alert);
    const file = (i: number, n: number) => dir + (alert ? '/three-alert-' : '/') + level + '-' + i + '-' + n;
    for (const [i, lane] of log.lanes.entries()) {
      while (lane.length < maxPlans && fs.existsSync(file(i, lane.length) + '.json')) {
        const rec = JSON.parse(fs.readFileSync(file(i, lane.length) + '.json', 'utf8'));
        assert(rec.model === models[i].id && rec.ms > 0);
        lane.push({ ...rec, plan: parsePlan(JSON.stringify(rec.plan)) });
      }
    }
    if (!offline) {
      const p = neonProvider(alert ? 'low' : 'high', true);
      const failure = await compete(
        log,
        {
          ...p,
          async reply(seat, turn) {
            const stem = file(seat - 1, log.lanes[seat - 1].length);
            fs.writeFileSync(
              stem + '.attempt',
              JSON.stringify({ at: new Date().toISOString(), endpoint: models[seat - 1].id }),
              { flag: 'wx' },
            );
            try {
              return await p.reply(seat, turn);
            } catch (err) {
              console.log(level, seat, (err as Error).message);
              throw err;
            }
          },
        },
        (i, rec) => {
          fs.writeFileSync(file(i, log.lanes[i].length) + '.json', JSON.stringify(rec), { flag: 'wx' });
          console.log(m.name, seats[i], rec.ms, rec.plan.route.length);
        },
      );
      if (failure) {
        console.log(failure);
        process.exitCode = 1;
        break;
      }
    }
    const paths = log.lanes.map((lane, i) => {
      const { path, last, done, issue } = replay(level, log.clock, lane, alert);
      assert(done);
      console.log(
        m.name,
        seats[i],
        last.status,
        last.turn,
        issue,
        events(path, false).map((e) => e.turn + ' ' + e.event),
      );
      return path;
    });
    console.log(
      'First',
      finishHeist(paths).map((i) => seats[i]),
    );
    logs.push(log);
  }
if (logs.length === maps.length * 2) fs.writeFileSync('src/heistReplay.json', JSON.stringify(logs) + '\n');
