import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';

import { AppModule } from './app/app.module';

// Explicit false (not just relying on the documented default) for both -
// coalescing defers the resulting change detection into a
// requestAnimationFrame callback rather than running it immediately when
// a zone-tracked task (e.g. an HTTP response) completes. On a backgrounded/
// unfocused/throttled tab that rAF can sit pending indefinitely, which
// matches this app's "spinner stuck until I click anywhere" symptom - a
// click is itself a zone-tracked event that forces its own synchronous
// change detection, incidentally revealing whatever had already finished
// loading but was still waiting on a deferred tick.
platformBrowserDynamic().bootstrapModule(AppModule, {
  ngZoneEventCoalescing: false,
  ngZoneRunCoalescing: false,
})
  .catch(err => console.error(err));