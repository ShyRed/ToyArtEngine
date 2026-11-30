using System.Text;
using System.Text.Json;

namespace ToyArtEngine.Server.Accounts;

/// <summary>
/// The envelope check of <c>PUT /api/account/settings</c> (§9.7, TAE8610): at most
/// <see cref="MaxBytes"/>, a JSON object with <c>type</c> <c>"settings"</c> and an integer
/// <c>formatVersion</c> ≥ 1, no <c>__proto__</c>/<c>constructor</c>/<c>prototype</c> keys and no
/// integers beyond ±(2^53 − 1). The body of each settings unit is not checked here: that stays in
/// <c>@toyart/engine</c> (ADR 0053), which also migrates older versions.
/// </summary>
internal static class AccountSettingsCheck
{
    /// <summary>The largest accepted settings document in bytes (16 KiB).</summary>
    public const int MaxBytes = 16 * 1024;

    /// <summary>The document type of the settings Data Document.</summary>
    public const string DocumentType = "settings";

    private const int MaxDepth = 64;
    private const double MaxSafeInteger = 9_007_199_254_740_991;
    private static readonly HashSet<string> BannedKeys = new(StringComparer.Ordinal) { "__proto__", "constructor", "prototype" };

    /// <summary>The reason the body is rejected, or null when it is an acceptable settings document.</summary>
    /// <param name="body">The request body, or null when it exceeded <see cref="MaxBytes"/>.</param>
    /// <returns>The reason (used in the TAE8610 text), or null.</returns>
    public static string? Reject(byte[]? body)
    {
        if (body is null)
        {
            return "the document exceeds 16 KiB";
        }

        try
        {
            using var json = JsonDocument.Parse(body, new JsonDocumentOptions { MaxDepth = MaxDepth });
            var root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                return "the document is not a JSON object";
            }

            if (!root.TryGetProperty("type", out var type) || type.ValueKind != JsonValueKind.String || type.GetString() != DocumentType)
            {
                return "\"type\" is not \"settings\"";
            }

            if (!root.TryGetProperty("formatVersion", out var version) || version.ValueKind != JsonValueKind.Number ||
                !version.TryGetInt32(out var formatVersion) || formatVersion < 1)
            {
                return "\"formatVersion\" is not an integer of at least 1";
            }

            return Normalization(root);
        }
        catch (JsonException)
        {
            return "the body is not valid JSON";
        }
    }

    /// <summary>The body as stored: UTF-8 text.</summary>
    /// <param name="body">An accepted body.</param>
    /// <returns>The text.</returns>
    public static string Text(byte[] body) => Encoding.UTF8.GetString(body);

    private static string? Normalization(JsonElement element)
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.Object:
                foreach (var property in element.EnumerateObject())
                {
                    if (BannedKeys.Contains(property.Name))
                    {
                        return $"the key \"{property.Name}\" is not allowed";
                    }

                    if (Normalization(property.Value) is { } reason)
                    {
                        return reason;
                    }
                }

                return null;
            case JsonValueKind.Array:
                foreach (var item in element.EnumerateArray())
                {
                    if (Normalization(item) is { } reason)
                    {
                        return reason;
                    }
                }

                return null;
            case JsonValueKind.Number:
                var value = element.GetDouble();
                return Math.Abs(value) > MaxSafeInteger && Math.Floor(value) == value ? "an integer is outside ±(2^53 − 1)" : null;
            default:
                return null;
        }
    }
}
