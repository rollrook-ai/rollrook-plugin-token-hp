import "@rollrook-ai/sdk/theme.css";
import "./readings.css";
import "./panel.css";
import { SegmentDisplay, events, theme, ui, usage } from "@rollrook-ai/sdk";
import type { UsageAccount, UsageLimit, UsageSnapshot } from "@rollrook-ai/sdk";
import manifest from "../rollrook-plugin.json";
import { Readings } from "./readings.js";
import { TokenHp } from "./token-hp.js";

if (import.meta.env.DEV) {
    const { MockHost } = await import("@rollrook-ai/sdk/mock");
    MockHost.install({ manifest });
}

/**
 * Token HP in the dock, as RollRook's own panel draws it: each code agent
 * account under its agent's mark, name and plan, with a live, stale or
 * no-signal badge, and for each limit a propellant gauge, the share left and
 * the countdown to its reset; accounts side by side as the width allows, a
 * hairline between them, and a button that reads the limits again.
 */
class TokenHpPanel {
    static readonly DIGIT_HEIGHT = 9;
    static readonly MARK_SIDE = 24;
    /** The narrowest an account's column grows, and the widest. */
    static readonly COLUMN_MIN_WIDTH = 260;
    static readonly COLUMN_MAX_WIDTH = 380;
    /** The room on each side of the hairline between two accounts side by side. */
    static readonly COLUMN_GAP = 16;
    static readonly MINUTE_MS = 60_000;

    private snapshot: UsageSnapshot = { list_accounts: [], is_refreshing: false, next_refresh_at: undefined };
    private readonly map_fractions = new Map<string, number>();
    private readonly map_criticals = new Map<string, boolean>();
    private minute_timer: ReturnType<typeof setTimeout> | undefined = undefined;
    private width = 0;
    private readonly accounts = TokenHpPanel.element("accounts");
    private readonly empty = TokenHpPanel.element("empty");
    private readonly refresh_button = TokenHpPanel.element("refresh");
    private readonly refresh_icon = TokenHpPanel.element("refresh-icon");
    private readonly refresh_text = TokenHpPanel.element("refresh-text");
    private readonly countdown_width = new SegmentDisplay({ digit_height: TokenHpPanel.DIGIT_HEIGHT }).width_of(TokenHp.WIDEST_COUNTDOWN);

    async start(): Promise<void> {
        theme.follow();
        this.refresh_icon.innerHTML = Readings.REFRESH_ICON;
        this.refresh_button.addEventListener("click", () => {
            usage.refresh().catch((err: unknown) => console.error(err));
        });
        TokenHpPanel.element("open-settings").addEventListener("click", () => {
            ui.open_settings("code_agents").catch((err: unknown) => console.error(err));
        });
        events.on("usage.changed", (snapshot: UsageSnapshot) => {
            this.snapshot = snapshot;
            this.render();
        });
        events.on("visibility", (change) => {
            if (change.is_shown) {
                this.render();
            }
        });
        new ResizeObserver(() => {
            const width = this.accounts.clientWidth;
            if (width !== this.width) {
                this.width = width;
                this.render();
            }
        }).observe(this.accounts);
        this.snapshot = await usage.list();
        this.render();
    }

    private render(): void {
        const now = new Date();
        this.refresh_button.classList.toggle("is-spinning", this.snapshot.is_refreshing);
        this.refresh_text.textContent = TokenHp.next_refresh_text(this.snapshot, now);
        this.empty.hidden = this.snapshot.list_accounts.length > 0;
        const column_count = this.column_count();
        const column_width = this.column_width(column_count);
        const list_rows: HTMLElement[] = [];
        for (let start = 0; start < this.snapshot.list_accounts.length; start += column_count) {
            if (list_rows.length > 0) {
                const separator = document.createElement("div");
                separator.className = "row-separator";
                list_rows.push(separator);
            }
            const row = document.createElement("div");
            row.className = "account-row";
            this.snapshot.list_accounts.slice(start, start + column_count).forEach((account: UsageAccount, index: number) => {
                if (index > 0) {
                    const separator = document.createElement("div");
                    separator.className = "column-separator";
                    row.append(separator);
                }
                const block = this.account_block(account, now);
                block.style.width = `${column_width}px`;
                row.append(block);
            });
            list_rows.push(row);
        }
        this.accounts.replaceChildren(...list_rows);
        this.schedule_minute(now);
    }

