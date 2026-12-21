export interface Preset {
  url: string;
  key: string;
  model: string;
  images: boolean;
  effort?: boolean;
  schema?: boolean;
  local?: boolean;
}

// URLs are API roots. A local model must already be installed.
export const presets: Record<string, Preset> = {
  // https://developers.openai.com/api/docs/models/gpt-5-mini
  openai: {
    url: "https://api.openai.com/v1",
    key: "OPENAI_API_KEY",
    model: "gpt-5-mini",
    images: true,
    effort: true,
    schema: true,
  },
  // https://docs.x.ai/developers/models
  xai: { url: "https://api.x.ai/v1", key: "XAI_API_KEY", model: "grok-4.7", images: true },
  // https://console.groq.com/docs/openai and https://console.groq.com/docs/deprecations
  groq: {
    url: "https://api.groq.com/openai/v1",
    key: "GROQ_API_KEY",
    model: "openai/gpt-oss-120b",
    images: false,
  },
  // https://api-docs.deepseek.com/
  deepseek: {
    url: "https://api.deepseek.com",
    key: "DEEPSEEK_API_KEY",
    model: "deepseek-flash",
    images: false,
  },
  // https://docs.mistral.ai/inference/conversations/chat-completion
  mistral: {
    url: "https://api.mistral.ai/v1",
    key: "MISTRAL_API_KEY",
    model: "mistral-small-latest",
    images: true,
  },
  // https://openrouter.ai/openai/gpt-4o-mini/
  openrouter: {
    url: "https://openrouter.ai/api/v1",
    key: "OPENROUTER_API_KEY",
    model: "openai/gpt-4o-mini",
    images: true,
  },
  // https://docs.together.ai/docs/openai-api-compatibility
  together: {
    url: "https://api.together.ai/v1",
    key: "TOGETHER_API_KEY",
    model: "MiniMaxAI/MiniMax-M3.1-Flash",
    images: false,
  },
  // https://docs.fireworks.ai/tools-sdks/openai-compatibility
  fireworks: {
    url: "https://api.fireworks.ai/inference/v1",
    key: "FIREWORKS_API_KEY",
    model: "accounts/fireworks/models/llama-v3p1-8b-instruct",
    images: false,
  },
  // https://ai.google.dev/gemini-api/docs/openai
  google: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai",
    key: "GEMINI_API_KEY",
    model: "gemini-helium",
    images: true,
    effort: true,
  },
  // https://docs.ollama.com/api/openai-compatibility
  ollama: {
    url: "http://localhost:11434/v1",
    key: "OLLAMA_API_KEY",
    model: "gpt-oss:20b",
    images: false,
    local: true,
  },
  // https://lmstudio.ai/docs/developer/openai-compat and https://lmstudio.ai/blog/claudecode
  lmstudio: {
    url: "http://localhost:1234/v1",
    key: "LM_STUDIO_API_KEY",
    model: "openai/gpt-oss-20b",
    images: false,
    local: true,
  },
};

export interface Launch {
  model: string;
  effort?: string;
  system: string;
  prompt: string;
  schema: string;
  schemaFile: string;
  images: string[];
}
interface Probe {
  executable: string;
  docs: string;
  install: string[];
  identity?: RegExp;
  auth?: string[];
  signedIn?: (output: string) => boolean;
  env: string[];
}
export interface Enabled extends Probe {
  enabled: true;
  auth: string[];
  signedIn: (output: string) => boolean;
  model: string;
  images: boolean;
  efforts: string[];
  format: "result" | "events" | "text" | "opencode";
  loginError: RegExp;
  config?: Record<string, unknown>;
  args: (input: Launch) => string[];
  stdin: (input: Launch) => string;
}
type Descriptor = Enabled | (Probe & { enabled: false; unverified: true; reason: string });
const effort = (value?: string) => (value ? ["--effort", value] : []);
const combined = (i: Launch) => i.system + "\n\n" + i.prompt;
const loginError =
  /not (?:logged|signed) in|not logged into|unauthorized|authentication (?:required|failed)|please (?:log|sign) in|run \/login|invalid api key|\b401\b/i;
