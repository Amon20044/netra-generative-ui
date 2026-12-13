import { ChatGate } from "../components/account/ChatGate";
import { codexEnabled } from "../lib/local-codex";
export const dynamic = "force-dynamic";

export default function DemoPage() {
  return <ChatGate local={codexEnabled()} />;
}
