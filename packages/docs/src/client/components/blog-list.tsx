'use client';

import { useMemo, useState } from 'react';
import { Link } from 'sendary/Link';
import { formatMessage } from '@sendary/i18n/shared';

import { formatDate } from '../../config/docs-helpers';
import type { BlogPost, DocsAuthor } from '../../config/types';
import { useDocsLocale } from '../lib/i18n';

export function BlogList({ posts }: { posts: BlogPost[] }) {
  const { config: localizedConfig, ui, localizePath } = useDocsLocale();
  const [selectedCategory, setSelectedCategory] = useState<string>('__all__');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const getAuthor = (post: BlogPost): DocsAuthor =>
    post.author ?? localizedConfig.blog.defaultAuthor ?? { name: '' };

  const categories = useMemo(() => {
    const set = new Set<string>();
    posts.forEach((post) => {
      if (post.category) set.add(post.category);
    });
    return ['__all__', ...Array.from(set)];
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    const terms = query.split(/\s+/).filter(Boolean);

    const uniquePostsMap = new Map<string, BlogPost>();
    for (const post of posts) {
      const slug = post.slug || post.date;
      if (!uniquePostsMap.has(slug)) {
        uniquePostsMap.set(slug, post);
      }
    }
    const uniquePosts = Array.from(uniquePostsMap.values());

    const categoryMatched = uniquePosts.filter(
      (post) => selectedCategory === '__all__' || post.category === selectedCategory,
    );

    const searchMatched = categoryMatched.filter((post) => {
      if (terms.length === 0) return true;

      const searchableValues = [
        post.title,
        post.description,
        post.category ?? '',
        post.date,
        ...(post.tags ?? []),
        post.author?.name ?? '',
      ].map((value) => value.toLowerCase());

      return terms.every((term) =>
        searchableValues.some((value) => value.includes(term)),
      );
    });

    return searchMatched.sort((a, b) => {
      const aPinned = Boolean(a.pinned);
      const bPinned = Boolean(b.pinned);

      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;

      if (
        typeof a.position === 'number' &&
        typeof b.position === 'number' &&
        a.position !== b.position
      ) {
        return a.position - b.position;
      }

      if (a.updatedAt && b.updatedAt && a.updatedAt !== b.updatedAt) {
        return b.updatedAt.localeCompare(a.updatedAt);
      }

      return (b.date || '').localeCompare(a.date || '');
    });
  }, [posts, selectedCategory, searchQuery]);

  const hasFilters = searchQuery.trim().length > 0 || selectedCategory !== '__all__';

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategory('__all__');
  };

  return (
    <div className="blog-page-container">
      <header className="blog-header">
        <h1>{localizedConfig.blog.title}</h1>
        {localizedConfig.blog.description && <p>{localizedConfig.blog.description}</p>}
      </header>

      <div className="blog-controls">
        <div
          className="blog-categories"
          role="tablist"
          aria-label={ui.blogFilterPlaceholder}
        >
          {categories.map((category) => (
            <button
              key={category}
              type="button"
              className={`category-tab ${selectedCategory === category ? 'active' : ''}`}
              onClick={() => setSelectedCategory(category)}
              role="tab"
              aria-selected={selectedCategory === category}
            >
              {category === '__all__' ? ui.blogAll : category}
            </button>
          ))}
        </div>

        <div className="blog-search-wrapper" role="search">
          <i className="ri-search-line" aria-hidden="true"></i>
          <input
            type="text"
            placeholder={localizedConfig.blog.searchPlaceholder}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            autoComplete="off"
            aria-label={ui.blogFilterPlaceholder}
          />
          {searchQuery && (
            <button
              type="button"
              className="blog-search-clear no-btn"
              onClick={() => setSearchQuery('')}
              aria-label={ui.clearSearch}
            >
              <i className="ri-close-line" aria-hidden="true"></i>
            </button>
          )}
        </div>
      </div>

      {hasFilters && (
        <p className="blog-results-count" aria-live="polite">
          {filteredPosts.length === 0
            ? ui.blogNoPosts
            : formatMessage(ui.blogShowing, {
                count: filteredPosts.length,
                total: posts.length,
              })}
          {selectedCategory !== '__all__' ? ` ${ui.blogIn} ${selectedCategory}` : ''}
          {searchQuery.trim() ? ` ${ui.blogMatching} "${searchQuery.trim()}"` : ''}
        </p>
      )}

      {filteredPosts.length > 0 ? (
        <div className="blog-list">
          {filteredPosts.map((post) => {
            const author = getAuthor(post);
            const isPinned = Boolean(post.pinned);
            const slug = post.slug || post.date;

            return (
              <Link
                key={`blog-post-${slug}`}
                href={localizePath(`/blog/${slug}`)}
                className={`blog-item ${isPinned ? 'is-pinned' : ''}`}
                preload={false}
              >
                <div className="blog-item-meta">
                  <time className="blog-item-date">{formatDate(post.date)}</time>
                  {post.category && (
                    <>
                      <span className="blog-meta-sep" aria-hidden="true">
                        /
                      </span>
                      <span className="blog-item-category">{post.category}</span>
                    </>
                  )}
                  {isPinned && <span className="blog-item-pin">{ui.blogPinned}</span>}
                  {post.readTime && (
                    <>
                      <span className="blog-meta-sep" aria-hidden="true">
                        /
                      </span>
                      <span className="blog-item-readtime">{post.readTime}</span>
                    </>
                  )}
                </div>

                <h2 className="blog-item-title">{post.title}</h2>

                {post.description && <p className="blog-item-desc">{post.description}</p>}

                {(author.name || (post.tags && post.tags.length > 0)) && (
                  <div className="blog-item-footer">
                    {author.name && (
                      <span className="blog-item-author-name">{author.name}</span>
                    )}
                    {post.tags && post.tags.length > 0 && (
                      <div className="blog-item-tags">
                        {post.tags.map((tag) => (
                          <span key={tag} className="tag-chip">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="blog-empty">
          <p>
            {ui.blogNoPosts}
            {searchQuery.trim() ? ` "${searchQuery.trim()}"` : ''}.
          </p>
          <button
            type="button"
            className="blog-clear-filters no-btn"
            onClick={clearFilters}
          >
            {ui.blogResetFilters}
          </button>
        </div>
      )}
    </div>
  );
}
