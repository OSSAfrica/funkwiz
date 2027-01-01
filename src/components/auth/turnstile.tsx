import { useEffect, useRef, useState } from "react";

type TurnstileApi = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      size: "flexible";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  remove: (id: string) => void;
};
const source =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<TurnstileApi> | undefined;
function loadTurnstile() {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      script.remove();
      loading = undefined;
      reject(new Error("The security check could not load."));
    };
    script.src = source;
    script.async = true;
    script.onload = () => {
      const api = (window as { turnstile?: TurnstileApi }).turnstile;
      if (api) resolve(api);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}
export const waitForCheck =
  "Wait for the security check to finish, then try again.";

/** Tokens work once: change this component's key after each attempt. */
export function Turnstile({
  siteKey,
  onToken,
}: {
  siteKey: string;
  onToken: (token: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const report = useRef(onToken);
  report.current = onToken;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let widget: { api: TurnstileApi; id: string } | undefined;
    let removed = false;
    report.current("");
    loadTurnstile().then(
      (api) => {
        if (removed || !container.current) return;
        const id = api.render(container.current, {
          sitekey: siteKey,
          size: "flexible",
          callback: (token) => {
            setFailed(false);
            report.current(token);
          },
          "expired-callback": () => report.current(""),
          "error-callback": () => {
            report.current("");
            setFailed(true);
          },
        });
        widget = { api, id };
      },
      () => {
        if (!removed) setFailed(true);
      },
    );
    return () => {
      removed = true;
      widget?.api.remove(widget.id);
    };
  }, [siteKey]);
  return (
    <div>
      <div ref={container} />
      {failed && (
        <p role="alert" className="form-error">
          The security check could not finish. Check your connection or content
          blocker, then reload this page.
        </p>
      )}
    </div>
  );
}
