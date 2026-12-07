using System.Text.Json;

namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>
/// The kit documents one Room read from the Project content (M16 contract §18.4, invariant 5):
/// dialogues and World Transformations by Asset ID, parsed once and cached for the Room's life.
/// A document that exists but is invalid is cached as null and reported once through
/// <see cref="Problem"/>. A dialogue id the content does not have is neither cached nor reported:
/// clients choose dialogue ids, so only ids of the content may take cache entries or log warnings.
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
    /// <param name="dialogue">The document (null when it exists but is invalid).</param>
    /// <returns>False when it was never read, or the content does not have it.</returns>
    public bool TryGetCachedDialogue(string assetId, out DialogueDocument? dialogue) => _dialogues.TryGetValue(assetId, out dialogue);

    /// <summary>Reads and parses a dialogue (blocking; any thread).</summary>
    /// <param name="assetId">The Asset ID (<c>dialogue.&lt;name&gt;</c>).</param>
    /// <returns>The document (null when unusable), its problem, and whether the content has the document.</returns>
    public DocumentRead<DialogueDocument> LoadDialogue(string assetId) => Load(assetId, "dialogue.", DialogueDocument.Parse);

    /// <summary>
    /// Caches a dialogue read with <see cref="LoadDialogue"/> (Room thread): a usable or an invalid
    /// one, reporting the invalid one once. One the content does not have is not kept.
    /// </summary>
    /// <param name="assetId">The Asset ID.</param>
    /// <param name="loaded">The read result.</param>
    /// <returns>The document.</returns>
    public DialogueDocument? CacheDialogue(string assetId, DocumentRead<DialogueDocument> loaded)
    {
        if (!loaded.Found)
        {
            return null; // An id the content lacks (clients choose it): no entry and no warning; the refusal logs at Debug.
        }

        if (_dialogues.TryAdd(assetId, loaded.Document) && loaded.Problem is { } problem)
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
            var read = Load(assetId, "transformation.", TransformationDocument.Parse);
            cached = read.Document;
            _transformations[assetId] = cached;
            if (read.Problem is { } problem)
            {
                Problem?.Invoke(assetId, problem);
            }
        }

        return cached;
    }

    private DocumentRead<T> Load<T>(string assetId, string prefix, Func<string, string, T> parse)
        where T : class
    {
        if (!assetId.StartsWith(prefix, StringComparison.Ordinal) || assetId.Length == prefix.Length)
        {
            return new(null, $"not a {prefix[..^1]} Asset ID", Found: false);
        }

        string? json;
        try
        {
            if (content is null || !content.TryRead(assetId, out json))
            {
                return new(null, "not found in the Project content", Found: false);
            }
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            return new(null, exception.Message, Found: true);
        }

        try
        {
            return new(parse(assetId, json), null, Found: true);
        }
        catch (Exception exception) when (exception is JsonException or InvalidDataException or InvalidOperationException or FormatException)
        {
            return new(null, exception.Message, Found: true);
        }
    }
}

/// <summary>One read of a kit document.</summary>
/// <typeparam name="T">The document type.</typeparam>
/// <param name="Document">The document; null when it is missing or invalid.</param>
/// <param name="Problem">Why it is unusable; null when usable.</param>
/// <param name="Found">True when the content has a document with the id (usable or not).</param>
internal readonly record struct DocumentRead<T>(T? Document, string? Problem, bool Found)
    where T : class;
