export const dynamic = true;

export default function LivePage() {
  return (
    <>
      <title>Live - Sendary SSR App</title>
      <h1>Live (SSR)</h1>
      <p>
        This route opts into on-demand SSR with <code>export const dynamic = true</code>.
      </p>
      <p>
        Server timestamp: <code>{new Date().toISOString()}</code>
      </p>
    </>
  );
}
