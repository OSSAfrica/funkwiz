import { Button, Section, Text } from "react-email";
import { EmailLayout } from "../components/email-layout";
import { emailButtonStyle } from "../components/email-styles";
export default function PasswordChangedEmail({
  recoveryUrl = "https://quiz.example.com/forgot-password",
  hosted = false,
}: {
  recoveryUrl?: string;
  hosted?: boolean;
} = {}) {
  return (
    <EmailLayout
      preview="Your Funkwiz password was updated."
      eyebrow="A QUICK ACCOUNT CHECK-IN"
      title="Fresh password. Same curious you."
    >
      <Text>Your Funkwiz teacher password was just updated.</Text>
      <Text>
        If this was you, you’re all set. Your quizzes and classroom reports are
        still waiting for you.
      </Text>
      <Text>
        {hosted
          ? "If you didn’t make this change, recover your account now using a new email recovery link."
          : "If you didn’t make this change, recover your account now using your private setup code or a new email recovery link."}
      </Text>
      <Section style={{ margin: "28px 0" }}>
        <Button href={recoveryUrl} style={emailButtonStyle}>
          Recover my account
        </Button>
      </Section>
      <Text>
        {hosted
          ? "We’ll never ask you to reply with your password."
          : "We’ll never ask you to reply with your password or private setup code."}
      </Text>
    </EmailLayout>
  );
}
PasswordChangedEmail.PreviewProps = {
  recoveryUrl: "https://quiz.example.com/forgot-password",
};
