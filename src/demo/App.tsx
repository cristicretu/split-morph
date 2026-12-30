import { useState } from 'react';
import { LandingPage } from './LandingPage';
import { WorkspaceDemo } from './WorkspaceDemo';

export function App() {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const isCapture = !!params?.has('capture');
  const [fullScreen, setFullScreen] = useState(() => isCapture || !!params?.has('playground'));

  if (isCapture) {
    return (
      <div className="fullscreen-shell">
        <WorkspaceDemo isCapture />
      </div>
    );
  }

  if (fullScreen) {
    return (
      <div className="fullscreen-shell">
        <WorkspaceDemo onBack={() => setFullScreen(false)} />
      </div>
    );
  }

  return <LandingPage onOpenFullScreen={() => setFullScreen(true)} />;
}
