using System.Text;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Projects;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// Reads Project content documents by Asset ID for the server (M10 §8.5): the seam between data tables
/// and the Project content reader (§5.2, stream B1's <c>ProjectContentReader</c> has the same shape).
/// </summary>
internal interface IContentDocuments
{
    /// <summary>The JSON text of the document <paramref name="assetId"/>.</summary>
    /// <param name="assetId">The Asset ID.</param>
    /// <param name="json">The text.</param>
    /// <returns>False when the content has no such document.</returns>
    bool TryRead(string assetId, out string json);
}

/// <summary>The content documents of the Project document store (files mode: the Content Folder; database mode: the latest revision).</summary>
/// <param name="store">The document store.</param>
internal sealed class DocumentStoreContent(IDocumentStore store) : IContentDocuments
{
    /// <inheritdoc/>
    public bool TryRead(string assetId, out string json)
    {
        // Startup only: a blocking read keeps the seam synchronous like the content reader's.
        var document = store.GetAsync(assetId, CancellationToken.None).AsTask().GetAwaiter().GetResult();
        json = document?.Text ?? "";
        return document is not null;
    }
}

/// <summary>
/// The data tables a Game registered (AST-17), loaded once at startup by <see cref="GameplayStartup"/>
/// and shared by every Room (rows are immutable). A DI singleton.
/// </summary>
internal sealed class GameTables : IGameTables
{
    private readonly Dictionary<string, object> _rowsByAssetId = new(StringComparer.Ordinal);

    /// <summary>True once <see cref="Load"/> ran.</summary>
    public bool Loaded { get; private set; }

    /// <summary>
    /// Loads every registered table through <paramref name="content"/>; each table that is missing or
    /// fails to parse adds a problem naming its Asset ID (and the row index and field).
    /// </summary>
    /// <param name="registry">The Game's registrations.</param>
    /// <param name="content">The content documents, or null when the server has no content.</param>
    /// <param name="problems">Receives the problems.</param>
    public void Load(GameplayRegistry registry, IContentDocuments? content, List<string> problems)
    {
        ArgumentNullException.ThrowIfNull(registry);
        ArgumentNullException.ThrowIfNull(problems);
        _rowsByAssetId.Clear();
        foreach (var table in registry.Tables)
        {
            if (_rowsByAssetId.ContainsKey(table.AssetId))
            {
                problems.Add($"- data table {table.Name}: {table.AssetId} is registered twice");
                continue;
            }

            if (content is null || !content.TryRead(table.AssetId, out var json))
            {
                problems.Add($"- data table {table.Name}: the content has no document {table.AssetId}");
                continue;
            }

            try
            {
                _rowsByAssetId[table.AssetId] = table.Parse(Encoding.UTF8.GetBytes(json));
            }
            catch (ProtocolMessageException exception)
            {
                problems.Add($"- data table {table.Name} ({table.AssetId}): {exception.Message}");
            }
        }

        Loaded = true;
    }

    /// <inheritdoc/>
    public IReadOnlyDictionary<string, TRow> Get<TRow>(DataTableDescriptor<TRow> table)
    {
        ArgumentNullException.ThrowIfNull(table);
        if (_rowsByAssetId.TryGetValue(table.AssetId, out var rows) && rows is IReadOnlyDictionary<string, TRow> typed)
        {
            return typed;
        }

        throw ServerErrors.GameSetupInvalid([$"- data table {table.Name}: {table.AssetId} was not registered with AddDataTable or not loaded"]);
    }
}
