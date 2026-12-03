import type { UsageAccount, UsageLimit } from "@rollrook-ai/sdk";
import { describe, expect, it } from "vitest";
import { TokenHp } from "../src/token-hp.js";

const NOW = new Date("2026-12-03T10:00:00Z");

const limit = (used_percent: number, resets_at: Date | undefined, severity: UsageLimit["severity"] = "normal"): UsageLimit => ({
    id: "5h",
    title: "5h",
    used_percent,
    resets_at,
    severity,
});

const account = (fields: Partial<UsageAccount>): UsageAccount => ({
    harness: "claude",
    signed_in_as: "dev@example.com",
    plan: "max",
    is_default: true,
    error: undefined,
    fetched_at: NOW,
    list_limits: [],
    ...fields,
});

describe("TokenHp", () => {
    it("counts down to a reset as RollRook does", () => {
        expect(TokenHp.countdown_text(new Date(NOW.getTime() + 263 * 60_000), NOW)).toBe("T-04:23");
        expect(TokenHp.countdown_text(new Date(NOW.getTime() + 36 * 3_600_000), NOW)).toBe("T-1d12");
        expect(TokenHp.countdown_text(undefined, NOW)).toBe("T-----");
    });

    it("reads a limit as full once its reset has passed", () => {
        const reading = TokenHp.reading(limit(100, new Date(NOW.getTime() - 1000), "critical"), NOW);
        expect(reading.remaining_fraction).toBe(1);
        expect(reading.is_used_up).toBe(false);
        expect(reading.countdown).toBe("T-----");
    });

    it("marks limits running out and used up", () => {
        const used_up = TokenHp.reading(limit(100, new Date(NOW.getTime() + 60_000)), NOW);
        expect(used_up.is_used_up).toBe(true);
        expect(used_up.is_critical).toBe(true);
        expect(used_up.is_exhausted).toBe(true);
        expect(TokenHp.gauge_tone(0.2, "normal")).toBe("low");
        expect(TokenHp.gauge_tone(0.6, "warning")).toBe("low");
        expect(TokenHp.gauge_tone(0.6, "critical")).toBe("critical");
        expect(TokenHp.gauge_tone(0.6, "normal")).toBe("normal");
    });

    it("tells an account's status", () => {
        expect(TokenHp.status(account({}), NOW).text).toBe("Live");
        expect(TokenHp.status(account({ fetched_at: new Date(NOW.getTime() - 1_000_000) }), NOW).text).toBe("Stale");
        expect(TokenHp.status(account({ fetched_at: undefined, error: "signed out" }), NOW)).toEqual({
            tone: "no_signal",
            text: "No signal",
            help: "signed out",
        });
        expect(TokenHp.status(account({ fetched_at: undefined }), NOW).text).toBe("Acquiring");
    });

    it("says when the limits are read next", () => {
        const snapshot = { list_accounts: [], is_refreshing: false, next_refresh_at: new Date(NOW.getTime() + 150_000) };
        expect(TokenHp.next_refresh_text(snapshot, NOW)).toBe("Next in 3m");
        expect(TokenHp.next_refresh_text({ ...snapshot, is_refreshing: true }, NOW)).toBe("Syncing");
    });

    it("names an account and its plan", () => {
        expect(TokenHp.account_name(account({ signed_in_as: undefined, harness: "agy" }))).toBe("Antigravity");
        expect(TokenHp.plan_text("max")).toBe("Max");
    });
});
