import {
  defineServerSideProps,
  notFound,
  redirect,
  type InferServerSideProps,
} from 'sendary';

export const getServerSideProps = defineServerSideProps<
  { id: string; tab: string; renderedAt: string },
  { id: string }
>(async ({ params, query }) => {
  if (params.id === 'missing') return notFound();
  if (params.id === 'legacy') return redirect('/users/alice', 302);

  return {
    id: params.id,
    tab: query.get('tab') ?? 'overview',
    renderedAt: new Date().toISOString(),
  };
});

export default function UserPage({
  props,
}: {
  props: InferServerSideProps<typeof getServerSideProps>;
}) {
  return (
    <>
      <title>User {props.id} - Sendary SSR App</title>
      <h1>User: {props.id}</h1>
      <p>Active tab: {props.tab}</p>
      <p>
        Rendered on demand at: <code>{props.renderedAt}</code>
      </p>
    </>
  );
}
