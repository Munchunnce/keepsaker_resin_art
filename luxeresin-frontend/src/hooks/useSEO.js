import { useEffect } from 'react';

const SITE_NAME = 'LuxeResin Art';
const BASE_URL = 'https://luxeresin-art.pages.dev';
const DEFAULT_IMAGE = `${BASE_URL}/og-image.jpg`;
const DEFAULT_DESCRIPTION =
  'Shop handcrafted resin wall clocks and sacred Radha Krishna art frames, poured in small batches by LuxeResin Art.';

const upsertMeta = (attr, key, content) => {
  if (!content) return;
  let tag = document.querySelector(`meta[${attr}="${key}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
};

const upsertCanonical = (href) => {
  let link = document.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
};

export const useSEO = ({
  title,
  description = DEFAULT_DESCRIPTION,
  image = DEFAULT_IMAGE,
  path,
  noIndex = false,
  schema = null,
} = {}) => {
  useEffect(() => {
    const fullTitle = title ? `${title} | ${SITE_NAME}` : `${SITE_NAME} — Handcrafted Resin Wall Clocks & Devotional Frames`;
    const cleanDesc = String(description || DEFAULT_DESCRIPTION)
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);

    const currentPath = path ?? window.location.pathname;
    const canonicalUrl = `${BASE_URL}${currentPath === '/' ? '/' : currentPath.replace(/\/$/, '')}`;

    document.title = fullTitle;
    upsertMeta('name', 'description', cleanDesc);
    upsertMeta('name', 'robots', noIndex ? 'noindex, nofollow' : 'index, follow');

    upsertMeta('property', 'og:title', fullTitle);
    upsertMeta('property', 'og:description', cleanDesc);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('property', 'og:image', image || DEFAULT_IMAGE);

    upsertMeta('name', 'twitter:title', fullTitle);
    upsertMeta('name', 'twitter:description', cleanDesc);
    upsertMeta('name', 'twitter:image', image || DEFAULT_IMAGE);

    upsertCanonical(canonicalUrl);

    // Optional JSON-LD Schema (e.g., Product page ke liye)
    const scriptId = 'dynamic-seo-jsonld';
    let script = document.getElementById(scriptId);

    if (schema) {
      if (!script) {
        script = document.createElement('script');
        script.id = scriptId;
        script.type = 'application/ld+json';
        document.head.appendChild(script);
      }
      script.textContent = JSON.stringify(schema);
    } else if (script) {
      script.remove();
    }

    return () => {
      if (schema) {
        const existing = document.getElementById(scriptId);
        if (existing) existing.remove();
      }
    };
  }, [title, description, image, path, noIndex, schema]);
};