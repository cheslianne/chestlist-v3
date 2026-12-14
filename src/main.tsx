import { createRoot } from 'react-dom/client';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import '@fontsource/poppins/800.css';
import App from './App.tsx';
import './index.css';
import { startPwa } from './lib/pwa';

startPwa();

createRoot(document.getElementById('root')!).render(<App />);
