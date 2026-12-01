'use strict';
try{const v=localStorage.getItem('navigator-theme')||'system';document.documentElement.dataset.theme=v==='dark'||v==='system'&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}catch(_){document.documentElement.dataset.theme='light';}
