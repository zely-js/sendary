import { ErrorProps } from '~/client/components/_error';
import {
  PAGE_STATIC_DATA_FUNCTION,
  PAGE_STATIC_PARAMS_FUNCTION,
} from '~/compiler/constants';

/**
 * Passed to `getStaticProps` while a page is generated.
 * https://sendary.vercel.app/docs/static-props
 */
export interface StaticPropsContext<ParamsType = Record<string, any>> {
  params: ParamsType;
  pathname: string;
  mode: 'development' | 'production';
  locale?: string;
  defaultLocale?: string;
  locales?: string[];
}

export interface StaticParamsContext {
  locale?: string;
  defaultLocale?: string;
  locales?: string[];
}

export interface NotFoundResult {
  __sendary_result?: 'notFound';
  notFound: true;
}

export interface RedirectResult {
  __sendary_result?: 'redirect';
  redirect: {
    destination: string;
    status?: 301 | 302 | 307 | 308;
  };
}

export function notFound(): NotFoundResult {
  return { __sendary_result: 'notFound', notFound: true };
}

export function redirect(
  destination: string,
  status: 301 | 302 | 307 | 308 = 307,
): RedirectResult {
  return { __sendary_result: 'redirect', redirect: { destination, status } };
}

export function isNotFoundResult(value: unknown): value is NotFoundResult {
  return Boolean(value && typeof value === 'object' && (value as any).notFound === true);
}

export function isRedirectResult(value: unknown): value is RedirectResult {
  return Boolean(
    value &&
      typeof value === 'object' &&
      (value as any).redirect &&
      typeof (value as any).redirect.destination === 'string',
  );
}

export type StaticParamsOutput<T> = Array<T>;

export type StaticPropsFC<T = any, ParamsType = Record<string, any>> = (
  ctx: StaticPropsContext<ParamsType>,
) => Promise<T | NotFoundResult | RedirectResult> | T | NotFoundResult | RedirectResult;

export type StaticParamsFC<T = Record<string, any>> = (
  ctx?: StaticParamsContext,
) => Promise<StaticParamsOutput<T>> | StaticParamsOutput<T>;

export function defineStaticProps<T, ParamsType = Record<string, any>>(
  fn: StaticPropsFC<T, ParamsType>,
): StaticPropsFC<T, ParamsType> {
  return fn;
}

export type InferStaticProps<T extends (...args: any[]) => any> = Exclude<
  Awaited<ReturnType<T>>,
  NotFoundResult | RedirectResult
>;

export interface ServerSidePropsContext<ParamsType = Record<string, any>> {
  request: Request;
  params: ParamsType;
  pathname: string;
  query: URLSearchParams;
  headers: Headers;
  /**
   * `true` when invoked for a client-side SPA data request (`/_sendary/data` in prod, `/.sendary/__page_data` in dev),
   * `false` for initial HTML document rendering.
   */
  isDataRequest: boolean;
  /**
   * Mutable response headers merged into the SSR HTTP response.
   */
  responseHeaders: Headers;
  locale?: string;
  defaultLocale?: string;
  locales?: string[];
}

export type ServerSidePropsFC<T = any, ParamsType = Record<string, any>> = (
  ctx: ServerSidePropsContext<ParamsType>,
) => Promise<T | NotFoundResult | RedirectResult> | T | NotFoundResult | RedirectResult;

export function defineServerSideProps<T, ParamsType = Record<string, any>>(
  fn: ServerSidePropsFC<T, ParamsType>,
): ServerSidePropsFC<T, ParamsType> {
  return fn;
}

export type InferServerSideProps<T extends (...args: any[]) => any> = Exclude<
  Awaited<ReturnType<T>>,
  NotFoundResult | RedirectResult
>;

export const API_HTTP_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
] as const;

export type ApiHttpMethod = (typeof API_HTTP_METHODS)[number];

export interface ApiRouteContext<ParamsType = Record<string, any>> {
  request: Request;
  params: ParamsType;
  pathname: string;
  query: URLSearchParams;
  headers: Headers;
}

export type ApiRouteHandler<ParamsType = Record<string, any>> = (
  ctx: ApiRouteContext<ParamsType>,
) => Response | Promise<Response>;

export type ApiRouteHandlers<ParamsType = Record<string, any>> = Partial<
  Record<ApiHttpMethod, ApiRouteHandler<ParamsType>>
>;

export function defineApiHandler<ParamsType = Record<string, any>>(
  fn: ApiRouteHandler<ParamsType>,
): ApiRouteHandler<ParamsType> {
  return fn;
}

export type ServerModule = {
  [PAGE_STATIC_DATA_FUNCTION]: StaticPropsFC;
  [PAGE_STATIC_PARAMS_FUNCTION]: StaticParamsFC;
  getServerSideProps?: ServerSidePropsFC;
  dynamic?: boolean;
};

/**
 * Props received by a page component.
 */
export interface PageProps<PropsType = any, ParamsType = Record<string, string>> {
  params: ParamsType;
  props: PropsType;
}

/**
 * A page's default export.
 * https://sendary.vercel.app/docs/routing
 */
export type SendaryPage<PropsType = any, ParamsType = Record<string, string>> = (
  props: PageProps<PropsType, ParamsType>,
) => React.ReactNode;

/**
 * A layout component from `_layout.tsx`.
 * https://sendary.vercel.app/docs/layout-404
 */
export type SendaryLayout = (props: { children: React.ReactNode }) => React.ReactNode;

/**
 * An error component from `_error.tsx`.
 * https://sendary.vercel.app/docs/layout-404
 */
export type SendaryErrorComponent = (props: ErrorProps) => React.ReactNode;
