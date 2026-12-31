/** Minimal shape of the (non-standard, Chromium-only) install prompt event. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Captures the browser's install offer so the game can show its own INSTALL button.
 * The button only appears when the browser actually reports the app as installable.
 */
export class InstallPrompt {
  private deferred: BeforeInstallPromptEvent | null = null;
  private readonly listeners = new Set<(canInstall: boolean) => void>();

  constructor() {
    window.addEventListener('beforeinstallprompt', (e: Event) => {
      e.preventDefault();
      this.deferred = e as BeforeInstallPromptEvent;
      this.emit();
    });
    window.addEventListener('appinstalled', () => {
      this.deferred = null;
      this.emit();
    });
  }

  get canInstall(): boolean {
    return this.deferred !== null;
  }

  onChange(listener: (canInstall: boolean) => void): void {
    this.listeners.add(listener);
  }

  async prompt(): Promise<boolean> {
    if (!this.deferred) return false;
    await this.deferred.prompt();
    const choice = await this.deferred.userChoice;
    this.deferred = null;
    this.emit();
    return choice.outcome === 'accepted';
  }

  private emit(): void {
    for (const l of this.listeners) l(this.canInstall);
  }
}
