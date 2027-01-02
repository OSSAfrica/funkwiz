import { useState, type FormEvent } from "react";
import {
  createFileRoute,
  Link,
  redirect,
  useRouter,
} from "@tanstack/react-router";
import { ArrowRight, Building2, GraduationCap, Users } from "lucide-react";
import { AuthLayout } from "@/components/auth/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getTeacher } from "@/lib/auth.functions";
import {
  organizationNameProblem,
  type OrganizationKind,
} from "@/lib/organization-policy";
import { registerOrganization } from "@/lib/organizations.functions";
import { socialHead } from "@/lib/social";
import { useHydrated } from "@/lib/use-hydrated";
import { getWorkspaceState } from "@/lib/workspaces.functions";

export const Route = createFileRoute("/new-organization")({
  beforeLoad: async () => {
    if (!(await getTeacher()))
      throw redirect({ to: "/login", search: { next: "/new-organization" } });
  },
  loader: async () => {
    const { hosted, canCreate } = await getWorkspaceState();
    if (!hosted) throw redirect({ to: "/" });
    return { canCreate };
  },
  head: ({ match }) => socialHead("organization", match.context.siteOrigin),
  component: NewOrganization,
});

function NewOrganization() {
  const { canCreate } = Route.useLoaderData();
  const router = useRouter();
  const hydrated = useHydrated();
  const [kind, setKind] = useState<OrganizationKind>("school");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "");
    const problem = organizationNameProblem(name);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await registerOrganization({ data: { name, kind } });
      // Kept pages still show the previous workspace.
      router.clearCache();
      await router.navigate({ to: "/" });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "That didn’t work yet. Please try again.",
      );
      setBusy(false);
    }
  }
  return (
    <AuthLayout>
      <div className="auth-form-card reveal-in">
        <span className="auth-welcome-icon">
          <Users size={27} />
        </span>
        <div className="eyebrow">BETTER TOGETHER</div>
        <h2>Bring your team along.</h2>
        {canCreate ? (
          <>
            <p>
              Share quizzes with colleagues and see how games are going. Your
              own classroom stays separate, and students still join without
              accounts.
            </p>
            <form onSubmit={submit} className="auth-form">
              <fieldset
                disabled={busy || !hydrated}
                className="min-w-0 space-y-4"
              >
                <div
                  role="radiogroup"
                  aria-label="What are you setting up?"
                  className="grid grid-cols-2 gap-3"
                >
                  {(
                    [
                      ["school", "School", GraduationCap],
                      ["organization", "Organization", Building2],
                    ] as const
                  ).map(([value, label, Icon]) => (
                    <label
                      key={value}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border p-3 font-semibold has-checked:border-primary has-checked:bg-secondary has-focus-visible:ring-2 has-focus-visible:ring-ring"
                    >
                      <input
                        type="radio"
                        name="kind"
                        value={value}
                        className="sr-only"
                        checked={kind === value}
                        onChange={() => setKind(value)}
                      />
                      <Icon size={18} aria-hidden="true" /> {label}
                    </label>
                  ))}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="organization-name">
                    {kind === "school" ? "School name" : "Organization name"}
                  </Label>
                  <Input
                    id="organization-name"
                    name="name"
                    required
                    maxLength={100}
                    onInput={() => setError("")}
                    aria-invalid={Boolean(error)}
                    autoComplete="organization"
                    placeholder={
                      kind === "school"
                        ? "Hillside Primary School"
                        : "Bright Minds Club"
                    }
                  />
                </div>
                <p role="alert" className="form-error">
                  {error}
                </p>
                <Button className="auth-submit" type="submit">
                  {busy ? "Setting up…" : `Create ${kind}`}
                  {!busy && <ArrowRight size={17} />}
                </Button>
              </fieldset>
            </form>
          </>
        ) : (
          <p>
            You’ve already created as many schools or organizations as one
            account can. A colleague can create another and invite you.
          </p>
        )}
        <p className="auth-mode-switch">
          <Link to="/">Back to my library</Link>
        </p>
      </div>
    </AuthLayout>
  );
}
