<p align="center">
  <img src="images/assets/img/logo.svg" alt="Selynt Panel" width="140">
</p>

<h1 align="center">Selynt Panel</h1>

<p align="center"><strong>English</strong> · <a href="README.pt-BR.md">Português</a></p>

<p align="center">
  <strong>Application management for DirectAdmin</strong><br>
  Automatic reverse proxy over a Unix socket with OpenLiteSpeed
</p>

<p align="center">
  <a href="https://github.com/NullSablex/selynt-panel/actions/workflows/ci.yml"><img src="https://github.com/NullSablex/selynt-panel/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/NullSablex/selynt-panel/releases/latest"><img src="https://img.shields.io/github/v/release/NullSablex/selynt-panel" alt="Latest release"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/NullSablex/selynt-panel"><img src="https://api.scorecard.dev/projects/github.com/NullSablex/selynt-panel/badge?style=flat-square" alt="OpenSSF Scorecard"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/NullSablex/selynt-panel" alt="License"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/DirectAdmin-plugin-2B5797?logo=cpanel&logoColor=white" alt="DirectAdmin">
  <img src="https://img.shields.io/badge/OpenLiteSpeed-1.9.2-4B8BBE" alt="OpenLiteSpeed">
</p>

> [!CAUTION]
> **This plugin is at an early stage of development.** It may contain bugs, unexpected behaviour or instability, especially in production or at scale. Use it at your own risk and report problems through [Issues](https://github.com/NullSablex/selynt-panel/issues).

---

## Overview

**Selynt Panel** is a [DirectAdmin](https://www.directadmin.com/) plugin that lets users host and manage applications in isolation, with an automatic reverse proxy over a Unix socket integrated with [OpenLiteSpeed](https://openlitespeed.org/).

The execution core is the [Core Selynt](https://github.com/NullSablex/core-selynt) binary, responsible for the process lifecycle, socket management and privilege isolation.

---

## Features

### Admin panel
- Consolidated overview of every application on the server
- OpenLiteSpeed configuration (templates and extProcessors)
- Detection and selection of the runtime versions available on the system

### User panel
- Create, start, stop, restart and remove applications
- Bind applications to domains and subdomains configured in DirectAdmin
- Change the runtime version per application (with the app stopped)
- Live logs (stdout and stderr)

---

## Requirements

| Component | Version |
|:---|:---|
| [DirectAdmin](https://www.directadmin.com/) | 1.708 or later |
| [OpenLiteSpeed](https://openlitespeed.org/) | 1.9.2 or later |
| PHP CLI | 8.0 or later |
| systemd with cgroup v2 | — |
| `setfacl` (`acl` package) | — |
| [bubblewrap](https://github.com/containers/bubblewrap) | optional — only for isolation between applications |
| [Core Selynt](https://github.com/NullSablex/core-selynt) | Latest version |

> [!NOTE]
> The versions above are the **tested** ones, not a verified minimum. Older versions may work but have not been validated — the OpenLiteSpeed documentation does not say since when the directives used exist.

> [!IMPORTANT]
> Requires **OpenLiteSpeed** as the web server. **LiteSpeed Enterprise is not supported**: it reads the Apache configuration, while the panel injects its blocks into DirectAdmin's `openlitespeed_*` templates, which that server does not use. Apache and Nginx are not supported either — the proxy is built on `extProcessor`, an OpenLiteSpeed directive.

---

## Installation

### Through the Plugin Manager (recommended)

In DirectAdmin, open the **Plugin Manager** and provide the install URL:

```
https://github.com/NullSablex/selynt-panel/releases/latest/download/selynt_panel.tar.gz
```

### From the command line

Run as **root**:

```bash
bash <(curl -sL https://raw.githubusercontent.com/NullSablex/selynt-panel/master/install.sh)
```

### What the installer sets up

- Permissions and setuid of the Core Selynt binary
- DirectAdmin vhost templates (extProcessor + conditional rewrite)
- systemd services: recovery after reboot, exposed-port scan and proxy synchronization
- State directory at `/var/lib/selynt_panel`

> [!WARNING]
> After installation, DirectAdmin may set restrictive permissions on `plugin.conf`, keeping the panel from reading it. Run `update.sh` as root to fix it.

### Post-install and maintenance

Maintenance and diagnostic scripts — **run as root**:

```bash
# Fix permissions and configuration
bash /usr/local/directadmin/plugins/selynt_panel/scripts/update.sh

# Reconfigure templates and the web server
/usr/local/directadmin/plugins/selynt_panel/bin/core-selynt setup-ols

# Full diagnostic
/usr/local/directadmin/plugins/selynt_panel/bin/core-selynt admin diagnose
```

> [!NOTE]
> The same diagnostic is in the admin panel under **Diagnostic**, with the result already translated and formatted. From the command line it comes out as JSON, useful for inspection or automation.

---

## Architecture

### How the proxy works

```
Client → LiteSpeed → RewriteRule (conditional) → extProcessor → Unix Socket → Application
```

1. **Template CUSTOM.7** — declares one `extProcessor` per vhost, pointing at the application's socket
2. **Template CUSTOM.5** — applies a conditional `RewriteRule`: if the `.proxy/<domain>` marker exists, traffic goes to the extProcessor; otherwise it follows the normal flow (PHP, static files, etc.)
3. **Synchronization** — when the set of active applications changes, the binary regenerates the extProcessors file and reloads the web server. A systemd timer checks every few seconds for a pending change

### Plugin layout

```
selynt_panel/
├── admin/             Admin panel (pages and API)
├── user/              User panel (pages and API)
├── lib/
│   ├── common.php     Shared utilities (CGI, running the binary)
│   ├── i18n.php       Page translation
│   ├── i18n/          Dictionaries per language
│   └── node-loader.js ESM loader — redirects networking to Unix sockets
├── bin/               Core Selynt binary (setuid root)
├── scripts/           DirectAdmin install hooks
├── hooks/             DirectAdmin hooks (permission regeneration)
├── templates/         Templates for new applications
├── assets-src/        CSS/JS source (before minification)
├── tools/             Development tools (not packaged)
└── images/            JSON menus and built assets
```

### State directory

```
/var/lib/selynt_panel/<user>/
├── .sockets/    Unix sockets of active applications
├── .proxy/      Proxy markers (present = proxy active)
├── .run/        Process PID files
└── .meta/       Application metadata
```

---

## Security

- **Privilege isolation** — each application runs under the UID/GID of its DirectAdmin user
- **Isolation between the account's applications** — optional, per account, with a default set by the administrator. When on, each application runs without seeing the others' files, processes or sockets
- **Network lockdown** — binding a TCP/UDP port reachable from outside is refused in the kernel (BPF). A periodic scan takes down any application that still exposes a port; listening on `127.0.0.1` remains allowed
- **Nothing runs as root outside the binary** — the plugin runs no privileged shell script; boot recovery, port scanning and proxy synchronization live inside Core Selynt
- **Controlled setuid** — Core Selynt uses setuid root only to create state structures and to drop privileges to the real user before spawning the application
- **Conditional proxy** — LiteSpeed only forwards traffic if the proxy marker exists, avoiding conflicts with static or PHP sites

---

## Development

```bash
npm install
npm run build     # builds and minifies assets-src/ into images/assets/
npm run check     # runs each panel module
```

`build` uses [esbuild](https://esbuild.github.io/). Always edit `assets-src/`: `images/assets/` is generated and any hand edit is lost on the next build.

`check` runs each module in a minimal DOM and requires the handlers named in `onclick` attributes to exist on `window`. It catches what the build does not: a function can compile, run without error and still leave the button doing nothing, because the attribute resolves in the global scope and the module has its own.

The pages in `user/` and `admin/` **have no extension** — DirectAdmin runs the file whose name matches the requested path. They are PHP scripts all the same, and go through `php -l` like the rest.

### Packaging

The package is assembled by the release workflow, which downloads the published Core Selynt binary and produces the `selynt_panel.tar.gz` ready for the Plugin Manager. To build one locally, take the same path — push a tag and let CI assemble it — or reproduce the steps in `.github/workflows/release.yml`.

### CI/CD

| Workflow | Description |
|:---|:---|
| **CI** | Asset build, `plugin.conf` validation, version sync, PHP and Shell lint |
| **Release** | Builds and publishes the `.tar.gz` package automatically when a GitHub release is created |

---

## Contributing

Read the [contributing guide](CONTRIBUTING.md) before opening an issue or pull
request. The [code of conduct](CODE_OF_CONDUCT.md) and the
[AI usage policy](AI-POLICY.md) apply too — AI use is allowed, and whoever
contributes answers for what they submit.

Security flaws do **not** go in a public issue: use
[private reporting](https://github.com/NullSablex/selynt-panel/security/advisories/new),
as described in [SECURITY.md](SECURITY.md).

## Author

**NullSablex** — [github.com/NullSablex](https://github.com/NullSablex)

## License

Distributed under the [AGPL-3.0-or-later](LICENSE) license.

### Third-party components

The package ships third-party software, with the respective licenses in
[`LICENSES/`](LICENSES/):

| Component | License | Use |
|---|---|---|
| [Bubblewrap](https://github.com/containers/bubblewrap) 0.11.2 | LGPL-2.0-or-later | `bin/bwrap` — confines the execution of application commands |
| [Font Awesome](https://fontawesome.com) Free | CC BY 4.0 · SIL OFL 1.1 · MIT | panel icons |

`bwrap` is built unmodified from the
[official commit](https://github.com/containers/bubblewrap/tree/1b80120ef26a28e065e67f89bfef873f13bdd317)
— pinned by SHA, not by tag — and invoked as an external process, not linked
into the panel's code.
