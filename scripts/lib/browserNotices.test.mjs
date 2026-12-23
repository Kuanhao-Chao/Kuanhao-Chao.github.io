import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isObserverLoopNotice } from './browserNotices.mjs';

test('only the ResizeObserver loop notice is tolerated', () => {
  assert.equal(
    isObserverLoopNotice('ResizeObserver loop completed with undelivered notifications.'),
    true
  );
  assert.equal(isObserverLoopNotice('ResizeObserver loop limit exceeded'), true);
  for (const real of [
    'ResizeObserver is not defined',
    "undefined is not an object (evaluating 'observer.observe')",
    'TypeError: handler failed after ResizeObserver loop limit exceeded',
    '',
  ]) {
    assert.equal(isObserverLoopNotice(real), false, real);
  }
});
