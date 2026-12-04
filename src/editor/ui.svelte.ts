// Small UI services shared by many places: the question dialog.
export type AskButton = { id: string; label: string; kind?: 'primary' | 'danger' | 'plain' };
export type AskState = { title: string; message: string; buttons: AskButton[]; resolve: (id: string) => void };

class UiStore {
  ask = $state<AskState | null>(null);
  dropHover = $state(false);

  /** Shows a question with buttons and resolves with the chosen button id ('cancel' on Escape). */
  question(title: string, message: string, buttons: AskButton[]): Promise<string> {
    return new Promise((resolve) => {
      this.ask = {
        title,
        message,
        buttons,
        resolve: (id) => {
          this.ask = null;
          resolve(id);
        }
      };
    });
  }
}

export const ui = new UiStore();
