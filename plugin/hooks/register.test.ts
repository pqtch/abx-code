import { expect, test } from 'claude-code/testing';
import { Repeats } from './register';

test('sequential inner calls stop executing before the next model request', () => {
  const guard = new Repeats();
  let executed = 0;
  for (let n = 0; n < 630; n++) {
    const cmd = 'git -C /project/' + n + ' status';
    if (!guard.blocked(cmd)) {
      executed++;
      guard.record(cmd, 'fatal: invalid path /project/' + n);
    }
  }
  expect(executed).toBe(3);
  expect(guard.blocked('git -C /project/a log')).toBe(false);
});

test('new error, success and new turn rearm the guard', () => {
  const g = new Repeats();
  for (const error of ['one', 'one', 'two', 'two', null, 'two', 'two']) {
    expect(g.record('demo', error)).toBe(false);
  }
  expect(g.record('demo', 'two')).toBe(true);
  expect(g.blocked('demo')).toBe(true);
  expect(new Repeats().blocked('demo')).toBe(false);
});
