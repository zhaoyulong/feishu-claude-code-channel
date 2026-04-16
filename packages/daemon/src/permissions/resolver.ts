export interface PendingPermission {
  id: string;
  sessionId: string;
  resolve: (allow: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class PermissionResolver {
  private pending = new Map<string, PendingPermission>();
  constructor(private timeoutMs = 120_000) {}

  register(input: {
    sessionId: string;
    onResolve: (allow: boolean) => void;
    onTimeout: () => void;
  }): string {
    const id = randomId();
    const timer = setTimeout(() => {
      this.pending.delete(id);
      input.onTimeout();
    }, this.timeoutMs);
    this.pending.set(id, { id, sessionId: input.sessionId, resolve: input.onResolve, timer });
    return id;
  }

  resolve(id: string, allow: boolean): boolean {
    const p = this.pending.get(id);
    if (!p) return false;
    clearTimeout(p.timer);
    this.pending.delete(id);
    p.resolve(allow);
    return true;
  }
}

function randomId(): string {
  return Math.floor(Math.random() * 0xfffff).toString(16).padStart(5, "0");
}
