import React, { useState } from 'react';
import { GameView } from './components/GameView';
import { TitleScreen } from './components/TitleScreen';
import { AudioEngine } from './game/audio';
import { enterLandscapeFullscreen } from './game/fullscreen';
import { loadSettings, saveSettings, type GameSettings } from './game/settings';

export function App() {
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [continueWatch, setContinueWatch] = useState(false);
  const [screen, setScreen] = useState<'title' | 'game'>(() => {
    const p = new URLSearchParams(window.location.search);
    return p.get('spawn') ? 'game' : 'title';
  });

  const handleUpdateSettings = (next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const handleStart = (shouldContinue: boolean) => {
    AudioEngine.muted = settings.muted;
    AudioEngine.unlock();
    void enterLandscapeFullscreen();
    setContinueWatch(shouldContinue);
    setScreen('game');
  };

  return (
    <div className="w-full h-full bg-black text-white">
      {screen === 'title' ? (
        <TitleScreen
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onStart={handleStart}
        />
      ) : (
        <GameView
          settings={settings}
          continueWatch={continueWatch}
          onUpdateSettings={handleUpdateSettings}
          onExitToMenu={() => setScreen('title')}
        />
      )}
    </div>
  );
}

export default App;
