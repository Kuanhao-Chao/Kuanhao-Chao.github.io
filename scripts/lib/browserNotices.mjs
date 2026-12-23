/**
 * "ResizeObserver loop completed with undelivered notifications" is a notice the spec has an engine
 * report as an error event when observers settle over more than one frame. It is not an exception and
 * changes nothing. WebKit on the CI runner raises it; a laptop never does. Anchored, so an error that
 * merely mentions it still fails.
 */
export const isObserverLoopNotice = (message) =>
  /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/.test(message);
