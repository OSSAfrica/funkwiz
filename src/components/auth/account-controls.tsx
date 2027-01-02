import { useState } from "react";
import { getPasswordStatus } from "@/lib/auth.functions";
import { getEmailDeliverySettings } from "@/lib/email.functions";
import { AccountDialog } from "./account-dialog";
import { AccountMenu, type AccountSection } from "./account-menu";

export async function loadAccount() {
  const [password, emailSettings] = await Promise.all([
    getPasswordStatus(),
    getEmailDeliverySettings(),
  ]);
  return { ...password, emailSettings };
}

/** The account menu and its dialog, shared by every page with the sidebar. */
export function useAccountControls(
  teacher: { id: string; name: string; email: string; photo: string | null },
  account: Awaited<ReturnType<typeof loadAccount>>,
) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<AccountSection>("account");
  function openAccount(next: AccountSection = "account") {
    setSection(next);
    setOpen(true);
  }
  return {
    openAccount,
    menu: (
      <AccountMenu
        teacher={teacher}
        hasPassword={account.hasPassword}
        canManageEmail={account.emailSettings.canManage}
        onSettings={openAccount}
      />
    ),
    dialog: (
      <AccountDialog
        open={open}
        onOpenChange={setOpen}
        section={section}
        teacher={teacher}
        hasPassword={account.hasPassword}
        passwordAuthEnabled={account.passwordAuthEnabled}
        emailSettings={account.emailSettings}
        canDelete={account.canDelete}
        aiAppsEnabled={account.aiAppsEnabled}
        aiEnabled={account.aiEnabled}
      />
    ),
  };
}
