import type { AgentHarness, UsageAccount, UsageLimit, UsageSeverity, UsageSnapshot } from "@rollrook-ai/sdk";

/** How a limit's gauge is filled: ink while plenty is left, caution when low, red when running out. */
export type GaugeTone = "normal" | "low" | "critical";

/** The dot of an account's status. */
export type StatusTone = "live" | "stale" | "no_signal" | "acquiring";

/** A limit as Token HP shows it at one moment. */
export interface LimitReading {
    /** How much is left, 0 to 1; full once its reset has passed. */
    remaining_fraction: number;
    /** The severity to draw with: normal once the reset has passed. */
    severity: UsageSeverity;
    /** Whether it is running out: its last tenth left, or RollRook says so. */
    is_critical: boolean;
    /** Whether under half a percent is left, so its name, gauge and percent fade. */
    is_exhausted: boolean;
    /** Whether it is used up, so the footbar shows it as limited until its reset. */
    is_used_up: boolean;
    /** The countdown to its reset, as "T-04:23", "T-1d12" or "T-----". */
    countdown: string;
    /** "N%" left. */
    percent_text: string;
    /** What its tooltip says. */
    help: string;
}

/** An account's status as its badge shows it. */
export interface AccountStatus {
    tone: StatusTone;
    text: string;
    help: string;
}

/**
 * The code agent accounts' plan limits as RollRook's Token HP reads them:
 * what is left of each limit, how close it is to running out, the countdown
 * to its reset, and whether an account's reading is live.
 */
export class TokenHp {
    /** Each code agent's name. */
    static readonly map_harness_titles: Record<AgentHarness, string> = {
        claude: "Claude Code",
        codex: "Codex",
        agy: "Antigravity",
    };

    /** How old a reading may get before it shows as stale. */
    static readonly STALE_AGE_MS = 900_000;
    /** Below this much left, under half a percent, a limit counts as used up for fading. */
    static readonly EXHAUSTED_FRACTION = 0.005;
    /** At or below this much left, a gauge turns to the caution ink. */
    static readonly LOW_FRACTION = 0.25;
    /** At or below this much left, a gauge turns red. */
    static readonly CRITICAL_FRACTION = 0.1;
    /** The widest countdown, which sets the countdown column's width. */
    static readonly WIDEST_COUNTDOWN = "T-88:88";
    /** The countdown of a limit with no reset ahead. */
    static readonly NO_COUNTDOWN = "T-----";

