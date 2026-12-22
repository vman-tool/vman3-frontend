import { setupZoneTestEnv } from 'jest-preset-angular/setup-env/zone';

// jsdom has no IndexedDB implementation. Services built on `idb`
// (IndexedDBService, GenericIndexedDbService) call it eagerly from their
// constructor, which otherwise crashes the whole Jest worker rather than
// failing a single test.
import 'fake-indexeddb/auto';
import { INDEXED_DB_DATABASE_NAME2, INDEXED_DB_VERSION } from 'app/shared/constants/indexedDB.constants';

// Every spec that bootstraps a TestBed module pulling in
// GenericIndexedDbService (providedIn: 'root') constructs a brand new
// instance, whose constructor opens 'vmanDB' again - but fake-indexeddb's
// one database persists across every test IN THE SAME SPEC FILE (jsdom's
// globals, including it, aren't reset between individual `it()`s). The
// service's own upgrade() callback bumps `indexedDBVersion` in localStorage
// on first open, so the *next* instance in the same file reads that bumped
// number back out and calls openDB() at a version equal to (or behind) what
// fake-indexeddb already has on record - a VersionError DOMException,
// caught and logged by the service's own initDB() as console.error("Failed
// to initialize database:", ...). Harmless (every caller already tolerates
// a failed open - see dbPromise.catch(() => {}) in the service), but noisy.
// Deleting the fake database and its version marker after every test keeps
// each one starting from the same clean slate the first test in a file gets.
afterEach(async () => {
  localStorage.removeItem(INDEXED_DB_VERSION);
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(INDEXED_DB_DATABASE_NAME2);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
});

// Mirrors angular.json's `scripts` array: in the real build, leaflet.js and
// leaflet.markercluster.js are loaded as plain global scripts (not ESM),
// because leaflet.markercluster references the bare `L` global directly
// rather than importing it - see the comment in map-data.component.ts.
// `require`, not `import`, so this runs before leaflet.markercluster looks
// up `L` off the global object.
import L from 'leaflet';
(globalThis as unknown as { L: typeof L }).L = L;
require('leaflet.markercluster');

setupZoneTestEnv();
