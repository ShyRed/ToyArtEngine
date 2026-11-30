using ToyArtEngine.Server.Documents;

namespace ToyArtEngine.Server.Accounts;

/// <summary>The outcome of <see cref="AccountSettingsCheck.Check"/>: the canonical text to store, or the reason it was rejected.</summary>
/// <param name="CanonicalText">The canonical JSON of the document (§12); null when rejected.</param>
/// <param name="Reason">Why the body was rejected (the TAE8610 text); null when accepted.</param>
internal sealed record AccountSettingsCheckResult(string? CanonicalText, string? Reason);

/// <summary>
/// The check of <c>PUT /api/account/settings</c> (§9.7, TAE8610): at most <see cref="MaxBytes"/>, a
/// Data Document that passes the M04 normalization (<see cref="DocumentNormalizer"/>: no unsafe
/// integers, lone surrogates or <c>__proto__</c>/<c>constructor</c>/<c>prototype</c> keys, within the
/// document limits), with <c>type</c> <c>"settings"</c> and an integer <c>formatVersion</c> ≥ 1. An
/// accepted body is stored as canonical JSON (<see cref="CanonicalJson"/>). The body of each settings
/// unit is not checked here: that stays in <c>@toyart/engine</c> (ADR 0053), which also migrates older
/// versions.
/// </summary>
internal static class AccountSettingsCheck
{
    /// <summary>The largest accepted settings document in bytes (16 KiB).</summary>
    public const int MaxBytes = 16 * 1024;

    /// <summary>The document type of the settings Data Document.</summary>
    public const string DocumentType = "settings";

    private static readonly DocumentLimits Limits = DocumentLimits.Default with { MaxBytes = MaxBytes };

    /// <summary>Checks a request body and returns its canonical text or the reason it is rejected.</summary>
    /// <param name="body">The request body, or null when it exceeded <see cref="MaxBytes"/>.</param>
    /// <returns>The canonical text, or the reason.</returns>
    public static AccountSettingsCheckResult Check(byte[]? body)
    {
        if (body is null)
        {
            return Rejected("the document exceeds 16 KiB");
        }

        var result = DocumentNormalizer.Parse(body, Limits);
        if (result.Document is not { } document)
        {
            var first = result.Problems.Count > 0 ? result.Problems[0] : null;
            return Rejected(first is null ? "the body is not a valid document"
                : first.Path.Length == 0 ? first.Message : $"{first.Path}: {first.Message}");
        }

        if (document.Type != DocumentType)
        {
            return Rejected("\"type\" is not \"settings\"");
        }

        if (document.FormatVersion is not { } formatVersion || formatVersion < 1)
        {
            return Rejected("\"formatVersion\" is not an integer of at least 1");
        }

        return new AccountSettingsCheckResult(CanonicalJson.Format(document), null);
    }

    private static AccountSettingsCheckResult Rejected(string reason) => new(null, reason);
}
