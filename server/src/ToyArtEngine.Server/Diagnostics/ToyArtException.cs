using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// The C# counterpart of <c>ToyArtError</c> in <c>@toyart/core</c>: an actionable error with a stable
/// <c>TAEnnnn</c> code from the shared code space (docs/errors.md). The message has the same layout as
/// in TS: <c>"&lt;code&gt; &lt;title&gt;: &lt;what&gt;\nWhy: &lt;why&gt;\nFix: &lt;fix&gt;\nDocs: &lt;docs&gt;"</c>.
/// </summary>
/// <param name="code">The error code, e.g. <c>"TAE1301"</c> (constants in <see cref="ToyArtErrorCodes"/>).</param>
/// <param name="title">The short title from the catalog, e.g. <c>"Invalid Seed part"</c>.</param>
/// <param name="what">What happened, with the offending values.</param>
/// <param name="why">Why it is an error.</param>
/// <param name="fix">How to fix it.</param>
public sealed class ToyArtException(string code, string title, string what, string why, string fix)
    : Exception(FormatMessage(code, title, what, why, fix))
{
    /// <summary>The error code, e.g. <c>"TAE1301"</c>.</summary>
    public string Code { get; } = code;

    /// <summary>The short title from the catalog.</summary>
    public string Title { get; } = title;

    /// <summary>What happened, with the offending values.</summary>
    public string What { get; } = what;

    /// <summary>Why it is an error.</summary>
    public string Why { get; } = why;

    /// <summary>How to fix it.</summary>
    public string Fix { get; } = fix;

    /// <summary>The docs anchor of the code, e.g. <c>"docs/errors.md#tae1301"</c>.</summary>
    public string Docs { get; } = DocsLinkFor(code);

    /// <summary>The docs anchor of a code: <c>"docs/errors.md#tae1301"</c> (the code in lower case).</summary>
    /// <param name="code">The error code.</param>
    /// <returns>The relative docs link.</returns>
    public static string DocsLinkFor(string code)
    {
        ArgumentNullException.ThrowIfNull(code);
#pragma warning disable CA1308 // Markdown heading anchors are lower case by definition.
        return "docs/errors.md#" + code.ToLowerInvariant();
#pragma warning restore CA1308
    }

    private static string FormatMessage(string code, string title, string what, string why, string fix) =>
        string.Create(
            CultureInfo.InvariantCulture,
            $"{code} {title}: {what}\nWhy: {why}\nFix: {fix}\nDocs: {DocsLinkFor(code)}");
}
