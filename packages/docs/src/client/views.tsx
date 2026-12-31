'use client';

import { Fragment } from 'react';
import { Link } from 'sendary/Link';

import {
  capitalizeFirstLetter,
  findSectionByPath,
  formatDate,
} from '../config/docs-helpers';
import type { BlogPost, NormalizedDocsPost } from '../config/types';
import { BlogList } from './components/blog-list';
import { TableOfContents } from './components/tableofcontents';
import { useDocsLocale } from './lib/i18n';
import ScrollTop from './lib/scrolltotop';
import { getPageTitle } from './lib/site';
import { Content } from './mdx/content';

export function SectionRedirectView() {
  return null;
}

export function HomePageView({ props }: { props: { compiled: string } }) {
  const { config: localizedConfig, localizePath } = useDocsLocale();
  const compiled = props?.compiled ?? '';
  const actions = localizedConfig.home.actions ?? [];

  return (
    <>
      <title>{getPageTitle(undefined, localizedConfig.title)}</title>

      <section className="home-intro">
        <div className="home-intro-inner">
          <h1>{localizedConfig.home.heading}</h1>
          {localizedConfig.home.description && (
            <p className="home-lead">{localizedConfig.home.description}</p>
          )}

          <div className="home-actions">
            {actions.map((action, index) => (
              <Link
                href={localizePath(action.href)}
                key={action.href}
                className={index === 0 ? 'home-btn home-btn-primary' : 'home-btn'}
              >
                {action.label}
              </Link>
            ))}

            {localizedConfig.home.command && (
              <code className="home-command">{localizedConfig.home.command}</code>
            )}
          </div>
        </div>
      </section>

      {compiled && (
        <section className="home-readme">
          <div className="home-readme-inner">
            <div className="content-container post">
              <Content content={compiled}></Content>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

interface AdjacentPage {
  url: string;
  title: string;
}

function DocBreadcrumbs({ path }: { path: string[] }) {
  return (
    <div className="directory">
      {path.map((segment, index) => (
        <Fragment key={`${segment}-${index}`}>
          {index > 0 && <i className="ri-arrow-right-s-line"></i>}
          <div className="directory-path">{capitalizeFirstLetter(segment)}</div>
        </Fragment>
      ))}
    </div>
  );
}

function AdjacentPageLink({
  page,
  href,
  direction,
  label,
}: {
  page: AdjacentPage;
  href: string;
  direction: 'previous' | 'next';
  label: string;
}) {
  const isPrevious = direction === 'previous';

  return (
    <Link
      className={`no-a prenext-card ${isPrevious ? 'prenext-prev' : 'prenext-next'}`}
      href={href}
    >
      <h4>
        {isPrevious ? (
          <>
            <i className="ri-arrow-left-line"></i> {label}
          </>
        ) : (
          <>
            {label} <i className="ri-arrow-right-line"></i>
          </>
        )}
      </h4>
      <p>{page.title}</p>
    </Link>
  );
}

function PostNavigation({
  previousPage,
  nextPage,
  directory,
}: {
  previousPage: AdjacentPage;
  nextPage: AdjacentPage;
  directory: string;
}) {
  const { ui, localizePath } = useDocsLocale();

  return (
    <div className="prenext">
      {previousPage.title ? (
        <AdjacentPageLink
          page={previousPage}
          href={localizePath(`/${directory}/${previousPage.url}`)}
          direction="previous"
          label={ui.previous}
        />
      ) : (
        <div></div>
      )}

      {nextPage.title ? (
        <AdjacentPageLink
          page={nextPage}
          href={localizePath(`/${directory}/${nextPage.url}`)}
          direction="next"
          label={ui.next}
        />
      ) : (
        <div></div>
      )}
    </div>
  );
}

export interface DocPageViewProps {
  params: { slug: string; category: string };
  props: {
    compiled: string;
    posts: NormalizedDocsPost[];
    target: NormalizedDocsPost;
    targetcategory: string | null;
    directory: string;
    isFallback?: boolean;
    locale?: string;
  };
}

export function DocPageView({
  params,
  props: { compiled, posts, target, targetcategory, directory },
}: DocPageViewProps) {
  const { config: localizedConfig } = useDocsLocale();
  const postIndex = posts.findIndex((post) => post.slug === params.slug);

  const prev = posts[postIndex - 1];
  const next = posts[postIndex + 1];

  const previousPage: AdjacentPage = {
    url: prev?.slug ?? '',
    title: prev?.title ?? '',
  };

  const nextPage: AdjacentPage = {
    url: next?.slug ?? '',
    title: next?.title ?? '',
  };

  const postName = target?.title ?? params.slug;
  const sectionLabel =
    findSectionByPath(localizedConfig.sections, params.category)?.label ??
    params.category;
  const breadcrumbPath = [sectionLabel, (targetcategory || '').toLowerCase()];

  if (breadcrumbPath[1] !== postName.toLowerCase()) {
    breadcrumbPath.push(postName);
  }

  return (
    <>
      <ScrollTop />
      <title>{getPageTitle(postName, localizedConfig.title)}</title>
      <div className="content-flex">
        <div className="post">
          <DocBreadcrumbs path={breadcrumbPath} />

          <div className="intro">
            <h1>{postName}</h1>
          </div>

          <div className="content-container">
            <main>
              <Content content={compiled}></Content>
            </main>
          </div>

          <PostNavigation
            previousPage={previousPage}
            nextPage={nextPage}
            directory={directory}
          />
        </div>

        <TableOfContents></TableOfContents>
      </div>
    </>
  );
}

export function BlogIndexView({ props }: { props?: { posts?: BlogPost[] } }) {
  const { config: localizedConfig } = useDocsLocale();
  const posts = props?.posts ?? [];

  return (
    <>
      <ScrollTop />
      <title>{getPageTitle(localizedConfig.blog.title, localizedConfig.title)}</title>
      <BlogList posts={posts} />
    </>
  );
}

export interface BlogPostViewProps {
  params: { slug: string };
  props: {
    raw: string;
    compiled: string;
    target: BlogPost | null;
    previousPost: BlogPost | null;
    nextPost: BlogPost | null;
  };
}

export function BlogPostView({
  props: { compiled, target, previousPost, nextPost },
}: BlogPostViewProps) {
  const { config: localizedConfig, ui, localizePath } = useDocsLocale();

  if (!target) {
    return (
      <>
        <ScrollTop />
        <title>{getPageTitle(ui.blogNotFound, localizedConfig.title)}</title>
        <div className="blog-article-container">
          <Link href={localizePath('/blog')} className="article-back-link">
            <i className="ri-arrow-left-line"></i> {localizedConfig.blog.title}
          </Link>
          <header className="article-header">
            <h1>{ui.blogNotFound}</h1>
          </header>
        </div>
      </>
    );
  }

  const author = target.author ?? localizedConfig.blog.defaultAuthor;

  return (
    <>
      <ScrollTop />
      <title>{getPageTitle(target.title, localizedConfig.title)}</title>

      <div className="blog-article-container">
        <Link href={localizePath('/blog')} className="article-back-link">
          <i className="ri-arrow-left-line"></i> {localizedConfig.blog.title}
        </Link>

        <header className="article-header">
          <div className="article-meta-row">
            <time className="article-date">{formatDate(target.date)}</time>
            {target.category && (
              <>
                <span className="article-meta-sep" aria-hidden="true">
                  /
                </span>
                <span className="article-category">{target.category}</span>
              </>
            )}
            {author?.name && (
              <>
                <span className="article-meta-sep" aria-hidden="true">
                  /
                </span>
                <span className="article-author-name">{author.name}</span>
              </>
            )}
          </div>

          <h1>{target.title}</h1>
        </header>

        <main className="content-container post">
          <Content content={compiled}></Content>
        </main>

        {(previousPost || nextPost) && (
          <div className="article-footer-nav">
            {previousPost ? (
              <Link
                href={localizePath(`/blog/${previousPost.slug}`)}
                className="nav-card prev"
              >
                <span className="nav-label">{ui.previous}</span>
                <span className="nav-title">{previousPost.title}</span>
              </Link>
            ) : (
              <div />
            )}

            {nextPost ? (
              <Link
                href={localizePath(`/blog/${nextPost.slug}`)}
                className="nav-card next"
              >
                <span className="nav-label">{ui.next}</span>
                <span className="nav-title">{nextPost.title}</span>
              </Link>
            ) : (
              <div />
            )}
          </div>
        )}
      </div>
    </>
  );
}
