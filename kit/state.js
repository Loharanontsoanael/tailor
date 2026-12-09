// One shared place for the page's change set and signal log. actions.js is loaded by the
// runtime and kit.js by the page: both import this file by the same URL, so they share it.
export const state = { changes: null, signals: null };
