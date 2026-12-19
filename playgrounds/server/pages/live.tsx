export const dynamic = true;

export default function LivePage() {
  return (
    <main>
      <h1>Live (SSR via dynamic = true)</h1>
      <p>
        This page opts into on-demand SSR using <code>export const dynamic = true</code>{' '}
        without needing <code>getServerSideProps</code>.
      </p>
      <p>Server timestamp: {new Date().toISOString()}</p>
    </main>
  );
}
