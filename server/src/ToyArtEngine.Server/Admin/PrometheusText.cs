using System.Globalization;
using System.Text;

namespace ToyArtEngine.Server.Admin;

/// <summary>How a metric family renders in the Prometheus text format.</summary>
internal enum MetricKind
{
    /// <summary>A cumulative sum; the name ends in <c>_total</c>.</summary>
    Counter,

    /// <summary>A value that goes up and down.</summary>
    Gauge,

    /// <summary>A histogram as a summary with <c>_count</c> and <c>_sum</c> only.</summary>
    Summary,
}

/// <summary>One time series of a family: its labels and value (for a summary: sum and count).</summary>
/// <param name="Labels">Label name and value pairs, sorted by name.</param>
/// <param name="Value">The value (a summary's sum).</param>
/// <param name="Count">A summary's count; 0 otherwise.</param>
internal sealed record MetricSeries(IReadOnlyList<KeyValuePair<string, string>> Labels, double Value, long Count = 0);

/// <summary>One metric family: a Prometheus name, help text, kind and its series.</summary>
/// <param name="Name">The Prometheus name (already with unit suffix and, for counters, <c>_total</c>).</param>
/// <param name="Help">The help text.</param>
/// <param name="Kind">How it renders.</param>
/// <param name="Series">Its series.</param>
internal sealed record MetricFamily(string Name, string Help, MetricKind Kind, IReadOnlyList<MetricSeries> Series);

/// <summary>
/// Renders metric families as Prometheus text exposition format 0.0.4 (M17 contract §8): families
/// sorted by name, series by label set, so the output is stable; <c># HELP</c> and <c># TYPE</c> for
/// every family; label values escaped per the format.
/// </summary>
internal static class PrometheusText
{
    /// <summary>The content type of the answer.</summary>
    public const string ContentType = "text/plain; version=0.0.4; charset=utf-8";

    /// <summary>The Prometheus name of an instrument: dots and other invalid characters become <c>_</c>, then the unit suffix, then <c>_total</c> for counters.</summary>
    /// <param name="instrumentName">The instrument name, e.g. <c>toyart.room.tick.duration</c>.</param>
    /// <param name="unit">The instrument unit (<c>ms</c>, <c>By</c>, <c>s</c>, <c>{room}</c>, …), or null.</param>
    /// <param name="kind">The family kind.</param>
    /// <returns>For example <c>toyart_room_tick_duration_ms</c>.</returns>
    public static string NameOf(string instrumentName, string? unit, MetricKind kind)
    {
        ArgumentNullException.ThrowIfNull(instrumentName);
        var name = SanitizeName(instrumentName);
        var suffix = unit switch
        {
            "ms" => "_ms",
            "By" => "_bytes",
            "s" => "_seconds",
            _ => "",
        };
        if (suffix.Length > 0 && !name.EndsWith(suffix, StringComparison.Ordinal))
        {
            name += suffix;
        }

        if (kind == MetricKind.Counter && !name.EndsWith("_total", StringComparison.Ordinal))
        {
            name += "_total";
        }

        return name;
    }

    /// <summary>A valid metric or label name: <c>[a-zA-Z_:][a-zA-Z0-9_:]*</c>, other characters replaced by <c>_</c>.</summary>
    /// <param name="name">The raw name.</param>
    /// <returns>The sanitized name.</returns>
    public static string SanitizeName(string name)
    {
        ArgumentNullException.ThrowIfNull(name);
        var builder = new StringBuilder(name.Length + 1);
        foreach (var character in name)
        {
            builder.Append(char.IsAsciiLetterOrDigit(character) || character is '_' or ':' ? character : '_');
        }

        if (builder.Length == 0 || char.IsAsciiDigit(builder[0]))
        {
            builder.Insert(0, '_');
        }

        return builder.ToString();
    }

    /// <summary>Renders <paramref name="families"/>.</summary>
    /// <param name="families">The families (any order).</param>
    /// <returns>The exposition text; every line ends with <c>\n</c>.</returns>
    public static string Render(IEnumerable<MetricFamily> families)
    {
        ArgumentNullException.ThrowIfNull(families);
        var text = new StringBuilder();
        foreach (var family in families.OrderBy(family => family.Name, StringComparer.Ordinal))
        {
            text.Append("# HELP ").Append(family.Name).Append(' ').Append(EscapeHelp(family.Help)).Append('\n');
            text.Append("# TYPE ").Append(family.Name).Append(' ').Append(TypeOf(family.Kind)).Append('\n');
            foreach (var (labels, series) in family.Series
                .Select(series => (Labels: FormatLabels(series.Labels), Series: series))
                .OrderBy(entry => entry.Labels, StringComparer.Ordinal))
            {
                if (family.Kind == MetricKind.Summary)
                {
                    AppendSample(text, family.Name + "_count", labels, series.Count);
                    AppendSample(text, family.Name + "_sum", labels, series.Value);
                }
                else
                {
                    AppendSample(text, family.Name, labels, series.Value);
                }
            }
        }

        return text.ToString();
    }

    /// <summary>A label value escaped per the format: backslash, double quote and line feed.</summary>
    /// <param name="value">The raw value.</param>
    /// <returns>The escaped value.</returns>
    public static string EscapeLabelValue(string value)
    {
        ArgumentNullException.ThrowIfNull(value);
        return value.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("\"", "\\\"", StringComparison.Ordinal)
            .Replace("\n", "\\n", StringComparison.Ordinal);
    }

    /// <summary>A number as the format writes it (invariant, round-trip, <c>NaN</c>, <c>+Inf</c>, <c>-Inf</c>).</summary>
    /// <param name="value">The value.</param>
    /// <returns>The text.</returns>
    public static string FormatValue(double value) => value switch
    {
        double.PositiveInfinity => "+Inf",
        double.NegativeInfinity => "-Inf",
        _ when double.IsNaN(value) => "NaN",
        _ => value.ToString("R", CultureInfo.InvariantCulture),
    };

    private static void AppendSample(StringBuilder text, string name, string labels, double value) =>
        text.Append(name).Append(labels).Append(' ').Append(FormatValue(value)).Append('\n');

    private static string FormatLabels(IReadOnlyList<KeyValuePair<string, string>> labels)
    {
        if (labels.Count == 0)
        {
            return "";
        }

        return "{" + string.Join(",", labels.Select(label => SanitizeName(label.Key) + "=\"" + EscapeLabelValue(label.Value) + "\"")) + "}";
    }

    private static string EscapeHelp(string help) =>
        help.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("\n", "\\n", StringComparison.Ordinal);

    private static string TypeOf(MetricKind kind) => kind switch
    {
        MetricKind.Counter => "counter",
        MetricKind.Summary => "summary",
        _ => "gauge",
    };
}