const disabled = (executable: string, docs: string, reason: string): Descriptor => ({
  executable,
  docs,
  reason,
  enabled: false,
  unverified: true,
  install: ["--help"],
  env: ["HOME"],
});
const levels = ["low", "medium", "high", "xhigh", "max"];
export const descriptors: Record<string, Descriptor> = {
  // claude --help and claude auth status --help. --bare would also disable subscription OAuth.
  claude: {
    enabled: true,
    executable: "claude",
    docs: "https://code.claude.com/docs/en/cli-reference",
    install: ["--version"],
    auth: ["auth", "status", "--json"],
    signedIn: (s) => /"loggedIn"\s*:\s*true/.test(s),
    env: ["HOME", "USER", "CLAUDE_CONFIG_DIR"],
    model: "sonnet",
    images: false,
    efforts: levels,
    format: "result",
    loginError,
    args: (i) => [
      "-p",
      "--safe-mode",
      "--no-session-persistence",
      "--disable-slash-commands",
      "--strict-mcp-config",
      "--tools",
      "",
      "--permission-mode",
      "dontAsk",
      "--model",
      i.model,
      ...effort(i.effort),
      "--system-prompt",
      i.system,
      "--output-format",
      "json",
      "--json-schema",
      i.schema,
    ],
    stdin: (i) => i.prompt,
  },
  // codex exec --help, codex features list, codex login --help, https://developers.openai.com/codex/config-schema.json
  codex: {
    enabled: true,
    executable: "codex",
    docs: "https://developers.openai.com/codex/cli/reference/",
    install: ["--version"],
    auth: ["login", "status"],
    signedIn: (s) => /Logged in using/i.test(s),
    env: ["HOME", "CODEX_HOME"],
    model: "gpt-6.3-astra",
    images: true,
    efforts: levels.slice(0, 4),
    format: "events",
    loginError,
    args: (i) => [
      "exec",
      "--ignore-user-config",
      "--ignore-rules",
      "--ephemeral",
      "--skip-git-repo-check",
      "-s",
      "read-only",
      "-c",
      'approval_policy="never"',
      "-c",
      'web_search="disabled"',
      ...[
        "shell_tool",
        "unified_exec",
        "view_image",
        "image_generation",
        "multi_agent",
        "multi_agent_v2",
        "apps",
        "plugins",
        "hooks",
      ].flatMap((f) => ["--disable", f]),
      "-c",
      "developer_instructions=" + JSON.stringify(i.system),
      ...(i.effort ? ["-c", "model_reasoning_effort=" + JSON.stringify(i.effort)] : []),
      "-m",
      i.model,
      "--json",
      "--output-schema",
      i.schemaFile,
      ...i.images.flatMap((p) => ["-i", p]),
      "-",
    ],
    stdin: (i) => i.prompt,
  },
  // agy --help, agy models (model IDs), agy usage --help (models can list cached IDs when signed out), https://antigravity.google/docs/permissions/
  // --json-schema requires --output-format json (rejected with text) and returns structured_output.
  agy: {
    enabled: true,
    executable: "agy",
    docs: "https://antigravity.google/docs/cli/reference/",
    install: ["--help"],
    auth: ["usage", "--json"],
    signedIn: (s) => /"status"\s*:\s*"SUCCESS"/.test(s),
    env: ["HOME"],
    model: "gemini-helium-xhigh",
    images: false,
    efforts: ["none", ...levels],
    format: "result",
    loginError,
    args: (i) => [
      "--no-server",
      "--sandbox",
      "--mode",
      "plan",
      "--disable-slash-commands",
      "--settings",
      JSON.stringify({
        toolPermission: "strict",
        permissions: {
          deny: [
            "read_file(*)",
            "write_file(*)",
            "command(*)",
            "read_url(*)",
            "execute_url(*)",
            "download_url(*)",
            "mcp(*)",
          ],
        },
      }),
      "--model",
      i.model,
      ...effort(i.effort),
      "--json-schema",
      i.schemaFile,
      "--output-format",
      "json",
      "-p",
      combined(i),
    ],
    stdin: () => "",
  },
  // https://opencode.ai/docs/policies/ and https://opencode.ai/docs/cli/commands/
  // opencode v2.6.6 run --help, auth list --help, https://opencode.ai/docs/config/
  opencode: {
    enabled: true,
    executable: "opencode",
    docs: "https://opencode.ai/docs/permissions/",
    install: ["--help"],
    auth: ["auth", "list", "--format", "json", "--standalone"],
    signedIn: (s) => /^\s*\[\s*\{/.test(s),
    env: ["HOME", "XDG_DATA_HOME"],
    model: "openai/gpt-5-mini",
    images: true,
    efforts: [],
    format: "opencode",
    loginError,
    config: {
      permissions: [{ action: "*", resource: "*", effect: "deny" }],
      policies: ["tool.use", "mcp.use", "plugin.use", "skill.use", "websearch.use"].map(
        (action) => ({
          action,
          resource: "*",
          effect: "deny",
        }),
      ),
    },
    args: (i) => [
      "run",
      "--standalone",
      "--format",
      "json",
      "--model",
      i.model,
      ...i.images.flatMap((p) => ["--file", p]),
      combined(i) + "\nReturn only JSON matching this schema: " + i.schema,
    ],
    stdin: () => "",
  },
  // grok --help, grok about --help. Built-in tool filters do not establish MCP isolation.
  grok: {
    ...disabled(
      "grok",
      "https://docs.x.ai/",
      "Could not verify a blanket MCP denial in headless mode.",
    ),
    auth: ["about", "--json"],
    signedIn: (s) => /"userEmail"\s*:\s*"[^"]+@/.test(s),
  },
  cursor: {
    ...disabled(
      "cursor-agent",
      "https://cursor.com/en-US/cli",
      "Could not verify denial of all reads and network tools.",
    ),
    identity: /Cursor Agent/i,
  },
  gemini: disabled(
    "gemini",
    "https://geminicli.com/docs/reference/policy-engine/",
    "Could not verify isolated authentication and policy precedence.",
  ),
  qwen: disabled(
    "qwen",
    "https://qwenlm.github.io/qwen-code-docs/en/users/configuration/auth/",
    "Could not verify a tool-free invocation and sign-in probe.",
  ),
  copilot: disabled(
    "copilot",
    "https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference",
    "Could not verify isolated sign-in and tool denial together.",
  ),
  amp: disabled(
    "amp",
    "https://ampcode.com/docs/tools",
    "Could not verify isolated configuration and sign-in.",
  ),
  kimi: disabled(
    "kimi",
    "https://moonshotai.github.io/kimi-code/en/reference/kimi-command.html",
    "Could not verify a tool-free invocation and sign-in probe.",
  ),
  aider: disabled(
    "aider",
    "https://aider.chat/docs/scripting.html",
    "Could not verify denial of repository reads and edits.",
  ),
};
