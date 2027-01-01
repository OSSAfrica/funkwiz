import { render, toPlainText } from "react-email";
import AccountExistsEmail from "./templates/account-exists";
import VerifyEmail from "./templates/verify-email";
import PasswordResetEmail from "./templates/password-reset";
import PasswordChangedEmail from "./templates/password-changed";
import WelcomeEmail from "./templates/welcome";
import WorkspaceInvitationEmail from "./templates/workspace-invitation";

export type AccountEmail =
  | { kind: "password-reset"; resetUrl: string }
  | { kind: "verify-email"; verifyUrl: string }
  | { kind: "account-exists"; resetUrl: string }
  | { kind: "password-changed"; recoveryUrl: string; hosted?: boolean }
  | {
      kind: "workspace-invitation";
      invitationUrl: string;
      workspace: string;
      inviter: string;
    }
  | {
      kind: "welcome";
      name: string;
      workspaceUrl: string;
      setupCodeRecovery?: boolean;
      hosted?: boolean;
    };
const subjects: Record<AccountEmail["kind"], string> = {
  "workspace-invitation": "You’re invited to a Funkwiz workspace",
  "verify-email": "Confirm your email for Funkwiz",
  "account-exists": "You already have a Funkwiz account",
  "password-reset": "Reset your Funkwiz password",
  "password-changed": "Your Funkwiz password was updated",
  welcome: "Welcome to your Funkwiz classroom",
};
export async function renderAccountEmail(email: AccountEmail) {
  const element =
    email.kind === "workspace-invitation" ? (
      <WorkspaceInvitationEmail
        invitationUrl={email.invitationUrl}
        workspace={email.workspace}
        inviter={email.inviter}
      />
    ) : email.kind === "verify-email" ? (
      <VerifyEmail verifyUrl={email.verifyUrl} />
    ) : email.kind === "account-exists" ? (
      <AccountExistsEmail resetUrl={email.resetUrl} />
    ) : email.kind === "password-reset" ? (
      <PasswordResetEmail resetUrl={email.resetUrl} />
    ) : email.kind === "password-changed" ? (
      <PasswordChangedEmail
        recoveryUrl={email.recoveryUrl}
        hosted={email.hosted}
      />
    ) : (
      <WelcomeEmail
        name={email.name}
        workspaceUrl={email.workspaceUrl}
        setupCodeRecovery={email.setupCodeRecovery}
        hosted={email.hosted}
      />
    );
  const html = await render(element);
  return {
    subject: subjects[email.kind],
    html,
    text: toPlainText(html),
  };
}
