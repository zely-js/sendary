'use client';

import { useEffect, useState } from 'react';
import { router as ModuleRouter, useParams, useRouter } from '$sendary-router';
import { Link } from 'sendary/Link';

import {
  findPostInSection,
  findSectionByPath,
  normalizeCategoryName,
} from '../../config/docs-helpers';
import type { NormalizedDocsCategory } from '../../config/types';
import { dispatchSendaryEvent, SENDARY_EVENTS } from '../lib/events';
import { useDocsLocale } from '../lib/i18n';

interface CategoryMenuProps {
  category: NormalizedDocsCategory;
  hidden: boolean;
}

export function CategoryMenu({ category, hidden }: CategoryMenuProps) {
  const params = useParams();
  const router = useRouter();
  const { config: localizedConfig, localizePath } = useDocsLocale();

  const rawCategory = params?.category;
  const rawSlug = params?.slug;
  const categoryParam = Array.isArray(rawCategory)
    ? (rawCategory[0] ?? '')
    : (rawCategory ?? '');
  const slugParam = Array.isArray(rawSlug) ? (rawSlug[0] ?? '') : (rawSlug ?? '');

  const section = findSectionByPath(localizedConfig.sections, categoryParam);
  const { category: activeCategory } = section
    ? findPostInSection(section, slugParam)
    : { category: undefined };

  const [hide, setHide] = useState(hidden && activeCategory?.name !== category.name);

  useEffect(() => {
    if (activeCategory?.name === category.name) {
      setHide(false);
    }
  }, [activeCategory?.name, category.name]);

  const categorySlug = normalizeCategoryName(category.dir ?? category.name);

  const hasCategoryPage = category.posts.some(
    (post) => post.slug.toLowerCase() === categorySlug,
  );

  const closeSidebar = () => {
    dispatchSendaryEvent(SENDARY_EVENTS.closeSidebar);
  };

  const handleCategoryClick = async () => {
    if (!hasCategoryPage) {
      setHide((current) => !current);
      return;
    }

    setHide(false);
    closeSidebar();

    const href = localizePath(`/${categoryParam}/${categorySlug}`);
    await ModuleRouter.goto(href);
    router.push(href);
  };

  return (
    <div className={`category ${hide ? 'hide' : ''}`}>
      <h4>
        <button
          onClick={handleCategoryClick}
          className={`no-btn text-inter ${slugParam === categorySlug ? 'active' : ''}`}
        >
          {category.name}
        </button>

        <button
          className="no-btn"
          aria-label="Toggle category"
          onClick={() => setHide((current) => !current)}
        >
          <i className="ri-arrow-down-s-line"></i>
        </button>
      </h4>

      <div className="posts">
        {category.posts.map((post) => (
          <div key={post.slug}>
            {post.slug.toLowerCase() === categorySlug ? null : (
              <Link
                href={localizePath(`/${categoryParam}/${post.slug}`)}
                onClick={closeSidebar}
                className={`btn ${slugParam === post.slug ? 'active' : ''}`}
                prefetch={false}
              >
                {post.title}
              </Link>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
