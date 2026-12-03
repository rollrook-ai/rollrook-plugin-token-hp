import { SegmentDisplay, assets } from "@rollrook-ai/sdk";
import type { AgentHarness } from "@rollrook-ai/sdk";
import { TokenHp } from "./token-hp.js";
import type { LimitReading } from "./token-hp.js";

/** How a propellant gauge is drawn. */
export interface GaugeOptions {
    reading: LimitReading;
    /** What it showed last, to drain or fill from; undefined to show it at once. */
    previous_fraction: number | undefined;
    /** A fixed width in CSS pixels; undefined to take the room given. */
    width: number | undefined;
}

/** How a used-up limit is drawn. */
export interface LimitedOptions {
    title: string;
    reading: LimitReading;
    /** The width its striped gauge takes, as the other gauges' beside it. */
    gauge_width: number;
    /** The countdown's digit height. */
    digit_height: number;
}

/**
 * The parts Token HP draws its readings with, as RollRook draws them: a
 * code agent's mark, a plan's tag, a propellant gauge and a limit used up.
 */
export class Readings {
    /** Lucide's `refresh-cw`, as RollRook's refresh button shows it. */
    static readonly REFRESH_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>`;
    /** Lucide's `play`, marking an agent's default account. */
    static readonly PLAY_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/></svg>`;

    /**
     * @param harness - the code agent
     * @param side - the mark's side in CSS pixels
     * @returns its mark
     */
    static mark(harness: AgentHarness, side: number): HTMLImageElement {
        const image = document.createElement("img");
        image.className = "agent-mark";
        image.src = assets.harness(harness);
        image.alt = TokenHp.harness_title(harness);
        image.title = TokenHp.harness_title(harness);
        image.width = side;
        image.height = side;
        image.style.borderRadius = `${side * 0.24}px`;
        return image;
    }

    /**
     * @param text - the tag's text
     * @returns a small outlined tag, as a plan's name
     */
    static tag(text: string): HTMLElement {
        const tag = document.createElement("span");
        tag.className = "info-tag";
        tag.textContent = text;
        return tag;
    }

    /**
     * A thin tank drained from the right as the limit is used, marked at each
     * quarter, ink while plenty is left, caution when a quarter is left and
     * red at the last tenth or when RollRook warns.
     *
     * @param options - the reading, what the gauge showed before and its width
     * @returns the gauge
     */
    static gauge(options: GaugeOptions): HTMLElement {
        const gauge = document.createElement("span");
        gauge.className = "gauge";
        if (options.width !== undefined) {
            gauge.style.width = `${options.width}px`;
        }
        const fill = document.createElement("span");
        fill.className = `gauge-fill is-${TokenHp.gauge_tone(options.reading.remaining_fraction, options.reading.severity)}`;
        const target = `${options.reading.remaining_fraction * 100}%`;
        if (options.previous_fraction === undefined || options.previous_fraction === options.reading.remaining_fraction) {
            fill.style.width = target;
        } else {
            fill.style.width = `${options.previous_fraction * 100}%`;
            requestAnimationFrame(() => requestAnimationFrame(() => {
                fill.style.width = target;
            }));
        }
        gauge.append(fill);
        for (const mark of [25, 50, 75]) {
            const line = document.createElement("span");
            line.className = "gauge-mark";
            line.style.left = `${mark}%`;
            gauge.append(line);
        }
        return gauge;
    }

    /**
     * A limit used up, as the footbar shows it: a red glow breathing behind
     * it, its gauge turned to warning stripes sliding along, "Limited" for its
     * percent and the countdown to its reset in red.
     *
     * @param options - the limit's title, its reading and the gauge's width
     * @returns the reading
     */
    static limited(options: LimitedOptions): HTMLElement {
        const pill = document.createElement("span");
        pill.className = "limited";
        pill.title = `${options.title} is used up; it comes back when the countdown ends`;
        const title = document.createElement("span");
        title.className = "limited-title";
        title.textContent = options.title;
        const stripes = document.createElement("span");
        stripes.className = "limited-stripes";
        stripes.style.width = `${options.gauge_width}px`;
        const text = document.createElement("span");
        text.className = "limited-text";
        text.textContent = "Limited";
        const countdown = new SegmentDisplay({ digit_height: options.digit_height }).render(options.reading.countdown);
        countdown.classList.add("is-red");
        pill.append(title, stripes, text, countdown);
        return pill;
    }
}
