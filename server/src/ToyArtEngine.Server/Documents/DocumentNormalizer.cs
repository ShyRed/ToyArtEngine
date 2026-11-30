using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Documents;

/// <summary>The outcome of normalization: the document, or the problems that rejected it.</summary>
/// <param name="Document">The normalized document; null when <paramref name="Problems"/> is not empty.</param>
/// <param name="Problems">Every problem, in document order; empty on success.</param>
/// <param name="Partial">
/// The root object with the rejected values left out, also when there are problems (null when the
/// text is not a JSON object or the root itself breaks a limit), so callers can still check its envelope.
/// </param>
internal sealed record NormalizationResult(NormalizedDocument? Document, IReadOnlyList<ToyArtProblemItem> Problems, NormalizedDocument? Partial = null);

/// <summary>
/// The M04 §3.3 normalization of <c>normalizeDocumentValue</c> in <c>@toyart/assets</c>, in C# (M06 §12):
/// rejects (TAE7208) unsafe integers, non-finite numbers, strings and keys with a lone surrogate and
/// the keys <c>__proto__</c>, <c>constructor</c> and <c>prototype</c>; enforces (TAE7210) the depth,
/// key, string and entity limits; turns <c>-0</c> into <c>0</c>. Problem paths and messages follow the
/// TS ones (<c>a.b</c>, <c>a[3]</c>, <c>a["x.y"]</c>; messages start with their code).
/// </summary>
internal static partial class DocumentNormalizer
{
    /// <summary>Largest integer a JavaScript number holds exactly: 2^53 − 1.</summary>
    public const double MaxSafeInteger = 9007199254740991;

    private static readonly HashSet<string> BannedKeys = new(StringComparer.Ordinal) { "__proto__", "constructor", "prototype" };

    /// <summary>Parses UTF-8 JSON text (at most <see cref="DocumentLimits.MaxBytes"/>) and normalizes it; the root must be an object.</summary>
    /// <param name="utf8Json">The JSON text.</param>
    /// <param name="limits">The limits to enforce.</param>
    /// <returns>The document or its problems.</returns>
    public static NormalizationResult Parse(ReadOnlyMemory<byte> utf8Json, DocumentLimits limits)
    {
        ArgumentNullException.ThrowIfNull(limits);
        if (utf8Json.Length > limits.MaxBytes)
        {
            return Failure("", LimitMessage("maxBytes", limits.MaxBytes, utf8Json.Length));
        }

        try
        {
            // One level of headroom, so the normalizer (not the parser) reports the depth limit.
            var options = new JsonDocumentOptions { MaxDepth = limits.MaxDepth + 1 };
            using var json = JsonDocument.Parse(utf8Json, options);
            return Normalize(json.RootElement, limits);
        }
        catch (JsonException exception)
        {
            return Failure("", "not valid JSON: " + exception.Message);
        }
    }

    /// <summary>Normalizes a parsed JSON value; the root must be an object.</summary>
    /// <param name="root">The parsed document.</param>
    /// <param name="limits">The limits to enforce.</param>
    /// <returns>The document or its problems.</returns>
    public static NormalizationResult Normalize(JsonElement root, DocumentLimits limits)
    {
        ArgumentNullException.ThrowIfNull(limits);
        if (root.ValueKind != JsonValueKind.Object)
        {
            return Failure("", "the document is not a JSON object");
        }

        var walk = new Walk(limits, []);
        var copy = Copy(walk, root, "", 0, isEntities: false);
        var partial = copy is Dictionary<string, object?> rootObject ? new NormalizedDocument(rootObject) : null;
        return walk.Problems.Count > 0 || partial is null
            ? new NormalizationResult(null, walk.Problems, partial)
            : new NormalizationResult(partial, [], partial);
    }

    /// <summary>A child path as core's <c>joinDocumentPath</c> writes it: <c>a.b</c>, or <c>a["x.y"]</c> for keys with <c>. [ ] "</c> or empty keys.</summary>
    /// <param name="path">The parent path ("" for the root).</param>
    /// <param name="key">The key.</param>
    /// <returns>The child path.</returns>
    public static string JoinPath(string path, string key)
    {
        ArgumentNullException.ThrowIfNull(path);
        ArgumentNullException.ThrowIfNull(key);
        if (!PlainPathKey().IsMatch(key))
        {
            return path + "[" + CanonicalJson.QuoteString(key) + "]";
        }

        return path.Length == 0 ? key : path + "." + key;
    }

    private static NormalizationResult Failure(string path, string message) =>
        new(null, [new ToyArtProblemItem(path, message)]);

