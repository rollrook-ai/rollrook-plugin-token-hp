import "@rollrook-ai/sdk/theme.css";
import "./readings.css";
import "./ticker.css";
import { SegmentDisplay, events, theme, ui, usage } from "@rollrook-ai/sdk";
import type { UsageAccount, UsageLimit, UsageSnapshot } from "@rollrook-ai/sdk";
import manifest from "../rollrook-plugin.json";
import { Readings } from "./readings.js";
import { TokenHp } from "./token-hp.js";

if (import.meta.env.DEV) {
    const { MockHost } = await import("@rollrook-ai/sdk/mock");
    MockHost.install({ manifest });
}

/** One way to lay an account out along the footbar, from the fullest to the barest. */
export interface TickerLayout {
    gauge_width: number;
    is_name_shortened: boolean;
    shows_countdown: boolean;
    limit_count: number;
}

/**
 * Token HP along the footbar, as RollRook's own ticker draws it: one account
 * at a time, its agent's mark, who it is and its plan, then each limit's
 * gauge, share left and countdown, rolling up to the next account every few
 * seconds and holding still under the pointer. When room runs short the
 * gauges narrow first, then the name gives way, then the countdowns go, then
 * the last limits. A click opens Token HP in the dock.
 */
class TokenTicker {
    static readonly INTERVAL_MS = 4000;
    static readonly DIGIT_HEIGHT = 8;
    static readonly MARK_SIDE = 13;
    /** The gauges' widths to try, widest first. */
    static readonly LIST_GAUGE_WIDTHS = [46, 34, 24, 16];
    static readonly SMALLEST_GAUGE_WIDTH = 16;
    /** The widest an account's name runs once it has to give way. */
    static readonly SHORTENED_NAME_WIDTH = 110;
    static readonly PANEL_VIEW_ID = "panel";
    static readonly ROLL_MS = 450;
    static readonly ROLL_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
    static readonly MINUTE_MS = 60_000;
    /** The room the footbar keeps on each side of the ticker. */
    static readonly PADDING = 14;

    private snapshot: UsageSnapshot = { list_accounts: [], is_refreshing: false, next_refresh_at: undefined };
    private index = 0;
    private is_hovered = false;
    private shown_key: string | undefined = undefined;
    private roll_timer: ReturnType<typeof setInterval> | undefined = undefined;
    private minute_timer: ReturnType<typeof setTimeout> | undefined = undefined;
    private readonly root = TokenTicker.element("ticker");
    private readonly measure = TokenTicker.element("measure");

