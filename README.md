# basic-todo

basic-todo edits a single private Markdown file. Fold a section, move it by its handle, and open it again. The tasks, checkmarks, plain text, and blank lines move together.

## Editing

- Click a heading to change its title. Use the chevron on the right to fold or expand it.
- Drag the dotted handle on the left with a mouse or touch. A blue line shows where the block will land. Dragging on words selects text.
- Press Option or Alt with ↑ or ↓ to move the current line or section. On a focused handle, use ↑ or ↓ alone.
- Use Command or Ctrl with Return to check a task. Completed tasks stay in place.
- Type `#` or `[]` followed by a space to start a header or checkbox. Return after a header or task creates a task. Return on an empty task turns it into plain text.
- Type `/` on an empty line to choose a block. Use the arrow keys and Return, or tap a choice. Escape keeps the literal command.
- The menu in the upper right hides the artwork or folds all sections. Export downloads a Markdown copy.

| Block      | Command | Mac | Windows and Linux |
| ---------- | ------- | --- | ----------------- |
| Header     | `/h`    | ⌘⌥1 | Ctrl+Alt+1        |
| Plain text | `/p`    | ⌘⌥0 | Ctrl+Alt+0        |
| Checkbox   | `/c`    | ⌘⇧9 | Ctrl+Shift+9      |

## Run locally

Use Node.js 24 and npm. From a fresh checkout, run

```sh
npm ci
printf 'LOCAL_DEVELOPMENT="1"\n' > .dev.vars
npm run dev
```

Open [localhost](http://127.0.0.1:8787/). Wrangler uses local R2 storage. Run `npm start` in a second terminal for Vite hot reload with the same local API. The local Access bypass requires both a loopback hostname and the flag in the untracked `.dev.vars` file. Never set it on a deployed Worker.

## Tests

```sh
npm run build
npm test
npx playwright install chromium
npm run test:e2e
```

The Playwright suite uses the local settings above and starts an isolated Wrangler instance on port 8790. To use an installed Chrome instead, run `PW_CHANNEL=chrome npm run test:e2e`.

## Deploy your own copy

1. Sign in with `npx wrangler login`. Verify the intended account with `npx wrangler whoami`. If needed, set `CLOUDFLARE_ACCOUNT_ID` in your shell.
2. Create a private bucket with `npx wrangler r2 bucket create basic-todo-private`. Leave public access disabled. If you choose another bucket name, change the binding in `wrangler.jsonc`.
3. Run `npm run deploy`. The Worker denies all traffic until configured. Version URLs are disabled.
4. Set up [Cloudflare Access for this Worker](https://developers.cloudflare.com/workers/configuration/cloudflare-access/). Apply an Allow policy to **All traffic** covering production and previews. Include only the exact email address of the owner. Copy the application AUD tag and team subdomain from the Access tab.
5. Set each Worker secret using the prompts below. For `ACCESS_TEAM`, enter only the part before `.cloudflareaccess.com`.

```sh
npx wrangler secret put ACCESS_TEAM
npx wrangler secret put ACCESS_AUD
npx wrangler secret put OWNER_EMAIL
```

Verify that signed-out requests to the site, `/mark.svg`, and `/api/document` require Access login. Then sign in as the owner. The first visit creates `todo.md` with one empty checkbox.

## How the file is saved

React and Tiptap use one unformatted block per line. A section runs from a header to the next header or the end of the file. Its fold state lives in the editor. A plain line that would be interpreted as a heading or task gets a leading escape character on export.

The Worker handles the editor, static files, and API. It [verifies the signed Access token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) and checks the owner address before serving any of them. The document is limited to 1 MiB.

Autosave serializes writes. The first uses `If-None-Match: *`. Subsequent writes use the last R2 ETag with `If-Match`. An outdated tab receives a conflict and stops writing. Unsaved text stays in that tab’s session storage across reloads. If a save fails, retry it or download the draft **before closing the tab**.

The artwork preference is stored in the browser. The illustrations were generated for basic-todo. IBM Plex Mono and Newsreader are served locally with their font licenses in `public/`.
