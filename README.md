# onesystem

Share one GPU decision service across OpenCode sessions. Models load on the first
request and stop when idle.

## Install

Requires OpenCode V2, Git, curl, mise, and an AMD or NVIDIA GPU. The installer
uses mise to install Bun and uv if they are missing. See
[requirements](#requirements) for GPU setup.

```sh
curl -fsSL https://raw.githubusercontent.com/micahn/onesystem/master/install.sh | bash
```

The installer clones to `~/.local/share/onesystem/repo`, writes the config, and registers
the plugin. It then asks which model runtimes to install — a several-GB download each — and
defaults to none:

```
  1) laya   2) julia   a) all   n) none
  ? models, e.g. "1 2" or "a" [n]:
```

`ONESYSTEM_MODEL` takes the same answers (`laya`, `julia`, `1,2`, `all`, `none`) for when
there is no terminal to ask on. Install both if you like; only one is enabled at a time,
switchable with `onesystem use`. You can run the installer again to update the checkout; it
skips installed runtimes and asks before running `sudo`.

Restart OpenCode, then run `opencode plugin list` to check that `onesystem` loaded, and
look for the status line to confirm the TUI half. Without a model the plugin registers but
has no tools. The first tool call loads the model, taking ~10-15s; warm calls take tens of
milliseconds.

[Manual install](#manual-install) · [Julia or a custom path](#installer-options) ·
[Existing laya setup](#existing-laya-setup)

## Wiki

[`wiki/`](wiki/Home.md) documents what this is for: where a decision engine fits in an
agent workflow, what a model has to provide to be usable here, and which of the installed
engines to reach for. It is an Obsidian vault, but the links are ordinary relative Markdown
so it reads on GitHub too.

The short version, because it is the part that is easy to get wrong: all the engines take
the same `{state, questions}` payload and are **not** interchangeable. `state` must be an
object for laya and a string for julia, and rizzo is the only one that takes either. The
engines also disagree about their own answer format, so a reader that parses all three the
same way will silently mis-score two of them. Start at
[what a model has to provide](wiki/reference/compatibility.md).

## Use

The plugin starts the shared daemon as needed. To run commands yourself, open the
checkout:

```sh
cd ~/.local/share/onesystem/repo
bun run src/cli.ts status
```

Use `bun run src/cli.ts <command>` for each command below. If you have added the
package's CLI to `PATH`, you can use `onesystem <command>` instead.

| Command | Action |
| --- | --- |
| `start` | Start the daemon. Exits 0 when a daemon already serves this config, so concurrent starts all succeed. |
| `status` | Show status as JSON without loading a model. |
| `release <backend>` | Unload one backend without stopping the daemon or the other backends. |
| `stop` | Stop the daemon and its local backends. |
| `serve` | Run the daemon in the foreground. |
| `runtimes` | List installed runtimes. |
| `doctor [model] [--fix]` | Check the config and the runtimes. `--fix` repairs what it can. |
| `install <model>` | Install laya or julia and enable it. |
| `use <model>` | Enable one configured backend and disable the others. |
| `uninstall <model>` | Remove its runtime. Keep downloaded weights. |
| `config-path` | Show the config path. |
| `register-plugin` | Write this checkout into OpenCode's plugins directory. |

Installing or selecting a model disables the other backends. After a config change,
stop the daemon and restart OpenCode to reload the config and tool names.

Logs: `~/.local/state/onesystem/daemon.log`.

### A config that will not load

Every command refuses a config it cannot validate, rather than running with settings
nobody checked. That leaves `doctor` as the way in: it reads the file without validating
it, so it works precisely when the other commands do not.

```sh
onesystem doctor          # every problem, and whether it can be repaired
onesystem doctor --fix    # apply the repairs, then re-check
```

`--fix` only writes corrections that are mechanically safe, and says what it changed. A
problem nobody can decide for you is reported and left alone, so it is safe to run on a
file you care about.

The same repair is the first row of the `/onesystem` menu when the config will not load,
so the failure can be found and fixed without leaving OpenCode. The installer checks an
existing config too, and skips installing a model when the config is broken — building a
runtime and downloading its weights only to fail at the last step, when the config is
written, would cost several GB for nothing.

`stop` also reads leniently. A config problem in a backend you cannot reach must not stop
you killing the daemon.

### From inside OpenCode

`/onesystem` (or `/onesys`) opens a menu, and is also in the command palette. One flat
list, grouped:

| | |
| --- | --- |
| Show status | The same snapshot the sidebar card renders. |
| Restart daemon | Reloads models. Drops warm ones, so the next call pays the load. |
| Enable / Disable `<model>` | Per model, independently. Restarts the daemon after. |
| Install `<model>` | Confirms first, since it is a several-GB download. Only for models not already on disk. |
| Uninstall `<model>` | Removes the runtime. Only for models that are on disk. |
| Daemon port, Idle window | Written to the config. Restarts the daemon after. |
| Poll interval, Sidebar card | OpenCode plugin state, applied without a restart. |

The daemon reads its backend list once at startup, so a toggle or a port change has no
effect until it restarts. The menu restarts it for you, which unloads whatever is warm.

Plugin settings live in OpenCode's own store rather than `onesystem.jsonc`, because they
are not the daemon's: `port` and `idleShutdownSecs` change daemon behaviour, `pollMs` and
`showCard` change what the footer does.

Uninstalling leaves the backend block in the config, so the menu warns when the model it
removed is still enabled there — an enabled backend with no runtime behind it is what turns
later calls into 500s. Weights are kept either way.

## How it works

```text
OpenCode sessions -> plugin -> shared HTTP daemon -> local MCP process -> GPU
                                                -> existing HTTP service
```

- The plugin registers native tools from `GET /catalog` and sends calls to `POST /call`.
- It also adds one host tool, `triage_secrets`, when the local `triage-secrets` script is
  installed at `~/Jarvis_Home/scripts/triage-secrets.py` (or `$ONESYSTEM_TRIAGE`). The tool
  runs the script with `--json` and returns that ranking. It ranks credential risk; it does
  not block.
- Startup and status checks load no model. The first backend request starts the process.
- An atomic file lock and the listening port prevent duplicate daemons.
- After 600 seconds idle, local backends stop. A backend's own `idleShutdownSecs`
  overrides that window. Once all are cold, a previously used daemon exits. The
  plugin starts it again before the next tool call.
- `onesystem release <backend>` or `POST /release` with `{"backend":"<name>"}` unloads
  one backend without stopping the daemon or the other backends.
- Closing one session leaves the shared daemon running for the others.

Other clients can use MCP Streamable HTTP at `/mcp/<backend>`. The two endpoints name
tools differently on purpose: `/catalog` and `/call` use the wire name (`laya_predict`),
`/mcp/<backend>` lists the bare name (`predict`). Both accept either, so read from
whichever and call the one you read.

`/catalog` advertises a minimal per-model schema, enough to check a payload without
paying a cold load. It is not the backend's authoritative schema — that needs an MCP
`tools/list`, which starts the model. The two models differ: laya takes a structured
`state`, julia takes a string.

## Configuration

Edit `~/.config/onesystem/onesystem.jsonc`. There is one path: a missing file is an error
naming it, not a fallback to some other config. See the
[annotated template](onesystem.config.jsonc) for backend examples.
Its paths are placeholders; `install <model>` writes the real paths.

Most of it is editable from inside OpenCode with the `/onesystem` menu.

| Field | Default | Meaning |
| --- | --- | --- |
| `host` | `127.0.0.1` | Loopback only; the service has no authentication. |
| `port` | `7331` | HTTP port. |
| `idleShutdownSecs` | `600` | Stop an idle local backend after this many seconds. A backend's own `idleShutdownSecs` overrides it. |
| `idleSweepSecs` | `5` | Seconds between idle checks. Must not exceed the idle window. |
| `requestTimeoutSecs` | `180` | Ceiling on one forwarded call, cold start included. A backend's `startupTimeoutSecs` above it is refused at load. |
| `backends` | `{}` | Backend definitions. |

### Backends and tools

- `stdio-mcp`: onesystem starts and stops a local MCP process. Used by laya and julia.
- `systemone-serve`: the same `POST /v1/systemone` wire shape, for a service onesystem
  launches itself rather than one already running. Spawns it, polls `GET /health` until
  `{"status":"ready"}`, and stops it on idle. Used by rizzo.
- `systemone-http`: forwards a `systemone` tool to an existing `POST /v1/systemone`
  service. Add one to your own config if you have such a service; it is not in the shipped
  template, since a disabled entry in everyone's config is not a feature. Start the service
  separately. The adapter passes the body through; its schema has not been checked against
  a live service.

Each `stdio-mcp` backend must declare `tools` without its `toolPrefix`. The daemon
serves this list without starting the model. Update it when a backend adds or renames
tools. MCP `tools/list` returns the backend's actual schemas but starts the process.

Each backend may set `idleShutdownSecs` to override the global idle window. Without the
override, the top-level value applies.

### GPU memory

`GET /health` carries a `gpu` block, and the sidebar card and the `/onesystem` dialog
show it: each model against the card's total.

Per model, the figure is the DRM client's own accounting —
`drm-resident-vram` plus `drm-resident-gtt` from `/proc/<pid>/fdinfo`, summed over the
processes onesystem owns for that backend. GTT is included because a model close to
running out pages through it, and leaving it out understates exactly the case you would
be reading the number to find out.

This is not read from `rocm-smi --showpids`, which lists KFD *compute* processes only: a
model on Vulkan does not appear in it at all and reads as holding nothing. rizzo is a
Vulkan client, and on this machine `rocm-smi` reported 0 bytes for a process holding 5.3
GB, while the DRM accounting was right. The card's own size still comes from the vendor
tool (`rocm-smi` or `nvidia-smi`), since nothing in `/proc` sums to it.

A figure is the driver's or it is absent. A cold model, a remote service onesystem does
not own, and a card whose driver cannot be queried are all reported as unknown rather
than as zero, because "0 bytes" claims something was measured and found empty.

The plugin strips `toolPrefix` from displayed names. With one backend, tools use
names such as `predict`. With several, they use `laya_predict` and `julia_predict`.
Enable `routing` and set its `default` to let one backend keep unqualified names.
Routing only applies with multiple backends; `routing.tasks` provides logged guidance,
not automatic dispatch. `serverName` overrides the server name in status reports.

For laya, keep `LAYA_PRELOAD: "0"` to load weights only on use. Put `LAYA_PYTHON`
in the backend's `env` when its command needs an explicit interpreter. The installed
`laya-mcp-server` uses its own virtual environment's interpreter.

## Install options

### Requirements

- OpenCode V2. Check `opencode --version`. If mise still selects V1, put the V2
  binary first on `PATH`. This plugin uses the V2 API.
- Git, curl, and mise. Bun and uv are installed with `mise use -g bun uv` when
  they are missing, so the installer stops if mise is not on `PATH`.
- `lspci` from `pciutils` to detect the GPU vendor.
- For AMD, ROCm and `rocm-smi` on `PATH`. NVIDIA uses the CUDA install path and
  does not need ROCm.

On Arch or Omarchy, install the AMD detection tools:

```sh
sudo pacman -S pciutils rocm-core
export PATH=/opt/rocm/bin:$PATH
rocm-smi --showproductname
```

The last command must print a GFX Version. The installer stops if it cannot identify
the GPU or the AMD target. The first runtime install takes several minutes, mostly
to download PyTorch.

### Installer options

Set these variables before running the installer:

| Variable | Default | Use |
| --- | --- | --- |
| `ONESYSTEM_MODEL` | asks | Which runtimes to install: `laya`, `julia`, `1,2`, `all`, or `none`. |
| `ONESYSTEM_DIR` | `~/.local/share/onesystem/repo` | Where the checkout lives. Wins over the checkout you run the script from. |

For example, `export ONESYSTEM_MODEL=all`, then run the install command.
Running `bash install.sh` from a checkout uses that checkout, unless `ONESYSTEM_DIR`
names another. The installer prints the path it settled on, and opencode registers
that path for good, so a checkout under `/tmp` gets a warning.

### Manual install

Check the [requirements](#requirements), then:

```sh
git clone https://github.com/micahn/onesystem.git
cd onesystem
bun install
mkdir -p ~/.config/onesystem
cp -n onesystem.config.jsonc ~/.config/onesystem/onesystem.jsonc
bun run src/cli.ts register-plugin
```

That is the whole install. The plugin registers with no model; it has no tools until you
install one or more:

```sh
bun run src/cli.ts install laya      # add julia the same way for both
bun run src/cli.ts start
bun run src/cli.ts status
```

Add `--no-config` to print the config block instead of writing it, or `--lock-only` to
resolve dependencies without installing the runtime. Backends should show `cold` until the
first call.

Registration writes `~/.config/opencode/plugins/onesystem/`, one file per entrypoint,
each re-exporting this checkout:

```ts
// index.ts — server plugin: the laya_* tools
export { default } from "/absolute/path/to/onesystem/src/plugin/index.ts"

// tui.ts — status line and install menu
export { default } from "/absolute/path/to/onesystem/src/plugin/tui.ts"
```

OpenCode discovers that directory on its own. `opencode.json` is not read or written.

A directory rather than a single file because the plugin has two entrypoints and OpenCode
finds the TUI one only when it sits beside the server one. A lone `onesystem.ts` loads the
server half and silently drops the TUI half, which looks like a working install with no
footer.

Re-exports rather than copies, because autodetection skips symlinks and a copy of
`src/plugin/` cannot resolve its own imports or find its CLI at `../cli.ts`. A copy of the
whole tree does resolve, and is worse: a second copy of the code the plugin runs, stale after
`git pull`. Keep the checkout at the path above. Updates take effect when OpenCode reloads
the plugin.

Restart OpenCode, then run `opencode plugin list` for the server half and look for the status
line for the TUI half. The list does not report TUI plugins.

### Existing laya setup

Remove the old local `laya-mcp` entry from `mcp.servers` in `opencode.json`.
Otherwise, sessions still start separate laya processes alongside the shared daemon.

## Development

```sh
bun test
bun run typecheck
```

Tests use fake backends and need no GPU. For an AMD/ROCm check, install the laya
runtime and run `./test/e2e-laya.sh`. It stops and starts the daemon on port 7331,
so run it when no active session needs the service.

The plugin logs nothing by default, because the TUI shares the terminal with OpenCode's
interface and renders whatever a plugin writes. Set `ONESYSTEM_PLUGIN_LOG=1` to see its
diagnostics.

### Measured performance

AMD RX 9070 XT (gfx1201), ROCm 6.4 driver, ROCm 7.2 PyTorch wheel, laya 0.3.21:

| Operation | Time or memory |
| --- | --- |
| Install laya, warm uv cache | ~10 s; ~8 min when the venv is gone |
| Install julia, including 585 MB of weights | ~46 s |
| Install rizzo: clone, `uv sync`, runtime + 4.4 GB of weights | ~5 min |
| Start daemon, no model loaded | ~190 ms |
| First tool call | laya ~13.7 s; julia ~15.7 s |
| Warm tool call | Tens of milliseconds |
| rizzo, cold call (spawn through ready to answer) | ~5-7 s |
| rizzo, warm call | ~0.2 s |
| Both models loaded | 6.6 GB VRAM |

Cold calls spend most of their time importing `transformers`.
