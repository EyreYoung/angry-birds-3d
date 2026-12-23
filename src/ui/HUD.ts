import type { HudSnapshot } from '../game/Game';
import { LEVELS } from '../game/levels';
import { BIRD_STATS, type CameraPreset } from '../game/types';

export interface HudActions {
  onSelectLevel: (index: number) => void;
  onRestart: () => void;
  onNextLevel: () => void;
  onToggleMute: () => void;
  onSetCamera: (preset: CameraPreset) => void;
  onYawChange: (deg: number) => void;
  onTriggerSkill: () => void;
}

export class GameHUD {
  private readonly actions: HudActions;
  private readonly loadingEl: HTMLElement;
  private readonly loadFill: HTMLElement;
  private readonly loadText: HTMLElement;
  private readonly levelTitle: HTMLElement;
  private readonly levelSub: HTMLElement;
  private readonly scoreVal: HTMLElement;
  private readonly pigCount: HTMLElement;
  private readonly birdQueue: HTMLElement;
  private readonly yawSlider: HTMLInputElement;
  private readonly yawLabel: HTMLElement;
  private readonly skillBanner: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly floatLayer: HTMLElement;
  private readonly resultDialog: HTMLDialogElement;
  private readonly resultTitle: HTMLElement;
  private readonly resultStars: HTMLElement;
  private readonly resultScore: HTMLElement;
  private readonly resultSub: HTMLElement;
  private readonly nextLevelBtn: HTMLButtonElement;
  private readonly levelDialog: HTMLDialogElement;
  private readonly levelGrid: HTMLElement;
  private readonly camButtons: NodeListOf<HTMLButtonElement>;

  private lastDialogState: string | null = null;
  private currentSnap: HudSnapshot | null = null;

  constructor(actions: HudActions) {
    this.actions = actions;
    this.loadingEl = document.getElementById('loading-screen')!;
    this.loadFill = document.getElementById('load-fill')!;
    this.loadText = document.getElementById('load-text')!;
    this.levelTitle = document.getElementById('hud-level-title')!;
    this.levelSub = document.getElementById('hud-level-sub')!;
    this.scoreVal = document.getElementById('hud-score')!;
    this.pigCount = document.getElementById('hud-pigs')!;
    this.birdQueue = document.getElementById('hud-birds')!;
    this.yawSlider = document.getElementById('yaw-slider') as HTMLInputElement;
    this.yawLabel = document.getElementById('yaw-value')!;
    this.skillBanner = document.getElementById('skill-btn') as HTMLButtonElement;
    this.muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
    this.floatLayer = document.getElementById('float-layer')!;
    this.resultDialog = document.getElementById('result-dialog') as HTMLDialogElement;
    this.resultTitle = document.getElementById('result-title')!;
    this.resultStars = document.getElementById('result-stars')!;
    this.resultScore = document.getElementById('result-score')!;
    this.resultSub = document.getElementById('result-sub')!;
    this.nextLevelBtn = document.getElementById('btn-next-level') as HTMLButtonElement;
    this.levelDialog = document.getElementById('level-dialog') as HTMLDialogElement;
    this.levelGrid = document.getElementById('level-grid')!;
    this.camButtons = document.querySelectorAll<HTMLButtonElement>('[data-cam]');

    this.bindUI();
    this.buildLevelGrid();
  }

