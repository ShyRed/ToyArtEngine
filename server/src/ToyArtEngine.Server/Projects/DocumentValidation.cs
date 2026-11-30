using System.Globalization;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Projects;

/// <summary>The outcome of <see cref="DocumentValidation.Validate"/>.</summary>
/// <param name="Document">The canonical document; null when <paramref name="Problems"/> is not empty.</param>
/// <param name="Problems">Every problem (TAE8806 answers list them all).</param>
internal sealed record DocumentValidationResult(CanonicalDocument? Document, IReadOnlyList<ToyArtProblemItem> Problems);

/// <summary>
/// The checks a Project Document body passes before any store sees it (§10.4, S5): JSON within
/// <see cref="DocumentLimits.MaxBytes"/>, an object with a string <c>type</c>, an integer
/// <c>formatVersion</c> ≥ 1 and an <c>id</c> equal to the route's Asset ID, and the M04 normalization
/// rules. Component bodies are not validated here (the server does not know a Game's Components).
/// </summary>
internal static class DocumentValidation
{
    /// <summary>Validates a request body for the document <paramref name="assetId"/>.</summary>
    /// <param name="body">The UTF-8 body.</param>
    /// <param name="assetId">The Asset ID of the route.</param>
    /// <param name="limits">The document limits.</param>
    /// <returns>The canonical document, or every problem.</returns>
    public static DocumentValidationResult Validate(ReadOnlyMemory<byte> body, string assetId, DocumentLimits limits)
    {
        ArgumentNullException.ThrowIfNull(assetId);
        var normalized = DocumentNormalizer.Parse(body, limits);
        var problems = new List<ToyArtProblemItem>(normalized.Problems);
        var document = normalized.Document;
        if (normalized.Partial is { } partial)
        {
            // Also after normalization problems, so one answer lists every problem.
            CheckEnvelope(partial, assetId, problems);
        }

        return problems.Count > 0 || document is null
            ? new DocumentValidationResult(null, problems)
            : new DocumentValidationResult(CanonicalDocument.From(document), []);
    }

    /// <summary>Too large to read: the one problem of the TAE8806 answer.</summary>
    /// <param name="limits">The document limits.</param>
    /// <returns>The problem.</returns>
    public static ToyArtProblemItem TooLarge(DocumentLimits limits)
    {
        ArgumentNullException.ThrowIfNull(limits);
        return new ToyArtProblemItem("", string.Create(CultureInfo.InvariantCulture, $"TAE7210: limit maxBytes ({limits.MaxBytes}) exceeded"));
    }

    private static void CheckEnvelope(NormalizedDocument document, string assetId, List<ToyArtProblemItem> problems)
    {
        if (document.Type is null || document.Type.Length == 0)
        {
            problems.Add(new ToyArtProblemItem("type", "must be a non-empty string"));
        }

        if (document.FormatVersion is not (>= 1))
        {
            problems.Add(new ToyArtProblemItem("formatVersion", "must be an integer of at least 1"));
        }

        if (!string.Equals(document.Id, assetId, StringComparison.Ordinal))
        {
            problems.Add(new ToyArtProblemItem("id", $"must equal the Asset ID of the route, \"{assetId}\""));
        }
    }
}
