# Gate catalog

Every check a gate can hold, by layer. A row applies when its **cue** is in the repository. Prefer the project's own script when it exists; the command shown is the fallback.

Container images: resolve each to its current release tag when installing (`docker pull <image>:<tag>` must succeed) and pin that tag in `gates.json`. Never use `latest`: an unpinned tool changes the gate without a change to the repository.

`$PWD` in a command is the repository root: the runner executes every check from the directory holding `gates.json`.

## code

| id | Cue | Command |
| --- | --- | --- |
| `typecheck` | `tsconfig.json` | `npm run typecheck` or `npx tsc --noEmit` |
| `lint` | an ESLint/Biome/oxlint config or `lint` script | `npm run lint` |
| `format` | a Prettier/Biome config | `npx prettier --check .` or `npx biome format .` |
| `test` | a `test` script that is not the npm placeholder | `npm test` |
| `build` | a `build` script | `npm run build` |
| `rust-fmt` | `Cargo.toml` | `cargo fmt --all --check` |
| `rust-clippy` | `Cargo.toml` | `cargo clippy --all-targets -- -D warnings` |
| `rust-test` | `Cargo.toml` | `cargo test --all` |
| `py-lint` | `pyproject.toml` | `ruff check . && ruff format --check .` |
| `py-types` | mypy or pyright configured | `mypy .` or `pyright` |
| `py-test` | `tests/` with pytest | `pytest -q` |
| `go-vet` | `go.mod` | `go vet ./... && test -z "$(gofmt -l .)"` |
| `go-test` | `go.mod` | `go test ./...` |

Use the package manager the lockfile names (`pnpm`, `bun`, `yarn`) instead of `npm`.

## product

| id | Cue | Command |
| --- | --- | --- |
| `e2e` | a web UI | `npx playwright test` with the kit in `templates/e2e/`: every journey test fails on console errors, page errors, failed own-origin requests, serious or critical axe violations, and horizontal overflow at 375 px; `look` adds visual comparison on designed screens. |
| `cli-journeys` | a CLI product | The project's test runner running the real binary as a subprocess per journey: exit codes, stdout/stderr, files written. |
| `lighthouse` | a public web page the focus names (landing, docs, storefront; see `FOCUS.md`) | `npx @lhci/cli autorun` with a `lighthouserc.json` asserting `categories:accessibility >= 0.95` and `categories:best-practices >= 0.9` as errors, `categories:performance >= 0.8` as an error only for pages whose speed is part of the product. |

Visual baselines (`look`) are generated on Linux in the CI image the gate runs in, so local and CI screenshots compare like with like. Generate them in the Playwright Docker image matching the pinned `@playwright/test` version.

## infra

| id | Cue | Command |
| --- | --- | --- |
| `hadolint` | a `Dockerfile` | `docker run --rm -i hadolint/hadolint:<tag> < Dockerfile` (one per Dockerfile) |
| `compose` | `compose.yaml`, `docker-compose.yml` | `docker compose -f <file> config -q` |
| `shellcheck` | `*.sh` files | `docker run --rm -v "$PWD:/mnt" -w /mnt koalaman/shellcheck:<tag> $(git ls-files '*.sh')` |
| `actionlint` | `.github/workflows/` | `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:<tag>` |
| `terraform` | `*.tf` | `terraform fmt -check -recursive && terraform init -backend=false -input=false && terraform validate` |
| `tflint` | `*.tf` | `docker run --rm -v "$PWD:/data" -t ghcr.io/terraform-linters/tflint:<tag>` |
| `kubeconform` | Kubernetes manifests | `docker run --rm -v "$PWD:/m" ghcr.io/yannh/kubeconform:<tag> -strict -summary /m/<dir>` |
| `image-build` | a `Dockerfile` the product ships | `docker build -q -t gate-check .` |

## security

| id | Cue | Command |
| --- | --- | --- |
| `secrets` | always | `docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:<tag> dir /repo --no-banner --redact` |
| `deps` | any lockfile | `docker run --rm -v "$PWD:/src" ghcr.io/google/osv-scanner:<tag> scan source -r /src` |
| `iac-misconfig` | Dockerfiles, Compose, Terraform or Kubernetes | `docker run --rm -v "$PWD:/src" aquasec/trivy:<tag> config --exit-code 1 --severity HIGH,CRITICAL /src` |

A false positive is silenced with the tool's own allow-list file in the repository (`.gitleaksignore`, `osv-scanner.toml`, `.trivyignore`), each entry with a comment saying why. Adding an entry is weakening the gate. The entries the first baseline needs, while installing a gate where none existed, are product decisions under `owner_mode`, each naming a ticket; after that, adding one is owner-only.
