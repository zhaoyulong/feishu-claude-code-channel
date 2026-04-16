export class Whitelist {
  private allowed: Set<string>;
  constructor(openIds: string[]) {
    this.allowed = new Set(openIds);
  }
  isAllowed(openId: string): boolean {
    return this.allowed.has(openId);
  }
}
