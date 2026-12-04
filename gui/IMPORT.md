# Explicit provider import

`ProviderImports` reads local configuration only after the authenticated
`POST /api/providers/import/preview` with an empty body. The preview contains endpoints, model
ids, header **names**, source paths and opaque handles. Credentials and header values stay in
the server. Saving one reviewed candidate uses `/api/providers/import/save`
`{scan,entry,revision,handle?,model?,keyInClear?}` and the existing locked provider writer.
The optional credential handle comes exclusively from `/api/providers/credential`; neither
import route accepts a path, key or definition supplied by the page.

A key-only candidate is refused when Sepia already defines that provider id with a custom
destination; this is checked again under the models lock. A full-definition import replaces
headers/authHeader authoritatively, including empty/false defaults. Replacement consent also
captures the exact credential entry privately and compares it under the auth lock. Inserting,
changing or removing that entry after preview requires a fresh scan; unrelated providers can
still be imported from the same scan. Credential fingerprints never enter the preview.
The writer takes models then auth locks and checks import consent before publishing any model
definition. An authentication conflict therefore has no temporary definition to expose. The
normal successful two-file save retains the existing models-then-auth write order and rollback
on write failure; it is not an atomic two-file transaction for readers outside those locks.

The mounted panel owner calls `close()` when settings close. This clears typed keys, credential
handles and pending confirmations, and suppresses late replies. A late credential handoff
cannot submit a save. A save already submitted can finish on the server; closing is not undo.

A snapshot lasts ten minutes, holds at most 128 candidates and is replaced by the next scan.
Replacement and shutdown cancel the prior database worker and stop its source walk.
Sources are read with the regular-file reader (2 MiB each, 8 MiB total). Parsing is bounded to
32 levels and 20,000 TOML values / secret-walk nodes. Secret redaction indexes at most 256 KiB
of credential characters; exceeding this bound withholds the entire preview. A filename
listing examines at most 4,096 entries and offers at most 32 matching profiles or channel
databases, reporting overflow. Model/header bounds are also enforced by the provider writer.
Each SQLite worker has a five-second deadline and a 96 MiB JavaScript heap limit.

All inputs below are data. There is no interpolation, environment-variable expansion in values,
include resolution, helper execution, external authentication, keyring access or decryption.
`{env:...}` / `{file:...}` references and required helper-based authentication are unsupported.
Literal keys and static header values beginning with `!` or containing `$` are escaped with
pi's existing `literalKey`, so pi reads the original literal without executing it.

## Source-derived support

Fixtures in `test/provider-import.test.ts` are synthetic. They derive from these pinned trees
under `.repos/`, never from the user's files:

| Tool | Pin and source | Supported data |
| --- | --- | --- |
| OpenCode v1.19.6 | `f4e363c8295fa90a03dddc451882fffe8fbce357`; `packages/core/src/v1/config/provider.ts`, `packages/opencode/src/auth/index.ts`, config paths | JSON/JSONC `provider`, `npm`, `options.baseURL/apiKey/headers`, model `id`, limits, reasoning and input modalities; API entries in `auth.json`. |
| OpenCode v2.4.3 | `4e517ca4987fd57daffef1b47dd16c31c165b114`; `packages/schema/src/config{,/provider}.ts`, `credential.ts`; `packages/core/src/credential/sql.ts`, `database/migration.ts`, `migration.gen.ts`; `packages/cli/src/database-path.ts` | JSON/JSONC `providers`, `package`, `settings`, provider headers, model `modelID` and capabilities; active key/OAuth rows in `credential`. |
| Codex rust-v0.173.0 | `fcff6f6317b59220fa4a928b10c8f75cc706960d`; `codex-rs/model-provider-info` and auth schemas in `codex-rs` | TOML `model_providers`, responses API, `base_url`, `experimental_bearer_token`, static `http_headers`; selected top-level model; `auth.json.OPENAI_API_KEY`. OAuth is detected for a fresh Sepia login. |
| Kimi Code CLI 2.8.1 | `62402f173c5a838a1c1f8fa263b637a22486fa39`; `docs/en/configuration/config-files.md`, `packages/node-sdk/src/config/{schema,toml}.ts`, provider definitions and `packages/core/src/llm/builtin/provider/endpoints.ts` | TOML providers/models, key/base URL, conventional values in a provider's `env` table, static custom headers, thinking/images/context; managed OAuth references offer Sepia's own login. The old CLI 1.52.0 (`9ab1286b8fe4e6bcd116949a27ce5e0ac3389c82`) has a separate legacy `~/.kimi/config.toml` candidate. |
| Claude Code 2.1.334 | npm archive SHA256 `a18cac5e3435e8c72020223caae45376acfe47f0f5255c5992af8a70091544cc`; pinned extracted binary strings and settings documentation recorded by the U3 spike | Only `settings.json`/`settings.local.json` `env`: Anthropic endpoint, API key or AUTH_TOKEN (`authHeader:true`), newline-delimited custom headers and model ids. **The credentials file is never a candidate and is never read.** |
| ZCode v4.0.0 | `a4b4445141eb7d3b3e99eada9292775383bfc44e`; `packages/provider-node/src/{runtime-paths,provider-config-file-codec}.ts`, provider rule/data schemas, `config/provider/zcode-builtin.json` | `provider_config.json` schemaVersion 1 personal provider rules; endpoint/protocol/headers/model ids. Four pinned API-key templates can fill sparse endpoints. Keys are always entered again, even if a field looks plaintext. `enc:v1:`/`enc:v2:` credentials are explicitly encrypted, never treated as missing. |

