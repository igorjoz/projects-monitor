// Inline pre-paint theme script (DESIGN §4). Inlined into index.html by a Vite plugin;
// the server allows it in the CSP by its SHA-256 hash. Keep it tiny and dependency-free.
export const THEME_STORAGE_KEY = 'pm-theme';

export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem('${THEME_STORAGE_KEY}')||'dark';var d=p==='dark'||(p==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light';}catch(e){document.documentElement.classList.add('dark');}})();`;
