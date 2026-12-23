// How long to wait for a model.
//
// Not a stopwatch. A coding agent that is thinking, writing, and revising is
// doing the thing it was asked to do, and the old 120-second wall clock killed it
// for taking the work seriously. What is actually worth giving up on is silence —
// a process that has stopped saying anything is a process that has stopped — so
// the clock is reset by every byte that arrives and only fires when none do.
//
// The ceiling is the other failure: something that streams forever without
// converging. It is deliberately generous, because it is a backstop and not a
// policy.
//
//   MARBLE_INTENT_IDLE   longest silence tolerated (default 120s)
//   MARBLE_INTENT_MAX    absolute ceiling (default 30 minutes)
//   MARBLE_INTENT_TIMEOUT  the old name, still read as the idle bound

const ms = (...names) => {
  for (const name of names) {
    const value = Number(process.env[name]);
    if (value > 0) return value;
  }
  return 0;
};

export function watchdog({ onIdle, onCeiling, idle, max } = {}) {
  const silence = idle || ms('MARBLE_INTENT_IDLE', 'MARBLE_INTENT_TIMEOUT') || 120_000;
  const ceiling = max || ms('MARBLE_INTENT_MAX') || 30 * 60_000;

  let timer = null;
  let stopped = false;

  const fire = (fn, bound) => () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    clearTimeout(cap);
    fn?.(bound);
  };

  // Neither timer should be a reason for the process to stay alive.
  const cap = setTimeout(fire(onCeiling, ceiling), ceiling);
  cap.unref?.();

  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(fire(onIdle, silence), silence);
    timer.unref?.();
  };
  arm();

  return {
    // Anything arriving at all, including a fragment of a line: the claim is only
    // that the far end has not gone quiet.
    tick: () => {
      if (!stopped) arm();
    },
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(cap);
    },
    bounds: { idle: silence, max: ceiling },
  };
}
