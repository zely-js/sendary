export function getStaticProps() {
  return {
    builtAt: new Date().toISOString(),
  };
}

export default function HomePage({ props }: { props: { builtAt: string } }) {
  return (
    <main>
      <h1>Sendary Hybrid SSG + SSR</h1>
      <p>This home page was statically generated at: {props.builtAt}</p>
      <p>Try visiting a dynamic SSR route like /users/alice?tab=posts.</p>
    </main>
  );
}
