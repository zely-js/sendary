import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import type { Plugin } from 'vite';

export interface ImageDimensions {
  width?: number;
  height?: number;
}

/**
 * Extracts intrinsic width/height from PNG, GIF, JPEG, WebP, or SVG buffers
 * without requiring native dependencies.
 */
export function readImageDimensions(buffer: Buffer, ext: string): ImageDimensions {
  const lower = ext.toLowerCase();

  // PNG: 8-byte signature + IHDR chunk (width at 16..19, height at 20..23)
  if (
    lower === '.png' &&
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50
  ) {
    return {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  }

  // GIF: width at 6..7, height at 8..9 (little-endian)
  if (lower === '.gif' && buffer.length >= 10) {
    return {
      width: buffer.readUInt16LE(6),
      height: buffer.readUInt16LE(8),
    };
  }

  // WebP: RIFF....WEBP
  if (
    lower === '.webp' &&
    buffer.length >= 30 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = buffer.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buffer.length >= 30) {
      const width = 1 + buffer.readUIntLE(24, 3);
      const height = 1 + buffer.readUIntLE(27, 3);
      return { width, height };
    }
    if (chunk === 'VP8 ' && buffer.length >= 30) {
      const width = buffer.readUInt16LE(26) & 0x3fff;
      const height = buffer.readUInt16LE(28) & 0x3fff;
      return { width, height };
    }
  }

  // JPEG: scan SOF0/SOF2 markers
  if ((lower === '.jpg' || lower === '.jpeg') && buffer.length >= 4) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      const marker = buffer[offset + 1];
      const length = buffer.readUInt16BE(offset + 2);
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return {
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7),
        };
      }
      if (length < 2) break;
      offset += 2 + length;
    }
  }

  // SVG: inspect width/height or viewBox attributes
  if (lower === '.svg') {
    const text = buffer.toString('utf-8', 0, Math.min(buffer.length, 4096));
    const widthMatch = text.match(/\bwidth=["'](\d+(?:\.\d+)?)/i);
    const heightMatch = text.match(/\bheight=["'](\d+(?:\.\d+)?)/i);
    if (widthMatch && heightMatch) {
      return {
        width: Math.round(Number(widthMatch[1])),
        height: Math.round(Number(heightMatch[1])),
      };
    }
    const viewBoxMatch = text.match(
      /\bviewBox=["'][\d.\s-]+[\s,]+[\d.\s-]+[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)["']/i,
    );
    if (viewBoxMatch) {
      return {
        width: Math.round(Number(viewBoxMatch[1])),
        height: Math.round(Number(viewBoxMatch[2])),
      };
    }
  }

  return {};
}

const IMAGE_QUERY_RE = /\?sendary-img(?:&.*)?$/;

/**
 * Vite plugin that handles `?sendary-img` imports by extracting intrinsic
 * dimensions and (when `sharp` is installed in build mode) generating WebP/AVIF
 * responsive variants.
 */
export function sendaryImagePlugin(): Plugin {
  let isBuild = false;

  return {
    name: 'sendary:image',
    enforce: 'pre',

    configResolved(config) {
      isBuild = config.command === 'build';
    },

    async load(id) {
      if (!IMAGE_QUERY_RE.test(id)) return null;

      const cleanPath = id.replace(IMAGE_QUERY_RE, '');
      const ext = extname(cleanPath);
      const buffer = readFileSync(cleanPath);
      const dims = readImageDimensions(buffer, ext);

      const sources: Array<{ type: string; srcSet: string }> = [];

      if (isBuild && ext.toLowerCase() !== '.svg') {
        try {
          const sharpModuleName = ['sh', 'arp'].join('');
          const sharpMod: any = await import(/* @vite-ignore */ sharpModuleName);
          const sharpFn = sharpMod.default ?? sharpMod;
          const baseName = basename(cleanPath, ext);

          for (const format of ['avif', 'webp'] as const) {
            const converted: Buffer = await sharpFn(buffer)[format]().toBuffer();
            const refId = this.emitFile({
              type: 'asset',
              name: `${baseName}.${format}`,
              source: converted,
            });
            sources.push({
              type: `image/${format}`,
              srcSet: `__VITE_ASSET__${refId}__`,
            });
          }
        } catch {
          // Optional sharp dependency not installed; fall back to original asset + intrinsic dimensions
        }
      }

      return [
        `import src from ${JSON.stringify(cleanPath)};`,
        `export default {`,
        `  src,`,
        `  width: ${JSON.stringify(dims.width)},`,
        `  height: ${JSON.stringify(dims.height)},`,
        `  sources: ${JSON.stringify(sources)},`,
        `};`,
      ].join('\n');
    },
  };
}
