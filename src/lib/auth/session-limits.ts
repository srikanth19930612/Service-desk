// How long a sign-in lasts. In a file of their own so that what reports them (the evidence pack)
// reads the same numbers the session code uses, without loading the session code.

/** Signed out after this long without activity. */
export const IDLE_TIMEOUT_MS = 1000 * 60 * 60 * 12;
/** And at most this long after sign-in, however active. */
export const ABSOLUTE_MAX_MS = 1000 * 60 * 60 * 24 * 7;