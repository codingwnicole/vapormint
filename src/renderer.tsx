import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
// Fonts ship with the app so it looks right offline and never calls a font CDN.
import '@fontsource-variable/inter';
import '@fontsource/cormorant-garamond/300-italic.css';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/700.css';
import './styles.css';

if (navigator.userAgent.includes('Macintosh')) document.documentElement.classList.add('platform-darwin');

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
