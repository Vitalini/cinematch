# MCP server

[Front page](../README.md) · [All documentation](README.md) · [Public API](api.md)

A host for the [Model Context Protocol](https://modelcontextprotocol.io/) can call the public API
through a small server in this repository. The host starts it as a program and talks to it over
standard input and output. It opens no catalogue: it sends each call to a running CineMatch.

## Start the app and add the server

1. Get the code. You need Node.js 22.13 or newer:

```bash
git clone https://github.com/Vitalini/cinematch.git && cd cinematch
npm ci
```

2. Build a catalogue and start the app. The quick way has 48 films, needs no key and no model, and
   answers moods and titles. A typed wish needs the model: `npm run model:fetch`.

```bash
npm run setup:fixture
npm run build
DATABASE_URL=pglite:data/pglite-fixture npm run start -- -H 127.0.0.1
```

   The full way is `npm run setup`, `npm run build`, `npm run start -- -H 127.0.0.1`, as in the
   [full setup](setup.md#full-catalogue). One running app serves every host.

3. Add the server to the configuration of your host. Many hosts read this form. The host starts
   it in the root of your clone:

```json
{
  "mcpServers": {
    "cinematch": {
      "command": "npm",
      "args": ["run", "--silent", "mcp"],
      "env": { "CINEMATCH_URL": "http://127.0.0.1:4310" }
    }
  }
}
```

Keep `--silent`: without it npm prints a banner into the channel of the protocol. For an app on
another port, change `CINEMATCH_URL`.

A host that starts programs in another folder needs the clone too: put `"--prefix"` and the full path of your
clone before `"run"` in `args`.

## Tools

| Tool | Takes | Gives |
|---|---|---|
| `recommend` | a mood or a typed wish, with an optional runtime, company, release range and taste | picks, each with a reason, and how the request was read |
| `search_films` | a title or a part of it | films with the ids that the other tools take |
| `similar_films` | a film by id or title, and how the picks should differ | the film that was used, other matches of the title, and picks |
| `film_facts` | an id | the facts of one film, with an excerpt and its credit |
| `fresh_films` | an optional mood, or `cinemaRelease` | picks of the last two years, or among the last cinema releases |

Every tool takes `ageBand`, and the [age bands](api.md#age-bands), the limits and the licences are those
of the API.

## Where it works

`localhost` is the machine or the container in which the MCP server runs.

- The app and the MCP server must share that machine. In a container they need the same network
  namespace: an app outside it does not answer to `localhost`.
- For an app on another machine, `CINEMATCH_URL` is the `https` address of an instance with
  `PUBLIC_API=open` behind a proxy ([Who may call](api.md#who-may-call)). The MCP server refuses plain
  `http` to any other machine, so a taste or a text never leaves unencrypted.
- A host that takes only remote MCP servers cannot start this one.
