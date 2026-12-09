// One shared place for the page's change set and signal log. actions.js is loaded by the
// runtime and kit.js by the page: both import this file by the same URL, so they share it.
// open: a run is in progress and may still change the page. A run that timed out is closed,
// so a late answer from the model changes nothing.
export const state = { changes: null, signals: null, open: false };
