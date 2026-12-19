import { defineStaticProps, type InferStaticProps } from 'sendary';
import { Link } from 'sendary/components';

export const getStaticProps = defineStaticProps(() => ({
  builtAt: new Date().toISOString(),
}));

export default function IndexPage({
  props,
}: {
  props: InferStaticProps<typeof getStaticProps>;
}) {
  return (
    <>
      <title>Sendary SSR App</title>
      <h1>Sendary Hybrid SSG + SSR</h1>
      <p>
        This page was statically generated at build time: <code>{props.builtAt}</code>
      </p>
      <p>
        Explore on-demand SSR routes: <Link href="/live">Live timestamp</Link> or{' '}
        <Link href="/users/alice?tab=posts">User profile</Link>.
      </p>
    </>
  );
}
