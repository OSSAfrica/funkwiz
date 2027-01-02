import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  chooseAiAppSpace,
  disconnectAiApp,
  listAiApps,
} from "@/lib/ai-apps/ai-apps.functions";
import { SpaceSelect } from "./space-select";
import { CONNECTOR_PATH } from "@/lib/ai-apps/apps";

type Guide = {
  label: string;
  steps: string;
  /** What to copy, if not the address. */
  command?: (address: string) => string;
};
/** As each app's own help described it on 1 January 2027. */
const guides: Record<string, Guide> = {
  claude: {
    label: "Claude",
    steps:
      "In Claude, open Settings, then Connectors. Add a custom connector with this address.",
  },
  chatgpt: {
    label: "ChatGPT",
    steps:
      "On chatgpt.com/plugins, choose the plus button, then Add custom MCP server. Use this address. Your plan or workspace may not offer it.",
  },
  grok: {
    label: "Grok",
    steps:
      "On grok.com/connectors, choose New Connector, then Custom. Use this address.",
  },
  "claude-code": {
    label: "Claude Code",
    steps: "Run this in a terminal. Then type /mcp in Claude Code to sign in.",
    command: (address) => `claude mcp add --transport http funkwiz ${address}`,
  },
  codex: {
    label: "Codex",
    steps: "Run this in a terminal. Your browser then opens this site.",
    command: (address) => `codex mcp add funkwiz --url ${address}`,
  },
  gemini: {
    label: "Gemini CLI",
    steps:
      "Run this in a terminal. Then type /mcp auth funkwiz in Gemini to sign in.",
    command: (address) =>
      `gemini mcp add --scope user --transport http funkwiz ${address}`,
  },
  vscode: {
    label: "Visual Studio Code",
    steps:
      "Open the Command Palette and run MCP: Add Server. Choose HTTP and use this address.",
  },
  cursor: {
    label: "Cursor",
    steps: "Add this to the file .cursor/mcp.json in your home folder.",
    command: (address) =>
      JSON.stringify({ mcpServers: { funkwiz: { url: address } } }, null, 2),
  },
  other: {
    label: "Another app",
    steps:
      "Apps and agents on your computer that support remote MCP servers can use this address. Other websites can’t connect yet.",
  },
};

export function AiAppsSection() {
  return (
    <section className="space-y-4" aria-label="AI apps">
      <div className="space-y-1">
        <h3 className="text-sm font-bold">Use Funkwiz in your AI app</h3>
        <p className="text-sm text-muted-foreground">
          Claude, ChatGPT and others can read the quizzes you wrote and, if you
          let them, create and edit them. They use your own plan there.
        </p>
      </div>
      <ConnectGuide />
      <ConnectedApps />
    </section>
  );
}

function ConnectGuide() {
  const [chosen, setChosen] = useState("claude");
  const [message, setMessage] = useState("");
  const { steps, command } = guides[chosen]!;
  const address = `${window.location.origin}${CONNECTOR_PATH}`;
  const text = command?.(address) ?? address;
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied.");
    } catch {
      setMessage("It couldn’t be copied. Select it instead.");
    }
  }
  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="ai-app">App to connect</Label>
        <Select
          value={chosen}
          onValueChange={(value) => {
            setChosen(value);
            setMessage("");
          }}
        >
          <SelectTrigger id="ai-app">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(guides).map(([value, { label }]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="text-sm text-muted-foreground">
        {steps} You then choose here what it can do.
      </p>
      <code className="block rounded-md bg-muted px-3 py-2 text-xs break-all whitespace-pre-wrap">
        {text}
      </code>
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void copy()}
        >
          {message === "Copied." ? <Check size={15} /> : <Copy size={15} />}
          {command ? "Copy" : "Copy address"}
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {message}
        </span>
      </div>
    </div>
  );
}

function ConnectedApps() {
  const [found, setFound] = useState<Awaited<
    ReturnType<typeof listAiApps>
  > | null>(null);
  const apps = found?.apps;
  const spaces = found?.spaces ?? [];
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let active = true;
    listAiApps()
      .then((result) => {
        if (active) setFound(result);
      })
      .catch(() => {
        if (active) setProblem("We couldn’t check which apps are connected.");
      });
    return () => {
      active = false;
    };
  }, []);
  async function remove(app: string) {
    setBusy(true);
    setProblem("");
    try {
      await disconnectAiApp({ data: app });
      setFound(
        (now) =>
          now && { ...now, apps: now.apps.filter((item) => item.app !== app) },
      );
    } catch {
      setProblem("That app is still connected. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function move(app: string, space: string) {
    setBusy(true);
    setProblem("");
    try {
      await chooseAiAppSpace({ data: { app, space } });
      setFound(
        (now) =>
          now && {
            ...now,
            apps: now.apps.map((item) =>
              item.app === app ? { ...item, space } : item,
            ),
          },
      );
    } catch {
      setProblem("That wasn’t saved. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-bold">Connected apps</h4>
      {apps?.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing yet.</p>
      ) : null}
      {apps?.length ? (
        <ul className="space-y-3">
          {apps.map(({ app, name, access, since, space }) => (
            <li
              key={app}
              className="flex flex-wrap items-center justify-between gap-3 text-sm"
            >
              <span>
                <strong className="block">{name}</strong>
                <span className="text-muted-foreground">
                  {access === "change"
                    ? "Can read and change"
                    : "Can only read"}{" "}
                  · since{" "}
                  {new Date(since).toLocaleDateString(undefined, {
                    dateStyle: "medium",
                  })}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                aria-label={`Disconnect ${name}`}
                onClick={() => void remove(app)}
              >
                Disconnect
              </Button>
              {access === "change" && spaces.length > 1 && (
                <div className="w-full space-y-1">
                  <span className="text-muted-foreground">
                    Saves new quizzes in
                  </span>
                  <SpaceSelect
                    label={`Where ${name} saves new quizzes`}
                    spaces={spaces}
                    // The first is where they go when nothing was chosen.
                    value={
                      (spaces.find(({ id }) => id === space) ?? spaces[0]!).id
                    }
                    disabled={busy}
                    onChange={(next) => void move(app, next)}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="form-error" role="alert">
        {problem}
      </p>
    </div>
  );
}
