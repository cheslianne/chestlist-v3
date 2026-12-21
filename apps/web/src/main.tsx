import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import '@fontsource/poppins/800.css';
import '@fontsource/patrick-hand/latin-400.css';
import '@fontsource/fraunces/latin-500.css';
import '@fontsource/fraunces/latin-600.css';
import App from './App.tsx';
import './index.css';
import { startPwa } from './lib/pwa';
import { queryClient } from './lib/queryClient';

startPwa();

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    {/* Every motion/react animation follows the phone's "reduce motion" setting */}
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </QueryClientProvider>
);
