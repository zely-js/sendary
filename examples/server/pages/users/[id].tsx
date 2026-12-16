import { notFound, redirect, type ServerSidePropsContext } from 'sendary';

export async function getServerSideProps({
  params,
  query,
}: ServerSidePropsContext<{ id: string }>) {
  if (params.id === 'missing') return notFound();
  if (params.id === 'legacy') return redirect('/users/alice', 302);

  return {
    id: params.id,
    tab: query.get('tab') ?? 'overview',
    renderedAt: new Date().toISOString(),
  };
}

export default function UserPage({
  props,
}: {
  props: { id: string; tab: string; renderedAt: string };
}) {
  return (
    <main>
      <h1>User: {props.id}</h1>
      <p>Active tab: {props.tab}</p>
      <p>Rendered on demand at: {props.renderedAt}</p>
    </main>
  );
}
