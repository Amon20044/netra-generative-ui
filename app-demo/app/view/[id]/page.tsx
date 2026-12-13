import { ChatViewer } from './ChatViewer';

export const metadata = { title: 'Saved chat · Netra', robots: { index: false } };

export default async function ViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ChatViewer id={id} />;
}
