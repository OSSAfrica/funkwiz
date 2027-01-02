import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { LoaderCircle, Plug } from "lucide-react";
import { AuthLayout } from "@/components/auth/auth-layout";
import { Button } from "@/components/ui/button";
import {
  appOf,
  CHANGE,
  scopesFor,
  STAY,
  type Access,
  type App,
} from "@/lib/ai-apps/apps";
import { Label } from "@/components/ui/label";
import { chooseAiAppSpace } from "@/lib/ai-apps/ai-apps.functions";
import { SpaceSelect, type Space } from "./space-select";
import { endSession } from "@/lib/sign-out";
import { useHydrated } from "@/lib/use-hydrated";

const choices: { access: Access; title: string; about: string }[] = [
  {
    access: "change",
    title: "Read and change",
    about: "See the quizzes you wrote, create new ones and edit them.",
  },
  {
    access: "read",
    title: "Read only",
    about: "See the quizzes you wrote. It can’t change anything.",
  },
];

/** Gives Better Auth the answer, and gets the address that leads to the app. */
async function decide(asked: string, scopes: string[] | null) {
  const response = await fetch("/api/auth/oauth2/consent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      accept: Boolean(scopes),
      ...(scopes ? { scope: scopes.join(" ") } : {}),
      // Exactly as it came: it is signed.
      oauth_query: asked,
    }),
  });
  const { url } = (await response.json()) as { url?: string };
  if (!response.ok || !url) throw new Error("The answer was not accepted.");
  return url;
}

export function AllowScreen({
  asked,
  teacher,
  spaces,
  active,
}: {
  asked: string;
  teacher: { email: string } | null;
  spaces: Space[];
  active: string | null;
}) {
  const request = new URLSearchParams(asked);
  const app = appOf(request.get("client_id"), request.get("redirect_uri"));
  const next = `/connect?${new URLSearchParams({ request: asked })}`;
  return (
    <AuthLayout>
      <div className="auth-form-card reveal-in">
        <span className="auth-welcome-icon">
          <Plug size={27} />
        </span>
        <div className="eyebrow">USE FUNKWIZ IN YOUR AI APP</div>
        {!app ? (
          <>
            <h2>This link doesn’t work.</h2>
            <p>
              To connect Funkwiz, start again from the app you want to use it
              in.
            </p>
            <Button asChild className="mt-4">
              <Link to="/">Go to your quizzes</Link>
            </Button>
          </>
        ) : !teacher ? (
          <>
            <h2>Connect {app.name} to Funkwiz</h2>
            <p>
              Sign in to your Funkwiz account. Then you choose what {app.name}{" "}
              can do, and nothing is connected until you do. If you don’t have
              an account yet, create one first and start again from the app.
            </p>
            <Button asChild className="mt-4">
              <Link to="/login" search={{ next }}>
                Sign in to continue
              </Link>
            </Button>
          </>
        ) : (
          <Permission
            app={app}
            asked={asked}
            scopes={request.get("scope")?.split(" ") ?? []}
            email={teacher.email}
            next={next}
            clientId={request.get("client_id") ?? ""}
            spaces={spaces}
            active={active}
          />
        )}
      </div>
    </AuthLayout>
  );
}

function Permission({
  app,
  asked,
  scopes,
  email,
  next,
  clientId,
  spaces,
  active,
}: {
  app: App;
  asked: string;
  scopes: string[];
  email: string;
  next: string;
  clientId: string;
  spaces: Space[];
  active: string | null;
}) {
  const mayChange = scopes.includes(CHANGE);
  const [access, setAccess] = useState<Access>(mayChange ? "change" : "read");
  const [space, setSpace] = useState(
    (spaces.find(({ id }) => id === active) ?? spaces[0])?.id ?? "",
  );
  const choosesSpace = spaces.length > 1 && access === "change";
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const hydrated = useHydrated();

  async function answer(allow: boolean) {
    setBusy(true);
    setProblem("");
    try {
      const wanted = [...scopesFor(access), STAY].filter((name) =>
        scopes.includes(name),
      );
      if (allow && choosesSpace)
        await chooseAiAppSpace({ data: { app: clientId, space } });
      window.location.assign(await decide(asked, allow ? wanted : null));
    } catch {
      setProblem(
        "That didn’t work. Start again from the app: this page stops working after half an hour.",
      );
      setBusy(false);
    }
  }
  async function useAnother() {
    setBusy(true);
    setProblem("");
    try {
      await endSession();
      window.location.assign(`/login?${new URLSearchParams({ next })}`);
    } catch {
      setProblem("We couldn’t sign you out. Try again.");
      setBusy(false);
    }
  }

  return (
    <fieldset
      disabled={busy || !hydrated}
      className="min-w-0 space-y-4 text-sm"
    >
      <h2>Let {app.name} into your Funkwiz account?</h2>
      <p className="break-words">
        You’re signed in as {email}.{" "}
        <button
          type="button"
          className="underline underline-offset-2"
          onClick={() => void useAnother()}
        >
          Use another account
        </button>
      </p>
      <div
        role="radiogroup"
        aria-labelledby="ai-app-access"
        className="space-y-2"
      >
        <p id="ai-app-access" className="font-bold">
          What can it do?
        </p>
        {choices
          .filter((choice) => mayChange || choice.access === "read")
          .map(({ access: value, title, about }) => (
            <label
              key={value}
              className="flex cursor-pointer gap-3 rounded-xl border p-3 has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
            >
              <input
                type="radio"
                name="access"
                value={value}
                checked={access === value}
                onChange={() => setAccess(value)}
                className="mt-1 size-4 shrink-0 accent-current"
              />
              <span>
                <strong className="block">{title}</strong>
                <span className="text-muted-foreground">{about}</span>
              </span>
            </label>
          ))}
      </div>
      {choosesSpace && (
        <div className="space-y-2">
          <Label htmlFor="ai-app-space">Save its new quizzes in</Label>
          <SpaceSelect
            id="ai-app-space"
            spaces={spaces}
            value={space}
            onChange={setSpace}
          />
          <p className="text-muted-foreground">
            They start as private drafts. You can change this later in Account
            settings.
          </p>
        </div>
      )}
      <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
        <li>It can’t see students, results or other teachers’ quizzes.</li>
        <li>It can’t host a game, share a quiz or delete anything.</li>
        <li>
          What it reads goes to{" "}
          {app.company ?? "whoever makes the app or the AI it uses"}.
        </li>
        <li>You can disconnect it at any time in Account settings.</li>
      </ul>
      <p>
        Your answer goes to {app.sendsTo}. Only allow this if you just asked{" "}
        {app.name} to connect.
      </p>
      {problem ? (
        <p role="alert" className="form-error">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void answer(true)}>
          {busy ? <LoaderCircle size={16} className="animate-spin" /> : null}
          Allow
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void answer(false)}
        >
          Don’t allow
        </Button>
      </div>
    </fieldset>
  );
}