    async start(): Promise<void> {
        theme.follow();
        this.root.addEventListener("click", () => this.open_panel());
        this.root.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                this.open_panel();
            }
        });
        this.root.addEventListener("pointerenter", () => {
            this.is_hovered = true;
        });
        this.root.addEventListener("pointerleave", () => {
            this.is_hovered = false;
        });
        events.on("usage.changed", (snapshot: UsageSnapshot) => {
            this.snapshot = snapshot;
            this.render(false);
        });
        events.on("visibility", (change) => {
            if (change.is_shown) {
                this.render(false);
            }
        });
        new ResizeObserver(() => this.render(false)).observe(this.root);
        this.roll_timer = setInterval(() => this.roll(), TokenTicker.INTERVAL_MS);
        this.snapshot = await usage.list();
        this.render(false);
    }

    private roll(): void {
        const count = TokenHp.ticker_accounts(this.snapshot).length;
        if (this.is_hovered || count < 2 || document.hidden) {
            return;
        }
        this.index = (this.index + 1) % count;
        this.render(true);
    }

    private render(is_rolling: boolean): void {
        const now = new Date();
        const list_accounts = TokenHp.ticker_accounts(this.snapshot);
        this.schedule_minute(now);
        if (list_accounts.length === 0) {
            this.root.replaceChildren();
            this.shown_key = undefined;
            return;
        }
        const account = list_accounts[this.index % list_accounts.length];
        if (account === undefined) {
            return;
        }
        const row = this.fitting_row(account, now);
        const key = TokenHp.account_key(account);
        const previous = this.root.firstElementChild;
        if (!is_rolling || previous === null || key === this.shown_key) {
            this.root.replaceChildren(row);
        } else {
            this.root.append(row);
            previous.classList.add("is-leaving");
            previous.animate(
                [{ transform: "translateY(0)", opacity: 1 }, { transform: "translateY(-100%)", opacity: 0 }],
                { duration: TokenTicker.ROLL_MS, easing: TokenTicker.ROLL_EASING },
            ).finished.then(() => previous.remove(), () => previous.remove());
            row.animate(
                [{ transform: "translateY(100%)", opacity: 0 }, { transform: "translateY(0)", opacity: 1 }],
                { duration: TokenTicker.ROLL_MS, easing: TokenTicker.ROLL_EASING },
            );
        }
        this.shown_key = key;
    }

    private fitting_row(account: UsageAccount, now: Date): HTMLElement {
        const room = this.root.clientWidth - 2 * TokenTicker.PADDING;
        let fallback: HTMLElement | undefined = undefined;
        for (const layout of TokenTicker.layouts(account.list_limits.length)) {
            const row = this.row(account, layout, now);
            this.measure.replaceChildren(row);
            const width = row.scrollWidth;
            this.measure.replaceChildren();
            fallback = row;
            if (width <= room) {
                return row;
            }
        }
        return fallback ?? document.createElement("div");
    }

    private row(account: UsageAccount, layout: TickerLayout, now: Date): HTMLElement {
        const row = document.createElement("div");
        row.className = "ticker-row";
        const who = document.createElement("span");
        who.className = "who";
        const name = document.createElement("span");
        name.className = "name";
        name.textContent = TokenHp.account_name(account);
        if (layout.is_name_shortened) {
            name.classList.add("is-shortened");
            name.style.maxWidth = `${TokenTicker.SHORTENED_NAME_WIDTH}px`;
            name.textContent = TokenTicker.middle_truncated(TokenHp.account_name(account));
        }
        who.append(Readings.mark(account.harness, TokenTicker.MARK_SIDE), name);
        if (account.plan !== undefined) {
            who.append(Readings.tag(TokenHp.plan_text(account.plan)));
        }
        row.append(who);
        for (const limit of account.list_limits.slice(0, layout.limit_count)) {
            row.append(this.limit_view(limit, layout, now));
        }
        return row;
    }

    private limit_view(limit: UsageLimit, layout: TickerLayout, now: Date): HTMLElement {
        const reading = TokenHp.reading(limit, now);
        if (reading.is_used_up) {
            return Readings.limited({
                title: limit.title,
                reading,
                gauge_width: layout.gauge_width,
                digit_height: TokenTicker.DIGIT_HEIGHT,
            });
        }
        const view = document.createElement("span");
        view.className = "limit";
        view.title = reading.help;
        const title = document.createElement("span");
        title.className = "limit-title";
        title.textContent = limit.title;
        const percent = document.createElement("span");
        percent.className = "limit-percent";
        percent.textContent = reading.percent_text;
        view.append(
            title,
            Readings.gauge({ reading, previous_fraction: undefined, width: layout.gauge_width }),
            percent,
        );
        if (layout.shows_countdown) {
            view.append(new SegmentDisplay({ digit_height: TokenTicker.DIGIT_HEIGHT }).render(reading.countdown));
        }
        return view;
    }

    private open_panel(): void {
        ui.open_view(TokenTicker.PANEL_VIEW_ID).catch((err: unknown) => console.error(err));
    }

    private schedule_minute(now: Date): void {
        clearTimeout(this.minute_timer);
        this.minute_timer = setTimeout(
            () => this.render(false),
            TokenTicker.MINUTE_MS - (now.getTime() % TokenTicker.MINUTE_MS) + 20,
        );
    }

    /**
     * The layouts to try, fullest first.
     *
     * @param limit_count - how many limits the account has
     * @returns the layouts
     */
    static layouts(limit_count: number): TickerLayout[] {
        const list_layouts: TickerLayout[] = TokenTicker.LIST_GAUGE_WIDTHS.map((gauge_width: number) => ({
            gauge_width,
            is_name_shortened: false,
            shows_countdown: true,
            limit_count,
        }));
        list_layouts.push({
            gauge_width: TokenTicker.SMALLEST_GAUGE_WIDTH,
            is_name_shortened: true,
            shows_countdown: true,
            limit_count,
        });
        for (let shown_count = limit_count; shown_count >= 1; shown_count -= 1) {
            list_layouts.push({
                gauge_width: TokenTicker.SMALLEST_GAUGE_WIDTH,
                is_name_shortened: true,
                shows_countdown: false,
                limit_count: shown_count,
            });
        }
        return list_layouts;
    }

    /** Shortens a name in its middle, as "dev.pers…@example.com", to fit the shortened width. */
    private static middle_truncated(text: string): string {
        const context = document.createElement("canvas").getContext("2d");
        if (context === null) {
            return text;
        }
        context.font = `600 10.5px ${getComputedStyle(document.body).fontFamily}`;
        if (context.measureText(text).width <= TokenTicker.SHORTENED_NAME_WIDTH) {
            return text;
        }
        let keep = text.length - 1;
        while (keep > 1) {
            const head = text.slice(0, Math.ceil(keep / 2));
            const tail = text.slice(text.length - Math.floor(keep / 2));
            const candidate = `${head}…${tail}`;
            if (context.measureText(candidate).width <= TokenTicker.SHORTENED_NAME_WIDTH) {
                return candidate;
            }
            keep -= 1;
        }
        return "…";
    }

    private static element(id: string): HTMLElement {
        const found = document.getElementById(id);
        if (found === null) {
            throw new Error(`the page has no #${id}`);
        }
        return found;
    }
}

await new TokenTicker().start();
