import { AccountView } from './AccountView';

export const metadata = { title: 'Account · Netra', description: 'Sign in with your email, connect Netra to your AI assistant over MCP, and see your usage.', robots: { index: false } };

export default function AccountPage() {
  return <AccountView />;
}
