import { Button, Section, Text } from "react-email";
import { EmailLayout } from "../components/email-layout";
import { emailButtonStyle } from "../components/email-styles";
export default function AccountExistsEmail({
  resetUrl = "https://quiz.example.com/reset-password?token=preview-only",
}: { resetUrl?: string } = {}) {
  return (
    <EmailLayout
      preview="This address already has a Funkwiz account."
      eyebrow="WE’VE MET BEFORE"
      title="You already have an account."
    >
      <Text>
        Someone just tried to create a Funkwiz account with this address, but
        one already exists. If that was you, sign in the way you usually do.
      </Text>
      <Text>
        Not sure how you signed up, or never confirmed your email? Choose a new
        password. That also confirms this address is yours.
      </Text>
      <Section style={{ margin: "28px 0" }}>
        <Button href={resetUrl} style={emailButtonStyle}>
          Choose a new password
        </Button>
      </Section>
      <Text>
        This link expires in 30 minutes and works once. If this wasn’t you, you
        can ignore this email. Nothing has changed.
      </Text>
    </EmailLayout>
  );
}
AccountExistsEmail.PreviewProps = {
  resetUrl: "https://quiz.example.com/reset-password?token=preview-only",
};
