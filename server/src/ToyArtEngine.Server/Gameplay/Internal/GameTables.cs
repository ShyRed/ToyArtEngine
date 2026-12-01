using System.Diagnostics.CodeAnalysis;
using System.Text;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// Reads Project content documents by Asset ID for the server (M10 §8.5): the seam between data tables
/// and the Project content (§5.2), implemented by <see cref="Content.ProjectContentReader"/>.
/// </summary>
internal interface IContentDocuments
{
    /// <summary>The JSON text of the document <paramref name="assetId"/>.</summary>
    /// <param name="assetId">The Asset ID.</param>
    /// <param name="json">The text when found.</param>
    /// <returns>False when the content has no such document.</returns>
    bool TryRead(string assetId, [NotNullWhen(true)] out string? json);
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
