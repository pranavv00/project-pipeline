"use client";
import { Check, Copy, Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { MissingTool, Setup } from "../../speech";
import { Button, Status } from "../../ui/parts";
import { Bar, call } from "../podcast/edit-desk";

const API = "/api/clip/setup";
const gb = (bytes: number) => (bytes / 1e9).toFixed(1) + " GB";

/** What the clip editor needs first. It asks again by itself, and gives way to the editor when all is here. */
export function ClipSetup({ first }: { first: Setup }) {
  const router = useRouter();
  const [now, setNow] = useState(first);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { model, tools, modelBytes } = now;
  const running = model.state === "downloading" || model.state === "checking";
  const ready = model.state === "ready" && !tools.length;

  useEffect(() => {
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      if (ready) return router.refresh();
      const answer = await fetch(API).catch(() => null);
      if (answer?.ok) setNow((await answer.json()) as Setup);
    };
    if (ready) router.refresh();
    const id = setInterval(() => void look(), running ? 1000 : 3000);
    return () => clearInterval(id);
  }, [ready, running, router]);

  async function act(method: "POST" | "DELETE") {
    setBusy(true);
    setProblem(null);
    try {
      setNow((await (await call(API, { method })).json()) as Setup);
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  }

  const said = problem ?? (model.state === "missing" ? model.problem : null);
  return (
    <div className="clip-setup">
      <section aria-labelledby="clip-setup-model">
        <h2 id="clip-setup-model">Speech model</h2>
        {model.state === "ready" ? (
          <Status tone="done">On this computer</Status>
        ) : (
          <>
            <p>
              Studio needs it to hear your words and write the captions. It is one file of{" "}
              {gb(modelBytes)}, downloaded once. It runs on this computer, and your recordings are
              never uploaded.
            </p>
            {running ? (
              <>
                <Bar
                  share={model.bytes / modelBytes}
                  label={model.state === "checking" ? "Downloaded" : "Downloaded so far"}
                />
                <div className="clip-setup-row">
                  <span role="status" className="sr-only">
                    {model.state === "checking"
                      ? "Checking the file"
                      : `${Math.floor((model.bytes / modelBytes) * 4) * 25}% downloaded`}
                  </span>
                  <span aria-hidden="true">
                    {model.state === "checking" ? (
                      "Checking the file"
                    ) : (
                      <>
                        <span className="figure">
                          {Math.floor((model.bytes / modelBytes) * 100)}%
                        </span>
                        , {gb(model.bytes)} of {gb(modelBytes)}. You can leave this page while
                        Studio stays open.
                      </>
                    )}
                  </span>
                  <Button disabled={busy} onClick={() => void act("DELETE")}>
                    Stop
                  </Button>
                </div>
              </>
            ) : (
              <div className="clip-setup-row">
                <Button
                  variant="primary"
                  icon={Download}
                  busy={busy}
                  disabled={busy}
                  onClick={() => void act("POST")}
                >
                  {model.bytes ? "Carry on" : `Download it, ${gb(modelBytes)}`}
                </Button>
                {model.bytes > 0 && (
                  <span>
                    <span className="figure">{Math.floor((model.bytes / modelBytes) * 100)}%</span>{" "}
                    is already here.
                  </span>
                )}
              </div>
            )}
          </>
        )}
        {said && (
          <p className="problem" role="alert">
            <Status tone="danger">{said}</Status>
          </p>
        )}
      </section>
      {tools.map((tool) => (
        <Tool key={tool.name} tool={tool} />
      ))}
    </div>
  );
}

function Tool({ tool: { name, why, command } }: { tool: MissingTool }) {
  const [copied, setCopied] = useState(false);
  return (
    <section aria-label={name}>
      <h2>{name}</h2>
      <Status tone="pending">Not found on this computer</Status>
      <p>
        This free program {why}. To install it, open Terminal, paste this line and press Return.
        {command.startsWith("brew") &&
          "If Terminal does not know brew, install that first from brew.sh. "}
        Studio notices when it is there. If it does not, close Studio and open it again.
      </p>
      <div className="clip-setup-row">
        <code>{command}</code>
        <Button
          size="sm"
          icon={copied ? Check : Copy}
          onClick={() =>
            void navigator.clipboard.writeText(command).then(
              () => setCopied(true),
              () => {},
            )
          }
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </section>
  );
}