  private bindUI(): void {
    document.getElementById('btn-restart')!.addEventListener('click', () => {
      this.actions.onRestart();
    });
    this.muteBtn.addEventListener('click', () => {
      this.actions.onToggleMute();
    });
    document.getElementById('btn-levels')!.addEventListener('click', () => {
      this.levelDialog.showModal();
    });

    this.camButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.cam as CameraPreset;
        this.actions.onSetCamera(preset);
      });
    });

    this.yawSlider.addEventListener('input', () => {
      this.actions.onYawChange(Number(this.yawSlider.value));
    });

    this.skillBanner.addEventListener('click', () => {
      this.actions.onTriggerSkill();
    });

    // Native <dialog> close handling (always reset returnValue per Modern Web Guidance)
    this.resultDialog.addEventListener('close', () => {
      const rv = this.resultDialog.returnValue;
      this.resultDialog.returnValue = '';
      if (rv === 'next') {
        this.actions.onNextLevel();
      } else if (rv === 'retry') {
        this.actions.onRestart();
      }
    });

    this.levelDialog.addEventListener('close', () => {
      const rv = this.levelDialog.returnValue;
      this.levelDialog.returnValue = '';
      if (rv.startsWith('lvl:')) {
        this.actions.onSelectLevel(Number(rv.slice(4)));
      }
    });
  }

  private buildLevelGrid(): void {
    this.levelGrid.innerHTML = '';
    LEVELS.forEach((lv, idx) => {
      const card = document.createElement('button');
      card.type = 'submit';
      card.value = `lvl:${idx}`;
      card.className = 'level-card';
      card.innerHTML = `
        <span class="level-num">第 ${lv.id} 关</span>
        <strong>${lv.name}</strong>
        <small>${lv.subtitle}</small>
        <div class="level-birds">
          ${lv.birds.map((b) => `<span class="bird-dot bird-${b}" title="${BIRD_STATS[b].label}"></span>`).join('')}
        </div>
      `;
      this.levelGrid.appendChild(card);
    });
  }

  setLoadProgress(loaded: number, total: number, current: string): void {
    const pct = Math.round((loaded / total) * 100);
    this.loadFill.style.width = `${pct}%`;
    this.loadText.textContent = `加载 Blender 3D 模型 ${loaded} / ${total} (${current.replace('.glb', '')})`;
    if (loaded >= total) {
      setTimeout(() => {
        this.loadingEl.classList.add('hidden');
      }, 280);
    }
  }

  update(snap: HudSnapshot): void {
    this.currentSnap = snap;
    this.levelTitle.textContent = `第 ${snap.level.id} 关 · ${snap.level.name}`;
    this.levelSub.textContent = snap.level.subtitle;
    this.scoreVal.textContent = snap.score.toLocaleString();
    this.pigCount.textContent = `${snap.pigsLeft} / ${snap.pigsTotal}`;
    this.muteBtn.textContent = snap.muted ? '🔇 静音' : '🔊 音效';

    // Yaw slider sync (only if user isn't actively sliding)
    if (document.activeElement !== this.yawSlider) {
      this.yawSlider.value = String(snap.yawDeg);
    }
    this.yawLabel.textContent = `${snap.yawDeg > 0 ? '+' : ''}${snap.yawDeg}°`;

    // Active camera preset buttons
    this.camButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cam === snap.cameraPreset);
    });

    // Bird queue badges
    const allLineup = snap.currentBird ? [snap.currentBird, ...snap.birdsRemaining] : snap.birdsRemaining;
    this.birdQueue.innerHTML = allLineup
      .map((b, i) => {
        const isCurrent = i === 0 && snap.currentBird !== null;
        return `<span class="bird-pill bird-${b}${isCurrent ? ' is-active' : ''}" title="${BIRD_STATS[b].label} · ${BIRD_STATS[b].skill}">
          <i></i>${BIRD_STATS[b].label}
        </span>`;
      })
      .join('');

    // Skill action button visibility
    if (snap.canTriggerSkill && snap.currentBird) {
      this.skillBanner.hidden = false;
      this.skillBanner.textContent =
        snap.currentBird === 'yellow' ? '⚡ 触发极速冲刺 (空格 / 点击)' : '💥 立刻引爆炸弹 (空格 / 点击)';
    } else {
      this.skillBanner.hidden = true;
    }

    // Open victory / fail native <dialog>
    if (snap.state === 'VICTORY' && this.lastDialogState !== 'VICTORY') {
      this.lastDialogState = 'VICTORY';
      this.resultTitle.textContent = '🎉 关卡胜利！';
      this.resultStars.innerHTML = [1, 2, 3]
        .map((n) => `<span class="star${n <= snap.stars ? ' earned' : ''}">★</span>`)
        .join('');
      this.resultScore.textContent = `${snap.score.toLocaleString()} 分`;
      this.resultSub.textContent =
        snap.level.id < snap.levelCount
          ? `已消灭全部绿猪！下一关「${LEVELS[snap.level.id].name}」已解锁。`
          : '全部 3 关通关！你把猪王城堡夷为平地了！';
      this.nextLevelBtn.hidden = false;
      this.nextLevelBtn.textContent = snap.level.id < snap.levelCount ? '下一关 →' : '从第 1 关再玩';
      this.resultDialog.showModal();
    } else if (snap.state === 'FAILED' && this.lastDialogState !== 'FAILED') {
      this.lastDialogState = 'FAILED';
      this.resultTitle.textContent = '😵 差一点点！';
      this.resultStars.innerHTML = `<span class="star">★</span><span class="star">★</span><span class="star">★</span>`;
      this.resultScore.textContent = `${snap.score.toLocaleString()} 分`;
      this.resultSub.textContent = `还剩 ${snap.pigsLeft} 只绿猪没击倒，试试调整角度或用好特殊技能！`;
      this.nextLevelBtn.hidden = true;
      this.resultDialog.showModal();
    } else if (snap.state !== 'VICTORY' && snap.state !== 'FAILED') {
      this.lastDialogState = null;
    }
  }

  spawnFloatingText(
    x: number,
    y: number,
    text: string,
    color: string,
    size: 'sm' | 'md' | 'lg' = 'md',
  ): void {
    const el = document.createElement('div');
    el.className = `float-pop float-${size}`;
    el.style.left = `${Math.max(40, Math.min(window.innerWidth - 60, x))}px`;
    el.style.top = `${Math.max(70, Math.min(window.innerHeight - 60, y))}px`;
    el.style.color = color;
    el.textContent = text;
    this.floatLayer.appendChild(el);
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }

  getLastSnapshot(): HudSnapshot | null {
    return this.currentSnap;
  }
}
