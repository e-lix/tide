# Tide

A private money and mood tracker that installs on an iPhone from the browser.

- `app/` is the whole site. Plain HTML, CSS and JavaScript, with no build step.
- Entries are saved in the browser on the device. Nothing is sent to a server.
- `node --test` runs the tests.
- Every push to `main` runs the tests, then publishes `app/`.
