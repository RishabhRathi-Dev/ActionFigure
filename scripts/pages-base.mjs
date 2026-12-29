// configure-pages supplies "/repository" for a project site and "" for a
// domain root. Keep the output a local, directory-shaped URL in both cases.
export function pagesBase(value) {
  if (value === '' || value === '/') return '/';
  const name = value.slice(1).replace(/\/$/, '');
  if (!value.startsWith('/') || !/^[a-zA-Z0-9._-]+$/.test(name) || name === '.' || name === '..')
    throw new Error('Expected PAGES_BASE_PATH to be a repository path or the site root.');
  return '/' + name + '/';
}

export const siteBase = pagesBase(process.env.PAGES_BASE_PATH ?? '/ActionFigure');
export const liveOrigin = 'https://rishabhrathi-dev.github.io';
