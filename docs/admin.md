# Admin

[Front page](../README.md) · [All documentation](README.md)

Open `/admin` on the machine running CineMatch. The admin changes the
running database; stop the server before using a terminal command that opens the same PGlite folder.

| Screen | What it does |
|---|---|
| Overview | Catalog and profile counts, field coverage, model state and the last job |
| Titles | Search and filter films and series; edit facts and film mood axes; hide, reset or delete a title |
| Add title | Preview a Wikidata name, Q-id or English Wikipedia link, then add a film or series |
| Jobs | Add fresh films, refresh series or film facts, grow the film catalog, recompute axes, embed pending titles, prune season items and refresh new releases; show progress and logs, or cancel |
| Profiles | Rename, export or import marks, reset, delete and use a profile on this device |
| Backups | Create, download, delete and restore database copies; manage the folders kept before a restore |

- [Titles and jobs](#titles-and-jobs)
- [Access](#access)
- [Signing secret](#signing-secret)
- [Settings](#settings)
- [Backup and restore](#backup-and-restore)
- [What stays in the terminal](#what-stays-in-the-terminal)

## Titles and jobs

Edits are overrides: source refreshes do not erase them. Hidden titles leave picks, onboarding
and public search but keep old marks. Titles used by evaluation sets cannot be deleted; hide
them instead. Only one job runs at a time. Adding a film without the local model still makes it
searchable; run **Embed pending titles** after the model is available to include it in picks.

[Release lists and fresh films](releases.md) describes the two refresh jobs. **Add fresh films** makes a backup first.

## Access

Without `ADMIN_TOKEN`, the admin is in local mode: it opens only for local requests. It checks
the socket peer, Host and forwarding headers; non-local requests get 404. `npm run dev` has local
mode on. A production server (`npm run start`) has it only with `ADMIN_LOCAL=1`: a proxy on the
same machine, such as the nginx default `proxy_pass http://127.0.0.1:4310;`, sends a loopback Host
and no forwarding headers, so every request it passes on looks local. The app has no link
to the admin: open its address.

Set `ADMIN_TOKEN` to at least 24 characters on any deployment, and always when the app is
behind a proxy or tunnel. A shorter token turns the admin off for every request, and the server
logs a warning. Use HTTPS for remote access. With the token set, `/admin/login` is required even on
localhost. Login creates an httpOnly, SameSite=Strict cookie for 30 days; HTTPS also sets Secure.
Log out clears the cookie. Changing the token or `COOKIE_SECRET` invalidates existing sessions.
An admin API request that a page of another site starts (`Sec-Fetch-Site: cross-site`) gets 403,
also a GET.

## Signing secret

`COOKIE_SECRET`, or without it the file `data/secret`, also signs the cookie that opens a profile.
Change neither, and copy `data/secret` together with the database folder. With another secret, no
browser can open its earlier profile. The profiles stay in the database, and Admin still shows them.
The server makes a missing file at the start. It does not start with an empty or damaged one, and it
does not replace it: put the file back from the copy.

## Settings

| Variable | Default and purpose |
|---|---|
| `ADMIN_TOKEN` | Unset: local mode. Set a value of at least 24 characters to require login on every admin page and API call. |
| `ADMIN_LOCAL` | Unset, `0` or `false`: local mode in `npm run dev` only. `1` or `true`: also on a production server. Other values are a settings error. No effect when `ADMIN_TOKEN` is set. Never set it behind a proxy or tunnel. |
| `BACKUP_DIR` | The PGlite folder name plus `-backups`; stores database copies. |

## Backup and restore

A restore temporarily pauses database access, then resumes automatically. It keeps the replaced
PGlite folder as a pre-restore copy. Downloads are `.tar.gz` archives. PostgreSQL backup and
restore are not available here; use `pg_dump` and PostgreSQL restore tools.

A backup from before a profile was deleted brings that profile back. The browser that deleted it opens
it again, unless it has started a new one. Delete the profile again after such a restore.

## What stays in the terminal

Unlike `npm run fresh:refresh`, the following tasks have no Admin equivalent:

- Full `npm run setup` into a new folder: it needs a separate database and a folder swap.
- `npm run setup -- --prune`: film deletion can remove profile marks and evaluation titles.
  The admin prune job removes season items only and reports out-of-selection films.
- `npm run model:fetch`: downloading model weights is separate from the running model.
- `npm run tag:haiku`: it uses a paid API with its own cost caps.
- `npm run tmdb:enrich` and `npm run tmdb:purge`: these have separate credentials and display-licence rules.
- Evaluation, tuning, golden labels, catalog reports, fixtures and the gate: these are development tools.

Deferred: the Quality tab, backup-file uploads, admin accounts and roles, an audit log,
scheduled jobs, live log streaming, edits to cast and descriptions, and mood axes for series.
