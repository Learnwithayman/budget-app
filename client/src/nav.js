// The pages are simple #/ links, so the phone's Back button works: #/ (Home), #/history?month=2026-12, #/settings
export const readRoute = () => {
  const hash = window.location.hash.replace(/^#\/?/, '');
  const [page, query = ''] = hash.split('?');
  return { page: page || 'home', params: Object.fromEntries(new URLSearchParams(query)) };
};

export const go = (path) => {
  window.location.hash = `#/${path}`;
};
