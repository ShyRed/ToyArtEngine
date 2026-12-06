using System.Text.Json;

namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>
/// The kit documents one Room read from the Project content (M16 contract §18.4, invariant 5):
/// dialogues and World Transformations by Asset ID, parsed once and cached for the Room's life
/// (a missing or invalid document is cached as null and reported once through <see cref="Problem"/>).
/// Reads go through <see cref="IContentDocuments"/>; the cache is used on the Room thread only.
/// </summary>
/// <param name="content">The content documents, or null when the server has no content.</param>
internal sealed class KitContent(IContentDocuments? content)
{
    private readonly Dictionary<string, DialogueDocument?> _dialogues = new(StringComparer.Ordinal);
    private readonly Dictionary<string, TransformationDocument?> _transformations = new(StringComparer.Ordinal);

    /// <summary>Called once per unusable document with its Asset ID and the problem ("not found" or a parse error).</summary>
    public Action<string, string>? Problem { get; set; }

    /// <summary>The cached dialogue <paramref name="assetId"/>, when it was read before.</summary>
    /// <param name="assetId">The Asset ID.</param>
    /// <param name="dialogue">The document (null when missing or invalid).</param>
    /// <returns>False when it was never read.</returns>
    public bool TryGetCachedDialogue(string assetId, out DialogueDocument? dialogue) => _dialogues.TryGetValue(assetId, out dialogue);

    /// <summary>Reads and parses a dialogue (blocking; any thread). Null when missing or invalid.</summary>
    /// <param name="assetId">The Asset ID (<c>dialogue.&lt;name&gt;</c>).</param>
    /// <returns>The document and the problem when it is unusable.</returns>
    public (DialogueDocument? Dialogue, string? Problem) LoadDialogue(string assetId) =>
        Load(assetId, "dialogue.", DialogueDocument.Parse);

    /// <summary>Caches a dialogue read with <see cref="LoadDialogue"/> (Room thread) and reports its problem once.</summary>
    /// <param name="assetId">The Asset ID.</param>
    /// <param name="loaded">The read result.</param>
    /// <returns>The document.</returns>
    public DialogueDocument? CacheDialogue(string assetId, (DialogueDocument? Dialogue, string? Problem) loaded)
    {
        if (_dialogues.TryAdd(assetId, loaded.Dialogue) && loaded.Problem is { } problem)
        {
            Problem?.Invoke(assetId, problem);
        }

        return _dialogues[assetId];
    }

    /// <summary>The World Transformation <paramref name="assetId"/> (read on first use, blocking); null when missing or invalid.</summary>
    /// <param name="assetId">The Asset ID (<c>transformation.&lt;name&gt;</c>).</param>
    /// <returns>The document.</returns>
    public TransformationDocument? Transformation(string assetId)
    {
        if (!_transformations.TryGetValue(assetId, out var cached))
        {
            var (document, problem) = Load(assetId, "transformation.", TransformationDocument.Parse);
            cached = document;
            _transformations[assetId] = cached;
            if (problem is not null)
            {
                Problem?.Invoke(assetId, problem);
            }
        }

        return cached;
    }

    private (T? Document, string? Problem) Load<T>(string assetId, string prefix, Func<string, string, T> parse)
        where T : class
    {
        if (!assetId.StartsWith(prefix, StringComparison.Ordinal) || assetId.Length == prefix.Length)
        {
            return (null, $"not a {prefix[..^1]} Asset ID");
        }

        string? json;
        try
        {
            if (content is null || !content.TryRead(assetId, out json))
            {
                return (null, "not found in the Project content");
            }
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            return (null, exception.Message);
        }

        try
        {
            return (parse(assetId, json), null);
        }
        catch (Exception exception) when (exception is JsonException or InvalidDataException or InvalidOperationException or FormatException)
        {
            return (null, exception.Message);
        }
    }
}
