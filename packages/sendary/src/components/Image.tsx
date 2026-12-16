import React from 'react';

export interface ImageSource {
  type: string;
  srcSet: string;
  sizes?: string;
}

export interface OptimizedImageAsset {
  src: string;
  width?: number;
  height?: number;
  srcSet?: string;
  sources?: ImageSource[];
}

export type ImageProps = Omit<React.ComponentPropsWithoutRef<'img'>, 'src'> & {
  src: string | OptimizedImageAsset;
  /**
   * Mark as high-priority above-the-fold image (`loading="eager"`, `fetchPriority="high"`).
   */
  priority?: boolean;
};

/**
 * Renders an optimized `<img>` or `<picture>` element with CLS-safe intrinsic
 * dimensions, lazy loading, async decoding, and responsive `<source>` support.
 * https://sendary.vercel.app/docs/image
 */
export function Image({
  src,
  width,
  height,
  sizes,
  srcSet,
  loading,
  decoding = 'async',
  priority = false,
  ...props
}: ImageProps) {
  const asset: OptimizedImageAsset = typeof src === 'string' ? { src } : src;
  const resolvedWidth = width ?? asset.width;
  const resolvedHeight = height ?? asset.height;
  const resolvedSrcSet = srcSet ?? asset.srcSet;
  const resolvedLoading = loading ?? (priority ? 'eager' : 'lazy');

  const imgProps: React.ComponentPropsWithoutRef<'img'> = {
    ...props,
    src: asset.src,
    width: resolvedWidth,
    height: resolvedHeight,
    srcSet: resolvedSrcSet,
    sizes,
    loading: resolvedLoading,
    decoding,
    ...(priority ? { fetchPriority: 'high' as const } : {}),
  };

  if (asset.sources && asset.sources.length > 0) {
    return (
      <picture>
        {asset.sources.map((source, idx) => (
          <source
            key={`${source.type}-${idx}`}
            type={source.type}
            srcSet={source.srcSet}
            sizes={source.sizes ?? sizes}
          />
        ))}
        <img {...imgProps} />
      </picture>
    );
  }

  return <img {...imgProps} />;
}

export default Image;
