# Fieldline

A GPS log for runs, rides, walks and hikes. It is an installable web app with no build step, account, server or tracking. It is separate from the Prince Capital Group site in this repository and is not part of that site's build.

- **Run locally:** `npm start`, then open http://localhost:8080
- **Test the GPS maths:** `npm test`
- **Host it:** serve this folder as static files over HTTPS (phones refuse GPS otherwise). On Vercel, make a separate project with Root Directory `fieldline`, preset "Other" and no build command.
- **Release:** bump `VERSION` in `sw.js`, or installed phones keep the old version.

## Layout
- `js/engine.js`: pure maths (filtering, distance, moving time, climb, splits, best efforts, segment matching, GPX)
- `js/store.js`: IndexedDB. Each recorded point is saved as it arrives, so a crash loses nothing.
- `js/app.js`: screens and the recorder

## Limits
- Web apps get no GPS while the phone is locked or another app is in front. The screen is kept awake while recording. Locked-screen recording needs a native build.
- Data exists only on the phone. Use You > Save backup.
- Map images come from OpenStreetMap's public tile server, which suits personal use only.
