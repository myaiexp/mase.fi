// The empty AppData shape: fetchData's degraded result and the base its success path overrides
/** @import { AppData } from './types.js' */

// One literal, so fetchData's two branches and the test fixture builder
// (data-test-helpers.js appData) cannot drift apart when AppData grows a field.
/** @param {string[]} demos @returns {AppData} */
export function emptyData(demos) {
  return {
    meta: { server: 'irc.mase.fi', bootTime: Date.now() },
    projects: [],
    entries: [],
    demos,
    stats: {},
    hasArchive: false,
    archiveLoaded: false,
    // loadFailed: /updates.json did not load, so the empty shape is a failure,
    // not a quiet log. archiveFailed: the last loadArchive attempt failed.
    loadFailed: false,
    archiveFailed: false,
  };
}
