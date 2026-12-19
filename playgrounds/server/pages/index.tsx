import { defineStaticProps, type InferStaticProps } from 'sendary';

export const getStaticProps = defineStaticProps(() => ({
  builtAt: new Date().toISOString(),
}));

export default function HomePage({
  props,
}: {
  props: InferStaticProps<typeof getStaticProps>;
}) {
  return (
    <main>
      <h1>Sendary 2.0 Hybrid SSG + SSR</h1>
      <p>
        This page was statically generated at build time (<code>getStaticProps</code>):{' '}
        <strong>{props.builtAt}</strong>
      </p>
      <p>
        Use the navigation links above to test SPA transitions between SSG and SSR routes.
      </p>
    </main>
  );
}
