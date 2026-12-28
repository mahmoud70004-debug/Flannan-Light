import React, { useState } from 'react';
import { GameView } from './components/GameView';
import { TitleScreen } from './components/TitleScreen';
import { AudioEngine } from './game/audio';
import { enterLandscapeFullscreen } from './game/fullscreen';
import type { SavedProgress } from './game/story/stage';
import { loadSettings, saveSettings, type GameSettings } from './game/settings';

export function App() {
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [continueWatch, setContinueWatch] = useState(false);
  const [startAt, setStartAt] = useState<SavedProgress | null>(null);
  const [screen, setScreen] = useState<'title' | 'game'>(() => {
    const p = new URLSearchParams(window.location.search);
    return p.get('spawn') || p.get('day') || p.get('autostart') === '1' ? 'game' : 'title';
  });

  const handleUpdateSettings = (next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const handleStart = (shouldContinue: boolean, from: SavedProgress | null = null) => {
    AudioEngine.muted = settings.muted;
    AudioEngine.unlock();
    void enterLandscapeFullscreen();
    setContinueWatch(shouldContinue);
    setStartAt(from);
    setScreen('game');
  };

  return (
    <div className="fixed inset-0 w-full h-full bg-black text-white overflow-hidden">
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
          startAt={startAt}
          onUpdateSettings={handleUpdateSettings}
          onExitToMenu={() => setScreen('title')}
        />
      )}
    </div>
  );
}

export default App;
