import config from '$sendary-docs-config';

export function getPageTitle(title?: string): string {
  if (!title) return config.title.default;

  return config.title.template.includes('%s')
    ? config.title.template.replace(/%s/g, title)
    : `${title} - ${config.title.template}`;
}
