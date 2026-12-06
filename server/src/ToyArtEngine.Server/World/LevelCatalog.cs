using System.Text.Json;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Content;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Projects;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.World;

/// <summary>
/// The Level catalog (M10 contract §5.2): reads a Level and the Prefabs its entries use through the
/// Project content, and caches the result per key and document revisions (every read document's
/// revision is checked again on each <see cref="Get"/>, so an edited Prefab is picked up). A key that
/// is not a Level Asset ID, or a Level that is not found, is a code Level. A document that fails to
/// parse gives the empty info plus one TAE8918 warning per key and revision. Thread-safe; reads block
/// the calling thread (never a Room thread, invariant 5).
/// </summary>
internal sealed class LevelCatalog : ILevelCatalog
{
    private readonly IContentSource _content;
    private readonly ILogger _logger;
    private readonly Lock _gate = new();
    private readonly Dictionary<string, (IReadOnlyDictionary<string, string> Revisions, LevelInfo Info)> _cache = new(StringComparer.Ordinal);
    private readonly HashSet<string> _warned = new(StringComparer.Ordinal);

    /// <summary>The DI constructor.</summary>
    /// <param name="content">The Project content reader.</param>
    /// <param name="loggers">The logger factory.</param>
    public LevelCatalog(ProjectContentReader content, ILoggerFactory loggers)
        : this(content, loggers.CreateLogger(ToyArtLogCategories.Rooms))
    {
    }

    /// <summary>A catalog over any content source (tests).</summary>
    /// <param name="content">The content source.</param>
    /// <param name="logger">Where TAE8918 goes.</param>
    public LevelCatalog(IContentSource content, ILogger logger)
    {
        ArgumentNullException.ThrowIfNull(content);
        ArgumentNullException.ThrowIfNull(logger);
        _content = content;
        _logger = logger;
    }

    /// <inheritdoc/>
    public LevelInfo Get(string levelKey)
    {
        ArgumentNullException.ThrowIfNull(levelKey);
        if (!levelKey.StartsWith("level.", StringComparison.Ordinal) || !DocumentIds.IsAssetId(levelKey) || !_content.TryRead(levelKey, out var document))
        {
            return LevelInfo.Code(levelKey);
        }

        lock (_gate)
        {
            if (_cache.TryGetValue(levelKey, out var cached) && StillCurrent(cached.Revisions, levelKey, document.Revision))
            {
                return cached.Info;
            }
        }

        var parser = new LevelDocumentParser(_content);
        LevelInfo info;
        try
        {
            info = parser.ParseLevel(levelKey, document);
        }
        catch (Exception exception) when (exception is JsonException or InvalidDataException or InvalidOperationException or FormatException)
        {
            parser.Problems.Add((levelKey, document.Revision, $"Level {levelKey}: {exception.Message}"));
            info = LevelInfo.Code(levelKey);
        }

        lock (_gate)
        {
            foreach (var (assetId, revision, problem) in parser.Problems)
            {
                if (_warned.Add(levelKey + "\n" + assetId + "\n" + revision + "\n" + problem))
                {
                    AuthorityLog.LevelUnreadable(_logger, ToyArtErrorCodes.LevelUnreadable, ServerErrors.LevelUnreadable(assetId, problem).What);
                }
            }

            _cache[levelKey] = (new Dictionary<string, string>(parser.Revisions, StringComparer.Ordinal), info);
        }

        return info;
    }

    /// <inheritdoc/>
    public NetworkedSettings? PrefabNetworking(string prefab)
    {
        ArgumentNullException.ThrowIfNull(prefab);
        var root = new LevelDocumentParser(_content).PrefabRoot(prefab, 0);
        return root is { Networked.Present: true } data ? data.Networked.ToSettings() : null;
    }

    /// <inheritdoc/>
    public CollectibleInfo? PrefabCollectible(string prefab)
    {
        ArgumentNullException.ThrowIfNull(prefab);
        return new LevelDocumentParser(_content).PrefabRoot(prefab, 0)?.Collectible.ToInfo();
    }

    private bool StillCurrent(IReadOnlyDictionary<string, string> revisions, string levelKey, string levelRevision)
    {
        foreach (var (assetId, revision) in revisions)
        {
            var current = assetId == levelKey
                ? levelRevision
                : _content.TryRead(assetId, out var document) ? document.Revision : "";
            if (current != revision)
            {
                return false;
            }
        }

        return true;
    }
}
