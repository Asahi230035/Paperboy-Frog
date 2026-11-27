import { useEffect } from 'react';
import { PetStage } from './pet/PetStage';
import { SettingsApp } from './settings/SettingsApp';

function getCurrentView(): 'pet' | 'settings' {
  const params = new URLSearchParams(window.location.search);
  return params.get('view') === 'pet' ? 'pet' : 'settings';
}

export function App() {
  const view = getCurrentView();

  useEffect(() => {
    document.documentElement.dataset.view = view;
  }, [view]);

  if (view === 'pet') {
    return <PetStage />;
  }

  return <SettingsApp />;
}
