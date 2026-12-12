# NavHub

[简体中文](README.md) · [Live demo](https://xjfyt.github.io/NavHub/) · [Deployment](docs/07-deployment/01-docker.md) · [Upgrade guide](docs/07-deployment/04-upgrade.md)

NavHub is a self-hosted start page and service dashboard built with Rust and React. Organize links into folders, pin frequently used apps to a Dock, and switch between public and private service URLs. Track host resources, network probes, backup runs, and Docker container events from a single workspace.

![NavHub workspace](docs/assets/navhub-home.png)

## Try it

Open the demo, use Alt + L for the launcher, then click the pulse icon for the service center. All demo metrics are fictional. Changes reset on refresh.

## Install

Use a new checkout with Docker Compose v2 and OpenSSL. This script creates a new directory, chooses random passwords and binds to loopback. Its default image is the published v0.3.1 release.

```sh
sh scripts/install.sh --dir "$HOME/navhub" --port 8088
```

Visit [your instance](http://127.0.0.1:8088/). Sign in as `superadmin` using `ADMIN_PASSWORD` in the private .env file. Set up S3-compatible storage for uploads. Configure HTTPS and the public URL before remote access. For an existing installation, preserve the project name and volumes, and back up the database, storage, and configuration before upgrading.

## Monitoring

Define approved probe targets on the server and bind them to services in the UI. Set `allowed_user_ids = []` under `[services]` to restrict the service center to administrators. Use a separate [collector](docs/04-modules/07-services/08-collector.md) for each Linux host. The web container does not need the Docker socket.

![Monitoring with synthetic data](docs/assets/navhub-monitor.png)

## Manage NavHub with Codex

Sign in with SSO or a local account and open Preferences → API Key. Create a personal key and save the two lines from Copy configuration to `~/.navhub.env` on the machine running Codex. The file must belong to you and have mode 600.

From the repository root, link [the bundled skill](skills/navhub/SKILL.md) into your Codex skills directory. Open a new session and try “$navhub preview a clock and a pinned GitHub icon in my Development group.” Read-only keys support inspection and previews. Write access follows your role, sharing rules and service permissions. [Setup and examples](docs/02-getting-started/05-api-keys.md)

```sh
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
target="${CODEX_HOME:-$HOME/.codex}/skills/navhub"
if [ ! -e "$target" ] && [ ! -L "$target" ]; then
  ln -s "$PWD/skills/navhub" "$target"
fi
python3 -B skills/navhub/scripts/navhub.py inspect
```

## New in v0.3.1

[Desktop and mobile clients](docs/07-deployment/07-clients.md) connect to your own server or the demo. Open sites in tabs and return to the pinned workspace on desktop, Android, iPhone and iPad.

This release adds desktop scenes, a browser extension, a full-screen dashboard, opt-in notifications, and operator-controlled search and analysis. See [validation notes and limitations](docs/08-progress/02-v031.md).
