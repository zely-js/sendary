export default function AboutPage() {
  return (
    <main>
      <h1>About (Static)</h1>
      <p>
        This page exports neither <code>getStaticProps</code> nor{' '}
        <code>getServerSideProps</code>, so Sendary automatically pre-renders it as static
        HTML at build time.
      </p>
    </main>
  );
}