The common unversioned configuration formats cannot identify the release of the application
that wrote them. Support means these known shapes; no executable is launched to ask its version.
Unknown protocols, required authentication mechanisms, ZCode schema versions, SQLite schemas or
migrations are explicitly unsupported. Per-model request/header/body/provider overrides,
custom TLS, Codex environment-key/auth-command references, cloud ambient authentication and
Claude helper/Bedrock/Vertex/Foundry settings require manual setup. Kimi uses only the conventional key/base-URL fields for its declared provider type. Its default
`kimi` endpoint is Moonshot’s API, never inferred to mean a Coding Plan subscription. Unsupported
per-model routing or Vertex overrides require manual configuration. Model cost/variant tables,
tool permissions, hooks and unrelated settings are not imported. Missing model metadata uses
the stated defaults: context 128,000, no reasoning and no images (Claude model ids use 200,000
and images). A custom endpoint with no model requires a model id before saving.

The TOML subset handles basic/literal/multiline strings, quoted/dotted keys, tables, arrays,
arrays of tables, inline tables, booleans and finite decimal numbers. Datetimes, alternate-base
integers, unsafe large integers and unsupported syntax are rejected, including when they occur
in unrelated settings. The test compares representative complete configurations against
Python's independent `tomllib` parser.

## Paths and precedence

The scan visits fixed global configuration names and the server's initial project directory,
plus explicit tool environment overrides. It does not walk ancestors, every opened project,
managed configuration, command-line `--settings` paths or arbitrary referenced files. Each
configuration source is presented separately; there is no claim to reproduce another tool's
complete effective configuration or merge precedence. OpenCode definitions with no inline key
also get distinct candidates for exact-id matches from auth.json / active database rows; both
source paths are shown, and no account is silently preferred.

Overrides include HOME, XDG_CONFIG_HOME, XDG_DATA_HOME, CLAUDE_CONFIG_DIR, CODEX_HOME,
OPENCODE_CONFIG, OPENCODE_CONFIG_DIR, OPENCODE_DB, KIMI_CODE_HOME, KIMI_SHARE_DIR,
ZCODE_DATA_BASE_DIR, ZCODE_CREDENTIALS_FILE and ZCODE_PERSONAL_PROVIDER_CONFIG_FILE. Tool home
overrides must be absolute; explicit OpenCode configuration paths resolve from the project,
and its database name resolves from its data directory. `:memory:` is not a file candidate.

OpenCode SQLite is opened with `readOnly:true`, then read within BEGIN/ROLLBACK. It is never
copied, checkpointed or migrated. A WAL-mode file without existing readable `-wal` and `-shm`
sidecars is reported unreadable rather than creating sidecars. The complete pinned set of 65
migration ids and exact credential columns must match. A named legacy Drizzle journal is
accepted only with that same complete set; a timestamp-only journal requires manual setup.
Read-only SQLite still takes its normal read locks; the fixture proves committed WAL visibility
and unchanged main/WAL contents, with an active writer left open.

## Protected files

As approved for U3, agent read-deny rules cover whole credential-bearing settings, not just
secret fields: Claude settings, Codex configs/profiles, OpenCode JSON/JSONC, Kimi configs, ZCode
personal provider configuration and Sepia's own `models.json`, alongside existing credential
stores. Consequently an agent cannot read their nonsecret settings either. The explicit GUI
import runs through its dedicated server channel; ordinary pi/CLI readers remain operational.
Native `models.json.headers` values remain private and literal; its atomic drafts are read-denied too. Ordinary wizard edits preserve
omitted headers/authHeader under the same lock/revision check only when both endpoint and API
stay the same. Changing either removes omitted private transport fields. Header-only credentials also
require confirmation for plain HTTP outside the local network.

`<agent>/sepia/login-device.json` and its drafts are edit-denied like profiles. These built-in
rules apply in every mode, including bypass; search-output filtering removes their denied
content too. Relative OpenCode configuration overrides are protected at session startup from
both session cwd and project root. Other relative home overrides remain outside support, as
before. Existing wildcard interpretation of environment-derived rule paths is unchanged.
