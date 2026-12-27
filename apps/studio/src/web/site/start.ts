import { showCannot, whyNot } from '../../cannot.ts';

const root = document.getElementById('app')!;
const retry = { label: 'Load again', run: () => location.reload() };
try {
  const { start } = await import('./app.tsx');
  await start(root, () => {
    showCannot(root, {
      title: 'The graphics card stopped',
      why: 'Studio has paused drawing. Load the tab again to try restoring the scene.',
      help: ['If it happens again, close other graphics programs or restart the browser.'],
    }, [retry]);
  });
} catch (error) {
  showCannot(root, whyNot(error, { desktop: false, secure: isSecureContext }), [retry]);
}
