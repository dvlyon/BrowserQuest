/** One line of a metric: its labels, if it has any, and its value. */
interface Sample {
    labels?: Record<string, string>;
    value: number;
}

/** A number the server tells about itself, as Prometheus reads it. */
export interface Metric {
    name: string;
    help: string;
    /** A counter only goes up; a gauge goes up and down. */
    type: "counter" | "gauge";
    samples: Sample[];
}

const escapeLabel = (value: string): string => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

/** Writes metrics in the Prometheus text format. */
export function formatMetrics(metrics: Metric[]): string {
    const lines: string[] = [];

    for(const { name, help, type, samples } of metrics) {
        lines.push("# HELP " + name + " " + help, "# TYPE " + name + " " + type);
        for(const { labels, value } of samples) {
            const pairs = Object.entries(labels ?? {}).map(([label, text]) => label + '="' + escapeLabel(text) + '"');

            lines.push(name + (pairs.length > 0 ? "{" + pairs.join(",") + "}" : "") + " " + value);
        }
    }
    return lines.join("\n") + "\n";
}
