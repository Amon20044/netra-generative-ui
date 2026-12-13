import { redirect } from "next/navigation";

// The public demo has no landing page. The root opens the chat.
export default function Home() {
  redirect("/demo");
}
