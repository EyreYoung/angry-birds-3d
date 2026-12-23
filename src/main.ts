import './style.css';
import { AngryBirdsGame } from './game/Game';
import { GameHUD } from './ui/HUD';

// Progressive light-dismiss fallback for <dialog closedby="any"> on browsers without native support (e.g. Safari)
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e: PointerEvent, dialog: HTMLDialogElement) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

const canvasRoot = document.getElementById('canvas-root')!;

let game: AngryBirdsGame;

const hud = new GameHUD({
  onSelectLevel: (idx) => game.loadLevel(idx),
  onRestart: () => game.restartLevel(),
  onNextLevel: () => game.nextLevel(),
  onToggleMute: () => game.toggleMute(),
  onSetCamera: (preset) => game.setCameraPreset(preset),
  onYawChange: (deg) => game.setYawDeg(deg),
  onTriggerSkill: () => game.triggerBirdSkill(),
});

game = new AngryBirdsGame(canvasRoot, {
  onHudUpdate: (snap) => hud.update(snap),
  onFloatingText: (x, y, text, color, size) => hud.spawnFloatingText(x, y, text, color, size),
  onLoadProgress: (loaded, total, current) => hud.setLoadProgress(loaded, total, current),
});

void game.init();

// Expose clean debug hook solely for verification / convenience
declare global {
  interface Window {
    __AB3D__?: AngryBirdsGame;
  }
}
window.__AB3D__ = game;
