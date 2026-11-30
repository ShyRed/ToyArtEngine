using System.Globalization;
using System.Text;

namespace ToyArtEngine.Server.Documents;

/// <summary>
/// Canonical JSON (M04 §3.3 R1, M06 §12), byte-identical to <c>formatDocument</c> in <c>@toyart/assets</c>:
/// keys ordered by <see cref="CompareKeys"/> at every level, then exactly what
/// <c>JSON.stringify(value, null, 2) + "\n"</c> writes (two-space indentation, <c>"\n"</c> line ends,
/// empty containers as <c>{}</c> and <c>[]</c>, JavaScript number text, minimal string escaping).
/// </summary>
internal static class CanonicalJson
{
    private static readonly string[] HeadKeys = ["$schema", "type", "formatVersion", "id", "$prefab", "$add"];

    /// <summary>The canonical text of a normalized document, with the final newline.</summary>
    /// <param name="document">The document.</param>
    /// <returns>The canonical JSON text.</returns>
    public static string Format(NormalizedDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);
        var builder = new StringBuilder();
        WriteObject(builder, document.Root, 0);
        builder.Append('\n');
        return builder.ToString();
    }

    /// <summary>
    /// <c>compareDocumentKeys</c>: the head keys <c>$schema</c>, <c>type</c>, <c>formatVersion</c>,
    /// <c>id</c>, <c>$prefab</c>, <c>$add</c> first in that order, <c>$overrides</c> last, every other key
    /// by UTF-16 code units (<see cref="string.CompareOrdinal(string, string)"/>).
    /// </summary>
    /// <param name="a">One key.</param>
    /// <param name="b">The other key.</param>
    /// <returns>Negative when <paramref name="a"/> sorts first, positive when <paramref name="b"/> does, 0 when equal.</returns>
    public static int CompareKeys(string? a, string? b)
    {
        ArgumentNullException.ThrowIfNull(a);
        ArgumentNullException.ThrowIfNull(b);
        if (string.Equals(a, b, StringComparison.Ordinal))
        {
            return 0;
        }

        if (a == "$overrides")
        {
            return 1;
        }

        if (b == "$overrides")
        {
            return -1;
        }

        var headA = Array.IndexOf(HeadKeys, a);
        var headB = Array.IndexOf(HeadKeys, b);
        if (headA >= 0 || headB >= 0)
        {
            if (headA < 0)
            {
                return 1;
            }

            return headB < 0 ? -1 : headA - headB;
        }

        return string.CompareOrdinal(a, b);
    }

    /// <summary>A string as <c>JSON.stringify</c> writes it: quoted; only <c>"</c>, <c>\</c> and U+0000–U+001F escaped.</summary>
    /// <param name="text">A well-formed string.</param>
    /// <returns>The quoted JSON string.</returns>
    public static string QuoteString(string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        var builder = new StringBuilder(text.Length + 2);
        WriteString(builder, text);
        return builder.ToString();
    }

    private static void WriteValue(StringBuilder builder, object? value, int level)
    {
        switch (value)
        {
            case null:
                builder.Append("null");
                break;
            case bool flag:
                builder.Append(flag ? "true" : "false");
                break;
            case double number:
                builder.Append(JavaScriptNumberFormat.Format(number));
                break;
            case string text:
                WriteString(builder, text);
                break;
            case List<object?> items:
                WriteArray(builder, items, level);
                break;
            case IReadOnlyDictionary<string, object?> record:
                WriteObject(builder, record, level);
                break;
            default:
                throw new ArgumentException("Not a normalized document value: " + value.GetType().Name, nameof(value));
        }
    }

    private static void WriteArray(StringBuilder builder, List<object?> items, int level)
    {
        if (items.Count == 0)
        {
            builder.Append("[]");
            return;
        }

        builder.Append('[');
        for (var i = 0; i < items.Count; i++)
        {
            builder.Append(i == 0 ? "\n" : ",\n");
            Indent(builder, level + 1);
            WriteValue(builder, items[i], level + 1);
        }

        builder.Append('\n');
        Indent(builder, level);
        builder.Append(']');
    }

    private static void WriteObject(StringBuilder builder, IReadOnlyDictionary<string, object?> record, int level)
    {
        if (record.Count == 0)
        {
            builder.Append("{}");
            return;
        }

        var keys = record.Keys.ToArray();
        Array.Sort(keys, CompareKeys);
        builder.Append('{');
        for (var i = 0; i < keys.Length; i++)
        {
            builder.Append(i == 0 ? "\n" : ",\n");
            Indent(builder, level + 1);
            WriteString(builder, keys[i]);
            builder.Append(": ");
            WriteValue(builder, record[keys[i]], level + 1);
        }

        builder.Append('\n');
        Indent(builder, level);
        builder.Append('}');
    }

    private static void Indent(StringBuilder builder, int level) => builder.Append(' ', level * 2);

    private static void WriteString(StringBuilder builder, string text)
    {
        builder.Append('"');
        foreach (var character in text)
        {
            switch (character)
            {
                case '"':
                    builder.Append("\\\"");
                    break;
                case '\\':
                    builder.Append("\\\\");
                    break;
                case '\b':
                    builder.Append("\\b");
                    break;
                case '\f':
                    builder.Append("\\f");
                    break;
                case '\n':
                    builder.Append("\\n");
                    break;
                case '\r':
                    builder.Append("\\r");
                    break;
                case '\t':
                    builder.Append("\\t");
                    break;
                case < ' ':
                    builder.Append("\\u").Append(((int)character).ToString("x4", CultureInfo.InvariantCulture));
                    break;
                default:
                    builder.Append(character);
                    break;
            }
        }

        builder.Append('"');
    }
}