    private column_count(): number {
        const room = TokenHpPanel.COLUMN_MIN_WIDTH + 2 * TokenHpPanel.COLUMN_GAP + 1;
        return Math.max(1, Math.floor((this.width + 2 * TokenHpPanel.COLUMN_GAP + 1) / room));
    }

    private column_width(column_count: number): number {
        const width = (this.width - (column_count - 1) * (2 * TokenHpPanel.COLUMN_GAP + 1)) / column_count;
        return Math.min(Math.max(width, 0), TokenHpPanel.COLUMN_MAX_WIDTH);
    }

    private account_block(account: UsageAccount, now: Date): HTMLElement {
        const block = document.createElement("section");
        block.className = "account";
        block.classList.toggle("is-faded", TokenHp.is_faded(account, now));
        const head = document.createElement("div");
        head.className = "account-head";
        const text = document.createElement("div");
        text.className = "account-text";
        const title_line = document.createElement("div");
        title_line.className = "account-title";
        const title = document.createElement("span");
        title.className = "account-agent";
        title.textContent = TokenHp.harness_title(account.harness);
        title_line.append(title);
        if (account.plan !== undefined) {
            title_line.append(Readings.tag(TokenHp.plan_text(account.plan)));
        }
        const detail = document.createElement("div");
        detail.className = "account-detail";
        if (account.signed_in_as !== undefined) {
            const signed_in = document.createElement("span");
            signed_in.className = "account-signed-in";
            signed_in.textContent = account.signed_in_as;
            detail.append(signed_in);
        }
        if (account.is_default && this.snapshot.list_accounts.length > 1) {
            const play = document.createElement("span");
            play.className = "default-icon";
            play.innerHTML = Readings.PLAY_ICON;
            const label = document.createElement("span");
            label.textContent = "default";
            detail.append(play, label);
        }
        text.append(title_line, detail);
        head.append(Readings.mark(account.harness, TokenHpPanel.MARK_SIDE), text, this.status_badge(account, now));
        block.append(head);
        if (TokenHp.has_usage(account)) {
            for (const limit of account.list_limits) {
                block.append(this.limit_row(account, limit, now));
            }
        }
        return block;
    }

    private status_badge(account: UsageAccount, now: Date): HTMLElement {
        const status = TokenHp.status(account, now);
        const badge = document.createElement("span");
        badge.className = `status is-${status.tone.replace("_", "-")}`;
        badge.title = status.help;
        const dot = document.createElement("span");
        dot.className = "status-dot";
        const text = document.createElement("span");
        text.textContent = status.text;
        badge.append(dot, text);
        return badge;
    }

    private limit_row(account: UsageAccount, limit: UsageLimit, now: Date): HTMLElement {
        const reading = TokenHp.reading(limit, now);
        const key = `${TokenHp.account_key(account)}|${limit.id}`;
        const row = document.createElement("div");
        row.className = "limit";
        const was_critical = this.map_criticals.get(key) ?? reading.is_critical;
        row.classList.toggle("is-critical", was_critical);
        if (was_critical !== reading.is_critical) {
            requestAnimationFrame(() => requestAnimationFrame(() => row.classList.toggle("is-critical", reading.is_critical)));
        }
        this.map_criticals.set(key, reading.is_critical);
        row.classList.toggle("is-exhausted", reading.is_exhausted);
        row.title = reading.help;
        const title = document.createElement("span");
        title.className = "limit-title spent";
        title.textContent = limit.title;
        const gauge = Readings.gauge({
            reading,
            previous_fraction: this.map_fractions.get(key),
            width: undefined,
        });
        gauge.classList.add("spent");
        const percent = document.createElement("span");
        percent.className = "limit-percent spent";
        percent.textContent = reading.percent_text;
        const countdown = document.createElement("span");
        countdown.className = "limit-countdown";
        countdown.style.width = `${this.countdown_width.toFixed(2)}px`;
        countdown.append(new SegmentDisplay({ digit_height: TokenHpPanel.DIGIT_HEIGHT }).render(reading.countdown));
        row.append(title, gauge, percent, countdown);
        this.map_fractions.set(key, reading.remaining_fraction);
        return row;
    }

    private schedule_minute(now: Date): void {
        clearTimeout(this.minute_timer);
        this.minute_timer = setTimeout(
            () => this.render(),
            TokenHpPanel.MINUTE_MS - (now.getTime() % TokenHpPanel.MINUTE_MS) + 20,
        );
    }

    private static element(id: string): HTMLElement {
        const found = document.getElementById(id);
        if (found === null) {
            throw new Error(`the page has no #${id}`);
        }
        return found;
    }
}

await new TokenHpPanel().start();
