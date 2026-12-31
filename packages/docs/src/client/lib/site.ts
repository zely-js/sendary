import config from '$sendary-docs-config';

export function getPageTitle(
  title?: string,
  titleConfig: { default: string; template: string } = config.title,
): string {
  if (!title) return titleConfig.default;

  return titleConfig.template.includes('%s')
    ? titleConfig.template.replace(/%s/g, title)
    : `${title} - ${titleConfig.template}`;
}
