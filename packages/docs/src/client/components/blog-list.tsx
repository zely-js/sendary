'use client';

import { useMemo, useState } from 'react';
import { Link } from 'sendary/Link';
import config from '$sendary-docs-config';

import { formatDate } from '../../config/docs-helpers';
import type { BlogPost, DocsAuthor } from '../../config/types';

function getAuthor(post: BlogPost): DocsAuthor {
  return post.author ?? config.blog.defaultAuthor ?? { name: '' };
}

export function BlogList({ posts }: { posts: BlogPost[] }) {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const categories = useMemo(() => {
    const set = new Set<string>();
    posts.forEach((post) => {
      if (post.category) set.add(post.category);
    });
    return ['All', ...Array.from(set)];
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
      (post) => selectedCategory === 'All' || post.category === selectedCategory,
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

  const hasFilters = searchQuery.trim().length > 0 || selectedCategory !== 'All';

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategory('All');
  };

  return (
    <div className="blog-page-container">
      <header className="blog-header">
        <h1>{config.blog.title}</h1>
        {config.blog.description && <p>{config.blog.description}</p>}
      </header>

      <div className="blog-controls">
        <div
          className="blog-categories"
          role="tablist"
          aria-label="Filter posts by category"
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
              {category}
            </button>
          ))}
        </div>

        <div className="blog-search-wrapper" role="search">
          <i className="ri-search-line" aria-hidden="true"></i>
          <input
            type="text"
            placeholder={config.blog.searchPlaceholder}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            autoComplete="off"
            aria-label="Filter posts"
          />
          {searchQuery && (
            <button
              type="button"
              className="blog-search-clear no-btn"
              onClick={() => setSearchQuery('')}
              aria-label="Clear filter"
            >
              <i className="ri-close-line" aria-hidden="true"></i>
            </button>
          )}
        </div>
      </div>

      {hasFilters && (
        <p className="blog-results-count" aria-live="polite">
          {filteredPosts.length === 0
            ? 'No posts found'
            : `Showing ${filteredPosts.length} of ${posts.length} post${
                posts.length === 1 ? '' : 's'
              }`}
          {selectedCategory !== 'All' ? ` in ${selectedCategory}` : ''}
          {searchQuery.trim() ? ` matching "${searchQuery.trim()}"` : ''}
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
                href={`/blog/${slug}`}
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
                  {isPinned && <span className="blog-item-pin">Pinned</span>}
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
            No posts found
            {searchQuery.trim() ? ` for "${searchQuery.trim()}"` : ''}.
          </p>
          <button
            type="button"
            className="blog-clear-filters no-btn"
            onClick={clearFilters}
          >
            Reset filters
          </button>
        </div>
      )}
    </div>
  );
}
