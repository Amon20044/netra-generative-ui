import type { Metadata } from "next";
import { ChatGate } from "../../components/account/ChatGate";
import { codexEnabled } from "../../lib/local-codex";
export const dynamic = "force-dynamic";

// Shared URLs resolve only within the signed-in owner’s workspace.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function ChatPage({ params }: { params: Promise<{ chatId: string }> }) {
  const { chatId } = await params;
  return <ChatGate local={codexEnabled()} initialId={decodeURIComponent(chatId).slice(0, 80)} />;
}
