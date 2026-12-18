import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import '@fontsource/poppins/800.css';
import '@fontsource/patrick-hand/latin-400.css';
import '../index.css';
import { UiKitGallery } from './UiKitGallery';

// Dev-only gallery (not part of the production build): /ui-kit.html?theme=…&mode=dark
const q = new URLSearchParams(location.search);
document.documentElement.dataset.theme = q.get('theme') ?? 'blush-espresso';
document.documentElement.dataset.mode = q.get('mode') ?? 'light';

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <UiKitGallery />
  </MotionConfig>
);
