import { randomBytes, randomUUID } from "crypto";
import type { DatabaseBackend } from "../db/backend";
import type { Session, User } from "@feishu-cc/shared";

export interface PairingConfig {
  codeTtl: number;
  maxAttempts: number;
}

export type RedeemResult =
  | { kind: "ok"; user: User; session: Session; token: string }
  | { kind: "not_found" }
  | { kind: "expired" }
  | { kind: "max_attempts" };

export class PairingService {
  constructor(private db: DatabaseBackend, private config: PairingConfig) {}

  async createPairing(input: { ccSessionId: string | null; ccCwd: string | null }): Promise<{ code: string; expiresAt: number }> {
    await this.db.cleanExpiredPairings(Date.now());
    const code = randomBytes(3).toString("hex");
    const expiresAt = Date.now() + this.config.codeTtl * 1000;
    await this.db.createPairing({ code, ccSessionId: input.ccSessionId, ccCwd: input.ccCwd, expiresAt });
    return { code, expiresAt };
  }

  async redeemPairing(code: string, openId: string): Promise<RedeemResult> {
    const pairing = await this.db.getPairing(code);
    if (!pairing) return { kind: "not_found" };
    if (pairing.expiresAt < Date.now()) {
      await this.db.deletePairing(code);
      return { kind: "expired" };
    }
    if (pairing.attempts >= this.config.maxAttempts) {
      await this.db.deletePairing(code);
      return { kind: "max_attempts" };
    }
    await this.db.incrementPairingAttempts(code);

    let user = await this.db.getUserByOpenId(openId);
    if (!user) {
      const token = randomBytes(32).toString("hex");
      user = await this.db.createUser(openId, token);
    } else {
      await this.db.touchUser(openId);
    }

    const session = await this.db.createSession({
      id: randomUUID(),
      userOpenId: openId,
      ccSessionId: pairing.ccSessionId,
      ccCwd: pairing.ccCwd,
      status: "pending_thread",
    });

    await this.db.deletePairing(code);
    return { kind: "ok", user, session, token: user.token };
  }
}