    private static readonly MINUTE_MS = 60_000;
    private static readonly HOURS_PER_DAY = 24;
    private static readonly reset_formatter = new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
    });

    /**
     * @param harness - a code agent
     * @returns its name, as "Claude Code"
     */
    static harness_title(harness: AgentHarness): string {
        return TokenHp.map_harness_titles[harness];
    }

    /**
     * Who an account is signed in as, or its code agent's name when that is not known.
     *
     * @param account - the account
     * @returns the name to show
     */
    static account_name(account: UsageAccount): string {
        return account.signed_in_as ?? TokenHp.harness_title(account.harness);
    }

    /**
     * @param plan - a plan as RollRook reports it, as "max"
     * @returns it capitalized, as "Max"
     */
    static plan_text(plan: string): string {
        return plan.replace(/\b\w/g, (letter: string) => letter.toUpperCase());
    }

    /**
     * @param account - an account
     * @returns whether it has ever been read
     */
    static has_usage(account: UsageAccount): boolean {
        return account.fetched_at !== undefined;
    }

    /**
     * @param account - an account
     * @param now - the time now
     * @returns whether its last reading is too old to trust
     */
    static is_stale(account: UsageAccount, now: Date): boolean {
        return account.fetched_at !== undefined && now.getTime() - account.fetched_at.getTime() > TokenHp.STALE_AGE_MS;
    }

    /**
     * @param account - an account
     * @param now - the time now
     * @returns whether it shows faded: its reading stale, or never read and failing
     */
    static is_faded(account: UsageAccount, now: Date): boolean {
        return TokenHp.is_stale(account, now) || (!TokenHp.has_usage(account) && account.error !== undefined);
    }

    /**
     * @param account - an account
     * @param now - the time now
     * @returns its status badge
     */
    static status(account: UsageAccount, now: Date): AccountStatus {
        const has_usage = TokenHp.has_usage(account);
        const is_stale = TokenHp.is_stale(account, now);
        let tone: StatusTone = "acquiring";
        let text = "Acquiring";
        if (account.error !== undefined && (!has_usage || is_stale)) {
            tone = "no_signal";
            text = "No signal";
        } else if (is_stale) {
            tone = "stale";
            text = "Stale";
        } else if (has_usage) {
            tone = "live";
            text = "Live";
        }
        return { tone, text, help: account.error ?? text };
    }

    /**
     * @param limit - a limit
     * @returns how much of it is left, 0 to 1
     */
    static remaining_fraction(limit: UsageLimit): number {
        return Math.min(Math.max(1 - limit.used_percent / 100, 0), 1);
    }

    /**
     * Read a limit at a moment.
     *
     * @param limit - the limit
     * @param now - the moment
     * @returns what Token HP shows of it
     */
    static reading(limit: UsageLimit, now: Date): LimitReading {
        const is_reset = limit.resets_at !== undefined && limit.resets_at.getTime() <= now.getTime();
        const remaining_fraction = is_reset ? 1 : TokenHp.remaining_fraction(limit);
        const severity: UsageSeverity = is_reset ? "normal" : limit.severity;
        const resets_at = is_reset ? undefined : limit.resets_at;
        const reset_help = limit.resets_at === undefined ? "" : `, resets ${TokenHp.reset_formatter.format(limit.resets_at)}`;
        return {
            remaining_fraction,
            severity,
            is_critical: !is_reset && TokenHp.is_critical(remaining_fraction, limit.severity),
            is_exhausted: !is_reset && remaining_fraction <= TokenHp.EXHAUSTED_FRACTION,
            is_used_up: !is_reset && limit.used_percent >= 100,
            countdown: TokenHp.countdown_text(resets_at, now),
            percent_text: `${Math.round(remaining_fraction * 100)}%`,
            help: `${limit.title}: ${Math.floor(TokenHp.remaining_fraction(limit) * 100)}% left${reset_help}`,
        };
    }

    /**
     * @param remaining_fraction - how much is left
     * @param severity - what RollRook says of it
     * @returns whether it is running out
     */
    static is_critical(remaining_fraction: number, severity: UsageSeverity): boolean {
        return remaining_fraction <= TokenHp.CRITICAL_FRACTION || severity === "critical";
    }

    /**
     * @param remaining_fraction - how much is left
     * @param severity - what RollRook says of it
     * @returns how its gauge is filled
     */
    static gauge_tone(remaining_fraction: number, severity: UsageSeverity): GaugeTone {
        if (TokenHp.is_critical(remaining_fraction, severity)) {
            return "critical";
        }
        if (remaining_fraction <= TokenHp.LOW_FRACTION || severity === "warning") {
            return "low";
        }
        return "normal";
    }

    /**
     * The countdown to a reset, as "T-04:23" within a day and "T-1d12" beyond.
     *
     * @param resets_at - the reset, or undefined for none ahead
     * @param now - the time now
     * @returns the countdown
     */
    static countdown_text(resets_at: Date | undefined, now: Date): string {
        if (resets_at === undefined) {
            return TokenHp.NO_COUNTDOWN;
        }
        const minutes = Math.max(Math.trunc((resets_at.getTime() - now.getTime()) / TokenHp.MINUTE_MS), 0);
        const hours = Math.trunc(minutes / 60);
        if (hours < TokenHp.HOURS_PER_DAY) {
            return `T-${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
        }
        return `T-${Math.trunc(hours / TokenHp.HOURS_PER_DAY)}d${String(hours % TokenHp.HOURS_PER_DAY).padStart(2, "0")}`;
    }

    /**
     * When the limits are read next, as the refresh button says it.
     *
     * @param snapshot - the limits as last read
     * @param now - the time now
     * @returns "Next in 4m", or "Syncing" while a read runs
     */
    static next_refresh_text(snapshot: UsageSnapshot, now: Date): string {
        if (snapshot.is_refreshing || snapshot.next_refresh_at === undefined) {
            return "Syncing";
        }
        const minutes = Math.max(Math.ceil((snapshot.next_refresh_at.getTime() - now.getTime()) / TokenHp.MINUTE_MS), 1);
        return `Next in ${minutes}m`;
    }

    /**
     * The accounts the footbar rolls through: those with limits read.
     *
     * @param snapshot - the limits as last read
     * @returns the accounts, in RollRook's order
     */
    static ticker_accounts(snapshot: UsageSnapshot): UsageAccount[] {
        return snapshot.list_accounts.filter((account: UsageAccount) => account.list_limits.length > 0);
    }

    /**
     * @param account - an account
     * @returns a key that stays the same across readings
     */
    static account_key(account: UsageAccount): string {
        return `${account.harness}|${account.signed_in_as ?? ""}|${account.is_default ? "default" : ""}`;
    }
}
