import { Button, Link, Section, Text } from "react-email";
import { EmailLayout } from "../components/email-layout";
import { emailButtonStyle } from "../components/email-styles";
export default function VerifyEmail({
  verifyUrl = "https://quiz.example.com/verify-email?token=preview-only",
}: { verifyUrl?: string } = {}) {
  return (
    <EmailLayout
      preview="One quick step before your first quiz. Expires in 1 hour."
      eyebrow="ALMOST THERE"
      title="Is this your email?"
    >
      <Text>
        Someone used this address to create a Funkwiz teacher account. If that
        was you, confirm it and then sign in with the password you chose.
      </Text>
      <Section style={{ margin: "28px 0" }}>
        <Button href={verifyUrl} style={emailButtonStyle}>
          Confirm my email
        </Button>
      </Section>
      <Text>
        This link expires in 1 hour. If the button doesn’t work, open it here:
      </Text>
      <Link
        href={verifyUrl}
        style={{ color: "#376a51", fontSize: "12px", wordBreak: "break-all" }}
      >
        {verifyUrl}
      </Link>
      <Text>
        If you didn’t create this account, do not confirm it. You can ignore
        this email.
      </Text>
    </EmailLayout>
  );
}
VerifyEmail.PreviewProps = {
  verifyUrl: "https://quiz.example.com/verify-email?token=preview-only",
};