    private static object? Copy(Walk walk, JsonElement element, string path, int depth, bool isEntities)
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.String:
                return CopyString(walk, element, path);
            case JsonValueKind.Number:
                return CopyNumber(walk, element, path);
            case JsonValueKind.True:
                return true;
            case JsonValueKind.False:
                return false;
            case JsonValueKind.Array:
                return CopyArray(walk, element, path, depth, isEntities);
            case JsonValueKind.Object:
                return CopyObject(walk, element, path, depth);
            default:
                return null;
        }
    }

    private static object? CopyString(Walk walk, JsonElement element, string path)
    {
        string text;
        try
        {
            text = element.GetString()!;
        }
        catch (InvalidOperationException)
        {
            return Rejected(walk, path, "a string with a lone surrogate");
        }

        return text.Length > walk.Limits.MaxStringLength
            ? Limit(walk, path, "maxStringLength", text.Length)
            : text;
    }

    private static object? CopyNumber(Walk walk, JsonElement element, string path)
    {
        if (!element.TryGetDouble(out var number) || !double.IsFinite(number))
        {
            return Rejected(walk, path, element.GetRawText().StartsWith('-') ? "-Infinity" : "Infinity");
        }

        if (number == 0)
        {
            return 0d; // -0 becomes 0 (authored purpose).
        }

        if (Math.Floor(number) == number && Math.Abs(number) > MaxSafeInteger)
        {
            return Rejected(walk, path, "the unsafe integer " + JavaScriptNumberFormat.Format(number));
        }

        return number;
    }

    private static object? CopyArray(Walk walk, JsonElement element, string path, int depth, bool isEntities)
    {
        if (depth + 1 > walk.Limits.MaxDepth)
        {
            return Limit(walk, path, "maxDepth", depth + 1);
        }

        var length = element.GetArrayLength();
        if (length > walk.Limits.MaxKeysPerObject)
        {
            return Limit(walk, path, "maxKeysPerObject", length);
        }

        if (isEntities && length > walk.Limits.MaxEntitiesPerDocument)
        {
            return Limit(walk, path, "maxEntitiesPerDocument", length);
        }

        var items = new List<object?>(length);
        var index = 0;
        foreach (var item in element.EnumerateArray())
        {
            var copied = Copy(walk, item, path + "[" + index.ToString(CultureInfo.InvariantCulture) + "]", depth + 1, isEntities: false);
            items.Add(ReferenceEquals(copied, Skip) ? null : copied);
            index++;
        }

        return items;
    }

    private static object? CopyObject(Walk walk, JsonElement element, string path, int depth)
    {
        if (depth + 1 > walk.Limits.MaxDepth)
        {
            return Limit(walk, path, "maxDepth", depth + 1);
        }

        var count = element.EnumerateObject().Count();
        if (count > walk.Limits.MaxKeysPerObject)
        {
            return Limit(walk, path, "maxKeysPerObject", count);
        }

        // JSON.parse semantics: a repeated key keeps its last value.
        var copy = new Dictionary<string, object?>(count, StringComparer.Ordinal);
        foreach (var property in element.EnumerateObject())
        {
            string key;
            try
            {
                key = property.Name;
            }
            catch (InvalidOperationException)
            {
                Rejected(walk, path, "a key with a lone surrogate");
                continue;
            }

            var childPath = JoinPath(path, key);
            if (key.Length > walk.Limits.MaxStringLength)
            {
                Limit(walk, childPath, "maxStringLength", key.Length);
                continue;
            }

            if (BannedKeys.Contains(key))
            {
                Rejected(walk, childPath, $"the key \"{key}\"");
                continue;
            }

            var copied = Copy(walk, property.Value, childPath, depth + 1, isEntities: depth == 0 && key == "entities");
            if (!ReferenceEquals(copied, Skip))
            {
                copy[key] = copied;
            }
        }

        return copy;
    }

    private static object Rejected(Walk walk, string path, string what)
    {
        walk.Problems.Add(new ToyArtProblemItem(path, $"TAE7208: {what} is not a JSON value"));
        return Skip;
    }

    private static object Limit(Walk walk, string path, string limit, long value)
    {
        long configured = limit switch
        {
            "maxDepth" => walk.Limits.MaxDepth,
            "maxKeysPerObject" => walk.Limits.MaxKeysPerObject,
            "maxEntitiesPerDocument" => walk.Limits.MaxEntitiesPerDocument,
            _ => walk.Limits.MaxStringLength,
        };
        walk.Problems.Add(new ToyArtProblemItem(path, LimitMessage(limit, configured, value)));
        return Skip;
    }

    private static string LimitMessage(string limit, long configured, long value) =>
        string.Create(CultureInfo.InvariantCulture, $"TAE7210: limit {limit} ({configured}) exceeded: {value}");

    [GeneratedRegex("^[^.\\[\\]\"]+$")]
    private static partial Regex PlainPathKey();

    /// <summary>Returned for a value with a problem; it is left out of the copy (null inside arrays).</summary>
    private static readonly object Skip = new();

    private sealed record Walk(DocumentLimits Limits, List<ToyArtProblemItem> Problems);
}
