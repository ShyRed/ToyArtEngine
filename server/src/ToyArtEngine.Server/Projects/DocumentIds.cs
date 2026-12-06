using System.Text.RegularExpressions;

namespace ToyArtEngine.Server.Projects;

/// <summary>
/// Asset ID rules of M04 (<c>&lt;prefix&gt;.&lt;kebab-name&gt;</c>, at most 96 characters; mirrors
/// <c>isAssetId</c> in <c>@toyart/assets</c>) and the Project Document rules of M06 §10: which prefixes
/// the document routes store and where files mode puts a new document.
/// </summary>
internal static partial class DocumentIds
{
    /// <summary>Longest Asset ID.</summary>
    public const int MaxLength = 96;

    /// <summary>The Asset ID prefixes of Project Documents, with their dot.</summary>
    public static IReadOnlyList<string> DocumentPrefixes { get; } = ["level.", "prefab.", "anim.", "data."];

    /// <summary>True when <paramref name="text"/> is a valid Asset ID of any type.</summary>
    /// <param name="text">The candidate.</param>
    /// <returns>Whether it follows the pattern and the length limit.</returns>
    public static bool IsAssetId(string? text) =>
        text is not null && text.Length <= MaxLength && AssetIdPattern().IsMatch(text);

    /// <summary>True when <paramref name="text"/> is a valid Asset ID with a Project Document prefix.</summary>
    /// <param name="text">The candidate.</param>
    /// <returns>Whether the document routes store it.</returns>
    public static bool IsDocumentId(string? text) =>
        IsAssetId(text) && DocumentPrefixes.Any(prefix => text!.StartsWith(prefix, StringComparison.Ordinal));

    /// <summary>
    /// Where files mode writes a new document, relative to the content root (§10.2):
    /// <c>levels/&lt;name&gt;.level.json</c>, <c>prefabs/&lt;name&gt;.prefab.json</c>,
    /// <c>anim/&lt;name&gt;.animgraph.json</c> or <c>data/&lt;name&gt;.json</c>.
    /// </summary>
    /// <param name="assetId">A document id (<see cref="IsDocumentId"/>).</param>
    /// <returns>The forward-slash relative path.</returns>
    public static string NewDocumentPath(string assetId)
    {
        ArgumentNullException.ThrowIfNull(assetId);
        var dot = assetId.IndexOf('.', StringComparison.Ordinal);
        var name = assetId[(dot + 1)..];
        return assetId[..dot] switch
        {
            "level" => $"levels/{name}.level.json",
            "prefab" => $"prefabs/{name}.prefab.json",
            "anim" => $"anim/{name}.animgraph.json",
            "data" => $"data/{name}.json",
            _ => throw new ArgumentException($"\"{assetId}\" is not a Project Document id.", nameof(assetId)),
        };
    }

    /// <summary>
    /// The derived Asset ID of an upload, like the M04 importer's <c>assetIdFromFile</c>: the kind
    /// prefix plus the file stem in kebab case (<c>wood-crate.png</c> → <c>texture.wood-crate</c>).
    /// </summary>
    /// <param name="kindPrefix"><c>texture</c> or <c>mesh</c>.</param>
    /// <param name="fileName">The file name with its extension.</param>
    /// <returns>The Asset ID, or null when the stem has no letters or digits.</returns>
    public static string? FromFileName(string kindPrefix, string fileName)
    {
        ArgumentNullException.ThrowIfNull(fileName);
        var dot = fileName.LastIndexOf('.');
        var stem = dot > 0 ? fileName[..dot] : fileName;
        var id = kindPrefix + "." + Kebab(stem);
        return IsAssetId(id) ? id : null;
    }

    /// <summary><c>kebab</c> of <c>@toyart/assets</c>: camelCase split, lower case, runs of other characters become one dash.</summary>
    /// <param name="text">Free text.</param>
    /// <returns>The kebab form ("Toy Car" → "toy-car").</returns>
    public static string Kebab(string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        var split = CamelBoundary().Replace(text, "$1-$2");
#pragma warning disable CA1308 // Asset IDs are lower case by definition.
        var lower = split.ToLowerInvariant();
#pragma warning restore CA1308
        return NonAlphanumericRun().Replace(lower, "-").Trim('-');
    }

    [GeneratedRegex("^(mesh|texture|level|prefab|anim|data|table|recipe|audio|midi|dialogue|transformation)\\.[a-z0-9]+(-[a-z0-9]+)*$")]
    private static partial Regex AssetIdPattern();

    [GeneratedRegex("([a-z0-9])([A-Z])")]
    private static partial Regex CamelBoundary();

    [GeneratedRegex("[^a-z0-9]+")]
    private static partial Regex NonAlphanumericRun();
}
