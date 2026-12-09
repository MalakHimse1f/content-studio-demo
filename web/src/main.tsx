import '@fontsource/geist-sans/400.css';
import '@fontsource/geist-sans/500.css';
import '@fontsource/geist-sans/600.css';
import '@fontsource/geist-sans/700.css';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/500.css';
import '@fontsource/comic-neue/400.css';
import './styles/prototype.css';
import './styles/app.css';
import './styles/production.css';
import './styles/article.css';
import './styles/bw.css';
import './styles/ux.css';
import './styles/area-create.css';
import './styles/area-use.css';
import './styles/area-studio.css';
import './styles/skills.css';

import { createRoot } from 'react-dom/client';

import { App } from './App.tsx';
import { installMotion } from './lib/motion.ts';
import { connect } from './lib/store.ts';

installMotion();
connect();
createRoot(document.getElementById('root')!).render(<App />);
